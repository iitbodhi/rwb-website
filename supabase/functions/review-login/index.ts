// RWB App: "review-login" Edge Function (setup file 126). Google Play's reviewer signs in with a username + password,
// without Google's phone approval. Opens only the one review account; every check is in review_login_check (SQL).
// POST { user, pass } → { token_hash } (one use), which the app swaps for a session with verifyOtp. Deploy with "Verify JWT" off.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: true });
  let b: { user?: unknown; pass?: unknown };
  try { b = await req.json(); } catch { return json({ error: "bad request" }, 400); }
  if (typeof b?.user !== "string" || typeof b?.pass !== "string" || b.user.length > 100 || b.pass.length > 100) return json({ error: "bad request" }, 400);
  const ok = await db.rpc("review_login_check", { p_user: b.user, p_pass: b.pass });
  if (ok.error) { console.error(ok.error.message); return json({ error: "server" }, 500); }
  if (!ok.data) return json({ error: "wrong" }, 401);
  const link = await db.auth.admin.generateLink({ type: "magiclink", email: String(ok.data) });
  const t = link.data?.properties?.hashed_token;
  if (link.error || !t) { console.error(link.error?.message); return json({ error: "server" }, 500); }
  return json({ token_hash: t });
});
