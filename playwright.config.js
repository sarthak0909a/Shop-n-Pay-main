const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
    testDir: "./tests/browser",
    fullyParallel: true,
    use: {
        baseURL: "http://127.0.0.1:5500",
        trace: "retain-on-failure"
    },
    webServer: {
        command: `${process.platform === "win32" ? "python" : "python3"} -m http.server 5500 --bind 127.0.0.1 --directory frontend`,
        url: "http://127.0.0.1:5500",
        reuseExistingServer: !process.env.CI
    },
    projects: [
        { name: "laptop-chromium", use: { ...devices["Desktop Chrome"] } },
        { name: "android-chromium", use: { ...devices["Pixel 7"] } },
        { name: "iphone-webkit", use: { ...devices["iPhone 13"] } }
    ]
});
