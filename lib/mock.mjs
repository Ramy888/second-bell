// Offline stand-in for Nexus Auto, used by tests and `npm run start:mock` (no key needed).
// Builder returns a wrong answer on purpose so the checker -> repair path runs.
import { templateSpec } from "./template.mjs";

const reply = (json, served = "mock-model") => ({ ok: true, json, text: JSON.stringify(json), ms: 40, served, out: 300, tps: 7500 });

export function mockLlm({ delayMs = 30 } = {}) {
  return async (messages) => {
    await new Promise((r) => setTimeout(r, delayMs));
    const sys = typeof messages[0].content === "string" ? messages[0].content : "";
    const user = messages.at(-1).content;
    if (Array.isArray(user)) // worksheet photo
      return reply({ questions: [
        { n: 1, text: "Are 1/2 and 2/4 equivalent fractions? Explain why.", kind: "equivalent", fractions: [[1, 2], [2, 4]] },
        { n: 2, text: "Which is bigger: 3/4 or 2/3?", kind: "compare", fractions: [[3, 4], [2, 3]] },
      ] });
    if (sys.startsWith("You review")) return reply({ problems: [] });
    const m = sys.match(/left \{"parts":(\d+),"shaded":(\d+)\} and right \{"parts":(\d+),"shaded":(\d+)\}/);
    const target = { a: [+m[2], +m[1]], b: [+m[4], +m[3]] };
    const language = /Language: ar-EG/.test(user) ? "ar-EG" : "en";
    const spec = templateSpec(target, { id: "mock", language });
    if (/Build the activity/.test(user)) spec.steps.at(-1).answer = spec.steps.at(-1).answer === "left" ? "right" : "left"; // planted mistake
    return reply(spec);
  };
}
