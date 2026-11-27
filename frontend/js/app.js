
"use strict";

const API_BASE_URL = (window.SPENDPILOT_CONFIG?.apiBaseUrl || "").replace(/\/$/, "");
const STORAGE_KEY = "spendpilot-search-v1";
const REQUEST_TIMEOUT_MS = 45000;
let activeController = null;
let savedSearch = null;

const form = document.getElementById("shopping-form");
const searchButton = document.getElementById("search-button");
const statusSection = document.getElementById("status-section");
const resultsSection = document.getElementById("results-section");
const resultsSummary = document.getElementById("results-summary");
const productGrid = document.getElementById("product-grid");
const intentSection = document.getElementById("intent-section");
const aiComparisonSection = document.getElementById("ai-comparison-section");
const cancelButton = document.getElementById("cancel-button");
const resumeButton = document.getElementById("resume-button");
const savedSearchNote = document.getElementById("saved-search-note");
const checkoutSection = document.getElementById("checkout-section");
const checkoutStatus = document.getElementById("checkout-status");
let checkoutScript = null;

function setStatus(message, type = "") {
    statusSection.textContent = message;
    statusSection.className = "status-section";

    if (type === "error" || type === "success") {
        statusSection.classList.add(type);
    }
}

function setLoading(isLoading) {
    searchButton.disabled = isLoading;
    searchButton.textContent = isLoading
        ? "Finding products..."
        : "Find Products";
    cancelButton.hidden = !isLoading;
    resumeButton.hidden = isLoading || !savedSearch;
    resumeButton.textContent = savedSearch?.stage === "complete"
        ? "Refresh saved results"
        : "Resume saved search";
    form.setAttribute("aria-busy", String(isLoading));
    for (const control of form.querySelectorAll("input, select")) {
        control.disabled = isLoading;
    }
}

async function apiRequest(path, options = {}) {
    const controller = new AbortController();
    const searchSignal = activeController?.signal;
    const abort = () => controller.abort();
    searchSignal?.addEventListener("abort", abort, { once: true });
    if (searchSignal?.aborted) {
        controller.abort();
    }
    let timedOut = false;
    const timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(`${API_BASE_URL}${path}`, {
            ...options,
            signal: controller.signal,
            cache: "no-store",
            headers: {
                "Content-Type": "application/json",
                ...(options.headers || {})
            }
        });
        let data;
        try {
            data = await response.json();
        } catch (error) {
            if (controller.signal.aborted) throw error;
            throw new Error(`The API returned an invalid response (${response.status}).`);
        }
        if (!response.ok) {
            let detail = data.detail;
            if (Array.isArray(detail)) {
                detail = detail.map(item => item.msg || "Invalid input").join("; ");
            }
            const error = new Error(typeof detail === "string"
                ? detail : `Request failed (${response.status}).`);
            error.status = response.status;
            throw error;
        }
        return data;
    } catch (error) {
        if (searchSignal?.aborted) {
            throw new DOMException("Search cancelled", "AbortError");
        }
        if (timedOut) {
            throw new Error("The request took too long. Check your connection and resume the saved search.");
        }
        if (error instanceof TypeError) {
            throw new Error("Cannot connect to SpendPilot. Check your connection and try again.");
        }
        throw error;
    } finally {
        clearTimeout(timeout);
        searchSignal?.removeEventListener("abort", abort);
    }
}

function formatPrice(price, currency) {
    const amount = Number(price);

    if (!Number.isFinite(amount)) {
        return "Price unavailable";
    }

    try {
        return new Intl.NumberFormat(
            currency === "INR" ? "en-IN" : "en-US",
            {
                style: "currency",
                currency,
                maximumFractionDigits: 2
            }
        ).format(amount);
    } catch {
        return `${currency} ${amount.toFixed(2)}`;
    }
}

function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== undefined && text !== null) {
        element.textContent = String(text);
    }

    return element;
}

