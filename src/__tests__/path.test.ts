import { describe, it, expect, vi } from "vitest";
import { RlvnceClient } from "../index.js";
import { apiPath } from "../path.js";

describe("apiPath", () => {
  it("encodes each value as one segment", () => {
    expect(apiPath`/v1/corpora/${"a/b?c#d%"}/sources/${"x y"}`).toBe("/v1/corpora/a%2Fb%3Fc%23d%25/sources/x%20y");
  });

  it("keeps a plain UUID unchanged", () => {
    const id = "550e8400-e29b-41d4-a716-446655440000";
    expect(apiPath`/v1/corpora/${id}`).toBe(`/v1/corpora/${id}`);
  });

  it.each(["", ".", ".."])("refuses %j, which a URL parser would resolve", (v) => {
    expect(() => apiPath`/v1/corpora/${v}/sources`).toThrow(RangeError);
  });
});

// Ids that would change the request path if not encoded.
const C = "c/1";
const D = "d?2";
const V = "v#3";
const S = "s%4";
const J = "j/../5";
const A = "a/6";
const e = encodeURIComponent;

function mockFetch() {
  return vi.fn().mockImplementation(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve({}),
      text: () => Promise.resolve("{}"),
    }),
  );
}

function client(fetchFn: ReturnType<typeof vi.fn>) {
  return new RlvnceClient({
    apiKey: "rlv_test",
    baseUrl: "https://api.test.com",
    fetch: fetchFn as unknown as typeof globalThis.fetch,
    maxRetries: 0,
  });
}

type Call = (c: RlvnceClient, ids: { c: string; d: string; v: string; s: string; j: string; a: string }) => Promise<unknown>;

