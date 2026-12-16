// Deterministic checker: the math the model can't argue past.
// A spec teaches one comparison of two fractions; every number in it is checked exactly.

export const truth = (L, R) => {
  const l = L.shaded * R.parts, r = R.shaded * L.parts; // exact cross-multiplication
  return l === r ? "same" : l > r ? "left" : "right";
};

const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const part = (p) => p && isInt(p.parts, 1, 12) && isInt(p.shaded, 0, p.parts);

// target: { a: [num, den], b: [num, den] }
export function checkSpec(spec, target) {
  const errs = [];
  if (!spec || typeof spec !== "object") return ["spec is not an object"];
  if (!["en", "ar-EG"].includes(spec.language)) errs.push('language must be "en" or "ar-EG"');
  if (!Array.isArray(spec.steps) || spec.steps.length < 3 || spec.steps.length > 6) return [...errs, "wrong number of steps (needs 3 to 6)"];
  spec.steps.forEach((st, i) => {
    const at = `step ${i + 1}`;
    switch (st?.type) {
      case "say":
        if (typeof st.text !== "string" || !st.text.trim()) errs.push(`${at}: say needs text`);
        break;
      case "bars":
        if (!part(st)) errs.push(`${at}: bars need 1-12 parts and 0..parts shaded`);
        break;
      case "compare":
        if (!part(st.left) || !part(st.right)) { errs.push(`${at}: compare sides need 1-12 parts and 0..parts shaded`); break; }
        if (typeof st.prompt !== "string" || !st.prompt.trim()) errs.push(`${at}: compare needs a prompt`);
        if (st.answer !== truth(st.left, st.right)) errs.push(`${at}: answer "${st.answer}" is wrong, the true answer is "${truth(st.left, st.right)}"`);
        break;
      case "choice":
        if (typeof st.prompt !== "string" || !Array.isArray(st.options) || st.options.length < 2 || st.options.length > 4) { errs.push(`${at}: choice needs a prompt and 2-4 options`); break; }
        if (!isInt(st.correct, 0, st.options.length - 1)) errs.push(`${at}: correct must index an option`);
        break;
      default:
        errs.push(`${at}: unknown step type "${st?.type}"`);
    }
  });
  const last = spec.steps.at(-1);
  const [an, ad] = target.a, [bn, bd] = target.b;
  if (!(last?.type === "compare" && last.left?.parts === ad && last.left?.shaded === an && last.right?.parts === bd && last.right?.shaded === bn))
    errs.push(`last step must be a compare of ${an}/${ad} (left) with ${bn}/${bd} (right)`);
  return errs;
}
