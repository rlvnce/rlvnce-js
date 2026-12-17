import { describe, it, expect, vi } from "vitest";
import { RlvnceClient } from "../../index.js";

function mockFetch(body: unknown, status = 200) {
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
    maxRetries: 0,
  });
}

const sub = {
  id: "sub-1",
  corpus_id: "c1",
  event_types: ["created"],
  webhook_url: "https://hooks.example.com/x",
  signing_secret: "whsec_test",
  batch_size: 10,
  batch_interval_seconds: 60,
  status: "active",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("createSubscription", () => {
  it("sends only the API fields as the JSON body, and the signal as a request option", async () => {
    const fetch = mockFetch(sub, 201);
    const controller = new AbortController();
    const result = await createClient(fetch).createSubscription("c1", {
      event_types: ["created", "deleted"],
      webhook_url: "https://hooks.example.com/x",
      batch_size: 10,
      signal: controller.signal,
    });

    expect(result.id).toBe("sub-1");
    const [url, init] = fetch.mock.calls[0];
    expect(new URL(url).pathname).toBe("/v1/corpora/c1/subscriptions");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({
      event_types: ["created", "deleted"],
      webhook_url: "https://hooks.example.com/x",
      batch_size: 10,
    });
  });

  it("aborts when the caller's signal fires", async () => {
    const fetch = vi.fn().mockImplementation((_url: string, init: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
    );
    const controller = new AbortController();
    const promise = createClient(fetch).createSubscription("c1", {
      event_types: ["created"],
      webhook_url: "https://hooks.example.com/x",
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 5);
    await expect(promise).rejects.toThrow("Aborted");
  });
});

describe("listSubscriptions", () => {
  it("returns { subscriptions }", async () => {
    const fetch = mockFetch({ subscriptions: [sub] });
    const result = await createClient(fetch).listSubscriptions("c1", { status: "active" });
    expect(result.subscriptions[0].id).toBe("sub-1");
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get("status")).toBe("active");
  });
});
