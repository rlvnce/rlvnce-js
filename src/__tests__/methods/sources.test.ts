import { describe, it, expect, vi } from "vitest";
import { RlvnceClient } from "../../index.js";

function mockFetchSequence(responses: Array<{ body: unknown; status?: number }>) {
  let callIndex = 0;
  return vi.fn().mockImplementation(() => {
    const resp = responses[callIndex++] ?? responses[responses.length - 1];
    return Promise.resolve({
      ok: (resp.status ?? 200) >= 200 && (resp.status ?? 200) < 300,
      status: resp.status ?? 200,
      headers: new Headers(),
      json: () => Promise.resolve(resp.body),
      text: () => Promise.resolve(JSON.stringify(resp.body)),
    });
  });
}

function createClient(fetchFn: ReturnType<typeof vi.fn>) {
  return new RlvnceClient({
    apiKey: "rlv_test",
    baseUrl: "https://api.test.com",
    fetch: fetchFn as unknown as typeof globalThis.fetch,
    maxRetries: 0,
  });
}

const source = {
  id: "s1",
  corpus_id: "c1",
  url: "https://example.com",
  source_config: { url: "https://example.com", allowed_domains: ["example.com"] },
  config_override_enabled: false,
  created_at: "2026-01-01T00:00:00Z",
  doc_count: 10,
  error_count: 0,
  consecutive_failures: 0,
  auto_configure: false,
};

function body(fetch: ReturnType<typeof vi.fn>, call: number) {
  return JSON.parse(fetch.mock.calls[call][1].body);
}

describe("listSources", () => {
  it("returns the plain array the API sends", async () => {
    const fetch = mockFetchSequence([{ body: [source] }]);
    const sources = await createClient(fetch).listSources("c1");
    expect(sources).toHaveLength(1);
    expect(sources[0].doc_count).toBe(10);
  });
});

describe("addSources", () => {
  it("always sends source_config with the url (the API requires it)", async () => {
    const fetch = mockFetchSequence([{ body: source, status: 201 }]);
    await createClient(fetch).addSources("c1", [{ url: "https://example.com" }]);
    expect(body(fetch, 0)).toEqual({
      url: "https://example.com",
      source_config: { url: "https://example.com" },
    });
  });

  it("keeps the caller's source_config fields", async () => {
    const fetch = mockFetchSequence([{ body: source, status: 201 }]);
    await createClient(fetch).addSources("c1", [
      { url: "https://example.com", source_config: { allowed_domains: ["example.com"] } },
    ]);
    expect(body(fetch, 0).source_config).toEqual({
      url: "https://example.com",
      allowed_domains: ["example.com"],
    });
  });
});

describe("updateSource", () => {
  it("sends overrides and flags without touching source_config", async () => {
    const fetch = mockFetchSequence([{ body: source }]);
    await createClient(fetch).updateSource("c1", "s1", {
      config_override_enabled: true,
      crawl_defense_override: { prefix_depth: 3, circuit_breaker_threshold: 20 },
      connector_config_override: { max_depth: 2 },
      auto_configure: false,
    });

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(init.method).toBe("PATCH");
    expect(new URL(url).pathname).toBe("/v1/corpora/c1/sources/s1");
    expect(JSON.parse(init.body)).toEqual({
      config_override_enabled: true,
      crawl_defense_override: { prefix_depth: 3, circuit_breaker_threshold: 20 },
      connector_config_override: { max_depth: 2 },
      auto_configure: false,
    });
  });

  it("merges source_config into the current one", async () => {
    const fetch = mockFetchSequence([{ body: source }, { body: source }]);
    await createClient(fetch).updateSource("c1", "s1", {
      source_config: { exclude_patterns: ["/private/"] },
      auto_configure: true,
    });

    expect(fetch.mock.calls[0][1].method).toBe("GET");
    expect(body(fetch, 1)).toEqual({
      source_config: {
        url: "https://example.com",
        allowed_domains: ["example.com"],
        exclude_patterns: ["/private/"],
      },
      auto_configure: true,
    });
  });

  it("still accepts a bare source_config (1.1 call form)", async () => {
    const fetch = mockFetchSequence([{ body: source }, { body: source }]);
    await createClient(fetch).updateSource("c1", "s1", { allowed_domains: ["example.org"] });
    expect(body(fetch, 1)).toEqual({
      source_config: { url: "https://example.com", allowed_domains: ["example.org"] },
    });
  });
});
