// Teacher screen: photo -> question -> learners -> live agent board -> approve -> student links.
import { renderActivity } from "/render.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const AGENT = { builder: "🛠️ Builder", checker: "🧮 Math check (code)", examiner: "🔍 Examiner", repair: "🩹 Repair", fallback: "🛟 Safety net (code)" };

let question = null;
const learners = await (await fetch("/api/learners")).json();
// Made-up demo names, so the teacher sees children rather than categories (no real child data anywhere).
const NAMES = { visual: "Omar", reading: "Mariam", arabic: "Youssef", foundation: "Nour" };
for (const l of learners) l.name = NAMES[l.id] || l.label;
const chosen = new Set(learners.map((l) => l.id));
for (const l of learners) {
  const c = el("button", "chip on"); c.append(el("b", "", l.name), ` · ${l.label}`);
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

// Every child's column has the same five slots in the same order, so columns compare row by row.
const SLOTS = [["builder", "🛠️ Builder"], ["check", "🧮 Math check (code)"], ["examiner", "🔍 Examiner"], ["repair", "🩹 Repair"], ["recheck", "🧮 Recheck (code)"]];
function column(l) {
  const col = el("article", "col"); col.id = `col-${l.id}`;
  const tl = el("ol", "timeline");
  for (const [slot, name] of SLOTS) {
    const li = el("li", "pending"); li.dataset.slot = slot;
    li.append(el("span", "head", name), el("span", "mark"), el("small", "meta"), el("div", "note"));
    tl.append(li);
  }
  const h = el("h3", "", l.name); h.append(el("small", "need", l.label));
  col.append(h, el("div", "result"), tl, el("div", "previewBox"), el("div", "approveBox"));
  return col;
}

function set(li, cls, mark, meta = "", note = "", more = []) {
  li.className = cls;
  li.querySelector(".mark").textContent = mark;
  li.querySelector(".meta").textContent = meta;
  const n = li.querySelector(".note"); n.replaceChildren(...(note ? [note] : []));
  if (more.length) { const d = el("details"); d.append(el("summary", "", `+${more.length} more`), ...more.map((m) => el("div", "", m))); n.append(d); }
}

const served = [];
function addEvent(e) {
  const col = document.getElementById(`col-${e.learner}`);
  if (!col) return;
  if (e.served) served.push(e);
  const st = col.dataset, slot = (s) => col.querySelector(`[data-slot="${s}"]`);
  const rate = e.out && e.out < 100 ? `short reply, ${e.out} tokens` : e.tps && `${e.tps} tok/s`; // tok/s on a tiny reply is mostly time to first token
  const meta = [e.served && e.served.split("-")[0], e.ms && `${(e.ms / 1000).toFixed(1)} s`, rate].filter(Boolean).join(" · ");
  if (e.phase === "start" && e.agent !== "fallback") {
    if (e.agent === "repair") st.repairing = "1";
    return set(slot(e.agent), "run", e.agent === "repair" && e.note !== "round 1" ? `working… (${e.note})` : "working…");
  }
  if (e.agent === "builder") return e.phase === "fail" ? set(slot("builder"), "fail", "✕", meta, e.error) : set(slot("builder"), "ok", "✓", meta);
  if (e.agent === "checker") {
    const s = slot(st.repairing ? "recheck" : "check");
    if (e.phase === "done") return set(s, "ok", st.repairing && st.needFix ? "✓ fixed" : "✓");
    if (slot("builder").className === "fail" && !st.repairing) return set(s, "skipped", "skipped"); // nothing to check: the Builder row says why
    if (e.note === "no activity") return set(s, "skipped", "skipped"); // nothing to check: the Builder row says why
    st.needFix = "1";
    return set(s, "fail", "✕", "", e.note);
  }
  if (e.agent === "examiner") {
    if (e.phase === "fail") return set(slot("examiner"), "skipped", "skipped", meta, e.note);
    const notes = e.note && e.note !== "no problems" ? e.note.split(" | ") : [];
    if (!notes.length) return set(slot("examiner"), "ok", "✓ no problems", meta);
    st.needFix = "1";
    return set(slot("examiner"), "issue", `${notes.length} ${notes.length === 1 ? "issue" : "issues"} → Repair`, meta, notes[0], notes.slice(1));
  }
  if (e.agent === "repair") {
    st.repairs = +(st.repairs || 0) + 1;
    const n = st.repairs > 1 ? (e.phase === "fail" ? ` failed ${+st.repairs === 2 ? "twice" : `${st.repairs} times`}` : ` ×${st.repairs}`) : "";
    const same = e.error && slot("builder").querySelector(".note").textContent === e.error;
    return e.phase === "fail" ? set(slot("repair"), "fail", `✕${n}`, meta, same ? `tried again: same error` : e.error) : set(slot("repair"), "ok", `✓${n}`, meta);
  }
  if (e.agent === "fallback") {
    // steps that never got an activity fold into one muted line, so the column reads: failed → retried → safety net
    const idle = [...col.querySelectorAll(".timeline li.pending, .timeline li.run, .timeline li.skipped")];
    if (idle.length) {
      const names = idle.map((li) => li.querySelector(".head").textContent.replace(/^\S+\s/, "").replace(" (code)", ""));
      idle.forEach((li) => li.remove());
      const sk = el("li", "skipped"); sk.dataset.slot = "skipped";
      sk.append(el("span", "head", `Skipped: ${names.join(" · ")}`), el("span", "mark"), el("small", "meta"), el("div", "note", "the safety-net template was checked by code in advance"));
      col.querySelector(".timeline").append(sk);
    }
    const li = el("li", "safety"); li.dataset.slot = "fallback";
    li.append(el("span", "head", "🛟 Safety net (code)"), el("span", "mark", "✓ delivered"), el("small", "meta"), el("div", "note"));
    col.querySelector(".timeline").append(li);
  }
}

function addResult(r, session) {
  const box = document.querySelector(`#col-${r.learner} .result`);
  document.querySelectorAll(`#col-${r.learner} .timeline li.pending`).forEach((li) => set(li, "skipped", "not needed"));
  const badge = el("p", `badge ${r.source}`, r.source === "agents" ? `✅ Ready in ${(r.ms / 1000).toFixed(1)} s · math verified` : `🛟 Safety net · math verified`);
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
    // Wait for the tablet's report: did the child understand, or does the teacher need to step in?
    const poll = setInterval(async () => {
      const res = (await (await fetch(`/api/activity/${a.id}`)).json()).result;
      if (!res) return;
      clearInterval(poll);
      const n = NAMES[r.learner], tries = res.wrong === 1 ? "1 wrong try" : `${res.wrong} wrong tries`;
      // the result takes the link's place: one line, so the board still fits one screen
      link.replaceWith(el("p", `childStatus ${res.understood ? "ok" : "help"}`, res.understood ? `✓ ${n} got it${res.wrong ? ` · ${tries}` : " first try"}` : `⚠ Check in with ${n} · ${tries}`));
    }, 2000);
  });
  box.append(badge);
  document.querySelector(`#col-${r.learner} .approveBox`).replaceChildren(approve);
}

