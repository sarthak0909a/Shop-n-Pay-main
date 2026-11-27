const { test, expect } = require("@playwright/test");

// Browser request routing cannot reliably intercept service-worker-controlled
// fetches in WebKit. Exercise API flows separately from the real offline shell.
test.use({ serviceWorkers: "block" });

const products = [{
    product_id: "product-1", name: "Wireless headphones " + "LongProductName".repeat(8),
    description: "Comfortable headphones with a detailed product description.",
    price: "79.99", currency: "USD", merchant: "Merchant".repeat(15),
    image_url: null, score: 0.9, reasoning: "Within your budget.",
    link_type: "shopping_discovery", checkout_eligible: false,
    product_url: "https://example.com/headphones"
}];

async function mockAPI(page, { failDiscovery = false, loseDiscoveryResponse = false } = {}) {
    const requests = [];
    let discovered = false;
    await page.route("**/api/shopping-sessions**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        requests.push({ method: request.method(), path, body: request.postDataJSON() });
        let data = {};
        if (path.endsWith("/shopping-sessions")) data = { id: "session-1" };
        if (path.endsWith("/intent")) data = {
            provider: "rule_based", intent: { search_query: "wireless headphones", use_case: null, preferences: [] },
            message: "Using your original search request."
        };
        if (path.endsWith("/products")) data = discovered ? products : [];
        if (path.endsWith("/discover")) {
            if (failDiscovery) {
                failDiscovery = false;
                await route.fulfill({ status: 503, json: { detail: "Discovery temporarily unavailable" } });
                return;
            }
            discovered = true;
            if (loseDiscoveryResponse) {
                loseDiscoveryResponse = false;
                await route.abort("failed");
                return;
            }
            data = products;
        }
        if (path.endsWith("/comparison")) data = products;
        if (path.endsWith("/ai-comparison")) data = {
            provider: "rule_based", status: "unavailable", products: [],
            summary: "Products are ordered by relevance and budget efficiency.", message: "AI is unavailable."
        };
        await route.fulfill({ json: data });
    });
    return requests;
}

async function enterSearch(page) {
    await page.getByLabel("What are you looking for?").fill("wireless headphones");
    await page.getByLabel("Maximum budget").fill("100");
    await page.getByLabel("Currency", { exact: true }).selectOption("USD");
    await page.getByLabel("Product source").selectOption("demo");
    await page.getByRole("button", { name: "Find Products" }).click();
}

test("search renders accessible results and collapsed details", async ({ page }) => {
    const requests = await mockAPI(page);
    await page.goto("/");
    await enterSearch(page);
    await expect(page.getByRole("button", { name: "Refresh saved results" })).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(page.getByText(products[0].description)).not.toBeVisible();
    await page.getByText("Product details", { exact: true }).click();
    await expect(page.getByText(products[0].description)).toBeVisible();
    await expect(page.getByRole("link", { name: "View Shopping Listing" })).toHaveAttribute("target", "_blank");
    const creation = requests.find(request => request.path.endsWith("/shopping-sessions"));
    expect(creation.body).toEqual({ query: "wireless headphones", budget_amount: 100, currency: "USD" });
});

test("demo item opens Razorpay test checkout and confirms on server", async ({ page }) => {
    const demo = {
        ...products[0], product_id: "demo-1", name: "Demo headphones",
        source_type: "demo_catalog", link_type: "demo_product", checkout_eligible: true
    };
    const requests = [];
    await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        requests.push({ path, method: request.method(), body: request.postDataJSON() });
        let data = {};
        if (path === "/api/checkout/config") data = { enabled: true, provider: "razorpay" };
        else if (path.endsWith("/orders") && request.method() === "POST") {
            data = { id: "internal-1", razorpay_order_id: "order_test_1",
                key_id: "rzp_test_public", amount_minor: 7999, currency: "USD" };
        } else if (path.endsWith("/verify")) {
            data = { id: "internal-1", status: "completed" };
        } else if (path.endsWith("/shopping-sessions")) data = { id: "session-1" };
        else if (path.endsWith("/intent")) data = {
            provider: "rule_based", intent: { search_query: "headphones", use_case: null, preferences: [] },
            message: "Using your request."
        };
        else if (path.endsWith("/comparison") || path.endsWith("/products")
                 || path.endsWith("/discover")) data = [demo];
        else if (path.endsWith("/ai-comparison")) data = {
            provider: "rule_based", status: "unavailable", products: [],
            summary: "Comparison.", message: "AI unavailable."
        };
        await route.fulfill({ json: data });
    });
    await page.route("https://checkout.razorpay.com/v1/checkout.js", route => route.fulfill({
        contentType: "application/javascript",
        body: "window.Razorpay = class { constructor(options) { window.testCheckout = options; } open() {} };"
    }));
    await page.goto("/");
    await enterSearch(page);
    await page.getByRole("button", { name: "Test checkout" }).click();
    await expect(page.getByText("Test checkout opened", { exact: false })).toBeVisible();
    expect(await page.evaluate(() => window.testCheckout.order_id)).toBe("order_test_1");
    expect(requests.find(r => r.path.endsWith("/orders")).body).toEqual({ product_id: "demo-1" });
    await page.evaluate(() => window.testCheckout.handler({
        razorpay_order_id: "order_test_1",
        razorpay_payment_id: "pay_test_1",
        razorpay_signature: "a".repeat(64)
    }));
    await expect(page.getByText("Test payment verified", { exact: false })).toBeVisible();
    expect(requests.find(r => r.path.endsWith("/verify")).body.razorpay_payment_id).toBe("pay_test_1");
});

