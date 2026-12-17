import { describe, it, expect, vi } from "vitest";
import { RlvnceClient, RlvnceApiError } from "../../index.js";

function mockFetch(body: unknown, status = 201) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });
}

function createClient(fetchFn: ReturnType<typeof vi.fn>) {
  return new RlvnceClient({
    apiKey: "rlv_test",
    baseUrl: "https://api.test.com",
    fetch: fetchFn as unknown as typeof globalThis.fetch,
    maxRetries: 2,
    retryDelay: 1,
  });
}

describe("sendMessage", () => {
  it("POSTs subject and message to /v1/messages and returns the created message", async () => {
    const fetch = mockFetch({ id: "m1", subject: "Hello", created_at: "2026-01-01T00:00:00.000Z" });
    const result = await createClient(fetch).sendMessage({ subject: "Hello", message: "A question" });

    expect(result).toEqual({ id: "m1", subject: "Hello", created_at: "2026-01-01T00:00:00.000Z" });
    const [url, init] = fetch.mock.calls[0];
    expect(new URL(url).pathname).toBe("/v1/messages");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ subject: "Hello", message: "A question" });
  });

  it("does not send the signal in the body", async () => {
    const fetch = mockFetch({ id: "m1", subject: "s", created_at: "x" });
    await createClient(fetch).sendMessage({ subject: "s", message: "m", signal: new AbortController().signal });
    expect(Object.keys(JSON.parse(fetch.mock.calls[0][1].body))).toEqual(["subject", "message"]);
  });

  it("is not retried on 500 (it may have been stored)", async () => {
    const fetch = mockFetch({ error: "boom" }, 500);
    await expect(createClient(fetch).sendMessage({ subject: "s", message: "m" })).rejects.toThrow(RlvnceApiError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("surfaces the daily-limit message on 429", async () => {
    const fetch = mockFetch(
      { error: "Rate limit exceeded", message: "Maximum 10 messages per day", limit: 10, current: 10 },
      429,
    );
    const err = await createClient(fetch).sendMessage({ subject: "s", message: "m" }).catch((e) => e);
    expect(err).toBeInstanceOf(RlvnceApiError);
    expect(err.status).toBe(429);
    expect(err.message).toBe("Maximum 10 messages per day");
  });
});
