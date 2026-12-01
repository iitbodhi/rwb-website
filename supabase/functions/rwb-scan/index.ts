// RWB App: "rwb-scan" Supabase Edge Function (Dec 2026, file 112).
// A rider takes a photo of a petrol bill / pump screen / bike dashboard / service bill; the app shrinks it (~250 KB JPEG)
// and sends it here. We ask Google Gemini (the free key Pookie already uses, private.config via chat_config) to read the
// numbers as JSON, check they make sense, and send them back. The app fills the form; the rider checks and saves.
// Nothing is stored: not the photo, not the answer. Only a count row in private.scan_log (scan_ok: 30/rider/day,
// 250/day for RWB) so Pookie's free Gemini quota stays safe. Deploy with Verify JWT OFF (scan_ok checks the member).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GEMINI = "https://generativelanguage.googleapis.com/v1beta";
const VERSION = "scan-2";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const N = { type: "NUMBER", nullable: true }, S = { type: "STRING", nullable: true };
const SCHEMA: Record<string, unknown> = {
  fuel: { type: "OBJECT", properties: { what: { type: "STRING", enum: ["fuel_bill", "pump_screen", "dashboard", "other"] },
    litres: N, amount: N, price_per_litre: N, date: S, odometer_km: N, trip_a_km: N, dte_km: N }, required: ["what"] },
  odo: { type: "OBJECT", properties: { what: { type: "STRING", enum: ["dashboard", "other"] }, odometer_km: N, trip_a_km: N, dte_km: N }, required: ["what"] },
  service: { type: "OBJECT", properties: { what: { type: "STRING", enum: ["service_bill", "other"] }, date: S, odometer_km: N, service_center: S, total_cost: N,
    items: { type: "ARRAY", items: { type: "STRING" } },
    parts: { type: "ARRAY", items: { type: "OBJECT", properties: { item: { type: "STRING" }, brand: S, spec: S }, required: ["item"] } } }, required: ["what"] },
};
const DASH = `A motorcycle dashboard (e.g. TVS Ronin): ODO = total km (whole number), TRIP A / TRIP B = trip km (one decimal), DTE / RANGE = km left.
Only fill a value you can clearly read on the screen; if TRIP B is shown and not TRIP A, leave trip_a_km null. Ignore speed, clock, gear and temperature.`;
const PROMPT: Record<string, (items: string[]) => string> = {
  fuel: () => `Read this photo for a motorcycle fuel log. It may be a petrol pump bill/receipt, the pump's display, or the bike's dashboard.
Bill or pump: litres (volume, may say Vol / Qty / Ltr), amount in rupees (Sale / Amount / Total ₹), price per litre (Rate), date of the fill (as YYYY-MM-DD; Indian bills write DD/MM/YYYY).
${DASH}
Use null for anything not visible. Never guess. what = what the photo shows.`,
  odo: () => `Read this motorcycle dashboard photo. ${DASH} Use null for anything not visible. Never guess.`,
  service: (items) => `Read this motorcycle service bill / job card. Give: date (YYYY-MM-DD; Indian bills write DD/MM/YYYY), odometer_km (km reading on the bill, often "KMS" / "Odometer"),
service_center (workshop or dealer name as printed), total_cost (final amount paid, in rupees).
items: what was done or replaced, using ONLY these exact names when they fit: ${items.join(" | ")}. Skip lines that fit none.
parts: for each item that is a part with a brand or grade printed (engine oil, oil filter, tyres, brake pads, battery, chain kit, spark plug...): item (one of the names above), brand (e.g. "TVS TRU4 Semi Synthetic", "Motul 7100 4T"), spec (e.g. "10W-30", "1.2 L", "110/70-17"). Leave brand null if not printed.
Use null / empty lists for anything not visible. Never guess.`,
};
const THINK = [{ thinkingBudget: 0 }, null];

async function ask(key: string, models: string[], kind: string, image: string, items: string[]) {
  const errs: string[] = [];
  for (const model of models) for (const t of THINK) {
    const gc: Record<string, unknown> = { temperature: 0, maxOutputTokens: 1200, responseMimeType: "application/json", responseSchema: SCHEMA[kind] };
    if (t) gc.thinkingConfig = t;
    try {
      const r = await fetch(`${GEMINI}/models/${model}:generateContent`, { method: "POST", signal: AbortSignal.timeout(25000),
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ inlineData: { mimeType: "image/jpeg", data: image } }, { text: PROMPT[kind](items) }] }], generationConfig: gc }) });
      const body = await r.text();
      if (!r.ok) { errs.push(`${model} ${r.status}: ${body.replace(/\s+/g, " ").slice(0, 140)}`); if (r.status === 400 && t) continue; break; }
      const txt = (JSON.parse(body).candidates?.[0]?.content?.parts || []).map((p: { text?: string; thought?: boolean }) => p.thought ? "" : p.text || "").join("");
      return { data: JSON.parse(txt.replace(/^```(json)?|```$/g, "").trim()), model };
    } catch (e) { errs.push(`${model}: ${String(e).slice(0, 100)}`); break; }
  }
  throw new Error(errs.join(" · "));
}

