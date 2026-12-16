// The Second Bell agent team. Every model call goes through Nexus Auto (lib/llm.mjs).
// Reader (photo -> questions) | per child: Builder -> Checker (code) -> Examiner -> Repair (<=2) -> Teacher approves.
// A chain that misses the deadline or never passes the checker ships the code template instead.
import { callAuto } from "./llm.mjs";
import { checkSpec } from "./checker.mjs";
import { templateSpec } from "./template.mjs";

export const LEARNERS = [
  { id: "visual", label: "Thinks in pictures", need: "thinks in pictures; needs to see and move things, few words", language: "en" },
  { id: "reading", label: "Reads slowly", need: "reads slowly; at most 8 simple words per sentence", language: "en" },
  { id: "arabic", label: "Egyptian Arabic", need: "understands Egyptian Arabic best (colloquial, not formal Arabic); write every text in Egyptian Arabic", language: "ar-EG" },
  { id: "foundation", label: "Missing basics", need: "does not yet understand what the parts of a fraction mean; start from 'equal parts of one whole' before the question", language: "en" },
];

const SPEC_RULES = (target) => `Return ONLY JSON: {"learner": string, "language": "en"|"ar-EG", "steps": [step]} with 4 or 5 steps (never more than 6: count them before you answer).
A step is one of:
{"type":"say","text":string}
{"type":"bars","parts":int 1-12,"shaded":int 0..parts}   (one bar split into equal parts, some shaded)
{"type":"compare","left":{"parts":int,"shaded":int},"right":{"parts":int,"shaded":int},"prompt":string,"answer":"same"|"left"|"right","hint":string}
{"type":"choice","prompt":string,"options":[2-4 strings],"correct":int index,"hint":string}
The LAST step must be a "compare" with left {"parts":${target.a[1]},"shaded":${target.a[0]}} and right {"parts":${target.b[1]},"shaded":${target.b[0]}}.
Never state the final answer before the last step. Keep every text short and kind.`;

export async function readWorksheet(imageDataUrl, llm = callAuto) {
  const r = await llm([{ role: "user", content: [
    { type: "text", text: 'Extract every question from this worksheet photo. Return JSON {"questions":[{"n":int,"text":string,"kind":"equivalent"|"compare"|"other","fractions":[[num,den],[num,den]]}]}. Use "other" if a question does not compare exactly two fractions.' },
    { type: "image_url", image_url: { url: imageDataUrl } },
  ] }], { maxTokens: 1500, reasoningEffort: "none" });
  if (!r.ok) return { ok: false, error: r.error, meta: r };
  const questions = (r.json.questions || []).filter((q) => q && typeof q.text === "string");
  return { ok: true, questions, meta: r };
}

// Fractions a question compares, if supported: exactly two valid fractions with denominators 1-12.
export function targetOf(q) {
  const f = q?.fractions;
  const ok = (x) => Array.isArray(x) && Number.isInteger(x[0]) && Number.isInteger(x[1]) && x[1] >= 1 && x[1] <= 12 && x[0] >= 0 && x[0] <= x[1];
  return Array.isArray(f) && f.length === 2 && ok(f[0]) && ok(f[1]) ? { a: f[0], b: f[1] } : null;
}

