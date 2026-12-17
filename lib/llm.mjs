// One call to Fireworks Nexus Auto (`model: "auto"`), with timeout, one retry and JSON parsing.
// Returns { ok, json, text, ms, served, out, tps, error } and never throws.
export const NEXUS_URL = "https://api.fireworks.ai/inference/v1/chat/completions";

export async function callAuto(messages, { maxTokens = 3000, reasoningEffort, timeoutMs = 15000, retries = 1, fetchImpl = fetch, key = process.env.FIREWORKS_API_KEY } = {}) {
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const t0 = performance.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(NEXUS_URL, {
        method: "POST",
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: process.env.SB_MODEL || "auto", messages, max_tokens: maxTokens, reasoning_effort: reasoningEffort, temperature: 0.3, response_format: { type: "json_object" } }),
      });
      const ms = performance.now() - t0;
      const served = (res.headers.get("x-firerouter-served-model") || "").split("/").pop();
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        last = { ok: false, ms, served, status: res.status, error: `HTTP ${res.status}` };
        if (res.status === 429 || res.status >= 500) continue; // transient: retry
        return last;
      }
      const text = body.choices?.[0]?.message?.content ?? "";
      const out = body.usage?.completion_tokens ?? 0;
      const meta = { ms, served: served || String(body.model || "").split("/").pop(), out, tps: out / (ms / 1000) };
      const json = parseJsonLoose(text);
      return json ? { ok: true, json, text, ...meta } : { ok: false, text, ...meta, error: body.choices?.[0]?.finish_reason === "length" ? "model ran out of tokens" : "model returned invalid JSON" };
    } catch (e) {
      last = { ok: false, ms: performance.now() - t0, error: e.name === "AbortError" ? `timeout after ${timeoutMs} ms` : e.message };
    } finally {
      clearTimeout(timer);
    }
  }
  return last;
}

// Models sometimes wrap JSON in code fences or add a sentence around it: take the outermost object.
export function parseJsonLoose(text) {
  try { return JSON.parse(text); } catch {}
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}