function loadRazorpayCheckout() {
    if (window.Razorpay) return Promise.resolve();
    if (!checkoutScript) {
        checkoutScript = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "https://checkout.razorpay.com/v1/checkout.js";
            script.onload = () => window.Razorpay
                ? resolve() : reject(new Error("Razorpay checkout did not load."));
            script.onerror = () => reject(new Error("Could not load Razorpay checkout. Check your connection."));
            document.head.appendChild(script);
        }).catch(error => {
            checkoutScript = null;
            throw error;
        });
    }
    return checkoutScript;
}

async function startCheckout(product, button) {
    if (!navigator.onLine) {
        setStatus("Reconnect to the internet to check out.", "error");
        return;
    }
    if (!savedSearch?.sessionId || button.disabled) return;
    button.disabled = true;
    checkoutSection.hidden = false;
    checkoutStatus.textContent = `Preparing test checkout for ${product.name}…`;
    try {
        const config = await apiRequest("/api/checkout/config");
        if (!config.enabled) {
            throw new Error("Razorpay test checkout is not configured. Add test credentials to .env.");
        }
        await loadRazorpayCheckout();
        const order = await apiRequest(
            `/api/shopping-sessions/${encodeURIComponent(savedSearch.sessionId)}/orders`,
            { method: "POST", body: JSON.stringify({ product_id: product.product_id }) }
        );
        checkoutStatus.textContent = `Test checkout opened for ${product.name}. No real purchase will be made.`;
        const checkout = new window.Razorpay({
            key: order.key_id,
            amount: order.amount_minor,
            currency: order.currency,
            order_id: order.razorpay_order_id,
            name: "SpendPilot",
            description: `${product.name} · demo test payment`,
            theme: { color: "#244b6b" },
            modal: {
                ondismiss: () => {
                    checkoutStatus.textContent = "Checkout closed. No payment confirmed.";
                    button.disabled = false;
                }
            },
            handler: async payment => {
                checkoutStatus.textContent = "Verifying payment with Razorpay…";
                try {
                    const result = await apiRequest(
                        `/api/orders/${encodeURIComponent(order.id)}/verify`,
                        {
                            method: "POST",
                            body: JSON.stringify(payment)
                        }
                    );
                    checkoutStatus.textContent = result.status === "completed"
                        ? `Test payment verified. Order ${result.id} is complete. No product will be shipped.`
                        : "Payment is awaiting confirmation. Check the order before trying again.";
                } catch (error) {
                    checkoutStatus.textContent = `Payment was not confirmed: ${error.message} Do not retry until you check the order status.`;
                } finally {
                    button.disabled = false;
                }
            }
        });
        checkout.open();
    } catch (error) {
        checkoutStatus.textContent = error.message || "Unable to start test checkout.";
        button.disabled = false;
    }
}

function createProductCard(product) {
    const card = createElement("article", "product-card");
    card.dataset.productId = product.product_id;

    const imageContainer = createElement(
        "div",
        "product-image"
    );

    if (
        typeof product.image_url === "string" &&
        /^https:\/\//i.test(product.image_url)
    ) {
        const image = document.createElement("img");
        image.src = product.image_url;
        image.alt = product.name;
        image.loading = "lazy";

        image.onerror = () => {
            image.remove();
            imageContainer.textContent = "No image available";
        };

        imageContainer.appendChild(image);
    } else {
        imageContainer.textContent = "No image available";
    }

    card.appendChild(imageContainer);

    const content = createElement(
        "div",
        "product-content"
    );

    content.appendChild(
        createElement(
            "span",
            "product-merchant",
            product.merchant
        )
    );

    content.appendChild(
        createElement(
            "h3",
            "product-title",
            product.name
        )
    );

    if (product.description) {
        const details = createElement("details", "product-details");
        details.appendChild(createElement("summary", "", "Product details"));
        details.appendChild(
            createElement(
                "p",
                "product-description",
                product.description
            )
        );
        content.appendChild(details);
    }

    content.appendChild(
        createElement(
            "div",
            "product-price",
            formatPrice(product.price, product.currency)
        )
    );

    const score = Number(product.score);

    if (Number.isFinite(score)) {
        content.appendChild(
            createElement(
                "span",
                "product-score",
                `Ranking score: ${(score * 100).toFixed(1)}%`
            )
        );
    }

    if (product.reasoning) {
        content.appendChild(
            createElement(
                "p",
                "product-reasoning",
                product.reasoning
            )
        );
    }

    const isExternal =
        product.link_type === "shopping_discovery";

    const notice = isExternal
        ? "External listing. Price and stock are not verified; buy only on the merchant’s website."
        : product.checkout_eligible
            ? "Demo item · Razorpay test checkout only. No real order or delivery."
            : "Demo product. Checkout is currently unavailable.";

    content.appendChild(
        createElement("p", "product-notice", notice)
    );

    const productUrl = product.product_url;

    if (
        isExternal &&
        typeof productUrl === "string" &&
        /^https:\/\//i.test(productUrl)
    ) {
        const link = createElement(
            "a",
            "product-action",
            "View Shopping Listing"
        );

        link.href = productUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";

        content.appendChild(link);
    } else if (product.checkout_eligible) {
        const button = createElement("button", "product-action checkout-button", "Test checkout");
        button.type = "button";
        button.addEventListener("click", () => void startCheckout(product, button));
        content.appendChild(button);
    } else {
        const label = createElement(
            "span",
            "product-action",
            "Checkout unavailable"
        );

        content.appendChild(label);
    }

    card.appendChild(content);

    return card;
}