/* keep only sensible values */
const num = (v: unknown, lo: number, hi: number, dp = 2) => { if (v == null || String(v).trim() === "") return null; const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^\d.]/g, "")); return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 10 ** dp) / 10 ** dp : null; };
const day = (v: unknown) => { const m = String(v ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return null; const d = new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`);
  const now = Date.now() + 864e5; return isNaN(+d) || +d > now || +d < now - 3 * 365 * 864e5 ? null : `${m[1]}-${m[2]}-${m[3]}`; };
const txt = (v: unknown, max = 120) => { const s = String(v ?? "").replace(/\s+/g, " ").trim(); return s && s.toLowerCase() !== "null" ? s.slice(0, max) : null; };

function clean(kind: string, d: Record<string, unknown>, items: string[]) {
  const out: Record<string, unknown> = { what: d.what || "other" };
  if (kind === "fuel" || kind === "odo") {
    out.odometer_km = num(d.odometer_km, 1, 2_000_000, 0);
    out.trip_a_km = num(d.trip_a_km, 0.1, 99_999, 1);
    out.dte_km = num(d.dte_km, 0, 999, 0);
  }
  if (kind === "fuel") {
    let l = num(d.litres, 0.1, 99, 2); const a = num(d.amount, 1, 100_000, 2), p = num(d.price_per_litre, 50, 250, 2);
    if (!l && a && p) l = Math.round(a / p * 100) / 100;
    if (l && a && (a / l < 50 || a / l > 250)) l = null;   /* the litres and ₹ don't go together: don't trust the litres */
    Object.assign(out, { litres: l, amount: a, date: day(d.date) });
  }
  if (kind === "service") {
    const ok = new Set(items);
    Object.assign(out, { date: day(d.date), odometer_km: num(d.odometer_km, 1, 2_000_000, 0), service_center: txt(d.service_center), total_cost: num(d.total_cost, 1, 500_000, 0),
      items: [...new Set((Array.isArray(d.items) ? d.items : []).map((x) => String(x)).filter((x) => ok.has(x)))],
      parts: (Array.isArray(d.parts) ? d.parts : []).map((p: Record<string, unknown>) => ({ item: String(p?.item ?? ""), brand: txt(p?.brand, 60), spec: txt(p?.spec, 60) })).filter((p) => ok.has(p.item) && (p.brand || p.spec)) });
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method === "GET") return json({ ok: true, version: VERSION });
  const input = await req.json().catch(() => ({})) as { kind?: string; image?: string; items?: string[] };
  const kind = String(input.kind || "");
  let image = String(input.image || "");
  /* self-test (Claude/admins): a one-time key made in SQL (private.scan_tests, 30 min) + a sample photo from this repo */
  const test = typeof (input as Record<string, unknown>).test_key === "string" ? String((input as Record<string, unknown>).test_key) : "";
  if (test) {
    const server0 = createClient(SB_URL, SERVICE, { auth: { persistSession: false } });
    const ok = await server0.rpc("scan_test_ok", { p_key: test });
    const url = String((input as Record<string, unknown>).image_url || "");
    if (ok.error || !ok.data || !url.startsWith("https://raw.githubusercontent.com/iitbodhi/rwb-website/")) return json({ error: "Test not allowed." }, 403);
    const b = new Uint8Array(await (await fetch(url)).arrayBuffer()); let bin = ""; for (let i = 0; i < b.length; i += 8192) bin += String.fromCharCode(...b.subarray(i, i + 8192));
    image = btoa(bin);
  }
  if (!SCHEMA[kind]) return json({ error: "Unknown scan." }, 400);
  if (!image || image.length > 2_000_000 || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) return json({ error: "That photo couldn't be read. Please try another one." }, 400);
  const items = (Array.isArray(input.items) ? input.items : []).map((x) => String(x).slice(0, 60)).slice(0, 60);

  const asUser = createClient(SB_URL, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const gate = test ? { data: 0, error: null } : await asUser.rpc("scan_ok");
  if (gate.error) return json({ error: /members only/i.test(gate.error.message) ? "Please sign in again." : gate.error.message }, 403);

  const server = createClient(SB_URL, SERVICE, { auth: { persistSession: false } });
  const cfg = (await server.rpc("chat_config")).data || {};
  if (!cfg.key) return json({ error: "Photo reading isn't set up yet. Please type the details." }, 503);
  const models = String(cfg.scan_models || cfg.models || "gemini-flash-latest,gemini-flash-lite-latest").split(",").map((x) => x.trim()).filter(Boolean);
  try {
    const { data, model } = await ask(cfg.key, models, kind, image, items);
    const fields = clean(kind, data || {}, items);
    console.log(JSON.stringify({ v: VERSION, kind, model, found: Object.keys(fields).filter((k) => fields[k] != null && !(Array.isArray(fields[k]) && !(fields[k] as unknown[]).length)) }));
    return json({ fields, left: gate.data, ...(test ? { raw: data, model } : {}) });
  } catch (e) {
    console.log(JSON.stringify({ v: VERSION, kind, error: String(e).slice(0, 400) }));
    return json({ error: /429|quota|exhaust/i.test(String(e)) ? "Photo reading is busy right now. Please type the details." : "Couldn't read that photo. Please try again or type the details." }, 502);
  }
});
