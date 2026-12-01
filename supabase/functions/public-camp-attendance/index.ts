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
async function digest(value: string) {
  const result = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(result), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function localClock(zone: string) {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  return { date: values.year + "-" + values.month + "-" + values.day, minute: Number(values.hour) * 60 + Number(values.minute) };
}
function timeMinutes(value: string | null) {
  if (!value) return null;
  const parts = /^(\d{2}):(\d{2})/.exec(value);
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) : null;
}
function windowFor(session: { session_date: string; start_time: string | null }, config: any) {
  const now = localClock(config.timezone);
  const start = timeMinutes(session.start_time);
  if (start === null) return { open: false, reason: "Masa sesi belum ditetapkan oleh urus setia." };
  if (now.date !== session.session_date) return { open: false, reason: "Kehadiran hanya boleh disahkan pada tarikh sesi." };
  if (now.minute < start - config.window_before_minutes) return { open: false, reason: "Pengesahan kehadiran belum dibuka." };
  if (now.minute > start + config.window_after_minutes) return { open: false, reason: "Tempoh pengesahan sesi ini telah tamat." };
  return { open: true, reason: "Sesi dibuka untuk pengesahan kehadiran." };
}
function metres(lat1: number, lon1: number, lat2: number, lon2: number) {
  const rad = (v: number) => v * Math.PI / 180, r = 6371000;
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
async function identityFor(token: string) {
  const { data: record } = await db.from("participant_qr_tokens").select("camp_id,participant_id")
    .eq("token_hash", await digest(token)).is("revoked_at", null).maybeSingle();
  if (!record) return { error: "QR tidak sah atau telah dibatalkan.", status: 404 };
  const [link, person, camp, config] = await Promise.all([
    db.from("camp_participants").select("registration_status").eq("camp_id", record.camp_id).eq("participant_id", record.participant_id).maybeSingle(),
    db.from("participants").select("full_name").eq("id", record.participant_id).maybeSingle(),
    db.from("camps").select("camp_name,start_date,end_date,location").eq("id", record.camp_id).maybeSingle(),
    db.from("camp_checkin_config").select("center_lat,center_lng,radius_m,max_accuracy_m,window_before_minutes,window_after_minutes,timezone").eq("camp_id", record.camp_id).maybeSingle(),
  ]);
  if (link.data?.registration_status !== "active" || !person.data || !camp.data) return { error: "Pendaftaran peserta tidak aktif.", status: 403 };
  if (!config.data) return { error: "Tetapan lokasi kem belum tersedia.", status: 503 };
  return { record, person: person.data, camp: camp.data, config: config.data };
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Kaedah tidak disokong." }, 405);
  try {
    const body = await req.json().catch(() => null);
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    if (token.length < 32 || token.length > 128) return json({ error: "QR tidak sah." }, 400);
    if (body?.action !== "lookup" && body?.action !== "checkin") return json({ error: "Tindakan tidak disokong." }, 400);
    const identity = await identityFor(token);
    if ("error" in identity) return json({ error: identity.error }, identity.status);
    const { record, person, camp, config } = identity;

    if (body.action === "lookup") {
      const [sessions, marks] = await Promise.all([
        db.from("training_sessions").select("id,session_title,session_date,start_time,status").eq("camp_id", record.camp_id)
          .order("session_date", { ascending: true }).order("start_time", { ascending: true }),
        db.from("attendance").select("session_id,marked_at").eq("camp_id", record.camp_id).eq("participant_id", record.participant_id),
      ]);
      if (sessions.error || marks.error) return json({ error: "Jadual atau kehadiran gagal dimuatkan." }, 500);
      const byId = new Map((marks.data ?? []).map((row) => [row.session_id, row.marked_at]));
      return json({
        participant: { full_name: person.full_name },
        camp: { camp_name: camp.camp_name, start_date: camp.start_date, end_date: camp.end_date, location: camp.location },
        sessions: (sessions.data ?? []).map((session) => {
          const window = windowFor(session, config);
          return {
            id: session.id, session_title: session.session_title, session_date: session.session_date,
            start_time: session.start_time, attendance_confirmed: byId.has(session.id),
            marked_at: byId.get(session.id) ?? null,
            checkin_window_open: session.status !== "cancelled" && window.open,
            checkin_window_reason: session.status === "cancelled" ? "Sesi dibatalkan." : window.reason,
          };
        }),
      });
    }

    const id = typeof body.session_id === "string" ? body.session_id : "";
    const lat = Number(body.latitude), lng = Number(body.longitude), accuracy = Number(body.accuracy_m);
    if (!id || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 ||
      lng < -180 || lng > 180 || !Number.isFinite(accuracy) || accuracy <= 0) return json({ error: "Maklumat lokasi atau sesi tidak lengkap." }, 400);
    if (accuracy > config.max_accuracy_m) return json({ error: "GPS kurang tepat (±" + Math.round(accuracy) + " m). Cuba semula di kawasan terbuka." }, 422);
    const { data: session } = await db.from("training_sessions").select("id,session_date,start_time,status")
      .eq("id", id).eq("camp_id", record.camp_id).maybeSingle();
    if (!session || session.status === "cancelled") return json({ error: "Sesi tidak sah atau dibatalkan." }, 404);
    const window = windowFor(session, config);
    if (!window.open) return json({ error: window.reason }, 409);
    const distance = metres(lat, lng, config.center_lat, config.center_lng);
    if (distance > config.radius_m) return json({ error: "Anda berada di luar kawasan pengesahan SMK Megat Dewa (" + Math.round(distance) + " m)." }, 403);
    const { data: oldMark } = await db.from("attendance").select("marked_at")
      .eq("session_id", id).eq("participant_id", record.participant_id).maybeSingle();
    if (oldMark) return json({ already_confirmed: true, marked_at: oldMark.marked_at });
    const { data: saved, error: saveError } = await db.from("attendance").insert({
      camp_id: record.camp_id, session_id: id, participant_id: record.participant_id,
      attendance_status: "hadir", marked_by: null,
    }).select("marked_at").single();
    if (saveError) {
      if (saveError.code === "23505") {
        const { data: duplicate } = await db.from("attendance").select("marked_at").eq("session_id", id).eq("participant_id", record.participant_id).maybeSingle();
        if (duplicate) return json({ already_confirmed: true, marked_at: duplicate.marked_at });
      }
      console.error(saveError.message);
      return json({ error: "Kehadiran tidak berjaya direkodkan." }, 500);
    }
    return json({ already_confirmed: false, marked_at: saved.marked_at });
  } catch (error) {
    console.error(error); return json({ error: "Ralat pelayan semasa memproses kehadiran." }, 500);
  }
});
