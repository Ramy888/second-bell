// Spike: does a Second Bell agent chain (Builder -> code check -> Examiner -> Repair)
// run through Nexus Auto, which models serve it, and how long does it take?
// Key comes from env FIREWORKS_API_KEY (never printed).
import { writeFileSync, mkdirSync } from "node:fs";

const KEY = process.env.FIREWORKS_API_KEY;
if (!KEY) throw new Error("FIREWORKS_API_KEY missing");
const URL_ = "https://api.fireworks.ai/inference/v1/chat/completions";

const QUESTION = "Why are 1/2 and 2/4 equivalent fractions?";
const TARGET = { a: [1, 2], b: [2, 4] };
const LEARNERS = [
  { id: "visual", need: "thinks in pictures; needs to see and move things" },
  { id: "reading", need: "reads slowly; at most 8 words per instruction" },
  { id: "arabic", need: "understands Egyptian Arabic best; write all text in Egyptian Arabic" },
  { id: "foundation", need: "does not yet understand what 'half' means; start from halves" },
];

const SPEC_RULES = `Return ONLY JSON: {"learner": string, "language": "en"|"ar-EG", "steps": [ step ] } with 3-5 steps.
A step is one of:
{"type":"say","text":string}
{"type":"bars","whole":int(1-12),"parts":int(1-12),"shaded":int} (a bar split into equal parts, some shaded)
{"type":"compare","left":{"parts":int,"shaded":int},"right":{"parts":int,"shaded":int},"prompt":string,"answer":"same"|"left"|"right"}
{"type":"choice","prompt":string,"options":[string],"correct":int,"hint":string}
The last step must be a "compare" whose left is 1 of 2 shaded and right is 2 of 4 shaded, answer "same".`;

async function call(role, messages, maxTokens = 2000) {
  const t0 = performance.now();
  const res = await fetch(URL_, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "auto", messages, max_tokens: maxTokens, temperature: 0.3, response_format: { type: "json_object" } }),
  });
  const ms = performance.now() - t0;
  const served = res.headers.get("x-firerouter-served-model");
  const body = await res.json();
  if (!res.ok) return { role, ok: false, ms, status: res.status, error: JSON.stringify(body).slice(0, 300) };
  const out = body.usage?.completion_tokens ?? 0;
  return { role, ok: true, ms, served: served || body.model, in: body.usage?.prompt_tokens, out, tps: out / (ms / 1000), cost: body.usage?.cost, text: body.choices?.[0]?.message?.content ?? "" };
}

// Deterministic checker: the math the model can't argue past.
function check(specText) {
  const errs = [];
  let s;
  try { s = JSON.parse(specText); } catch { return ["not JSON"]; }
  if (!Array.isArray(s.steps) || s.steps.length < 3 || s.steps.length > 5) errs.push("needs 3-5 steps");
  for (const [i, st] of (s.steps || []).entries()) {
    if (st.type === "bars" && !(Number.isInteger(st.parts) && st.shaded >= 0 && st.shaded <= st.parts)) errs.push(`step ${i}: shaded must be 0..parts`);
    if (st.type === "compare") {
      const L = st.left, R = st.right;
      if (!L || !R || L.shaded > L.parts || R.shaded > R.parts) { errs.push(`step ${i}: bad compare`); continue; }
      const same = L.shaded * R.parts === R.shaded * L.parts; // exact cross-multiplication
      const truth = same ? "same" : L.shaded / L.parts > R.shaded / R.parts ? "left" : "right";
      if (st.answer !== truth) errs.push(`step ${i}: answer "${st.answer}" is wrong, truth is "${truth}"`);
    }
    if (st.type === "choice" && !(Number.isInteger(st.correct) && st.correct >= 0 && st.correct < (st.options || []).length)) errs.push(`step ${i}: correct index out of range`);
  }
  const last = s.steps?.at(-1);
  if (!(last?.type === "compare" && last.left?.parts === TARGET.a[1] && last.left?.shaded === TARGET.a[0] && last.right?.parts === TARGET.b[1] && last.right?.shaded === TARGET.b[0])) errs.push("last step must compare 1/2 with 2/4");
  return errs;
}

async function chain(learner) {
  const t0 = performance.now();
  const calls = [];
  const sys = { role: "system", content: `You design tiny interactive math activities for one child. ${SPEC_RULES}` };
  const b = await call("builder", [sys, { role: "user", content: `Class question: "${QUESTION}". This child: ${learner.need}. Build the activity.` }]);
  calls.push(b);
  let spec = b.text;
  let errs = b.ok ? check(spec) : ["builder failed"];
  const ex = await call("examiner", [{ role: "system", content: 'You review a child math activity spec. Return JSON {"problems":[string]} listing teaching problems (confusing words, wrong level, gives answer away). Empty list if fine. At most 3 problems, one short sentence each.' }, { role: "user", content: `Child: ${learner.need}\nSpec: ${spec}` }], 800);
  calls.push(ex);
  let problems = [];
  try { problems = JSON.parse(ex.text).problems || []; } catch {}
  let repairs = 0;
  while ((errs.length || problems.length) && repairs < 2) {
    repairs++;
    const r = await call("repair", [sys, { role: "user", content: `Fix this activity for the child (${learner.need}).\nChecker errors (must fix): ${JSON.stringify(errs)}\nReviewer notes: ${JSON.stringify(problems)}\nSpec: ${spec}` }]);
    calls.push(r);
    if (r.ok) spec = r.text;
    errs = r.ok ? check(spec) : ["repair failed"];
    problems = [];
  }
  return { learner: learner.id, valid: errs.length === 0, errs, repairs, wallMs: performance.now() - t0, calls, spec };
}

const runs = Number(process.argv[2] || 2);
const results = [];
for (let r = 0; r < runs; r++) {
  const t0 = performance.now();
  const chains = await Promise.all(LEARNERS.map(chain));
  results.push({ run: r, wallMs: performance.now() - t0, chains });
  console.log(`run ${r}: ${(results.at(-1).wallMs / 1000).toFixed(1)} s for 4 learners`);
  for (const c of chains) console.log(`  ${c.learner.padEnd(10)} valid=${c.valid} repairs=${c.repairs} ${(c.wallMs / 1000).toFixed(1)}s ` + c.calls.map(k => k.ok ? `${k.role}:${k.served?.split("/").pop()} ${(k.ms / 1000).toFixed(1)}s ${k.out}tok ${k.tps.toFixed(0)}t/s` : `${k.role}:ERR ${k.status} ${k.error}`).join(" | ") + (c.errs.length ? `  errs=${JSON.stringify(c.errs)}` : ""));
}
mkdirSync(new URL("./out/", import.meta.url), { recursive: true });
writeFileSync(new URL(`./out/run-${Date.now()}.json`, import.meta.url), JSON.stringify(results, null, 2));
