(() => {
    if (location.protocol === "chrome-error:") return "unavailable";
    if (!["https://rutracker.net", "https://rutracker.org"].includes(location.origin)) return "loading";
    if (window.__blacktapeNavigating || document.readyState === "loading") return "loading";
    const status = performance.getEntriesByType("navigation")[0]?.responseStatus;
    const errorCode = document.querySelector(".error-code, .cf-error-code, .code-label")?.textContent || "";
    if (status >= 500 || /\b5\d\d\b/.test(errorCode)) return "server_unavailable";
    if (status === 429) return "rate_limited";
    if (document.querySelector('#challenge-running, #challenge-form, .cf-browser-verification, [name="cf-turnstile-response"]') || /just a moment/i.test(document.title || "")) return "challenge";
    if (status === 403) return "blocked";
    if (document.querySelector('#page_container, #main_content, #logged-in-username, form[action*="login.php"]')) return "ready";
    return "ready";
})()
