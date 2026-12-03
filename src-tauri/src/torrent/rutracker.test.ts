import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const script = readFileSync(new URL("./rutracker.js", import.meta.url), "utf8");

function searchWithResponse(
  response: Response,
  origin = "https://rutracker.org/forum/index.php",
) {
  const lookup = runInNewContext(`(${script})`, {
    location: new URL(origin),
    fetch: vi.fn().mockResolvedValue(response),
  });
  return lookup(
    "/forum/tracker.php?nm=test",
    "search",
    new AbortController().signal,
  );
}

describe("RuTracker access errors", () => {
  it("accepts rutracker.net as an official mirror", async () => {
    const response = new Response(null, { status: 401 });
    await expect(
      searchWithResponse(response, "https://rutracker.net/forum/index.php"),
    ).resolves.toEqual({
      error: "sign_in",
    });
  });
  it("reports the Cloudflare challenge that blocks authentication", async () => {
    const response = new Response(null, {
      status: 403,
      headers: { "Cf-Mitigated": "challenge" },
    });
    await expect(searchWithResponse(response)).resolves.toEqual({
      error: "cloudflare_challenge",
    });
  });

  it("reports a 403 Cloudflare interstitial body as cloudflare_challenge", async () => {
    const response = new Response(
      "<html><title>Just a moment...</title></html>",
      { status: 403 },
    );
    await expect(searchWithResponse(response)).resolves.toEqual({
      error: "cloudflare_challenge",
    });
  });

  it.each([
    [401, "sign_in"],
    [403, "blocked"],
    [429, "rate_limited"],
    [500, "server_unavailable"],
    [503, "server_unavailable"],
    [521, "server_unavailable"],
    [522, "server_unavailable"],
    [524, "server_unavailable"],
  ])("reports a plain HTTP %s as %s", async (status, error) => {
    await expect(
      searchWithResponse(new Response(null, { status })),
    ).resolves.toEqual({ error });
  });
});

const pageScript = readFileSync(
  new URL("./rutracker-page.js", import.meta.url),
  "utf8",
);

function pageState({
  status = 200,
  code = "",
  title = "RuTracker",
  loading = false,
  navigating = false,
  protocol = "https:",
  challenge = false,
} = {}) {
  return runInNewContext(pageScript, {
    location: { protocol, origin: "https://rutracker.net" },
    window: { __blacktapeNavigating: navigating },
    performance: { getEntriesByType: () => [{ responseStatus: status }] },
    document: {
      readyState: loading ? "loading" : "complete",
      title,
      querySelector: (selector: string) =>
        selector.includes("error-code")
          ? { textContent: code }
          : selector.includes("challenge-running") && challenge
            ? {}
            : null,
    },
  });
}

describe("RuTracker navigation health", () => {
  it("reports actual Cloudflare outage pages without calling them login form changes", () => {
    expect(pageState({ status: 521 })).toBe("server_unavailable");
    expect(pageState({ status: 0, code: "Error code 521" })).toBe(
      "server_unavailable",
    );
  });

  it("does not infer an outage from loading, absent HTTP status or slow navigation", () => {
    expect(pageState({ loading: true })).toBe("loading");
    expect(pageState({ status: 0 })).toBe("ready");
    expect(pageState({ navigating: true, status: 521 })).toBe("loading");
  });

  it("distinguishes a browser challenge from an access denial or rate limit", () => {
    expect(pageState({ status: 403, challenge: true })).toBe("challenge");
    expect(pageState({ status: 403, title: "Just a moment…" })).toBe(
      "challenge",
    );
    expect(pageState({ status: 403 })).toBe("blocked");
    expect(pageState({ status: 429 })).toBe("rate_limited");
    expect(pageState({ protocol: "chrome-error:" })).toBe("unavailable");
  });
});
