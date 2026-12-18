// Second Bell server: static teacher/student pages + the agent API (Node standard library only).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { callAuto } from "./lib/llm.mjs";
import { mockLlm } from "./lib/mock.mjs";
import { LEARNERS, readWorksheet, targetOf, adaptClass } from "./lib/agents.mjs";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };
const MAX_BODY = 8 * 1024 * 1024; // a phone photo as a data URL

export function makeServer({ llm = process.env.SECOND_BELL_MOCK ? mockLlm() : callAuto, deadlineMs = Number(process.env.SECOND_BELL_DEADLINE_MS || 15000) } = {}) {
  const approved = new Map(); // id -> { spec, learner, question }
  const sessions = new Map(); // session -> { question, results }

  const json = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error("body too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || "{}")); } catch { reject(new Error("invalid JSON body")); } });
    req.on("error", reject);
  });

  async function staticFile(res, path) {
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(join(ROOT, "public")) && !file.startsWith(join(ROOT, "fixtures"))) return json(res, 404, { error: "not found" });
    try { const data = await readFile(file); res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream" }); res.end(data); }
    catch { json(res, 404, { error: "not found" }); }
  }

  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    try {
      if (req.method === "GET" && url.pathname === "/api/learners") return json(res, 200, LEARNERS.map(({ id, label, language }) => ({ id, label, language })));

      if (req.method === "POST" && url.pathname === "/api/read") {
        const { image } = await readBody(req);
        if (typeof image !== "string" || !/^data:image\/(png|jpe?g|webp);base64,/.test(image)) return json(res, 400, { error: "send a PNG, JPEG or WebP photo" });
        const r = await readWorksheet(image, llm);
        if (!r.ok) return json(res, 502, { error: `could not read the worksheet: ${r.error}` });
        return json(res, 200, { questions: r.questions.map((q) => ({ ...q, supported: !!targetOf(q) })), served: r.meta.served, ms: Math.round(r.meta.ms) });
      }

      if (req.method === "POST" && url.pathname === "/api/adapt") {
        const { question, fractions, learners, drill } = await readBody(req);
        const target = targetOf({ fractions });
        if (typeof question !== "string" || !target) return json(res, 400, { error: "Second Bell supports questions that compare two fractions (denominators 1-12)." });
        const chosen = Array.isArray(learners) && learners.length ? LEARNERS.filter((l) => learners.includes(l.id)) : LEARNERS;
        const session = randomUUID();
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
        let open = true; req.on("close", () => { open = false; });
        const send = (type, data) => { if (open) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`); };
        const done = new Set();
        const results = []; // filled as each child finishes, so an early activity can be approved at once
        sessions.set(session, { question, results });
        send("start", { session });
        const out = await adaptClass({
          question, target, learners: chosen, deadlineMs, llm, cut: drill ? chosen[0].id : null,
          emit: (e) => { if (!done.has(e.learner)) { send("agent", e); if (e.agent === "fallback") done.add(e.learner); } },
          onResult: (r) => { done.add(r.learner); results.push(r); send("result", r); },
        });
        send("done", { session, ms: out.ms });
        return res.end();
      }

      if (req.method === "POST" && url.pathname === "/api/approve") {
        const { session, learner } = await readBody(req);
        const r = sessions.get(session)?.results.find((x) => x.learner === learner);
        if (!r) return json(res, 404, { error: "unknown session or learner" });
        const id = randomUUID().slice(0, 8);
        approved.set(id, { spec: r.spec, learner, question: sessions.get(session).question });
        return json(res, 200, { id, url: `/s.html?id=${id}` });
      }

      // The tablet reports how the child did, so the teacher knows who still needs help.
      const done = url.pathname.match(/^\/api\/activity\/([\w-]+)\/result$/);
      if (req.method === "POST" && done) {
        const a = approved.get(done[1]);
        if (!a) return json(res, 404, { error: "activity not found" });
        const { wrong, lastFirstTry } = await readBody(req);
        if (!Number.isInteger(wrong) || wrong < 0 || typeof lastFirstTry !== "boolean") return json(res, 400, { error: "wrong (integer >= 0) and lastFirstTry (boolean) are required" });
        a.result = { wrong, lastFirstTry, understood: lastFirstTry && wrong <= 1 };
        return json(res, 200, a.result);
      }

      const m = url.pathname.match(/^\/api\/activity\/([\w-]+)$/);
      if (req.method === "GET" && m) return approved.has(m[1]) ? json(res, 200, approved.get(m[1])) : json(res, 404, { error: "activity not found" });

      if (req.method === "GET") return staticFile(res, url.pathname === "/" ? "public/index.html" : url.pathname.startsWith("/fixtures/") ? url.pathname : join("public", url.pathname));
      json(res, 404, { error: "not found" });
    } catch (e) {
      if (!res.headersSent) json(res, 400, { error: e.message });
      else res.end();
    }
  });
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  if (!process.env.SECOND_BELL_MOCK && !process.env.FIREWORKS_API_KEY) { console.error("Set FIREWORKS_API_KEY (a Nexus key) or run with SECOND_BELL_MOCK=1."); process.exit(1); }
  const port = Number(process.env.PORT || 5173);
  makeServer().listen(port, () => console.log(`Second Bell on http://localhost:${port}${process.env.SECOND_BELL_MOCK ? " (mock models)" : " (Nexus Auto)"}`));
}
