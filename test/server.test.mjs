import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { makeServer } from "../server.mjs";
import { mockLlm } from "../lib/mock.mjs";
import { checkSpec } from "../lib/checker.mjs";

let server, base;
before(async () => {
  server = makeServer({ llm: mockLlm({ delayMs: 5 }) });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const post = (path, body) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("teacher flow: read photo -> adapt (streamed) -> approve -> student opens it", async () => {
  const read = await (await post("/api/read", { image: "data:image/png;base64,AAAA" })).json();
  assert.equal(read.questions[0].supported, true);

  const res = await post("/api/adapt", { question: read.questions[0].text, fractions: read.questions[0].fractions, learners: ["visual", "arabic"] });
  assert.equal(res.headers.get("content-type"), "text/event-stream");
  const text = await res.text();
  const events = [...text.matchAll(/event: (\w+)\ndata: (.*)\n\n/g)].map((m) => ({ type: m[1], data: JSON.parse(m[2]) }));
  assert.ok(events.some((e) => e.type === "agent" && e.data.agent === "checker" && e.data.phase === "fail"), "the checker caught the planted mistake live");
  const results = events.filter((e) => e.type === "result").map((e) => e.data);
  assert.deepEqual(results.map((r) => r.learner).sort(), ["arabic", "visual"]);
  const { session } = events.find((e) => e.type === "done").data;

  const { id, url } = await (await post("/api/approve", { session, learner: "arabic" })).json();
  assert.equal(url, `/s.html?id=${id}`);
  const act = await (await fetch(`${base}/api/activity/${id}`)).json();
  assert.equal(act.spec.language, "ar-EG");
  assert.deepEqual(checkSpec(act.spec, { a: [1, 2], b: [2, 4] }), []);
});

test("failure drill: the first child's model is cut and the safety net still delivers a verified activity", async () => {
  const text = await (await post("/api/adapt", { question: "Are 1/2 and 2/4 equivalent?", fractions: [[1, 2], [2, 4]], learners: ["reading", "visual"], drill: true })).text();
  const results = [...text.matchAll(/event: result\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
  const cut = results.find((r) => r.learner === "visual"); // LEARNERS order: visual comes first
  assert.equal(cut.source, "template");
  assert.deepEqual(checkSpec(cut.spec, { a: [1, 2], b: [2, 4] }), []);
  assert.equal(results.find((r) => r.learner === "reading").source, "agents");
});

test("bad input gets a clear 4xx, never a crash", async () => {
  assert.equal((await post("/api/read", { image: "http://evil/x.png" })).status, 400);
  assert.equal((await post("/api/adapt", { question: "Draw a cat", fractions: [[1, 2]] })).status, 400);
  assert.equal((await post("/api/approve", { session: "nope", learner: "visual" })).status, 404);
  assert.equal((await fetch(`${base}/api/activity/nope`)).status, 404);
  const raw = await fetch(base + "/api/read", { method: "POST", body: "{not json" });
  assert.equal(raw.status, 400);
});

test("static files are served, and nothing outside public/ or fixtures/ is", async () => {
  assert.equal((await fetch(base + "/")).status, 200);
  assert.equal((await fetch(base + "/render.js")).status, 200);
  assert.equal((await fetch(base + "/fixtures/worksheet-1.png")).status, 200);
  assert.equal((await fetch(base + "/..%2fserver.mjs")).status, 404);
  assert.equal((await fetch(base + "/%2e%2e/package.json")).status, 404);
});

test("each child's activity is sent the moment it is ready, and can be approved before the slowest child finishes", async () => {
  const fast = mockLlm({ delayMs: 1 }), slowLlm = mockLlm({ delayMs: 400 });
  const llm = (m, o) => (JSON.stringify(m).includes("reads slowly") ? slowLlm(m, o) : fast(m, o));
  const s = makeServer({ llm }); await new Promise((r) => s.listen(0, r));
  const b = `http://localhost:${s.address().port}`;
  try {
    const res = await fetch(b + "/api/adapt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: "Are 1/2 and 2/4 equivalent?", fractions: [[1, 2], [2, 4]], learners: ["visual", "reading"] }) });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "", session, first;
    while (!first) { const { value, done } = await reader.read(); if (done) break; buf += value;
      session ??= buf.match(/event: start\ndata: (.*)\n/)?.[1] && JSON.parse(buf.match(/event: start\ndata: (.*)\n/)[1]).session;
      first = buf.match(/event: result\ndata: (.*)\n/)?.[1]; }
    const r = JSON.parse(first);
    assert.equal(r.learner, "visual");
    assert.ok(!buf.includes("event: done"), "the first result arrives before the class is done");
    assert.equal((await fetch(b + "/api/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ session, learner: "visual" }) })).status, 200);
    await reader.cancel();
  } finally { s.close(); }
});

test("the tablet reports how the child did, and the teacher can read it", async () => {
  const q = (await (await post("/api/read", { image: "data:image/png;base64,AAAA" })).json()).questions[0];
  const res = await post("/api/adapt", { question: q.text, fractions: q.fractions, learners: ["visual"] });
  const { session } = [...(await res.text()).matchAll(/event: done\ndata: (.*)\n\n/g)].map((m) => JSON.parse(m[1]))[0];
  const { id } = await (await post("/api/approve", { session, learner: "visual" })).json();
  assert.equal((await fetch(`${base}/api/activity/${id}`).then((r) => r.json())).result, undefined);
  assert.equal((await post(`/api/activity/${id}/result`, { wrong: "x", lastFirstTry: true })).status, 400);
  assert.equal((await post("/api/activity/nope/result", { wrong: 0, lastFirstTry: true })).status, 404);
  assert.deepEqual(await (await post(`/api/activity/${id}/result`, { wrong: 3, lastFirstTry: false })).json(), { wrong: 3, lastFirstTry: false, understood: false });
  assert.equal((await fetch(`${base}/api/activity/${id}`).then((r) => r.json())).result.understood, false);
  assert.equal((await (await post(`/api/activity/${id}/result`, { wrong: 0, lastFirstTry: true })).json()).understood, true);
});
