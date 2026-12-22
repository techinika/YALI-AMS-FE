import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { embed, generate, redact } from "../lib/ai/providers.ts";

const original = globalThis.fetch;
const env = { ...process.env };
const reserve = async () => {};
afterEach(() => { globalThis.fetch = original; process.env = { ...env }; });

test("Bedrock uses bearer auth and only falls through after invalid structured output", async () => {
  process.env.AWS_BEARER_TOKEN_BEDROCK = "test-token";
  process.env.GEMINI_API_KEY = "test-google";
  const requests: string[] = [];
  globalThis.fetch = async (url, options) => {
    const headers = new Headers(options?.headers);
    requests.push(String(url));
    if (requests.length === 1) {
      assert.equal(headers.get("authorization"), "Bearer test-token");
      assert.equal(headers.has("x-goog-api-key"), false);
      return Response.json({ output: { message: { content: [{ text: '{"bio":42}' }] } } });
    }
    assert.equal(headers.has("authorization"), false);
    assert.equal(headers.get("x-goog-api-key"), "test-google");
    return Response.json({ candidates: [{ content: { parts: [{ text: '{"bio":"I work in education."}' }] } }] });
  };
  const result = await generate(z.object({ bio: z.string() }), "Draft a bio", {}, reserve);
  assert.equal(result.bio, "I work in education.");
  assert.match(requests[0], /bedrock-runtime.*\/converse$/);
  assert.match(requests[1], /googleapis.com.*generateContent$/);
});

test("Titan embeddings stay in their own cosine space and malformed vectors fail over", async () => {
  process.env.AWS_BEARER_TOKEN_BEDROCK = "test";
  process.env.GEMINI_API_KEY = "test-google";
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return Response.json({ embedding: Array(512).fill(1) });
    if (calls === 2) return Response.json({ embedding: [1] });
    return Response.json({ embedding: { values: Array(768).fill(2) } });
  };
  const first = await embed("health", reserve);
  assert.equal(calls, 1);
  assert.match(first.model, /^bedrock:.*:512$/);
  assert.deepEqual(JSON.parse(first.vector), [...Array(512).fill(1), ...Array(256).fill(0)]);
  const second = await embed("health", reserve);
  assert.match(second.model, /^gemini:.*:768$/);
  assert.equal(calls, 3);
  await assert.rejects(embed("health", async () => { throw Error("budget limit"); }));
  assert.equal(calls, 3);
});

test("contact details are removed before inference", () => {
  assert.equal(redact("Education a@example.org +250 788 123 456 https://example.org"), "Education");
});