function nexusPanel(totalMs) {
  const by = {};
  for (const e of served) (by[e.served] ??= []).push(e.tps);
  const tiles = el("div", "tiles");
  for (const [m, t] of Object.entries(by).sort((a, b) => b[1].length - a[1].length)) {
    const med = t.sort((x, y) => x - y)[Math.floor(t.length / 2)];
    const uf = m.includes("ultrafast");
    const tile = el("div", `tile${uf ? " uf" : ""}`);
    const info = el("div", "info");
    const short = Object.assign(el("span", "model", m.replace(/-ultrafast$/, "").replace(/-\d{4}$/, "")), { title: m }); // full id on hover; the badge says Ultra-fast
    info.append(short, el("small", "", `median of ${t.length} ${t.length === 1 ? "step" : "steps"}`));
    if (uf) info.querySelector("small").append(" ", el("span", "ufBadge", "⚡ Ultra-fast"));
    tile.append(el("b", "", `${med} tok/s`), info);
    tiles.append(tile);
  }
  $("nexus").replaceChildren(el("h3", "", "Fireworks Nexus Auto picked the model for every step"), tiles);
  $("nexus").hidden = false;
}

// fastest activity built by the agents (a safety-net activity is instant, so it would read as 0.0 s)
const firstReady = (rs) => (Math.min(...(rs.some((x) => x.source === "agents") ? rs.filter((x) => x.source === "agents") : rs).map((x) => x.ms)) / 1000).toFixed(1);
const changeBtn = el("button", "linkBtn", "Change");
changeBtn.addEventListener("click", () => { document.body.classList.remove("boardMode"); document.querySelector("#s3 h2 .t").textContent = "Ring the second bell"; document.querySelector("#s3 h2 .n").textContent = "3"; $("s1").scrollIntoView(); });

$("go").addEventListener("click", async () => {
  const picked = learners.filter((l) => chosen.has(l.id));
  $("go").classList.remove("again");
  $("board").replaceChildren(...picked.map(column));
  // Board mode: fold steps 1-2 into one line so the whole build happens on one screen
  const mini = Object.assign(el("img", "miniThumb"), { src: $("thumb").src, alt: "Worksheet photo" });
  $("summary").replaceChildren(mini, el("span", "q", `✓ Q${question.n ?? ""}: ${question.text}`), ...picked.map((l) => el("span", "miniChip", `✓ ${l.name}`)), changeBtn);
  document.body.classList.add("boardMode"); window.scrollTo(0, 0);
  document.querySelector("#s3 h2 .t").textContent = "Activities ready";
  document.querySelector("#s3 h2 .n").textContent = "✓"; // a lone "3" read as "3 activities ready"
  $("nexus").hidden = true; served.length = 0;
  $("go").disabled = true; $("goStatus").className = "status"; $("goStatus").textContent = "Agents are building one activity per child…";
  const t0 = performance.now();
  document.querySelector(".clock").classList.remove("idle");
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
          $("go").textContent = "🔔 Build again"; $("go").classList.add("again"); // Approve is now the teacher's next step
        }
      }
    }
  } catch (err) {
    $("goStatus").textContent = `⚠️ ${err.message}`;
  } finally {
    clearInterval(tick); $("go").disabled = false;
  }
});

// Presenter controls stay off the teacher's page: open with ?demo or press D.
const showDrill = () => { $("drill").closest("label").hidden = false; };
if (new URLSearchParams(location.search).has("demo")) showDrill();
addEventListener("keydown", (e) => { if (e.key.toLowerCase() === "d" && !e.target.closest("input, textarea")) showDrill(); });
$("drill").addEventListener("change", () => { $("drillTag").hidden = !$("drill").checked; });
