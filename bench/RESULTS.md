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

## Second question + Examiner without hidden reasoning (2026-12-16 ~04:17 Cairo, Ultra-fast ON)
Found: DeepSeek V4.1 Flash spends 2,000-6,400 characters of hidden reasoning on a 3-item review, and sometimes hit the token cap with no answer. Nexus Auto accepts `reasoning_effort: "none"`; the Examiner now uses it (Builder and Repair keep reasoning).

| Run (10 classes × 4 children each) | Median | Max | Under 12 s | Built by agents | Examiner failed | Examiner found problems |
|---|---|---|---|---|---|---|
| 3/4 vs 2/3, Examiner with reasoning | 9.8 s | 17.3 s | 9/10 | 40/40 | 9/40 | 31/40 |
| 3/4 vs 2/3, Examiner `reasoning_effort: none` | **7.1 s** | **9.0 s** | **10/10** | 40/40 | **0/40** | 35/40 |
| 1/2 vs 2/4, Examiner `reasoning_effort: none` | **7.2 s** | 10.5 s | 10/10 | 40/40 | 1 failed call overall | - |

Raw: `bench/out/ultrafast-on-3v4-1797387246694.json`, `ultrafast-on-3v4-exnone-1797387385302.json`, `ultrafast-on-exnone-1797387464084.json`.
In the 3/4 vs 2/3 run with reasoning, the code Checker caught one Builder activity that said 2/3 is bigger than 3/4; Repair fixed it before the teacher saw it.

## Photo → ready at commit 926d20b, and Repair settings (2026-12-16 ~15:40 Cairo, US daytime, Ultra-fast ON)
`bench/run.mjs` now reads the sample worksheet photo first, so these times are **photo → 4 checked activities**. Question 3/4 vs 2/3, 10 runs each.

| Run | Build median | Build max | Photo → ready median | Photo → ready under 12 s | Built by agents | Worksheet read correctly | GLM-served calls |
|---|---|---|---|---|---|---|---|
| Before: Examiner uncapped (`head-ultrafast-3v4`) | 10.9 s | 20.8 s | 12.5 s | 5/10 | 39/40 | 10/10 | 17 |
| **Examiner capped at 5 s, no retry** (`head-excap-3v4`, shipped) | **7.9 s** | **9.0 s** | **9.7 s** | **10/10** (max 10.7 s) | **40/40** | 10/10 | 5 |
| Experiment: also Repair `reasoning_effort: none` | 6.6 s | 7.2 s | 8.4 s | 10/10 | 38/40 | 10/10 | 5 |
| Experiment: also Repair `reasoning_effort: low` | 7.0 s | 11.5 s | 8.7 s | 8/10 | 40/40 | 10/10 | 3 |

- The uncapped run's slowest class waited 14.8 s on one Examiner call (median Examiner call 1.5 s). The Examiner is optional, so it is now cut at 5 s; the code checker still applies. In the capped run, 1 of 40 reviews was skipped this way.
- **The cap explains only the worst class.** The other slow classes in the uncapped run (16.5, 13.0, 12.3 s build) came from steps Auto routed to GLM 5.3 (17 GLM calls vs 5 in the capped run, at ~75 vs ~310 tok/s) and from chains needing two repairs. Most of the 10.9 → 7.9 s difference is routing and load, not the cap. Quote both runs.
- Repair without reasoning was faster but sloppier: 7 chains needed a second repair, and 2 children got the safety-net activity. `low` was within run-to-run noise of the default, so Repair keeps its default reasoning (simpler; 2-3 of ~40 repair calls still hit the 3,000-token cap).
- Load varies a lot: the same code measured 7.1 s median at 04:00 Cairo and 10.9 s at 15:40. Compare runs taken close together.

## Each child timed separately, and the Builder's step count (2026-12-16 ~16:20 Cairo, Ultra-fast ON)
Each child's activity now goes to the teacher the moment it's ready (no waiting for the slowest child), so the bench records seconds per child. Question 3/4 vs 2/3, 10 runs each.