test("fits small phones through laptops without horizontal overflow", async ({ page }) => {
    await mockAPI(page);
    await page.goto("/");
    await enterSearch(page);
    await expect(page.getByRole("button", { name: "Refresh saved results" })).toBeVisible();
    for (const width of [320, 375, 390, 768, 1366]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        const button = await page.getByRole("button", { name: "Find Products" }).boundingBox();
        expect(button.height).toBeGreaterThanOrEqual(44);
    }
});

test("reload restores results with GETs only", async ({ page }) => {
    const requests = await mockAPI(page);
    await page.goto("/");
    await enterSearch(page);
    await expect(page.getByRole("button", { name: "Refresh saved results" })).toBeVisible();
    requests.length = 0;
    await page.reload();
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Refresh saved results" })).toBeVisible();
    expect(requests.some(request => request.method === "POST")).toBe(false);
    expect(requests.some(request => request.path.endsWith("/comparison"))).toBe(true);
});

test("explicit resume reuses the session after discovery failure", async ({ page }) => {
    const requests = await mockAPI(page, { failDiscovery: true });
    await page.goto("/");
    await enterSearch(page);
    await expect(page.getByText("Discovery temporarily unavailable", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Resume saved search" }).click();
    await expect(page.getByRole("button", { name: "Refresh saved results" })).toBeVisible();
    expect(requests.filter(request => request.path.endsWith("/shopping-sessions"))).toHaveLength(1);
    expect(requests.filter(request => request.path.endsWith("/intent"))).toHaveLength(1);
});

test("cancel stops the workflow and keeps the form usable", async ({ page }) => {
    const requests = await mockAPI(page);
    await page.route("**/session-1/intent", route => new Promise(resolve => {
        route.request().response().catch(() => null).finally(resolve);
    }));
    await page.goto("/");
    await enterSearch(page);
    await expect(page.getByText("Understanding your shopping request...", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Cancel search" }).click();
    await expect(page.getByText("Search cancelled. You can resume the saved search.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("What are you looking for?")).toBeEnabled();
    expect(requests.some(request => request.path.endsWith("/discover"))).toBe(false);
});

test("resume recovers saved discovery after its response is lost", async ({ page }) => {
    const requests = await mockAPI(page, { loseDiscoveryResponse: true });
    await page.goto("/");
    await enterSearch(page);
    await expect(page.locator("#status-section")).toContainText("Cannot connect");
    await page.getByRole("button", { name: "Resume saved search" }).click();
    await expect(page.getByRole("button", { name: "Refresh saved results" })).toBeVisible();
    expect(requests.filter(request => request.path.endsWith("/discover"))).toHaveLength(1);
});

test("request timeout releases the form without automatic retries", async ({ page }) => {
    let attempts = 0;
    await page.route("**/api/shopping-sessions", () => { attempts += 1; });
    await page.clock.install();
    await page.goto("/");
    await enterSearch(page);
    await expect(page.locator("#status-section")).toContainText("Creating your shopping session");
    await expect.poll(() => attempts).toBe(1);
    await page.clock.fastForward(45001);
    await expect(page.locator("#status-section")).toContainText("request took too long");
    await expect(page.getByRole("button", { name: "Find Products" })).toBeEnabled();
    expect(attempts).toBe(1);
});

test.describe("installed offline shell", () => {
    test.use({ serviceWorkers: "allow" });

test("offline reload uses the shell and clearly labels saved results", async ({ page, context }) => {
    await page.goto("/");
    await page.evaluate(async savedProducts => {
        localStorage.setItem("spendpilot-search-v1", JSON.stringify({
            version: 1, apiOrigin: window.location.origin, query: "wireless headphones",
            budget: 100, currency: "USD", source: "demo", sessionId: "session-1",
            stage: "complete", products: savedProducts, report: null, updatedAt: new Date().toISOString()
        }));
        await navigator.serviceWorker.ready;
        if (!navigator.serviceWorker.controller) {
            await new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
        }
    }, products);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(page.locator("#connection-status")).toContainText("You are offline");
    await expect(page.locator("#status-section")).toContainText("Saved results from");
    await page.getByLabel("What are you looking for?").fill("new offline search");
    await page.getByRole("button", { name: "Find Products" }).click();
    await expect(page.getByRole("article")).toHaveCount(1);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("spendpilot-search-v1")).query))
        .toBe("wireless headphones");
});
});
