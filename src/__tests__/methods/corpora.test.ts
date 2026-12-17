import { describe, it, expect, vi } from "vitest";
import { RlvnceClient, RlvnceCompositeError } from "../../index.js";

function mockFetchSequence(responses: Array<{ body: unknown; status?: number }>) {
  let callIndex = 0;
  return vi.fn().mockImplementation(() => {
    const resp = responses[callIndex++] ?? responses[responses.length - 1];
    return Promise.resolve({
      ok: (resp.status ?? 200) >= 200 && (resp.status ?? 200) < 300,
      status: resp.status ?? 200,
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
  });
}

describe("createCorpus", () => {
  it("orchestrates corpus + sources + policy", async () => {
    const fetch = mockFetchSequence([
      { body: { id: "c1", name: "Test" } },                     // POST /v1/corpora
      { body: { id: "s1", url: "https://example.com" } },       // POST sources
      { body: { crawl: { schedule: "daily" } } },               // PATCH policy
    ]);
    const client = createClient(fetch);

    const result = await client.createCorpus({
      name: "Test",
      sources: [{ url: "https://example.com" }],
      crawl_policy: { schedule: "daily" },
    });

    expect(result.corpus.id).toBe("c1");
    expect(result.sources).toHaveLength(1);
    expect(result.sources![0].url).toBe("https://example.com");
    expect(result.policy).toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("throws RlvnceCompositeError on partial failure", async () => {
    const fetch = mockFetchSequence([
      { body: { id: "c1", name: "Test" } },                     // POST /v1/corpora
      { body: { code: "INVALID", message: "bad url" }, status: 400 }, // POST sources fails
    ]);
    const client = createClient(fetch);

    try {
      await client.createCorpus({
        name: "Test",
        sources: [{ url: "bad-url" }],
      });
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(RlvnceCompositeError);
      const err = e as RlvnceCompositeError;
      expect(err.partialResult).toHaveProperty("corpus");
      expect(err.errors).toHaveLength(1);
      expect(err.errors[0].step).toContain("add source");
    }
  });
});

describe("getCorpus", () => {
  it("fetches corpus, policy, and sources in parallel", async () => {
    const fetch = mockFetchSequence([
      { body: { id: "c1", name: "Test" } },
      { body: { crawl: {}, search: {} } },
      { body: { sources: [{ id: "s1", url: "https://example.com" }] } },
    ]);
    const client = createClient(fetch);
    const result = await client.getCorpus("c1");

    expect(result.id).toBe("c1");
    expect(result.policy).toBeDefined();
    expect(result.sources).toBeDefined();
  });
});

describe("deleteCorpus", () => {
  it("verifies name before deleting", async () => {
    const fetch = mockFetchSequence([
      { body: { id: "c1", name: "My Corpus" } },   // GET verify
      { body: undefined, status: 204 },              // DELETE
    ]);
    const client = createClient(fetch);
    const result = await client.deleteCorpus("c1", "My Corpus");

    expect(result.deleted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("throws on name mismatch", async () => {
    const fetch = mockFetchSequence([
      { body: { id: "c1", name: "Actual Name" } },
    ]);
    const client = createClient(fetch);

    await expect(
      client.deleteCorpus("c1", "Wrong Name"),
    ).rejects.toThrow("Corpus name mismatch");
  });
});

describe("updateCorpus", () => {
  it("updates metadata and policy", async () => {
    const fetch = mockFetchSequence([
      { body: { id: "c1", name: "New Name" } },               // PATCH metadata
      { body: { crawl: { schedule: "manual" }, search: {} } }, // GET policy
      { body: { crawl: { schedule: "daily" }, search: {} } },  // PATCH policy
    ]);
    const client = createClient(fetch);
    const result = await client.updateCorpus("c1", {
      name: "New Name",
      crawl_policy: { schedule: "daily" },
    });

    expect(result.corpus?.name).toBe("New Name");
    expect(result.policy).toBeDefined();
  });

  it("throws if no fields provided", async () => {
    const fetch = mockFetchSequence([]);
    const client = createClient(fetch);
    await expect(client.updateCorpus("c1", {})).rejects.toThrow("No fields provided");
  });
});

describe("listCorpora", () => {
  it("sends limit, offset and status and returns the plain array", async () => {
    const fetch = mockFetchSequence([
      { body: [{ id: "c1", name: "One", status: "active", ownership: "owned" }] },
    ]);
    const client = createClient(fetch);
    const corpora = await client.listCorpora({ limit: 10, offset: 20, status: "active" });

    expect(Array.isArray(corpora)).toBe(true);
    expect(corpora[0].id).toBe("c1");
    const parsed = new URL(fetch.mock.calls[0][0]);
    expect(parsed.pathname).toBe("/v1/corpora");
    expect(parsed.searchParams.get("limit")).toBe("10");
    expect(parsed.searchParams.get("offset")).toBe("20");
    expect(parsed.searchParams.get("status")).toBe("active");
  });

  it("sends no paging params when none are given", async () => {
    const fetch = mockFetchSequence([{ body: [] }]);
    const client = createClient(fetch);
    await client.listCorpora();
    expect(new URL(fetch.mock.calls[0][0]).search).toBe("");
  });

  it("passes the abort signal through", async () => {
    const fetch = vi.fn().mockImplementation((_url: string, init: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
    );
    const client = createClient(fetch);
    const controller = new AbortController();
    const promise = client.listCorpora({ signal: controller.signal });
    setTimeout(() => controller.abort(), 5);
    await expect(promise).rejects.toThrow("Aborted");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("sources as a plain array", () => {
  const src = {
    id: "s1",
    url: "https://example.com",
    source_config: { url: "https://example.com" },
    config_override_enabled: true,
    crawl_defense_override: { prefix_depth: 2 },
    doc_count: 3,
  };

  it("getCorpus returns the sources array", async () => {
    const fetch = mockFetchSequence([
      { body: { id: "c1", name: "Test" } },
      { body: { crawl: {}, search: {} } },
      { body: [src] },
    ]);
    const result = await createClient(fetch).getCorpus("c1");
    expect(result.sources).toHaveLength(1);
    expect(result.sources![0].id).toBe("s1");
  });

  it("cloneCorpus copies sources, overrides and the ranker app", async () => {
    const fetch = mockFetchSequence([
      { body: { id: "c1", name: "Orig", connector_app_id: "conn-1" } }, // GET corpus
      { body: [src] },                                                   // GET sources
      { body: { crawl: { schedule: "daily" }, search: { ranker_app_id: "rank-1" } } }, // GET policy
      { body: { id: "c2", name: "Copy" }, status: 201 },                 // POST corpus
      { body: { id: "s2" }, status: 201 },                               // POST source
      { body: { crawl: {}, search: {} } },                               // PATCH policy
    ]);
    const result = await createClient(fetch).cloneCorpus("c1", { name: "Copy" });

    expect(result.corpus.id).toBe("c2");
    expect(result.sources).toEqual([{ url: "https://example.com", source: { id: "s2" } }]);
    const create = JSON.parse(fetch.mock.calls[3][1].body);
    expect(create.connector_app_id).toBe("conn-1");
    expect(create.ranker_app_id).toBe("rank-1");
    const addSource = JSON.parse(fetch.mock.calls[4][1].body);
    expect(addSource).toEqual({
      url: "https://example.com",
      source_config: { url: "https://example.com" },
      config_override_enabled: true,
      crawl_defense_override: { prefix_depth: 2 },
    });
  });

  it("cloneCorpus with copy_policy false still sends the ranker app", async () => {
    const fetch = mockFetchSequence([
      { body: { id: "c1", name: "Orig", connector_app_id: "conn-1" } },
      { body: [src] },
      { body: { crawl: {}, search: { ranker_app_id: "rank-1" } } },
      { body: { id: "c2", name: "Copy" }, status: 201 },
      { body: { id: "s2" }, status: 201 },
    ]);
    const result = await createClient(fetch).cloneCorpus("c1", { name: "Copy", copy_policy: false });
    expect(JSON.parse(fetch.mock.calls[3][1].body).ranker_app_id).toBe("rank-1");
    expect(result.policy).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(5);
  });
});
