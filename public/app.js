// Teacher screen: photo -> question -> learners -> live agent board -> approve -> student links.
import { renderActivity } from "/render.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const AGENT = { builder: "🛠️ Builder", checker: "🧮 Math check (code)", examiner: "🔍 Examiner", repair: "🩹 Repair", fallback: "🛟 Safety net (code)" };

let question = null;
const learners = await (await fetch("/api/learners")).json();
const chosen = new Set(learners.map((l) => l.id));
for (const l of learners) {
  const c = el("button", "chip on", l.label);
  c.setAttribute("aria-pressed", "true");
  c.addEventListener("click", () => {
    chosen.has(l.id) ? chosen.delete(l.id) : chosen.add(l.id);
    c.classList.toggle("on"); c.setAttribute("aria-pressed", String(chosen.has(l.id)));
    $("go").disabled = !question || !chosen.size;
    pickedLine();
  });
  $("learners").append(c);
}
function pickedLine() { $("picked").textContent = `${chosen.size} ${chosen.size === 1 ? "child" : "children"} picked · one activity each`; }
pickedLine();

// Phone photos are large: shrink to 1600 px JPEG before upload.
async function toDataUrl(blob) {
  const img = await createImageBitmap(blob);
  const s = Math.min(1, 1600 / Math.max(img.width, img.height));
  const cv = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * s), height: Math.round(img.height * s) });
  cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  return cv.toDataURL("image/jpeg", 0.85);
}

