import { createClient } from "npm:@supabase/supabase-js@2.120.0";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
function secretKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const key = keys.default ?? Object.values(keys)[0];
  if (typeof key !== "string" || !key) throw new Error("Missing server secret.");
  return key;
}
const db = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), { auth: { autoRefreshToken: false, persistSession: false } });
function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } }); }
function randomToken() {
  const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
  let raw = ""; for (const value of bytes) raw += String.fromCharCode(value);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function digest(value: string) {
  const result = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(result), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Kaedah tidak disokong." }, 405);
  try {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "Log masuk staf diperlukan." }, 401);
    const { data: auth, error: authError } = await db.auth.getUser(jwt);
    if (authError || !auth.user) return json({ error: "Sesi staf tidak sah." }, 401);
    const { data: profile } = await db.from("profiles").select("access_enabled").eq("id", auth.user.id).maybeSingle();
    if (profile?.access_enabled !== true) return json({ error: "Akses pengurusan tidak dibenarkan." }, 403);
    const body = await req.json().catch(() => null);
    const campId = typeof body?.camp_id === "string" ? body.camp_id : "";
    const participantId = typeof body?.participant_id === "string" ? body.participant_id : "";
    if (!campId || !participantId) return json({ error: "ID kem dan peserta diperlukan." }, 400);
    const { data: link } = await db.from("camp_participants").select("id").eq("camp_id", campId)
      .eq("participant_id", participantId).eq("registration_status", "active").maybeSingle();
    if (!link) return json({ error: "Peserta tidak didaftarkan secara aktif dalam kem." }, 404);
    const [person, camp] = await Promise.all([
      db.from("participants").select("full_name,participant_code").eq("id", participantId).maybeSingle(),
      db.from("camps").select("camp_name,camp_code").eq("id", campId).maybeSingle(),
    ]);
    if (!person.data || !camp.data) return json({ error: "Maklumat peserta atau kem tidak ditemui." }, 404);
    const token = randomToken();
    const { error } = await db.from("participant_qr_tokens").upsert({
      camp_id: campId, participant_id: participantId, token_hash: await digest(token),
      issued_by: auth.user.id, issued_at: new Date().toISOString(), revoked_at: null,
    }, { onConflict: "camp_id,participant_id" });
    if (error) { console.error(error.message); return json({ error: "QR gagal dijana." }, 500); }
    return json({ token, participant: person.data, camp: camp.data });
  } catch (error) {
    console.error(error); return json({ error: "Ralat semasa menjana QR." }, 500);
  }
});