function renderProducts(products, currency) {
    productGrid.replaceChildren();

    resultsSection.hidden = false;

    if (!Array.isArray(products) || products.length === 0) {
        resultsSummary.textContent =
            "No recommended products found.";

        setStatus(
            "No products matched your budget and search.",
            "error"
        );

        return;
    }

    resultsSummary.textContent =
        `${products.length} recommended product(s) · ${currency}`;

    const fragment = document.createDocumentFragment();

    for (const product of products) {
        fragment.appendChild(createProductCard(product));
    }

    productGrid.appendChild(fragment);

    setStatus(
        `Found ${products.length} recommended product(s).`,
        "success"
    );
}

function renderIntent(result) {
    intentSection.hidden = false;
    document.getElementById("intent-query").textContent =
        `Search: ${result.intent.search_query}`;
    const details = [];
    if (result.intent.use_case) {
        details.push(`Use case: ${result.intent.use_case}`);
    }
    if (result.intent.preferences.length > 0) {
        details.push(`Preferences: ${result.intent.preferences.join(" · ")}`);
    }
    document.getElementById("intent-details").textContent = details.join(" — ");
    document.getElementById("intent-status").textContent =
        result.provider === "gemini"
            ? "Interpreted by Gemini. Your entered budget and currency are preserved."
            : result.message;
}

function renderAIComparison(report) {
    aiComparisonSection.hidden = false;
    const isGemini = report.provider === "gemini" && report.status === "ready";
    document.getElementById("ai-comparison-heading").textContent = isGemini
        ? `Gemini comparison · top ${report.products.length} options`
        : "Rule-based comparison";
    document.getElementById("ai-comparison-summary").textContent = report.summary;
    document.getElementById("ai-comparison-status").textContent = report.message ||
        "Explanations cite the supplied listing text. Prices, stock status, and checkout eligibility remain catalog-controlled.";

    if (!isGemini) {
        return;
    }

    const cards = new Map(
        Array.from(productGrid.querySelectorAll(".product-card"))
            .map(card => [card.dataset.productId, card])
    );
    for (const product of report.products) {
        const card = cards.get(product.product_id);
        if (!card) {
            continue;
        }
        const content = card.querySelector(".product-content");
        if (product.product_id === report.recommended_product_id) {
            card.classList.add("ai-recommended");
            content.prepend(createElement("span", "ai-pick", "Gemini's suggested pick"));
        }

        const explanation = createElement("details", "ai-explanation product-details");
        explanation.appendChild(createElement("summary", "", "Why it fits · listing evidence"));
        explanation.appendChild(createElement("p", "", product.explanation));
        const evidenceList = createElement("ul", "ai-evidence");
        for (const evidence of product.evidence) {
            evidenceList.appendChild(createElement(
                "li", "", `Listing ${evidence.field}: “${evidence.quote}”`
            ));
        }
        explanation.appendChild(evidenceList);
        content.insertBefore(explanation, content.querySelector(".product-notice"));
    }
}

