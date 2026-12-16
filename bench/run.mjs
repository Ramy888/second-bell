// Benchmark the real product chain (lib/agents.mjs) through Nexus Auto.
// Usage: FIREWORKS_API_KEY=... node bench/run.mjs [runs=10] [label]
// Writes bench/out/<label>-<time>.json and prints a summary. Every number it prints is measured.
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { adaptClass, readWorksheet } from "../lib/agents.mjs";

// each run starts from the sample worksheet photo, so the time is photo -> 4 checked activities
const photo = "data:image/png;base64," + readFileSync(new URL("../fixtures/worksheet-1.png", import.meta.url)).toString("base64");

if (!process.env.FIREWORKS_API_KEY) throw new Error("FIREWORKS_API_KEY missing");
const runs = Number(process.argv[2] || 10);
const label = process.argv[3] || "run";
// optional: node bench/run.mjs 10 label 3/4 2/3
const [fa = "1/2", fb = "2/4"] = process.argv.slice(4);
const target = { a: fa.split("/").map(Number), b: fb.split("/").map(Number) };
const question = fa === "1/2" && fb === "2/4" ? "Are 1/2 and 2/4 equivalent fractions? Explain why." : `Which is bigger: ${fa} or ${fb}?`;
const DEADLINE = 12000; // the classroom moment we promise; measured against it, not enforced here
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

const all = [];
for (let r = 0; r < runs; r++) {
  const events = [];
  const t0 = performance.now();
  const read = await readWorksheet(photo);
  const readMs = performance.now() - t0;
  const out = await adaptClass({ question, target, deadlineMs: 60000, emit: (e) => events.push(e) });
  all.push({ run: r, ms: out.ms, readMs, readOk: read.ok && read.questions.length === 3, readServed: read.meta?.served, results: out.results.map(({ learner, source, ms, repairs, reason }) => ({ learner, source, ms, repairs, reason })), events });
  console.log(`run ${r}: read ${(readMs / 1000).toFixed(1)} s · ${out.results.map((x) => `${x.learner} ${(x.ms / 1000).toFixed(1)} s${x.source === "agents" ? "" : " (safety net)"}`).join(" · ")} · ${out.results.filter((x) => x.source === "agents").length}/4 by agents`);
}

const calls = all.flatMap((r) => r.events.filter((e) => e.served && e.phase !== "start"));
const by = {};
for (const c of calls) (by[c.served] ??= []).push(c);
const summary = {
  label, runs, when: new Date().toISOString(),
  medianClassSeconds: +(median(all.map((r) => r.ms)) / 1000).toFixed(1),
  minClassSeconds: +(Math.min(...all.map((r) => r.ms)) / 1000).toFixed(1),
  maxClassSeconds: +(Math.max(...all.map((r) => r.ms)) / 1000).toFixed(1),
  medianReadSeconds: +(median(all.map((r) => r.readMs)) / 1000).toFixed(1),
  readsCorrect: `${all.filter((r) => r.readOk).length}/${runs}`,
  medianPhotoToReadySeconds: +(median(all.map((r) => r.readMs + r.ms)) / 1000).toFixed(1),
  // each child's activity is shown the moment it is ready, so time per child matters, not only the slowest
  medianFirstReadySeconds: +(median(all.map((r) => Math.min(...r.results.map((x) => x.ms)))) / 1000).toFixed(1),
  medianSecondsPerChild: Object.fromEntries(all[0].results.map(({ learner }) => [learner, +(median(all.map((r) => r.results.find((x) => x.learner === learner).ms)) / 1000).toFixed(1)])),
  maxSecondsPerChild: Object.fromEntries(all[0].results.map(({ learner }) => [learner, +(Math.max(...all.map((r) => r.results.find((x) => x.learner === learner).ms)) / 1000).toFixed(1)])),
  classesWithin12s: `${all.filter((r) => r.ms <= DEADLINE).length}/${runs}`,
  activitiesByAgents: `${all.flatMap((r) => r.results).filter((x) => x.source === "agents").length}/${runs * 4}`,
  models: Object.fromEntries(Object.entries(by).map(([m, c]) => [m, { calls: c.length, medianTokPerSec: median(c.map((x) => x.tps)) }])),
  failedCalls: all.flatMap((r) => r.events).filter((e) => e.phase === "fail" && e.agent !== "checker").length,
};
console.log(JSON.stringify(summary, null, 2));
mkdirSync(new URL("./out/", import.meta.url), { recursive: true });
writeFileSync(new URL(`./out/${label}-${Date.now()}.json`, import.meta.url), JSON.stringify({ summary, all }, null, 2));