| Run | First child ready (median) | Per child, median: visual · reading · arabic · foundation | Slowest child (median / max) | Children needing 2 repairs | "needs 3-6 steps" check failures | Ultra-fast tok/s (median) |
|---|---|---|---|---|---|---|
| Before (`perchild-3v4`) | 7.3 s | 7.3 · 11.3 · 11.0 · 12.6 s | 14.8 / 22.1 s | 6/40 | 14 | 176 |
| Builder asked for 4-5 steps (`perchild-steps-3v4`) | **5.2 s** | **6.3 · 6.3 · 5.9 · 6.8 s** | **8.0 / 16.9 s** | 1/40 | 3 | 261 |

- Found by timing each child: the Builder often wrote 7-9 steps (5 of 16 Builder replies over 6, mostly "missing basics"), failing the code check and costing an extra Repair round (~3.4 s each). Asking for 4 or 5 steps in both the system and user message: 1 of 16 over 6 in a Builder-only check.
- Load also improved between the two runs (Ultra-fast median 176 → 261 tok/s), so not all of the gain is the prompt; the check-failure count (14 → 3) is the part the prompt explains.
- Still on every chain: the Examiner found something to fix in 36 of 37 reviews, so nearly every child gets one Repair round (Builder → Examiner → Repair ≈ 3 sequential model calls).
- 40/40 built by the agents in both runs.

## Latest Nexus Auto sample (2026-12-17 ~02:07 Cairo)

Question 3/4 vs 2/3, 10 runs, `model: "auto"`. Raw: `bench/out/after0200-3v4-1797466004918.json`. **This is the sample the README quotes.**
- Photo → 4 checked activities: **median 9.8 s, 8/10 under 12 s, slowest 14.3 s** (build median 8.0 s, read median 1.6 s, 10/10 worksheets read correctly).
- First child ready: median 5.5 s. Built by the agents: 40/40.
- Served: `deepseek-v4p1-flash-1214-ultrafast` 106 of 120 calls, median 268 tok/s; `glm-5p3` 14 calls, median 70 tok/s.

All photo → ready samples of the app on Nexus Auto, in order (experiments left out):

| Sample | Median | Under 12 s | Slowest |
|---|---|---|---|
| `head-ultrafast-3v4` | 12.5 s | 5/10 | 23.3 s |
| `head-excap-3v4` (Examiner capped) | 9.7 s | 10/10 | 10.7 s |
| `perchild-3v4` | 19.4 s | 0/10 | 24.4 s |
| `perchild-steps-3v4` (4-5 steps) | 11.2 s | 7/10 | 18.5 s |
| `after0200-3v4` (latest) | 9.8 s | 8/10 | 14.3 s |

## Standard vs Ultra-fast, same model (Dec 17, ~02:30 Cairo, Fireworks platform serverless)

Same app, same prompts, same worksheet (3/4 vs 2/3), 10 runs each. Only the model ID changes:
`accounts/fireworks/models/deepseek-v4p1-flash-1214` (Standard) vs `accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast`.
Run with `SB_MODEL=<id> node bench/run.mjs 10 <label> 3/4 2/3` and a platform key (Nexus Pro only accepts `auto`).

| | Standard | Ultra-fast |
|---|---|---|
| Photo → 4 checked activities (median) | 25.7 s | 4.5 s |
| Build only, after the photo is read (median) | 23.0 s | 3.7 s |
| Worksheet read (median) | 1.8 s | 0.5 s |
| Classes ready within 12 s | 0 / 10 | 10 / 10 |
| Activities built by agents | 39 / 40 | 40 / 40 |
| Median tokens/s | 114 (118 calls) | 615 (119 calls) |

Raw files: `bench/out/platform-standard-1797467162659.json`, `bench/out/platform-ultrafast-1797467215705.json`.
