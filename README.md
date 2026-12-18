# Second Bell

**When a lesson doesn't land for some children, the teacher photographs the worksheet, picks who didn't get it and why, and each child gets their own checked activity before the class moves on.**

Measured on 2026-12-16 at 04:00 Cairo (20 class runs over two worksheet questions, Fireworks Nexus Auto with Ultra-fast on): **4 personalised, math-verified activities in a median 7.1-7.2 s, every class under 12 s, 80 of 80 built by the agents.** From the worksheet photo to 4 checked activities, worksheet reading included: **median 9.7 s, 10 of 10 under 12 s** in one 10-run sample; an earlier sample the same afternoon, before the Examiner cap, measured 12.5 s and 5 of 10 (the gap is mostly which model Auto picked under load). Details and raw data: [`bench/RESULTS.md`](bench/RESULTS.md).

## How it works

```
photo ──► Reader ──► question + fractions
                         │
       for each child, in parallel (thinks in pictures · reads slowly · Egyptian Arabic · missing basics)
                         ▼
     Builder ──► Checker (code) ──► Examiner ──► Repair (≤2) ──► Checker (code)
                         │ fails, model down, or past 15 s
                         ▼
               safety-net template (always valid)
                         ▼
          teacher reviews ──► Approve ──► link for the child's tablet
                                                  └──► child finishes ──► board shows "✓ got it" or "⚠ check in"
```

| Agent | Who | Job |
|---|---|---|
| Reader | model | reads the worksheet photo into questions and fractions |
| Builder | model | writes a 3-6 step activity for one child, as a JSON spec |
| Checker | **code** | exact fraction math (cross-multiplication), step shapes, the last step must compare the class's own fractions |
| Examiner | model | reviews the activity as that child's teacher would (level, words, language) |
| Repair | model | fixes what the Checker and Examiner found, at most twice |
| Safety net | **code** | a deterministic activity that always passes the Checker |
| Teacher | **human** | nothing reaches a child without the teacher's Approve |

Activities are declarative JSON (`say`, `bars`, `choice`, `compare`) drawn by trusted code in `public/render.js`. No model-written code ever runs.

## Why speed matters here

Each child's chain is 3-5 model calls **in sequence**, so output speed adds up. The teacher has the minute while the class copies the next exercise. With Nexus Auto routing to `deepseek-v4p1-flash-1214-ultrafast` at a median 300-410 tok/s, the whole class is usually ready in 7-11 s (median build 7.1-10.9 s across samples). The Examiner runs with `reasoning_effort: "none"` (measured: median 9.8 s → 7.1 s, review failures 9 → 0). Normal-speed numbers will be added after the baseline run.

## Fireworks Nexus use

- Every model call goes to `POST https://api.fireworks.ai/inference/v1/chat/completions` with `model: "auto"` (Nexus Auto, open-weight models only). See `lib/llm.mjs`.
- The `x-firerouter-served-model` header records which model served each step; the teacher's screen shows it live in the "Fireworks Nexus Auto picked the model for every step" panel.

## Failure handling

- 15 s timeout per call, one retry on 429/5xx, no retry on 4xx (`lib/llm.mjs`). The optional Examiner review is cut at 5 s with no retry; the code checker still applies.
- Invalid or cut-off JSON is reported, never thrown.
- A child whose chain fails, can't be reached, or runs past the deadline gets the safety-net activity on time, with the reason shown.
- **Failure drill:** open the teacher page with `?demo` (or press D), tick "Failure drill" to cut the model for the first child and watch the safety net deliver.
- Server: body size limit, image type check, static files only from `public/` and `fixtures/`.

## Run it

Needs Node 22+. No dependencies.

```bash
npm test                 # 28 tests, offline
npm run start:mock       # http://localhost:5173 with a fake model, no key needed
FIREWORKS_API_KEY=... npm start          # real Nexus Auto
FIREWORKS_API_KEY=... npm run bench -- 10 mylabel
```

On macOS with the Nexus CLI signed in, the key is in the Keychain:
`FIREWORKS_API_KEY="$(security find-generic-password -s FireworksAI -a fireworks-api-key -w)" npm start`

## Limits

- Fractions only: comparing or matching two proper fractions with denominators up to 12.
- Sessions and approved activities live in memory; restarting the server clears them.
- No accounts: the student link is the only key to an activity.
- Arabic is Egyptian colloquial written by the model; it has not yet been reviewed by a teacher who is a native speaker.

## Measured vs not measured

- **Measured:** wall time, agent-built vs safety-net counts, served models and tokens per second (`bench/`).
- **Not measured yet:** the normal-speed baseline; learning outcomes with real children; teacher time saved in a real classroom.

## AI assistance

Built with Claude Code (Claude Opus) as the coding assistant. The app's own agents run on open-weight models through Fireworks Nexus Auto.

## License

MIT
