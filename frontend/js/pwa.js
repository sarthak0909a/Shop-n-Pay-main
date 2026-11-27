"use strict";

const connectionStatus = document.getElementById("connection-status");
const installButton = document.getElementById("install-button");
let installPrompt = null;

function updateConnectionStatus() {
    connectionStatus.hidden = navigator.onLine;
    connectionStatus.textContent = "You are offline. Your last saved results can still be viewed. " +
        "Fresh prices, product discovery and AI analysis need an internet connection.";
}

window.addEventListener("online", updateConnectionStatus);
window.addEventListener("offline", updateConnectionStatus);
updateConnectionStatus();

window.addEventListener("beforeinstallprompt", event => {
    if (window.SPENDPILOT_CONFIG?.nativeApp) return;
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = false;
});

installButton.addEventListener("click", async () => {
    if (!installPrompt) return;
    try {
        await installPrompt.prompt();
        await installPrompt.userChoice;
    } finally {
        installPrompt = null;
        installButton.hidden = true;
    }
});

window.addEventListener("appinstalled", () => {
    installPrompt = null;
    installButton.hidden = true;
});

if (!window.SPENDPILOT_CONFIG?.nativeApp && "serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {
            // Installation is optional; the online shopping interface still works.
        });
    });
}
