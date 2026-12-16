# Spike 1 results (2026-12-16, measured)

Chain per learner: Builder → code checker (exact fraction cross-multiplication, step shape) → Examiner → Repair (≤2). 4 learners in parallel (visual, slow reader, Egyptian Arabic, missing foundation). Question: "Why are 1/2 and 2/4 equivalent?". `model: "auto"` via `https://api.fireworks.ai/inference/v1/chat/completions` with the Nexus key. Script: `bench/run.mjs`; raw JSON in `bench/out/` (gitignored).

| Run | Wall time, 4 activities | Valid after checker |
|---|---|---|
| 1 | 11.2 s | 3/4 (Arabic failed step-count rule after 2 repairs) |
| 2 | 6.3 s | 4/4 |
| 3 | 9.8 s | 4/4 |

- **Nexus Auto already serves the Ultra-fast model:** most turns came back from `deepseek-v4p1-flash-1214-ultrafast` (no booster claimed yet); some from `glm-5p3`.
- Per-call wall-clock output speed (includes first-token time): Ultra-fast DeepSeek **~170-590 tok/s**; GLM 5.3 **~50-100 tok/s**. Steps served by GLM took 2.5-3.5 s for 140-320 tokens; Ultra-fast steps took 0.9-2.7 s for 400-1,200 tokens.
- Slowest chains were the ones where Auto routed a step to GLM, or that needed 2 repairs.
- Bugs to fix: Builder sometimes hits the 1,200-token cap (truncated JSON); Examiner hits its 400 cap.

Not yet measured: the same chain on standard (non-Ultra-fast) DeepSeek V4.1 Flash, which needs a named model, so the platform account (Nexus Pro only accepts `auto`); worksheet photo reading.

## Spike 2: 10 timed runs with Ultra-fast ON (2026-12-16 ~04:00 Cairo, "lucky drop" won: Ultra-fast until 02:00 Dec 17)
Token caps raised (Builder 2,000, Examiner 800, Examiner ≤3 short problems). Raw: `bench/out/run-1797386178725.json`.
- Wall time for 4 verified activities: **median 8.6 s** (min 6.0, max 11.6); **10/10 runs under 12 s**.
- Valid after checker: **38/40**.
- Served: `deepseek-v4p1-flash-1214-ultrafast` 107 calls, median **332 tok/s** (wall-clock incl. first token); `glm-5p3` 14 calls, median **74 tok/s**; `glm-5p3-flash` 1 call; 0 errors.
- Evidence screenshot (not in repo): `../evidence/2026-12-16-lucky-drop-ultrafast-on.png`.

**Baseline to run:** same script, same 10 runs, after 02:00 Dec 17 when the lucky drop ends and before any booster is enabled, so Auto serves standard DeepSeek V4.1 Flash. That gives the same-model comparison.

## Product benchmark: the real app chain, Ultra-fast ON (2026-12-16 ~04:08 Cairo)
`node bench/run.mjs 10 ultrafast-on` runs `lib/agents.mjs` (the code the app runs), question "Are 1/2 and 2/4 equivalent?", 4 learners in parallel. Raw: `bench/out/ultrafast-on-1797386916548.json`.
After fixes found by this bench (code-fenced JSON accepted, token caps raised, Examiner limited to 20-word problems):
- Wall time for 4 verified activities: **median 6.9 s** (min 6.0, max 9.2); **10/10 classes under 12 s**.
- **40/40** activities built by the agents and passing the code checker (0 needed the safety-net template).
- Served: `deepseek-v4p1-flash-1214-ultrafast` 109 of 111 calls, median **410 tok/s**; `glm-5p3` and `glm-5p3-flash` 1 call each.
- 3 Examiner replies hit their token cap; the chain carried on without that review (by design).

Baseline (Ultra-fast OFF) still to run with the same command and label `standard` after 02:00 Dec 17.