export async function adaptForLearner({ question, target, learner, emit = () => {}, deadlineMs = 15000, llm = callAuto }) {
  const t0 = performance.now();
  const ev = (agent, phase, extra = {}) => emit({ learner: learner.id, agent, phase, t: Math.round(performance.now() - t0), ...extra });
  const meta = (r) => ({ served: r.served, ms: Math.round(r.ms || 0), out: r.out, tps: Math.round(r.tps || 0), error: r.error });
  const sys = { role: "system", content: `You design one tiny interactive fraction activity for one child.\n${SPEC_RULES(target)}` };
  const childLine = `Class question: "${question}". This child: ${learner.need}. Language: ${learner.language}.`;

  const work = (async () => {
    ev("builder", "start");
    const b = await llm([sys, { role: "user", content: `${childLine}\nBuild the activity in 4 or 5 steps.` }]);
    ev("builder", b.ok ? "done" : "fail", meta(b));
    let spec = b.ok ? b.json : null;
    let modelError = b.ok ? null : b.error;
    let errs = spec ? checkSpec(spec, target) : [b.error || "builder failed"];
    ev("checker", errs.length ? "fail" : "done", { note: errs.length ? errs.slice(0, 3).join("; ") : "math verified" });

    let notes = [];
    if (spec) {
      ev("examiner", "start");
      const e = await llm([{ role: "system", content: 'You review a child fraction activity. Return JSON {"problems":[string]}: at most 3 teaching problems (wrong level for this child, confusing words, gives the answer away early, wrong language), each under 20 words. Empty list if fine. Only report real problems.' },
        { role: "user", content: `Child: ${learner.need}\nActivity: ${JSON.stringify(spec)}` }], { maxTokens: 800, reasoningEffort: "none", timeoutMs: 5000, retries: 0 }); // measured: reasoning used up to 1,500 tokens on a 3-item review; one call took 14.8 s (median 1.5 s), and the review is optional
      notes = e.ok && Array.isArray(e.json.problems) ? e.json.problems.slice(0, 3) : [];
      ev("examiner", e.ok ? "done" : "fail", { ...meta(e), note: !e.ok ? `skipped (${e.error}); the code check still applies` : notes.length ? notes.join(" | ") : "no problems" });
    }

    let repairs = 0;
    while ((errs.length || notes.length) && repairs < 2) {
      repairs++;
      ev("repair", "start", { note: `round ${repairs}` });
      const r = await llm([sys, { role: "user", content: `${childLine}\nFix this activity.\nChecker errors (must fix): ${JSON.stringify(errs)}\nReviewer notes: ${JSON.stringify(notes)}\nActivity: ${JSON.stringify(spec)}` }]);
      ev("repair", r.ok ? "done" : "fail", meta(r));
      if (r.ok) { spec = r.json; notes = []; } else modelError = r.error; // a failed Repair leaves the notes open, so the next round tries again
      errs = spec ? checkSpec(spec, target) : ["no activity"];
      ev("checker", errs.length ? "fail" : "done", { note: errs.length ? errs.slice(0, 3).join("; ") : "math verified" });
    }
    return { spec, errs, repairs, modelError };
  })();

  let timer;
  const timeout = new Promise((res) => { timer = setTimeout(() => res({ timedOut: true }), deadlineMs); });
  const r = await Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  const ms = Math.round(performance.now() - t0);
  if (r.timedOut || r.errs.length) {
    const reason = r.timedOut ? `missed the ${deadlineMs / 1000} s deadline` : !r.spec ? `the model failed (${r.modelError})` : `still failing the checker: ${r.errs[0]}`;
    ev("fallback", "done", { note: `${reason}, shipping the verified code template` });
    return { learner: learner.id, source: "template", reason, ms, spec: templateSpec(target, learner), repairs: r.repairs ?? 0 };
  }
  return { learner: learner.id, source: "agents", ms, spec: r.spec, repairs: r.repairs };
}

// cut: a learner id whose model connection is cut on purpose (failure drill), to show the safety net live.
const unreachable = async () => ({ ok: false, error: "failure drill: model unreachable", ms: 0 });

// onResult fires as each child's activity is ready, so the teacher never waits for the slowest child.
export async function adaptClass({ question, target, learners = LEARNERS, emit, deadlineMs, llm, cut = null, onResult = () => {} }) {
  const t0 = performance.now();
  const results = await Promise.all(learners.map(async (learner) => {
    const r = await adaptForLearner({ question, target, learner, emit, deadlineMs, llm: learner.id === cut ? unreachable : llm });
    onResult(r);
    return r;
  }));
  return { ms: Math.round(performance.now() - t0), results };
}
