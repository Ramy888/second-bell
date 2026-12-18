// Renders a checked activity spec as a small interactive lesson. Shared by teacher preview and student page.
const T = {
  en: { lang: "en", step: "Step", of: "of", next: "Next", same: "The same", left: "Left is bigger", right: "Right is bigger", yes: "Yes! Well done.", again: "Not yet. Try again.", end: "You did it!" },
  "ar-EG": { lang: "ar-EG", digits: true, step: "خطوة", of: "من", next: "اللي بعده", same: "زي بعض", left: "الشمال أكبر", right: "اليمين أكبر", yes: "برافو عليك!", again: "لسه، جرّب تاني.", end: "عملتها!" },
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
// Stacked, as on a worksheet: numerator over a line over denominator (an inline slash reads either way in RTL text).
const stacked = (t, n, d) => { const [a, b] = frac(t, n, d).split("/"); const f = el("span", "frac"); f.setAttribute("aria-label", frac(t, n, d)); f.append(el("span", "num", a), el("span", "den", b)); return f; };
// Reads the step aloud with the device's own voice, for children who read slowly (student tablet only).
function listenBtn(text, lang) {
  if (!("speechSynthesis" in window) || !text) return null;
  const b = el("button", "listen", "🔊");
  b.setAttribute("aria-label", lang === "ar-EG" ? "اسمع" : "Listen");
  b.addEventListener("click", () => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "ar-EG" ? "ar-EG" : "en-US";
    const v = speechSynthesis.getVoices().find((x) => x.lang.startsWith(u.lang.slice(0, 2)));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  });
  return b;
}
const spoken = (cls, text, t, big) => { const p = el("p", cls, text); const b = big && listenBtn(text, t.lang); if (!b) return p; const row = el("div", "spoken"); row.append(b, p); return row; };

const labelled = (t, f) => { const fig = el("figure", "fbar"); const cap = el("figcaption"); cap.append(stacked(t, f.shaded, f.parts)); fig.append(bar(f.parts, f.shaded), cap); return fig; };

function stepView(st, t, onSolved, teaser, big = false, onWrong = () => {}) {
  const box = el("div", "step");
  if (st.type === "say") { box.append(spoken("say", st.text, t, big)); if (teaser) box.append(teaser); onSolved(); }
  if (st.type === "bars") { const c = el("p", "caption"); c.append(stacked(t, st.shaded, st.parts)); box.append(bar(st.parts, st.shaded), c); onSolved(); }
  const feedback = el("p", "feedback");
  const answer = (ok, hint, btn) => {
    feedback.textContent = ok ? `⭐ ${t.yes}` : `${t.again}${hint ? " " + hint : ""}`;
    feedback.className = `feedback ${ok ? "ok" : "no"}`;
    box.querySelectorAll(".choice").forEach((b) => b.classList.remove("right", "wrong", "dim"));
    btn?.classList.add(ok ? "right" : "wrong");
    if (ok) box.querySelectorAll(".choice:not(.right)").forEach((b) => b.classList.add("dim"));
    if (ok) onSolved(); else onWrong();
  };
  if (st.type === "compare") {
    const pair = el("div", "pair");
    pair.append(labelled(t, st.left), labelled(t, st.right));
    const btns = el("div", "choices");
    for (const k of ["left", "same", "right"]) {
      const b = el("button", "choice", t[k]);
      b.addEventListener("click", () => answer(k === st.answer, st.hint, b));
      btns.append(b);
    }
    box.append(spoken("prompt", st.prompt, t, big), pair, btns, feedback);
  }
  if (st.type === "choice") {
    const btns = el("div", "choices");
    st.options.forEach((o, i) => { const b = el("button", "choice", o); b.addEventListener("click", () => answer(i === st.correct, st.hint, b)); btns.append(b); });
    box.append(spoken("prompt", st.prompt, t, big), btns, feedback);
  }
  return box;
}

// Plays the activity one step at a time. `compact` shows every step at once (teacher preview).
// onDone({ wrong, lastFirstTry }) fires when the child finishes: wrong answers in all, and whether the last question (the worksheet's own) was right first time.
export function renderActivity(root, spec, { compact = false, onDone } = {}) {
  const t = T[spec.language] || T.en;
  root.innerHTML = "";
  root.dir = spec.language === "ar-EG" ? "rtl" : "ltr";
  root.lang = spec.language === "ar-EG" ? "ar" : "en";
  if (compact) { spec.steps.forEach((st) => root.append(stepView(st, t, () => {}))); return; }
  let i = 0, wrong = 0, lastWrong = 0;
  const show = () => {
    root.innerHTML = "";
    const n = spec.steps.length, num = (x) => (t.digits ? x.toLocaleString("ar-EG") : x);
    const progress = el("div", "progressRow");
    const track = el("div", "progress"); track.style.setProperty("--p", `${((i + 1) / n) * 100}%`);
    progress.append(el("span", "stepCount", `${t.step} ${num(i + 1)} ${t.of} ${num(n)}`), track); // label first: at the start of the reading direction
    const next = el("button", "next", i === spec.steps.length - 1 ? t.end : t.next);
    next.disabled = true;
    next.addEventListener("click", () => { if (i < spec.steps.length - 1) { i++; show(); } else { root.replaceChildren(el("p", "done", `⭐ ${t.end}`)); onDone?.({ wrong, lastFirstTry: lastWrong === 0 }); } });
    // the first sentence gets the day's two fractions as a labelled picture (no question, no answer), so there is something to look at
    const last = spec.steps.at(-1), first = i === 0 && spec.steps[0].type === "say" && last?.type === "compare";
    const teaser = first ? Object.assign(el("div", "pair teaser"), { ariaHidden: "true" }) : null;
    if (teaser) teaser.append(labelled(t, last.left), labelled(t, last.right));
    root.append(progress, stepView(spec.steps[i], t, () => { next.disabled = false; }, teaser, root.classList.contains("big-activity"), () => { wrong++; if (i === spec.steps.length - 1) lastWrong++; }), next);
  };
  show();
}
