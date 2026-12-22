import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";

/**
 * Whose address the per-IP allowances count (adr-008, amended 2026-12-22).
 * `X-Forwarded-For` grows to the right: each proxy appends the peer it saw, so
 * everything left of the first untrusted hop is whatever the caller typed.
 */

const CLIENT = "203.0.113.5";
const CLOUDFLARE = "172.68.10.20";
const PLATFORM = "10.0.4.7";

let app: FastifyInstance;

async function start(): Promise<void> {
  app = await buildApp({ logger: false });
  app.get("/test/ip", async (request) => ({ ip: request.ip, protocol: request.protocol }));
}

async function seen(forwardedFor: string, extra: Record<string, string> = {}) {
  const headers = { "x-forwarded-for": forwardedFor, ...extra };
  return (await app.inject({ url: "/test/ip", headers })).json();
}

beforeEach(start);

afterEach(async () => {
  vi.unstubAllEnvs();
  await app.close();
});

describe("the client address behind the proxies", () => {
  it.each([
    ["the platform proxy alone", CLIENT],
    ["Cloudflare, then the platform", `${CLIENT}, ${CLOUDFLARE}`],
    ["an extra private hop", `${CLIENT}, ${CLOUDFLARE}, ${PLATFORM}`],
  ])("is the client's through %s", async (_route, chain) => {
    expect((await seen(chain)).ip).toBe(CLIENT);
  });

  it("ignores addresses the caller put in the header", async () => {
    expect((await seen(`198.51.100.1, ${CLIENT}, ${CLOUDFLARE}`)).ip).toBe(CLIENT);
    // Not even one that names a proxy we trust.
    expect((await seen(`${CLOUDFLARE}, ${CLIENT}, ${CLOUDFLARE}`)).ip).toBe(CLIENT);
  });

  it("resolves an IPv6 client behind Cloudflare", async () => {
    expect((await seen("2001:db8::1, 2606:4700::6810:1")).ip).toBe("2001:db8::1");
  });

  it("trusts the extra ranges in TRUSTED_PROXIES", async () => {
    await app.close();
    vi.stubEnv("TRUSTED_PROXIES", "192.0.2.0/24, 198.51.100.9");
    await start();
    expect((await seen(`${CLIENT}, 192.0.2.44, 198.51.100.9`)).ip).toBe(CLIENT);
  });

  it("still reads https from the platform proxy", async () => {
    expect((await seen(CLIENT, { "x-forwarded-proto": "https" })).protocol).toBe("https");
  });
});
