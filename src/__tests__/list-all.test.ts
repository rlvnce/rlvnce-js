import { describe, it, expect, vi } from "vitest";
import { RlvnceClient } from "../index.js";

/**
 * The listAll* helpers against the response shapes the API really returns.
 * `route` maps a request URL to the body to answer with.
 */
function routedFetch(route: (url: URL) => unknown) {
  return vi.fn().mockImplementation((url: string) => {
    const body = route(new URL(url));
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body)),
    });
  });
}

function client(fetch: ReturnType<typeof vi.fn>) {
  return new RlvnceClient({
    apiKey: "rlv_test",
    baseUrl: "https://api.test.com",
    fetch: fetch as unknown as typeof globalThis.fetch,
    maxRetries: 0,
  });
}

async function collect<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of gen) out.push(item);
  return out;
}

describe("listAll* helpers read the real response shapes", () => {
  it("listAllDocuments follows documents + cursor", async () => {
    const fetch = routedFetch((u) =>
      u.searchParams.get("cursor") === "c2"
        ? { corpus_id: "c1", documents: [{ document_id: "d3" }], returned: 1, has_more: false }
        : { corpus_id: "c1", documents: [{ document_id: "d1" }, { document_id: "d2" }], returned: 2, cursor: "c2", has_more: true },
    );
    const docs = await collect(client(fetch).listAllDocuments("c1", { limit: 2 }));
    expect(docs.map((d) => d.document_id)).toEqual(["d1", "d2", "d3"]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("listAllChanges follows changes + cursor", async () => {
    const change = (id: string) => ({
      event_id: id, corpus_id: "c1", document_id: `d-${id}`, event_type: "created", occurred_at: "2026-01-01T00:00:00Z",
    });
    const fetch = routedFetch((u) =>
      u.searchParams.get("cursor") === "next"
        ? { changes: [change("e2")], has_more: false }
        : { changes: [change("e1")], cursor: "next", has_more: true },
    );
    const changes = await collect(client(fetch).listAllChanges("c1", { since: "2026-01-01T00:00:00Z" }));
    expect(changes.map((c) => c.event_id)).toEqual(["e1", "e2"]);
  });

  it("listAllCorpora reads the plain array", async () => {
    const fetch = routedFetch(() => [
      { id: "a", name: "A", status: "active" },
      { id: "b", name: "B", status: "creating" },
    ]);
    const corpora = await collect(client(fetch).listAllCorpora());
    expect(corpora.map((c) => c.id)).toEqual(["a", "b"]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("listAllSourceUrls follows urls + cursor", async () => {
    const fetch = routedFetch((u) =>
      u.searchParams.get("cursor") === "k"
        ? { source_id: "s1", source_url: "https://example.com", urls: [{ url: "https://example.com/b", document_id: "d2" }], has_more: false }
        : { source_id: "s1", source_url: "https://example.com", urls: [{ url: "https://example.com/a", document_id: "d1" }], cursor: "k", has_more: true },
    );
    const urls = await collect(client(fetch).listAllSourceUrls("c1", "s1"));
    expect(urls.map((u) => u.url)).toEqual(["https://example.com/a", "https://example.com/b"]);
  });

  it("listAllCrawls reads jobs and stops at total, even when the server caps the page", async () => {
    const jobs = Array.from({ length: 5 }, (_, i) => ({ id: `j${i}`, status: "completed" }));
    // Server caps every page at 2 whatever limit was asked.
    const fetch = routedFetch((u) => {
      const offset = Number(u.searchParams.get("offset") ?? 0);
      return { jobs: jobs.slice(offset, offset + 2), total: jobs.length };
    });
    const got = await collect(client(fetch).listAllCrawls("c1", { limit: 100 }));
    expect(got.map((j) => j.id)).toEqual(["j0", "j1", "j2", "j3", "j4"]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("listAllCrawlErrors follows errors + next_cursor", async () => {
    const fetch = routedFetch((u) =>
      u.searchParams.get("cursor") === "n2"
        ? { errors: [{ url: "https://example.com/2", error_type: "http", message: "404", http_status: 404 }], next_cursor: null }
        : { errors: [{ url: "https://example.com/1", error_type: "http", message: "500", http_status: 500 }], next_cursor: "n2" },
    );
    const errors = await collect(client(fetch).listAllCrawlErrors("c1", "j1"));
    expect(errors.map((e) => e.url)).toEqual(["https://example.com/1", "https://example.com/2"]);
  });

  it("listAllCatalog reads entries + total", async () => {
    const fetch = routedFetch((u) => {
      const offset = Number(u.searchParams.get("offset") ?? 0);
      return offset === 0
        ? { entries: [{ id: "x" }, { id: "y" }], total: 3 }
        : { entries: [{ id: "z" }], total: 3 };
    });
    const entries = await collect(client(fetch).listAllCatalog({ limit: 2 }));
    expect(entries.map((e) => e.id)).toEqual(["x", "y", "z"]);
  });

  it("listAllApps reads apps + total", async () => {
    const fetch = routedFetch(() => ({ apps: [{ id: "app-1" }, { id: "app-2" }], total: 2 }));
    const apps = await collect(client(fetch).listAllApps());
    expect(apps.map((a) => a.id)).toEqual(["app-1", "app-2"]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
