import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { VERSION, RlvnceClient } from "../index.js";

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8"),
) as { version: string };

describe("VERSION", () => {
  it("matches package.json", () => {
    expect(VERSION).toBe(pkg.version);
  });

  it("is sent in the User-Agent header", async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
      text: () => Promise.resolve("{}"),
    });
    const client = new RlvnceClient({
      apiKey: "rlv_test",
      baseUrl: "https://api.test.com",
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    await client.getLimits();
    const [, init] = fetch.mock.calls[0];
    expect(init.headers["User-Agent"]).toBe(`@rlvnce/client/${pkg.version}`);
  });
});
