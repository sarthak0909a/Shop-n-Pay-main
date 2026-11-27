import assert from "node:assert/strict";
import { test } from "node:test";
import { access, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildMobile, mobileAPIOrigin } from "../../scripts/build-mobile.mjs";

test("mobile builds require an HTTPS backend reachable beyond laptop loopback", () => {
    for (const value of [undefined, "", "http://shop.example", "https://localhost", "https://127.0.0.1:8000",
        "https://user:password@shop.example", "https://shop.example/api", "https://shop.example/?key=secret",
        "https://shop.example/#fragment", "javascript:alert(1)"]) {
        assert.throws(() => mobileAPIOrigin(value));
    }
    assert.equal(mobileAPIOrigin("https://shop.example:8443/"), "https://shop.example:8443");
});

test("native shell embeds public API configuration and packaged bridge, without a service worker", async () => {
    const builds = fileURLToPath(new URL("../../dist/", import.meta.url));
    await mkdir(builds, { recursive: true });
    const destination = await mkdtemp(path.join(builds, "mobile-test-"));
    try {
        await buildMobile("https://api.example.invalid", destination);
        const config = await readFile(path.join(destination, "js", "config.js"), "utf8");
        assert.match(config, /"apiBaseUrl":"https:\/\/api.example.invalid"/);
        assert.match(config, /"nativeApp":true/);
        const html = await readFile(path.join(destination, "index.html"), "utf8");
        assert.match(html, /Shop'n'Pay/);
        assert.match(html, /js\/native.js/);
        assert.doesNotMatch(html, /SpendPilot/);
        await access(path.join(destination, "js", "native.js"));
        await assert.rejects(access(path.join(destination, "sw.js")));
    } finally {
        await rm(destination, { recursive: true, force: true });
    }
});
