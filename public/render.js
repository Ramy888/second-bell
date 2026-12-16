// Renders a checked activity spec as a small interactive lesson. Shared by teacher preview and student page.
const T = {
  en: { step: "Step", of: "of", next: "Next", same: "The same", left: "Left is bigger", right: "Right is bigger", yes: "Yes! Well done.", again: "Not yet. Try again.", end: "You did it!" },
  "ar-EG": { digits: true, step: "خطوة", of: "من", next: "اللي بعده", same: "زي بعض", left: "الشمال أكبر", right: "اليمين أكبر", yes: "برافو عليك!", again: "لسه، جرّب تاني.", end: "عملتها!" },
};

export function bar(parts, shaded) {
  const w = 300, h = 56, pw = w / parts;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${w + 4} ${h + 4}`);
  svg.setAttribute("class", "bar");
  svg.setAttribute("preserveAspectRatio", "none"); // the tablet makes bars taller; outlines stay 2 px
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${shaded} of ${parts} equal parts shaded`);
  for (let i = 0; i < parts; i++) {
    const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    Object.entries({ x: 2 + i * pw, y: 2, width: pw, height: h, class: i < shaded ? "on" : "off", "vector-effect": "non-scaling-stroke" }).forEach(([k, v]) => r.setAttribute(k, v));
    svg.appendChild(r);
  }
  return svg;
}

// Arabic activities write fractions with Arabic-Indic digits, as the model's Arabic text does.
const frac = (t, n, d) => t.digits ? `${n.toLocaleString("ar-EG")}/${d.toLocaleString("ar-EG")}` : `${n}/${d}`;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function stepView(st, t, onSolved, teaser) {
  const box = el("div", "step");
  if (st.type === "say") { box.append(el("p", "say", st.text)); if (teaser) box.append(teaser); onSolved(); }
  if (st.type === "bars") { box.append(bar(st.parts, st.shaded), el("p", "caption", frac(t, st.shaded, st.parts))); onSolved(); }
  const feedback = el("p", "feedback");
  const answer = (ok, hint, btn) => {
    feedback.textContent = ok ? `⭐ ${t.yes}` : `${t.again}${hint ? " " + hint : ""}`;
    feedback.className = `feedback ${ok ? "ok" : "no"}`;
    box.querySelectorAll(".choice").forEach((b) => b.classList.remove("right", "wrong", "dim"));
    btn?.classList.add(ok ? "right" : "wrong");
    if (ok) box.querySelectorAll(".choice:not(.right)").forEach((b) => b.classList.add("dim"));
    if (ok) onSolved();
  };
  const labelled = (f) => { const fig = el("figure", "fbar"); fig.append(bar(f.parts, f.shaded), el("figcaption", "", frac(t, f.shaded, f.parts))); return fig; };
  if (st.type === "compare") {
    const pair = el("div", "pair");
    pair.append(labelled(st.left), labelled(st.right));
    const btns = el("div", "choices");
    for (const k of ["left", "same", "right"]) {
      const b = el("button", "choice", t[k]);
      b.addEventListener("click", () => answer(k === st.answer, st.hint, b));
      btns.append(b);
    }
    box.append(el("p", "prompt", st.prompt), pair, btns, feedback);
  }
  if (st.type === "choice") {
    const btns = el("div", "choices");
    st.options.forEach((o, i) => { const b = el("button", "choice", o); b.addEventListener("click", () => answer(i === st.correct, st.hint, b)); btns.append(b); });
    box.append(el("p", "prompt", st.prompt), btns, feedback);
  }
  return box;
}

// Plays the activity one step at a time. `compact` shows every step at once (teacher preview).
export function renderActivity(root, spec, { compact = false } = {}) {
  const t = T[spec.language] || T.en;
  root.innerHTML = "";
  root.dir = spec.language === "ar-EG" ? "rtl" : "ltr";
  root.lang = spec.language === "ar-EG" ? "ar" : "en";
  if (compact) { spec.steps.forEach((st) => root.append(stepView(st, t, () => {}))); return; }
  let i = 0;
  const show = () => {
    root.innerHTML = "";
    const n = spec.steps.length, num = (x) => (t.digits ? x.toLocaleString("ar-EG") : x);
    const progress = el("div", "progressRow");
    const track = el("div", "progress"); track.style.setProperty("--p", `${((i + 1) / n) * 100}%`);
    progress.append(el("span", "stepCount", `${t.step} ${num(i + 1)} ${t.of} ${num(n)}`), track); // label first: at the start of the reading direction
    const next = el("button", "next", i === spec.steps.length - 1 ? t.end : t.next);
    next.disabled = true;
    next.addEventListener("click", () => { if (i < spec.steps.length - 1) { i++; show(); } else root.replaceChildren(el("p", "done", `⭐ ${t.end}`)); });
    // the first sentence gets the day's two fractions as a picture (no labels, no answer), so there is something to look at
    const last = spec.steps.at(-1), first = i === 0 && spec.steps[0].type === "say" && last?.type === "compare";
    const teaser = first ? Object.assign(el("div", "pair teaser"), { ariaHidden: "true" }) : null;
    if (teaser) teaser.append(bar(last.left.parts, last.left.shaded), bar(last.right.parts, last.right.shaded));
    root.append(progress, stepView(spec.steps[i], t, () => { next.disabled = false; }, teaser), next);
  };
  show();
}
