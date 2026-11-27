import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));

export function mobileAPIOrigin(value) {
    let url;
    try {
        url = new URL(value);
    } catch {
        throw new Error("Set MOBILE_API_URL to your hosted HTTPS backend origin, e.g. https://shop.your-domain.com.");
    }
    if (url.protocol !== "https:" || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash ||
        url.hostname === "localhost" || url.hostname.endsWith(".localhost") ||
        url.hostname === "[::1]" || url.hostname === "0.0.0.0" || url.hostname.startsWith("127.")) {
        throw new Error("MOBILE_API_URL must be an HTTPS origin without credentials, path, query or fragment. Use a host reachable from the phone, not laptop loopback.");
    }
    return url.origin;
}

export async function buildMobile(value, destination = path.join(root, "dist", "mobile")) {
    // Validate before touching any existing build. Never silently ship a laptop URL.
    const apiBaseUrl = mobileAPIOrigin(value);
    await rm(destination, { recursive: true, force: true });
    await mkdir(destination, { recursive: true });
    await cp(path.join(root, "frontend"), destination, { recursive: true });
    await writeFile(path.join(destination, "js", "config.js"),
        `"use strict";\nwindow.SPENDPILOT_CONFIG = ${JSON.stringify({ apiBaseUrl, nativeApp: true })};\n`);

    let html = await readFile(path.join(destination, "index.html"), "utf8");
    html = html.replace("SpendPilot AI | Smart Shopping Assistant", "Shop'n'Pay | Smart Shopping Assistant")
        .replace('SpendPilot <span class="brand-ai">AI</span>', "Shop'n'Pay")
        .replace("SpendPilot AI — Intelligent shopping,", "Shop'n'Pay — Intelligent shopping,")
        .replace('<script src="./js/config.js" defer></script>',
            '<script src="./js/config.js" defer></script>\n    <script src="./js/native.js" defer></script>');
    await writeFile(path.join(destination, "index.html"), html);
    await build({
        entryPoints: [path.join(root, "mobile", "native.js")],
        outfile: path.join(destination, "js", "native.js"),
        bundle: true, minify: true, format: "iife", target: ["es2020"]
    });
    // The native app ships its shell in the binary; service workers are web-only.
    await rm(path.join(destination, "sw.js"));
    return destination;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    try {
        const destination = await buildMobile(process.env.MOBILE_API_URL);
        console.log(`Mobile assets built in ${path.relative(root, destination)}.`);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
