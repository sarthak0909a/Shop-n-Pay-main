"use strict";

// Bump this version when changing the offline shell in a release.
const CACHE_NAME = "spendpilot-shell-v3";
const SHELL_PATHS = [
    "./", "./index.html", "./css/style.css", "./js/config.js", "./js/app.js",
    "./js/pwa.js", "./manifest.webmanifest", "./icons/icon.svg",
    "./icons/icon-192.png", "./icons/icon-512.png"
];
const SHELL_URLS = new Set(SHELL_PATHS.map(path => new URL(path, self.registration.scope).href));

self.addEventListener("install", event => {
    event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll([...SHELL_URLS])));
});

self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter(name => name.startsWith("spendpilot-shell-") && name !== CACHE_NAME)
            .map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener("fetch", event => {
    // Only cache our known shell assets. API responses, POSTs and external
    // listing images always go directly to the network.
    const url = new URL(event.request.url);
    url.search = "";
    if (event.request.method !== "GET" || !SHELL_URLS.has(url.href)) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
            const response = await fetch(event.request);
            if (response.ok) await cache.put(url.href, response.clone());
            return response;
        } catch {
            const cached = await cache.match(url.href);
            return cached || Response.error();
        }
    })());
});
