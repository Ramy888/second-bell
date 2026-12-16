// Deterministic fallback: if the agents miss the deadline or fail the checker,
// the child still gets a correct (plainer) activity. Always passes checkSpec.
import { truth } from "./checker.mjs";

export function templateSpec(target, learner) {
  const [an, ad] = target.a, [bn, bd] = target.b;
  const left = { parts: ad, shaded: an }, right = { parts: bd, shaded: bn };
  const ar = learner?.language === "ar-EG";
  const t = ar
    ? { look: `بص على الشريط ده: ${an} من ${ad} متلوّنين.`, look2: `ودلوقتي: ${bn} من ${bd} متلوّنين.`, q: `${an}/${ad} و ${bn}/${bd}: مين أكبر؟ ولا هما زي بعض؟` }
    : { look: `Look: ${an} of ${ad} parts are shaded.`, look2: `Now: ${bn} of ${bd} parts are shaded.`, q: `Compare ${an}/${ad} and ${bn}/${bd}. Which is bigger, or are they the same?` };
  return {
    learner: learner?.id ?? "any",
    language: ar ? "ar-EG" : "en",
    steps: [
      { type: "say", text: t.look },
      { type: "bars", ...left },
      { type: "say", text: t.look2 },
      { type: "bars", ...right },
      { type: "compare", left, right, prompt: t.q, answer: truth(left, right) },
    ],
  };
}
