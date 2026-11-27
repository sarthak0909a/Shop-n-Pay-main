import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";

if (Capacitor.isNativePlatform()) {
    // Keep merchant pages outside our trusted app WebView, preserving results
    // when the user closes the platform's browser sheet.
    document.addEventListener("click", async event => {
        const link = event.target.closest("a.product-action");
        if (!link || !link.href.startsWith("https://")) return;
        event.preventDefault();
        try {
            await Browser.open({ url: link.href, toolbarColor: "#0b1020" });
        } catch {
            const status = document.getElementById("status-section");
            status.textContent = "The shopping listing could not be opened. Please try again.";
            status.className = "status-section error";
        }
    });

    // Android back first closes expanded details. Otherwise background the app
    // instead of navigating away from the embedded shell or discarding results.
    if (Capacitor.getPlatform() === "android") {
        App.addListener("backButton", async () => {
            const expanded = [...document.querySelectorAll("details[open]")].pop();
            if (expanded) expanded.open = false;
            else await App.minimizeApp();
        });
    }
}
