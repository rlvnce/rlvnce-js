import { describe, it, expect, vi } from "vitest";
import { RlvnceClient, RlvnceApiError } from "../index.js";

function errorResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return {
    ok: false,
    status,
    headers: new Headers(headers),
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

function okResponse(body: unknown, status = 200) {
  return {
    ok: true,
    status,
    headers: new Headers(),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

/** fetch mock that plays the given results in order (Error = rejection). */
function sequence(results: unknown[]) {
  let i = 0;
  return vi.fn().mockImplementation(() => {
    const r = results[Math.min(i++, results.length - 1)];
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  });
}

function client(fetch: ReturnType<typeof vi.fn>) {
  return new RlvnceClient({
    apiKey: "rlv_test",
    baseUrl: "https://api.test.com",
    fetch: fetch as unknown as typeof globalThis.fetch,
    maxRetries: 2,
    retryDelay: 1,
  });
}

/** What Node's fetch (undici) throws when the connection is refused. */
function connectError(code: string): Error {
  const cause = Object.assign(new Error(`connect ${code}`), { code });
  return new TypeError("fetch failed", { cause });
}

const job = { id: "job-1", status: "pending" };

describe("retries of non-idempotent POSTs", () => {
  it("does not retry a POST on 500", async () => {
    const fetch = sequence([errorResponse(500, { code: "INTERNAL", message: "oops", retryable: true }), okResponse(job)]);
    await expect(client(fetch).triggerCrawl("c1")).rejects.toThrow(RlvnceApiError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not retry a POST on 502/503/504", async () => {
    for (const status of [502, 503, 504]) {
      const fetch = sequence([errorResponse(status, { message: "bad gateway" }), okResponse(job)]);
      await expect(client(fetch).triggerCrawl("c1")).rejects.toThrow(RlvnceApiError);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it("does not retry a POST after a connection reset or timeout", async () => {
    for (const err of [connectError("ECONNRESET"), new DOMException("The operation was aborted.", "AbortError")]) {
      const fetch = sequence([err, okResponse(job)]);
      await expect(client(fetch).triggerCrawl("c1")).rejects.toThrow();
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it("retries a POST when the connection was refused or DNS failed", async () => {
    for (const code of ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]) {
      const fetch = sequence([connectError(code), okResponse(job)]);
      const result = await client(fetch).triggerCrawl("c1");
      expect(result.id).toBe("job-1");
      expect(fetch).toHaveBeenCalledTimes(2);
    }
  });

  it("retries a POST on 429 and honours Retry-After", async () => {
    vi.useFakeTimers();
    try {
      const fetch = sequence([errorResponse(429, { message: "slow down" }, { "Retry-After": "2" }), okResponse(job)]);
      const promise = client(fetch).triggerCrawl("c1");
      await vi.advanceTimersByTimeAsync(1_500);
      expect(fetch).toHaveBeenCalledTimes(1); // still waiting for Retry-After
      await vi.advanceTimersByTimeAsync(600);
      await expect(promise).resolves.toMatchObject({ id: "job-1" });
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops retrying when Retry-After is longer than 60 s", async () => {
    const fetch = sequence([errorResponse(429, { message: "quota" }, { "Retry-After": "3600" }), okResponse({})]);
    const err = await client(fetch).getLimits().catch((e) => e);
    expect(err).toBeInstanceOf(RlvnceApiError);
    expect((err as RlvnceApiError).retryAfterMs).toBe(3_600_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("still retries search (a read sent as POST) on 503", async () => {
    const fetch = sequence([errorResponse(503, { message: "down" }), okResponse({ results: [], total_count: 0 })]);
    await client(fetch).search("c1", "q");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("retries of idempotent methods (unchanged)", () => {
  it("retries GET on 500 and network errors", async () => {
    const fetch = sequence([errorResponse(500, { message: "oops" }), connectError("ECONNRESET"), okResponse({ tier: "pro" })]);
    const result = await client(fetch).getLimits();
    expect(result.tier).toBe("pro");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("retries DELETE on 503", async () => {
    const fetch = sequence([errorResponse(503, { message: "down" }), okResponse({ success: true })]);
    await client(fetch).removeSource("c1", "s1");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("retries PATCH on 502", async () => {
    const fetch = sequence([
      errorResponse(502, { message: "bad gateway" }),
      okResponse({ id: "c1", name: "New" }),
    ]);
    await client(fetch).updateCorpus("c1", { name: "New" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