async function readWorksheet(blob) {
  const image = await toDataUrl(blob);
  $("thumb").src = image; $("thumb").hidden = false;
  $("readStatus").textContent = "📖 Reader agent is reading the worksheet…";
  $("questions").innerHTML = ""; question = null; $("go").disabled = true;
  const r = await fetch("/api/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }) });
  const body = await r.json();
  if (!r.ok) { $("readStatus").textContent = `⚠️ ${body.error}`; return; }
  $("readStatus").textContent = `📖 Read ${body.questions.length} questions in ${(body.ms / 1000).toFixed(1)} s (model: ${body.served}). Pick the one the class is stuck on:`;
  body.questions.forEach((q, i) => {
    const lab = el("label", `q ${q.supported ? "" : "unsupported"}`);
    const radio = Object.assign(document.createElement("input"), { type: "radio", name: "q", disabled: !q.supported });
    radio.addEventListener("change", () => { question = q; $("go").disabled = !chosen.size; });
    lab.append(radio, el("span", "", `${q.n ?? i + 1}. ${q.text}`));
    if (!q.supported) lab.append(el("small", "", " (not a two-fraction question yet)"));
    $("questions").append(lab);
    if (q.supported && !question) { radio.checked = true; question = q; $("go").disabled = !chosen.size; }
  });
}

new MutationObserver(() => { $("goHint").hidden = !$("go").disabled || !!question; }).observe($("go"), { attributes: true, attributeFilter: ["disabled"] });
$("photo").addEventListener("change", (e) => e.target.files[0] && readWorksheet(e.target.files[0]));
$("sample").addEventListener("click", async () => readWorksheet(await (await fetch("/fixtures/worksheet-1.png")).blob()));

function column(l) {
  const col = el("article", "col"); col.id = `col-${l.id}`;
  col.append(el("h3", "", l.label), el("div", "result"), el("ol", "timeline"), el("div", "previewBox"), el("div", "approveBox"));
  return col;
}

const served = [];
function addEvent(e) {
  const tl = document.querySelector(`#col-${e.learner} .timeline`);
  if (!tl) return;
  if (e.served) served.push(e);
  if (e.agent === "fallback" && e.phase !== "start" && !tl.querySelector('[data-agent="examiner"]')) { // say why the Examiner never ran
    const skip = el("li", "skipped", "🔍 Examiner — skipped, no activity to review"); skip.dataset.agent = "examiner"; tl.append(skip);
  }
  if (e.phase === "start") { tl.append(Object.assign(el("li", "run", `${AGENT[e.agent]} working…`), { id: `run-${e.learner}-${e.agent}` })); return; }
  document.getElementById(`run-${e.learner}-${e.agent}`)?.remove();
  // a repeated identical failure (e.g. Repair ✗ twice) is counted on one line instead of stacked
  const key = `${e.agent}|${e.phase}|${e.note || ""}`;
  const same = e.phase === "fail" && [...tl.children].find((x) => x.dataset.key === key);
  if (same) { same.dataset.n = +(same.dataset.n || 1) + 1; same.querySelector(".x").textContent = ` ×${same.dataset.n}`; return; }
  const name = e.agent === "checker" && tl.querySelector('[data-agent="checker"]') ? "🧮 Recheck (code)" : AGENT[e.agent];
  if (e.agent === "checker" && e.phase === "done") tl.querySelectorAll('li.fail[data-agent="checker"]').forEach((x) => { x.className = "fixed"; x.title = "failed, then repaired and rechecked"; });
  const li = el("li", e.phase !== "fail" ? "ok" : e.agent === "examiner" ? "skipped" : "fail"); // the Examiner is optional: a failed review is skipped, not an error
  li.dataset.key = key; li.dataset.agent = e.agent;
  const head = el("span", "head", `${name} ${e.phase === "fail" ? "✗" : "✓"}`); head.append(el("span", "x"));
  li.append(head);
  // model family per step (full id in the tooltip and in the Nexus panel above)
  const bits = [e.served && `${e.served.split("-")[0]}${e.served.includes("ultrafast") ? " ⚡" : ""}`, e.ms && `${(e.ms / 1000).toFixed(1)} s`, e.tps && `${e.tps} tok/s`].filter(Boolean).join(" · ");
  if (bits) li.append(Object.assign(el("small", "meta", bits), { title: e.served || "" }));
  if (e.note) li.append(el("small", "note", e.note));
  tl.append(li);
}

function addResult(r, session) {
  const box = document.querySelector(`#col-${r.learner} .result`);
  const badge = el("p", `badge ${r.source}`, r.source === "agents" ? `✅ Ready in ${(r.ms / 1000).toFixed(1)} s · math verified` : `🛟 Safety net delivered · math verified`);
  if (r.source !== "agents") badge.append(el("small", "", r.reason));
  const last = el("div", "activity preview"); renderActivity(last, { ...r.spec, steps: r.spec.steps.slice(-1) }, { compact: true });
  const all = el("div", "activity preview"); renderActivity(all, r.spec, { compact: true });
  const more = el("details", "allSteps"); more.append(el("summary", "", `See all ${r.spec.steps.length} steps`), all);
  document.querySelector(`#col-${r.learner} .previewBox`).replaceChildren(el("p", "previewLabel", `The child will see · step ${r.spec.steps.length} of ${r.spec.steps.length}`), last, more);
  const approve = el("button", "btn", "Approve & send to tablet");
  approve.addEventListener("click", async () => {
    const a = await (await fetch("/api/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ session, learner: r.learner }) })).json();
    const link = el("a", "link", "📲 Open on the child's tablet"); link.href = a.url; link.target = "_blank";
    approve.replaceWith(link);
  });
  box.append(badge);
  document.querySelector(`#col-${r.learner} .approveBox`).replaceChildren(approve);
}

function nexusPanel(totalMs) {
  const by = {};
  for (const e of served) (by[e.served] ??= []).push(e.tps);
  const list = el("ul");
  for (const [m, t] of Object.entries(by).sort((a, b) => b[1].length - a[1].length)) {
    const med = t.sort((x, y) => x - y)[Math.floor(t.length / 2)];
    const uf = m.includes("ultrafast");
    const li = el("li", uf ? "uf" : "", ` — ${t.length} ${t.length === 1 ? "step" : "steps"}, median ${med} tok/s${uf ? " ⚡ Ultra-fast" : ""}`);
    li.prepend(el("b", "", m));
    list.append(li);
  }
  $("nexus").replaceChildren(el("h3", "", "Fireworks Nexus Auto picked the model for every step"), list);
  $("nexus").hidden = false;
}

// fastest activity built by the agents (a safety-net activity is instant, so it would read as 0.0 s)
const firstReady = (rs) => (Math.min(...(rs.some((x) => x.source === "agents") ? rs.filter((x) => x.source === "agents") : rs).map((x) => x.ms)) / 1000).toFixed(1);
const changeBtn = el("button", "linkBtn", "Change");
changeBtn.addEventListener("click", () => { document.body.classList.remove("boardMode"); $("s1").scrollIntoView(); });

$("go").addEventListener("click", async () => {
  const picked = learners.filter((l) => chosen.has(l.id));
  $("board").replaceChildren(...picked.map(column));
  // Board mode: fold steps 1-2 into one line so the whole build happens on one screen
  $("summary").replaceChildren(el("span", "", `Q${question.n ?? ""}: ${question.text} · ${picked.length} ${picked.length === 1 ? "child" : "children"}`), changeBtn);
  document.body.classList.add("boardMode"); window.scrollTo(0, 0);
  $("nexus").hidden = true; served.length = 0;
  $("go").disabled = true; $("goStatus").className = "status"; $("goStatus").textContent = "Agents are building one activity per child…";
  const t0 = performance.now();
  const tick = setInterval(() => { $("clock").textContent = ((performance.now() - t0) / 1000).toFixed(1); }, 100);
  try {
    const res = await fetch("/api/adapt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: question.text, fractions: question.fractions, learners: [...chosen], drill: $("drill").checked }) });
    if (!res.ok) throw new Error((await res.json()).error);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "", results = [], session = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        const type = chunk.match(/^event: (\w+)/m)?.[1], data = JSON.parse(chunk.match(/^data: (.*)$/m)?.[1] || "null");
        if (type === "agent") addEvent(data);
        if (type === "start") session = data.session;
        if (type === "result") { // show each child's activity the moment it is ready
          results.push(data); addResult(data, session);
          $("goStatus").textContent = `${results.length} of ${picked.length} ready · first in ${firstReady(results)} s`;
        }
        if (type === "done") {
          clearInterval(tick); $("clock").textContent = (data.ms / 1000).toFixed(1);
          const built = results.filter((r) => r.source === "agents").length;
          $("goStatus").className = "status done-strip";
          $("goStatus").replaceChildren(el("b", "", `✅ ${results.length} of ${results.length} ready · first in ${firstReady(results)} s, all in ${(data.ms / 1000).toFixed(1)} s`),
            el("span", "", `${built} built by the agents${built < results.length ? `, ${results.length - built} by the safety net` : ""} · every answer checked by code · approve each one to send it`));
          nexusPanel(data.ms);
        }
      }
    }
  } catch (err) {
    $("goStatus").textContent = `⚠️ ${err.message}`;
  } finally {
    clearInterval(tick); $("go").disabled = false;
  }
});
