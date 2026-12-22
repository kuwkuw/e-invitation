import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetGuardrails } from "../src/guardrails.js";
import type { Invitation } from "../src/schemas.js";

/**
 * How much text one request may carry (FR-9.6). Without a bound, a field
 * regeneration forwards up to Fastify's 1 MB body to the operator's provider
 * and a publish writes it to disk.
 */

const invitation: Invitation = {
  brief: {
    event_type: "birthday",
    hosts: ["Олена"],
    date: "12 серпня",
    time: "18:00",
    venue: "Кафе «Затишок»",
    city: "Львів",
    tone: "warm",
    language: "uk",
    extra_details: null,
  },
  copy: {
    title: "Запрошення",
    greeting: "Дорогі друзі!",
    body: "Запрошуємо вас.",
    details_line: "12 серпня, 18:00",
    rsvp_prompt: "Підтвердіть присутність.",
    closing: "Олена",
  },
  design: { palette: "warm", typography: "serif", layout: "classic", ornament: "floral" },
};
const { brief, copy, design } = invitation;
const longest = "я".repeat(2000);
const tooLong = "я".repeat(2001);

let app: FastifyInstance;
let dataDir: string;
const provider = vi.fn(async () => new Response("{}", { status: 401 }));

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "inv-app-test-"));
  vi.stubEnv("DATA_DIR", dataDir);
  vi.stubEnv("GEMINI_API_KEY", "test");
  vi.stubEnv("GROQ_API_KEY", "test");
  vi.stubGlobal("fetch", provider);
  const { buildApp } = await import("../src/app.js");
  app = await buildApp({ logger: false });
});

afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  resetGuardrails();
  provider.mockClear();
});

const post = (path: string, payload: object) =>
  app.inject({ method: "POST", url: `/api/invitations/${path}`, payload });

describe("request text limits", () => {
  it.each([
    ["an over-long current value", { brief, field: "title", current_value: tooLong }],
    [
      "an over-long brief field",
      { brief: { ...brief, extra_details: tooLong }, field: "title", current_value: "x" },
    ],
    [
      "too many hosts",
      { brief: { ...brief, hosts: Array(51).fill("О") }, field: "title", current_value: "x" },
    ],
  ])("refuses to regenerate from %s, and calls no model", async (_what, payload) => {
    expect((await post("regenerate-field", payload)).statusCode).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });

  it("refuses a background for an over-long brief", async () => {
    const payload = { brief: { ...brief, venue: tooLong }, design };
    expect((await post("background", payload)).statusCode).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });

  it("publishes copy at the limit and refuses it one character over", async () => {
    const publish = (body: string) =>
      post("publish", { invitation: { ...invitation, copy: { ...copy, body } } });
    expect((await publish(longest)).statusCode).toBe(200);
    expect((await publish(tooLong)).statusCode).toBe(400);
  });

  // The editor sends the whole description every turn, and each turn may add
  // 500 characters, so the total has to hold several.
  it("generates from a description of several chat turns, up to the limit", async () => {
    await post("generate", { text: longest });
    expect(provider).toHaveBeenCalled();
    provider.mockClear();
    expect((await post("generate", { text: tooLong })).statusCode).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });
});
