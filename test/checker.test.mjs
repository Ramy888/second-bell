import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSpec, truth } from "../lib/checker.mjs";
import { templateSpec } from "../lib/template.mjs";

const T = { a: [1, 2], b: [2, 4] };
const good = () => ({
  language: "en",
  steps: [
    { type: "say", text: "Look at the bars." },
    { type: "bars", parts: 2, shaded: 1 },
    { type: "choice", prompt: "How many parts?", options: ["2", "3"], correct: 0, hint: "Count them" },
    { type: "compare", left: { parts: 2, shaded: 1 }, right: { parts: 4, shaded: 2 }, prompt: "Which is bigger?", answer: "same" },
  ],
});

test("truth uses exact cross-multiplication", () => {
  assert.equal(truth({ parts: 2, shaded: 1 }, { parts: 4, shaded: 2 }), "same");
  assert.equal(truth({ parts: 4, shaded: 3 }, { parts: 3, shaded: 2 }), "left"); // 3/4 > 2/3
  assert.equal(truth({ parts: 3, shaded: 1 }, { parts: 6, shaded: 3 }), "right");
  assert.equal(truth({ parts: 3, shaded: 1 }, { parts: 9, shaded: 3 }), "same"); // floats would be fragile here
});

test("a correct spec passes", () => assert.deepEqual(checkSpec(good(), T), []));

test("a wrong final answer is caught", () => {
  const s = good(); s.steps.at(-1).answer = "left";
  assert.match(checkSpec(s, T).join(), /answer "left" is wrong, the true answer is "same"/);
});

test("the last step must compare the class's own fractions", () => {
  const s = good(); s.steps.at(-1).right = { parts: 6, shaded: 3 };
  assert.match(checkSpec(s, T).join(), /last step must be a compare of 1\/2 \(left\) with 2\/4 \(right\)/);
});

test("broken shapes are caught", () => {
  const s = good();
  s.steps[1].shaded = 5; // more shaded than parts
  s.steps[2].correct = 7; // no such option
  s.language = "fr";
  const errs = checkSpec(s, T).join("\n");
  assert.match(errs, /step 2: bars/);
  assert.match(errs, /step 3: correct must index/);
  assert.match(errs, /language/);
  assert.deepEqual(checkSpec({ language: "en", steps: [] }, T), ["wrong number of steps (needs 3 to 6)"]);
  assert.match(checkSpec({ language: "en", steps: [{ type: "dance" }, ...good().steps.slice(1)] }, T).join(), /unknown step type/);
  assert.deepEqual(checkSpec(null, T), ["spec is not an object"]);
});

test("the safety-net template passes the checker for every fraction pair, in both languages", () => {
  for (let ad = 1; ad <= 12; ad++) for (let an = 0; an <= ad; an++) for (const [bn, bd] of [[1, 2], [2, 3], [5, 12], [0, 7]])
    for (const language of ["en", "ar-EG"])
      assert.deepEqual(checkSpec(templateSpec({ a: [an, ad], b: [bn, bd] }, { id: "x", language }), { a: [an, ad], b: [bn, bd] }), [], `${an}/${ad} vs ${bn}/${bd} ${language}`);
});