async function handleShoppingSearch(event) {
    event.preventDefault();
    if (activeController) return;
    if (!navigator.onLine) {
        setStatus("You are offline. Reconnect to search; your saved results are still available.", "error");
        return;
    }

    const query = document.getElementById("query")
        .value.trim();

    const budget = Number(
        document.getElementById("budget").value
    );

    const currency = document.getElementById("currency")
        .value;

    const source = document.getElementById("source")
        .value;

    if (!query) {
        setStatus("Enter a product to search for.", "error");
        return;
    }

    if (
        !Number.isSafeInteger(budget) ||
        budget <= 0 ||
        budget > 2147483647
    ) {
        setStatus(
            "Enter a whole-number budget between 1 and 2,147,483,647.",
            "error"
        );
        return;
    }

    savedSearch = {
        version: 1, apiOrigin: API_BASE_URL || window.location.origin,
        query, budget, currency, source, sessionId: null,
        stage: "create", products: null, report: null, updatedAt: null
    };
    persistSearch();
    resultsSection.hidden = true;
    checkoutSection.hidden = true;
    intentSection.hidden = true;
    aiComparisonSection.hidden = true;
    productGrid.replaceChildren();
    await runSearch();
}

function persistSearch() {
    let stored = true;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(savedSearch));
    } catch {
        // Private browsing or storage limits must not prevent shopping.
        stored = false;
    }
    savedSearchNote.hidden = false;
    savedSearchNote.textContent = (stored
        ? "Your last search is saved on this browser. Resume uses the saved inputs. "
        : "Browser storage is unavailable. Keep this page open to resume. ") +
        "Cancel stops waiting; a request already received by the server may still finish.";
}

function advanceSearch(stage) {
    savedSearch.stage = stage;
    persistSearch();
}

function renderSavedProducts() {
    if (Array.isArray(savedSearch.products)) {
        aiComparisonSection.hidden = true;
        renderProducts(savedSearch.products, savedSearch.currency);
        if (savedSearch.report) renderAIComparison(savedSearch.report);
    }
}

