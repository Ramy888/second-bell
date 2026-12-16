import { test } from "node:test";
import assert from "node:assert/strict";
import { callAuto, parseJsonLoose } from "../lib/llm.mjs";

const response = (status, body, served = "accounts/fireworks/models/deepseek-v4p1-flash-1214-ultrafast") =>
  new Response(JSON.stringify(body), { status, headers: { "x-firerouter-served-model": served } });
const ok = (content) => response(200, { choices: [{ message: { content } }], usage: { completion_tokens: 100 } });

test("sends model auto and returns parsed JSON with the served model", async () => {
  let sent;
  const r = await callAuto([{ role: "user", content: "hi" }], { key: "k", reasoningEffort: "none", fetchImpl: async (url, init) => { sent = JSON.parse(init.body); return ok('{"a":1}'); } });
  assert.equal(sent.model, "auto");
  assert.equal(sent.reasoning_effort, "none");
  assert.equal(r.ok, true);
  assert.deepEqual(r.json, { a: 1 });
  assert.equal(r.served, "deepseek-v4p1-flash-1214-ultrafast");
  assert.equal(r.out, 100);
});

test("retries once on 429, then succeeds", async () => {
  let n = 0;
  const r = await callAuto([], { key: "k", fetchImpl: async () => (++n === 1 ? response(429, {}) : ok("{}")) });
  assert.equal(n, 2);
  assert.equal(r.ok, true);
});

test("does not retry a 401", async () => {
  let n = 0;
  const r = await callAuto([], { key: "k", fetchImpl: async () => { n++; return response(401, {}); } });
  assert.equal(n, 1);
  assert.equal(r.ok, false);
  assert.equal(r.error, "HTTP 401");
});

test("invalid JSON from the model is an error, not a crash", async () => {
  const r = await callAuto([], { key: "k", fetchImpl: async () => ok("not json") });
  assert.equal(r.ok, false);
  assert.match(r.error, /invalid JSON/);
});

test("a hung request times out", async () => {
  const hang = (url, { signal }) => new Promise((_, rej) => signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  const r = await callAuto([], { key: "k", timeoutMs: 50, retries: 0, fetchImpl: hang });
  assert.equal(r.ok, false);
  assert.match(r.error, /timeout after 50 ms/);
});

test("JSON wrapped in code fences or prose is still read", () => {
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonLoose('Here it is: {"a":{"b":2}} hope it helps'), { a: { b: 2 } });
  assert.equal(parseJsonLoose('{"a": [1, 2'), null); // truncated
  assert.equal(parseJsonLoose("no json"), null);
});

test("a reply cut off by the token cap says so", async () => {
  const cut = new Response(JSON.stringify({ choices: [{ message: { content: '{"a": [1,' }, finish_reason: "length" }] }), { status: 200 });
  const r = await callAuto([], { key: "k", fetchImpl: async () => cut });
  assert.equal(r.error, "model ran out of tokens");
});
