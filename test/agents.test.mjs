import { test } from "node:test";
import assert from "node:assert/strict";
import { adaptForLearner, adaptClass, targetOf, readWorksheet, LEARNERS } from "../lib/agents.mjs";
import { checkSpec } from "../lib/checker.mjs";
import { mockLlm } from "../lib/mock.mjs";

const target = { a: [1, 2], b: [2, 4] };
const q = "Are 1/2 and 2/4 equivalent?";
const arabic = LEARNERS.find((l) => l.id === "arabic");

test("a planted wrong answer is caught by the checker and repaired by the agents", async () => {
  const events = [];
  const r = await adaptForLearner({ question: q, target, learner: arabic, llm: mockLlm(), emit: (e) => events.push(e) });
  assert.equal(r.source, "agents");
  assert.equal(r.repairs, 1);
  assert.equal(r.spec.language, "ar-EG");
  assert.deepEqual(checkSpec(r.spec, target), []);
  const seq = events.filter((e) => e.phase !== "start").map((e) => `${e.agent}:${e.phase}`);
  assert.deepEqual(seq, ["builder:done", "checker:fail", "examiner:done", "repair:done", "checker:done"]);
});

test("if the agents never pass the checker, the child gets the verified template", async () => {
  const bad = async () => ({ ok: true, json: { language: "en", steps: [] }, ms: 1 });
  const r = await adaptForLearner({ question: q, target, learner: LEARNERS[0], llm: bad });
  assert.equal(r.source, "template");
  assert.match(r.reason, /still failing the checker/);
  assert.deepEqual(checkSpec(r.spec, target), []);
});

test("if the model is down, the child still gets the verified template", async () => {
  const down = async () => ({ ok: false, error: "HTTP 503", ms: 1 });
  const r = await adaptForLearner({ question: q, target, learner: LEARNERS[0], llm: down });
  assert.equal(r.source, "template");
  assert.equal(r.reason, "the model failed (HTTP 503)");
  assert.deepEqual(checkSpec(r.spec, target), []);
});

test("a chain that misses the deadline ships the template on time", async () => {
  const slow = () => new Promise((res) => setTimeout(() => res({ ok: false, error: "late" }), 500));
  const t0 = performance.now();
  const r = await adaptForLearner({ question: q, target, learner: LEARNERS[0], llm: slow, deadlineMs: 100 });
  assert.ok(performance.now() - t0 < 400, "returned at the deadline, not after the slow model");
  assert.equal(r.source, "template");
  assert.match(r.reason, /missed the 0.1 s deadline/);
});

test("the whole class runs in parallel and every activity is verified", async () => {
  const out = await adaptClass({ question: q, target, llm: mockLlm({ delayMs: 50 }) });
  assert.equal(out.results.length, 4);
  for (const r of out.results) assert.deepEqual(checkSpec(r.spec, target), [], r.learner);
  assert.ok(out.ms < 4 * 4 * 50, "parallel, not one child after another");
});

test("targetOf accepts only two valid fractions", () => {
  assert.deepEqual(targetOf({ fractions: [[3, 4], [2, 3]] }), { a: [3, 4], b: [2, 3] });
  assert.equal(targetOf({ fractions: [[1, 2]] }), null);
  assert.equal(targetOf({ fractions: [[1, 0], [1, 2]] }), null);
  assert.equal(targetOf({ fractions: [[5, 4], [1, 2]] }), null); // improper fractions not supported yet
  assert.equal(targetOf({ fractions: [[1, 20], [1, 2]] }), null);
  assert.equal(targetOf({}), null);
});

test("the Reader turns a photo into questions", async () => {
  const r = await readWorksheet("data:image/png;base64,AAAA", mockLlm());
  assert.equal(r.ok, true);
  assert.equal(r.questions.length, 2);
});

test("the Reader runs without hidden reasoning, so a worksheet never fails on the token cap", async () => {
  let opts;
  await readWorksheet("data:image/png;base64,AAAA", async (m, o) => { opts = o; return { ok: true, json: { questions: [] } }; });
  assert.equal(opts.reasoningEffort, "none"); // measured: with reasoning, replies used 306-658+ tokens and sometimes hit the cap
});

test("a slow Examiner is cut at 5 s without retry, and the board says it was skipped", async () => {
  const base = mockLlm(); let exOpts;
  const llm = async (m, o) => {
    if (/review a child fraction activity/.test(m[0]?.content)) { exOpts = o; return { ok: false, error: "timeout", ms: 5000 }; }
    return base(m, o);
  };
  const events = [];
  const r = await adaptForLearner({ question: q, target, learner: arabic, llm, emit: (e) => events.push(e) });
  assert.equal(r.source, "agents");
  assert.ok(exOpts.timeoutMs <= 5000 && exOpts.retries === 0); // measured: one Examiner call took 14.8 s (median 1.5 s)
  const ex = events.find((e) => e.agent === "examiner" && e.phase === "fail");
  assert.match(ex.note, /skipped/);
});

test("a failed Repair does not count as addressing the Examiner's notes: Repair is tried again", async () => {
  const good = (await adaptForLearner({ question: q, target, learner: LEARNERS[0], llm: async () => ({ ok: false, error: "down" }) })).spec; // a valid template spec
  let repairCalls = 0;
  const llm = async (m) => {
    const sys = m[0]?.content || "";
    if (/review a child fraction activity/.test(sys)) return { ok: true, json: { problems: ["too hard for this child"] }, ms: 1 };
    if (/Fix this activity/.test(m.at(-1)?.content)) { repairCalls++; return repairCalls === 1 ? { ok: false, error: "model ran out of tokens" } : { ok: true, json: good, ms: 1 }; }
    return { ok: true, json: good, ms: 1 };
  };
  const r = await adaptForLearner({ question: q, target, learner: LEARNERS[0], llm });
  assert.equal(repairCalls, 2);
  assert.equal(r.source, "agents");
});