// [method, call, path of the first request with the ids above]
const CASES: Array<[string, Call, string]> = [
  ["search", (cl, i) => cl.search(i.c, "q"), `/v1/corpora/${e(C)}/search`],
  ["viewCache", (cl, i) => cl.viewCache(i.c, i.d), `/v1/corpora/${e(C)}/cache/${e(D)}`],
  ["listDocuments", (cl, i) => cl.listDocuments(i.c), `/v1/corpora/${e(C)}/documents`],
  ["sampleDocuments", (cl, i) => cl.sampleDocuments(i.c), `/v1/corpora/${e(C)}/documents/sample`],
  ["getDocumentProvenance", (cl, i) => cl.getDocumentProvenance(i.c, i.d), `/v1/corpora/${e(C)}/documents/${e(D)}/provenance`],
  ["listDocumentVersions", (cl, i) => cl.listDocumentVersions(i.c, i.d), `/v1/corpora/${e(C)}/documents/${e(D)}/versions`],
  ["getDocumentVersion", (cl, i) => cl.getDocumentVersion(i.c, i.d, i.v), `/v1/corpora/${e(C)}/documents/${e(D)}/versions/${e(V)}`],
  ["listChanges", (cl, i) => cl.listChanges(i.c), `/v1/corpora/${e(C)}/changes`],
  ["getCorpus", (cl, i) => cl.getCorpus(i.c), `/v1/corpora/${e(C)}`],
  ["updateCorpus", (cl, i) => cl.updateCorpus(i.c, { name: "n" }), `/v1/corpora/${e(C)}`],
  ["deleteCorpus", (cl, i) => cl.deleteCorpus(i.c, "n").catch(() => undefined), `/v1/corpora/${e(C)}`],
  ["cloneCorpus", (cl, i) => cl.cloneCorpus(i.c, { name: "n" }).catch(() => undefined), `/v1/corpora/${e(C)}`],
  ["getCorpusMetrics", (cl, i) => cl.getCorpusMetrics(i.c), `/v1/corpora/${e(C)}/metrics`],
  ["addSources", (cl, i) => cl.addSources(i.c, [{ url: "https://example.com" }]), `/v1/corpora/${e(C)}/sources`],
  ["removeSource", (cl, i) => cl.removeSource(i.c, i.s), `/v1/corpora/${e(C)}/sources/${e(S)}`],
  ["listSources", (cl, i) => cl.listSources(i.c), `/v1/corpora/${e(C)}/sources`],
  ["getSourceStats", (cl, i) => cl.getSourceStats(i.c, i.s), `/v1/corpora/${e(C)}/sources/${e(S)}`],
  ["listSourceUrls", (cl, i) => cl.listSourceUrls(i.c, i.s), `/v1/corpora/${e(C)}/sources/${e(S)}/urls`],
  ["updateSource", (cl, i) => cl.updateSource(i.c, i.s, { config_override_enabled: true }), `/v1/corpora/${e(C)}/sources/${e(S)}`],
  ["resetSource", (cl, i) => cl.resetSource(i.c, i.s), `/v1/corpora/${e(C)}/sources/${e(S)}/reset`],
  ["triggerCrawl", (cl, i) => cl.triggerCrawl(i.c), `/v1/corpora/${e(C)}/crawls`],
  ["cancelCrawl", (cl, i) => cl.cancelCrawl(i.c, i.j), `/v1/corpora/${e(C)}/crawls/${e(J)}/cancel`],
  ["getCrawlStatus", (cl, i) => cl.getCrawlStatus(i.c, i.j), `/v1/corpora/${e(C)}/crawls/${e(J)}`],
  ["listCrawls", (cl, i) => cl.listCrawls(i.c), `/v1/corpora/${e(C)}/crawls`],
  ["listCrawlResults", (cl, i) => cl.listCrawlResults(i.c, i.j), `/v1/corpora/${e(C)}/crawls/${e(J)}/tasks`],
  ["listCrawlErrors", (cl, i) => cl.listCrawlErrors(i.c, i.j), `/v1/corpora/${e(C)}/crawls/${e(J)}/errors`],
  ["getCrawlSchedule", (cl, i) => cl.getCrawlSchedule(i.c), `/v1/corpora/${e(C)}/crawls/schedule`],
  ["updateSearchPolicy", (cl, i) => cl.updateSearchPolicy(i.c, { recency_boost: 0.1 }), `/v1/corpora/${e(C)}/policy`],
  ["createSubscription", (cl, i) => cl.createSubscription(i.c, { event_types: ["created"], webhook_url: "https://example.com/h" }), `/v1/corpora/${e(C)}/subscriptions`],
  ["listSubscriptions", (cl, i) => cl.listSubscriptions(i.c), `/v1/corpora/${e(C)}/subscriptions`],
  ["subscribeCorpus", (cl, i) => cl.subscribeCorpus(i.c), `/v1/corpora/${e(C)}/subscribe`],
  ["unsubscribeCorpus", (cl, i) => cl.unsubscribeCorpus(i.c), `/v1/corpora/${e(C)}/subscribe`],
  ["getApp", (cl, i) => cl.getApp(i.a), `/v1/apps/${e(A)}`],
];

// Methods that collect step failures (addSources entries, RlvnceCompositeError)
// or whose test call above swallows the error.
const COMPOSITE = new Set(["updateCorpus", "deleteCorpus", "cloneCorpus", "addSources"]);

const IDS = { c: C, d: D, v: V, s: S, j: J, a: A };
const DOTS = { c: "..", d: "..", v: "..", s: "..", j: "..", a: ".." };

describe("every method encodes its path parameters", () => {
  it.each(CASES)("%s", async (_name, call, path) => {
    const f = mockFetch();
    await call(client(f), IDS);
    expect(f).toHaveBeenCalled();
    const sent = (f.mock.calls as Array<[string]>).map(([url]) => new URL(url).pathname);
    expect(sent).toContain(path);
    // No request leaves the path the caller named.
    for (const p of sent) expect(p.startsWith(path.split("/").slice(0, 4).join("/"))).toBe(true);
  });

  it.each(CASES)("%s refuses '..' ids without a request", async (name, call) => {
    const f = mockFetch();
    const outcome = await call(client(f), DOTS).then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    expect(f).not.toHaveBeenCalled();
    if (COMPOSITE.has(name)) {
      // Composite methods report failed steps in their own result or error.
      if ("error" in outcome) expect(String(outcome.error)).toMatch(/Invalid path parameter|\.\./);
    } else {
      expect("error" in outcome && outcome.error).toBeInstanceOf(RangeError);
    }
  });
});