async function runSearch({ readOnly = false } = {}) {
    if (activeController || !savedSearch) return;
    if (!navigator.onLine) {
        setStatus("You are offline. Saved results are available; reconnect to resume or search.", "error");
        return;
    }
    activeController = new AbortController();
    setLoading(true);
    try {
        if (savedSearch.stage === "create") {
            if (readOnly) return;
            setStatus("Creating your shopping session...");
            const session = await apiRequest("/api/shopping-sessions", {
                method: "POST",
                body: JSON.stringify({
                    query: savedSearch.query,
                    budget_amount: savedSearch.budget,
                    currency: savedSearch.currency
                })
            });
            if (!session.id) throw new Error("Shopping session response is missing its ID.");
            savedSearch.sessionId = session.id;
            advanceSearch("intent");
        }
        const path = `/api/shopping-sessions/${encodeURIComponent(savedSearch.sessionId)}`;

        // Page-load recovery only reads: never replay POSTs automatically.
        if (readOnly || savedSearch.stage === "complete") {
            setStatus("Refreshing saved results...");
            const products = await apiRequest(`${path}/comparison`);
            if (JSON.stringify(products) !== JSON.stringify(savedSearch.products)) {
                savedSearch.report = null;
            }
            savedSearch.products = products;
            savedSearch.updatedAt = new Date().toISOString();
            persistSearch();
            renderSavedProducts();
            if (savedSearch.stage !== "complete") {
                setStatus("Saved search restored. Select Resume saved search to continue.");
            }
            return;
        }

        if (savedSearch.stage === "intent") {
            setStatus("Understanding your shopping request...");
            try {
                const intent = await apiRequest(`${path}/intent`, { method: "POST" });
                renderIntent(intent);
            } catch (error) {
                if (error.name === "AbortError") throw error;
                renderIntent({
                    provider: "rule_based",
                    intent: { search_query: savedSearch.query, use_case: null, preferences: [] },
                    message: "Intent analysis is unavailable. Using your original search request."
                });
            }
            advanceSearch("discover");
        }
        if (savedSearch.stage === "discover") {
            setStatus("Discovering products...");
            // An explicit resume can recover a discovery whose response was lost.
            const existing = await apiRequest(`${path}/products`);
            if (!existing.length) {
                await apiRequest(`${path}/discover?source=${encodeURIComponent(savedSearch.source)}`, { method: "POST" });
            }
            advanceSearch("recommendations");
        }
        if (savedSearch.stage === "recommendations") {
            setStatus("Generating recommendations...");
            await apiRequest(`${path}/recommendations`, { method: "POST" });
            advanceSearch("comparison");
        }
        if (savedSearch.stage === "comparison") {
            setStatus("Preparing product comparison...");
            savedSearch.products = await apiRequest(`${path}/comparison`);
            savedSearch.updatedAt = new Date().toISOString();
            advanceSearch("ai");
            renderSavedProducts();
            const heading = document.getElementById("results-heading");
            heading.focus({ preventScroll: true });
            heading.scrollIntoView({ block: "start" });
        }
        if (savedSearch.stage === "ai" && savedSearch.products?.length) {
            setStatus("Products found. Preparing your AI comparison...");
            try {
                savedSearch.report = await apiRequest(`${path}/ai-comparison`, { method: "POST" });
            } catch (error) {
                if (error.name === "AbortError") throw error;
                savedSearch.report = {
                    provider: "rule_based", status: "unavailable", products: [],
                    summary: "Products are ordered by relevance and budget efficiency.",
                    message: "AI comparison is unavailable. Your product results are still available."
                };
            }
        }
        advanceSearch("complete");
        // Preserve expanded details and focus while the optional AI call finishes.
        if (savedSearch.report) renderAIComparison(savedSearch.report);
        if (savedSearch.products?.length) {
            setStatus(`Found ${savedSearch.products.length} recommended product(s).`, "success");
        }
    } catch (error) {
        if (error.status === 404) {
            savedSearch = null;
            try { localStorage.removeItem(STORAGE_KEY); } catch { /* Storage unavailable. */ }
            savedSearchNote.hidden = true;
            setStatus("This saved session is no longer available. Start a new search.", "error");
        } else {
            setStatus(error.name === "AbortError"
                ? "Search cancelled. You can resume the saved search."
                : error.message || "An unexpected error occurred.", "error");
        }
    } finally {
        activeController = null;
        setLoading(false);
    }
}

function restoreSearch() {
    try {
        const value = JSON.parse(localStorage.getItem(STORAGE_KEY));
        const stages = ["create", "intent", "discover", "recommendations", "comparison", "ai", "complete"];
        if (!value || value.version !== 1 ||
            value.apiOrigin !== (API_BASE_URL || window.location.origin) ||
            typeof value.query !== "string" || !value.query.trim() || value.query.length > 2000 ||
            !Number.isSafeInteger(value.budget) || value.budget <= 0 || value.budget > 2147483647 ||
            !["USD", "INR"].includes(value.currency) || !["demo", "serpapi"].includes(value.source) ||
            !stages.includes(value.stage) ||
            (value.stage !== "create" && typeof value.sessionId !== "string") ||
            (value.products !== null && !Array.isArray(value.products))) return;
        savedSearch = value;
        document.getElementById("query").value = value.query;
        document.getElementById("budget").value = value.budget;
        document.getElementById("currency").value = value.currency;
        document.getElementById("source").value = value.source;
        persistSearch();
        renderSavedProducts();
        setStatus(value.updatedAt
            ? `Saved results from ${new Date(value.updatedAt).toLocaleString()}. Prices may have changed.`
            : "Your last search is saved. Select Resume saved search to continue.");
        setLoading(false);
        if (navigator.onLine && value.sessionId) void runSearch({ readOnly: true });
    } catch {
        // Ignore incomplete or unavailable browser storage.
        savedSearch = null;
    }
}

form.addEventListener("submit", handleShoppingSearch);
cancelButton.addEventListener("click", () => activeController?.abort());
resumeButton.addEventListener("click", () => void runSearch());
restoreSearch();
