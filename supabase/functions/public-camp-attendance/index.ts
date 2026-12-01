import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function getSecretKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const key = keys.default ?? Object.values(keys)[0];
  if (typeof key !== "string" || !key) throw new Error("Supabase secret key is not configured.");
  return key;
}
const admin = createClient(Deno.env.get("SUPABASE_URL")!, getSecretKey(), {
  auth: { autoRefreshToken: false, persistSession: false },
});
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function getLocalClock(timezone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: values.year + "-" + values.month + "-" + values.day,
    minutes: Number(values.hour) * 60 + Number(values.minute),
  };
}
function parseTime(value: string | null): number | null {
  if (!value) return null;
  const match = /^(\d{2}):(\d{2})/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
function distanceMetres(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const earthRadius = 6371000;
  const dLat = radians(lat2 - lat1), dLon = radians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function sessionWindow(session: { session_date: string; start_time: string | null }, config: {
  timezone: string; window_before_minutes: number; window_after_minutes: number;
}) {
  const local = getLocalClock(config.timezone);
  const start = parseTime(session.start_time);
  if (start === null) return { open: false, reason: "Masa sesi belum ditetapkan oleh urus setia." };
  if (local.date !== session.session_date) return { open: false, reason: "Kehadiran hanya boleh disahkan pada tarikh sesi." };
  if (local.minutes < start - config.window_before_minutes) return { open: false, reason: "Pengesahan kehadiran belum dibuka." };
  if (local.minutes > start + config.window_after_minutes) return { open: false, reason: "Tempoh pengesahan sesi ini telah tamat." };
  return { open: true, reason: "Sesi ini dibuka untuk pengesahan kehadiran." };
}
async function getParticipantByToken(token: string) {
  const tokenHash = await hashToken(token);
  const { data: savedToken, error: tokenError } = await admin.from("participant_qr_tokens")
    .select("camp_id,participant_id").eq("token_hash", tokenHash).is("revoked_at", null).maybeSingle();
  if (tokenError || !savedToken) return { error: "QR tidak sah atau telah dibatalkan.", status: 404 as const };

  const [membershipResult, participantResult, campResult, configResult] = await Promise.all([
    admin.from("camp_participants").select("registration_status")
      .eq("camp_id", savedToken.camp_id).eq("participant_id", savedToken.participant_id).maybeSingle(),
    admin.from("participants").select("full_name")
      .eq("id", savedToken.participant_id).maybeSingle(),
    admin.from("camps").select("camp_name,start_date,end_date,status,location")
      .eq("id", savedToken.camp_id).maybeSingle(),
    admin.from("camp_checkin_config").select("center_lat,center_lng,radius_m,max_accuracy_m,window_before_minutes,window_after_minutes,timezone")
      .eq("camp_id", savedToken.camp_id).maybeSingle(),
  ]);
  if (membershipResult.data?.registration_status !== "active" || !participantResult.data || !campResult.data) {
    return { error: "Pendaftaran peserta untuk kem ini tidak aktif.", status: 403 as const };
  }
  if (!configResult.data) return { error: "Tetapan lokasi kem belum disediakan. Sila hubungi urus setia.", status: 503 as const };
  return { savedToken, participant: participantResult.data, camp: campResult.data, config: configResult.data };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Kaedah permintaan tidak disokong." }, 405);
  try {
    const isMultipart = req.headers.get("content-type")?.toLowerCase().includes("multipart/form-data") ?? false;
    const form = isMultipart ? await req.formData() : null;
    const body = form ? null : await req.json().catch(() => null);
    const tokenValue = form ? form.get("token") : body?.token;
    const token = typeof tokenValue === "string" ? tokenValue.trim() : "";
    const action = form ? form.get("action") : body?.action;
    if (!token || token.length < 32 || token.length > 128) {
      return json({ error: "QR tidak sah. Sila imbas kad QR peserta yang betul." }, 400);
    }
    if (action !== "lookup" && action !== "checkin" && action !== "upload_photo" && action !== "arrow_submit") {
      return json({ error: "Tindakan tidak disokong." }, 400);
    }
    const identity = await getParticipantByToken(token);
    if ("error" in identity) return json({ error: identity.error }, identity.status);
    const { savedToken, participant, camp, config } = identity;

    if (action === "lookup") {
      const [sessionsResult, attendanceResult, programResult, participantPhotoResult, arrowCountsResult, meritLedgerResult, meritRulesResult] = await Promise.all([
        admin.from("training_sessions").select("id,session_title,session_date,start_time,status")
          .eq("camp_id", savedToken.camp_id).order("session_date", { ascending: true }).order("start_time", { ascending: true }),
        admin.from("attendance").select("session_id,marked_at")
          .eq("camp_id", savedToken.camp_id).eq("participant_id", savedToken.participant_id),
        admin.from("camp_program_items").select("id,program_date,start_time,end_time,activity_title,activity_details,activity_category,display_order,is_parallel")
          .eq("camp_id", savedToken.camp_id).order("program_date", { ascending: true }).order("display_order", { ascending: true }),
        admin.from("participants").select("photo_path").eq("id", savedToken.participant_id).maybeSingle(),
        admin.from("participant_daily_arrow_counts")
          .select("id,record_date,total_arrows,status,participant_note,coach_note,submitted_at,reviewed_at")
          .eq("camp_id", savedToken.camp_id).eq("participant_id", savedToken.participant_id)
          .order("record_date", { ascending: true }),
        admin.from("participant_merit_ledger").select("points")
          .eq("camp_id", savedToken.camp_id).eq("participant_id", savedToken.participant_id),
        admin.from("camp_merit_rules").select("daily_arrow_target,arrows_target_points,arrows_below_points")
          .eq("camp_id", savedToken.camp_id).maybeSingle(),
      ]);
      if (sessionsResult.error || attendanceResult.error || programResult.error || participantPhotoResult.error ||
          arrowCountsResult.error || meritLedgerResult.error || meritRulesResult.error) {
        return json({ error: "Maklumat peserta, jadual atau rekod latihan gagal dimuatkan." }, 500);
      }
      let photoUrl: string | null = null;
      const photoPath = participantPhotoResult.data?.photo_path;
      if (photoPath) {
        const { data: signedPhoto } = await admin.storage.from("participant-photos").createSignedUrl(photoPath, 3600);
        photoUrl = signedPhoto?.signedUrl ?? null;
      }
      const attendanceBySession = new Map((attendanceResult.data ?? []).map((row) => [row.session_id, row.marked_at]));
      const sessions = (sessionsResult.data ?? []).map((item) => {
        const window = sessionWindow(item, config);
        return {
          id: item.id, session_title: item.session_title, session_date: item.session_date,
          start_time: item.start_time, attendance_confirmed: attendanceBySession.has(item.id),
          marked_at: attendanceBySession.get(item.id) ?? null,
          checkin_window_open: item.status !== "cancelled" && window.open,
          checkin_window_reason: item.status === "cancelled" ? "Sesi ini dibatalkan." : window.reason,
        };
      });
      return json({
        participant: { full_name: participant.full_name, photo_url: photoUrl },
        camp: { camp_name: camp.camp_name, start_date: camp.start_date, end_date: camp.end_date, location: camp.location },
        sessions,
        program: programResult.data ?? [],
        arrow_counts: arrowCountsResult.data ?? [],
        merit_points: (meritLedgerResult.data ?? []).reduce((sum, item) => sum + Number(item.points ?? 0), 0),
        arrow_rule: {
          daily_arrow_target: meritRulesResult.data?.daily_arrow_target ?? 250,
          arrows_target_points: meritRulesResult.data?.arrows_target_points ?? 1,
          arrows_below_points: meritRulesResult.data?.arrows_below_points ?? -1,
        },
      });
    }


    if (action === "upload_photo") {
      const photo = form?.get("photo");
      if (!(photo instanceof File)) {
        return json({ error: "Pilih satu gambar profil terlebih dahulu." }, 400);
      }
      const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
      if (!allowedTypes.has(photo.type)) {
        return json({ error: "Format gambar mesti JPEG, PNG atau WebP." }, 415);
      }
      if (photo.size <= 0 || photo.size > 5 * 1024 * 1024) {
        return json({ error: "Saiz gambar mesti tidak melebihi 5 MB." }, 413);
      }

      const bytes = new Uint8Array(await photo.arrayBuffer());
      const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const isPng = bytes.length >= 8 && bytes.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10";
      const isWebp = bytes.length >= 12 &&
        new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" &&
        new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
      if ((photo.type === "image/jpeg" && !isJpeg) ||
          (photo.type === "image/png" && !isPng) ||
          (photo.type === "image/webp" && !isWebp)) {
        return json({ error: "Fail yang dipilih bukan imej yang sah untuk format tersebut." }, 415);
      }

      const extension = photo.type === "image/jpeg" ? "jpg" : photo.type === "image/png" ? "png" : "webp";
      const nextPath = savedToken.participant_id + "/" + crypto.randomUUID() + "." + extension;
      const { error: uploadError } = await admin.storage.from("participant-photos").upload(nextPath, bytes, {
        contentType: photo.type,
        cacheControl: "3600",
        upsert: false,
      });
      if (uploadError) {
        console.error("Participant photo upload failed:", uploadError.message);
        return json({ error: "Gambar tidak berjaya dimuat naik. Sila cuba semula." }, 500);
      }

      const { data: previousPhoto, error: updateError } = await admin.from("participants")
        .select("photo_path").eq("id", savedToken.participant_id).maybeSingle();
      if (!updateError) {
        const { error: savePathError } = await admin.from("participants")
          .update({ photo_path: nextPath }).eq("id", savedToken.participant_id);
        if (savePathError) {
          await admin.storage.from("participant-photos").remove([nextPath]);
          console.error("Participant photo path update failed:", savePathError.message);
          return json({ error: "Gambar dimuat naik tetapi profil tidak dapat dikemas kini." }, 500);
        }
      } else {
        await admin.storage.from("participant-photos").remove([nextPath]);
        console.error("Participant photo lookup failed:", updateError.message);
        return json({ error: "Profil peserta tidak dapat dikemas kini." }, 500);
      }

      const oldPath = previousPhoto?.photo_path;
      if (oldPath && oldPath !== nextPath) {
        const { error: removeError } = await admin.storage.from("participant-photos").remove([oldPath]);
        if (removeError) console.error("Old participant photo cleanup failed:", removeError.message);
      }
      const { data: signedPhoto, error: signedError } = await admin.storage
        .from("participant-photos").createSignedUrl(nextPath, 3600);
      if (signedError) {
        console.error("Participant photo signed URL failed:", signedError.message);
      }
      return json({ uploaded: true, photo_url: signedPhoto?.signedUrl ?? null });
    }


    if (action === "arrow_submit") {
      const totalArrows = body?.total_arrows;
      const participantNote = typeof body?.participant_note === "string" ? body.participant_note.trim() : "";
      if (!Number.isInteger(totalArrows) || totalArrows < 0 || totalArrows > 5000) {
        return json({ error: "Masukkan jumlah anak panah antara 0 hingga 5,000." }, 400);
      }
      if (participantNote.length > 500) {
        return json({ error: "Catatan peserta tidak boleh melebihi 500 aksara." }, 400);
      }

      const localDate = getLocalClock(config.timezone).date;
      const campEndDate = camp.end_date ?? camp.start_date;
      if (localDate < camp.start_date || localDate > campEndDate) {
        return json({ error: "Rekod hanya boleh dihantar pada tarikh berlangsungnya kem." }, 409);
      }

      const selectColumns = "id,record_date,total_arrows,status,participant_note,coach_note,submitted_at,reviewed_at";
      const { data: existingArrow, error: existingArrowError } = await admin
        .from("participant_daily_arrow_counts").select("id,status")
        .eq("camp_id", savedToken.camp_id)
        .eq("participant_id", savedToken.participant_id)
        .eq("record_date", localDate).maybeSingle();
      if (existingArrowError) {
        console.error("Arrow count lookup failed:", existingArrowError.message);
        return json({ error: "Rekod anak panah tidak dapat disemak." }, 500);
      }
      if (existingArrow?.status === "verified") {
        return json({ error: "Rekod hari ini telah disahkan jurulatih dan tidak boleh diubah." }, 409);
      }

      const arrowValues = {
        total_arrows: totalArrows,
        participant_note: participantNote || null,
        status: "submitted",
        coach_note: null,
        reviewed_by: null,
        reviewed_at: null,
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      let savedArrow: Record<string, unknown> | null = null;
      if (existingArrow?.id) {
        const { data: updatedArrow, error: updateArrowError } = await admin
          .from("participant_daily_arrow_counts").update(arrowValues)
          .eq("id", existingArrow.id).in("status", ["submitted", "rejected"])
          .select(selectColumns).maybeSingle();
        if (updateArrowError) {
          console.error("Arrow count update failed:", updateArrowError.message);
          return json({ error: "Rekod anak panah tidak berjaya dikemas kini." }, 500);
        }
        if (!updatedArrow) {
          return json({ error: "Rekod telah disahkan atau sedang disemak. Muat semula paparan." }, 409);
        }
        savedArrow = updatedArrow;
      } else {
        const { data: insertedArrow, error: insertArrowError } = await admin
          .from("participant_daily_arrow_counts")
          .insert({
            camp_id: savedToken.camp_id,
            participant_id: savedToken.participant_id,
            record_date: localDate,
            ...arrowValues,
          })
          .select(selectColumns).maybeSingle();
        if (insertArrowError?.code === "23505") {
          const { data: racedArrow } = await admin.from("participant_daily_arrow_counts")
            .select("id,status").eq("camp_id", savedToken.camp_id)
            .eq("participant_id", savedToken.participant_id).eq("record_date", localDate).maybeSingle();
          if (!racedArrow || racedArrow.status === "verified") {
            return json({ error: "Rekod telah disahkan atau sedang dihantar. Muat semula paparan." }, 409);
          }
          const { data: retriedArrow, error: retryError } = await admin
            .from("participant_daily_arrow_counts").update(arrowValues)
            .eq("id", racedArrow.id).in("status", ["submitted", "rejected"])
            .select(selectColumns).maybeSingle();
          if (retryError || !retriedArrow) {
            return json({ error: "Rekod telah berubah. Muat semula paparan dan cuba semula." }, 409);
          }
          savedArrow = retriedArrow;
        } else if (insertArrowError || !insertedArrow) {
          console.error("Arrow count insert failed:", insertArrowError?.message);
          return json({ error: "Rekod anak panah tidak berjaya dihantar." }, 500);
        } else {
          savedArrow = insertedArrow;
        }
      }
      return json({ submitted: true, record: savedArrow });
    }

    const sessionId = typeof body?.session_id === "string" ? body.session_id : "";
    const latitude = Number(body?.latitude), longitude = Number(body?.longitude), accuracy = Number(body?.accuracy_m);
    if (!sessionId || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180 ||
      !Number.isFinite(accuracy) || accuracy <= 0) {
      return json({ error: "Maklumat sesi atau lokasi telefon tidak lengkap." }, 400);
    }
    if (accuracy > config.max_accuracy_m) {
      return json({ error: "Bacaan GPS kurang tepat (±" + Math.round(accuracy) + " m). Hidupkan lokasi tepat dan cuba semula." }, 422);
    }
    const { data: targetSession, error: targetError } = await admin.from("training_sessions")
      .select("id,session_date,start_time,status").eq("id", sessionId).eq("camp_id", savedToken.camp_id).maybeSingle();
    if (targetError || !targetSession || targetSession.status === "cancelled") {
      return json({ error: "Sesi tidak sah atau telah dibatalkan." }, 404);
    }
    const window = sessionWindow(targetSession, config);
    if (!window.open) return json({ error: window.reason }, 409);
    const distance = distanceMetres(latitude, longitude, config.center_lat, config.center_lng);
    if (distance > config.radius_m) {
      return json({ error: "Anda berada di luar kawasan pengesahan SMK Megat Dewa (anggaran jarak " + Math.round(distance) + " m)." }, 403);
    }
    const { data: existing } = await admin.from("attendance").select("marked_at")
      .eq("session_id", sessionId).eq("participant_id", savedToken.participant_id).maybeSingle();
    if (existing) return json({ already_confirmed: true, marked_at: existing.marked_at });

    const { data: inserted, error: insertError } = await admin.from("attendance").insert({
      camp_id: savedToken.camp_id, session_id: sessionId, participant_id: savedToken.participant_id,
      attendance_status: "hadir", marked_by: null,
    }).select("marked_at").single();
    if (insertError) {
      if (insertError.code === "23505") {
        const { data: duplicate } = await admin.from("attendance").select("marked_at")
          .eq("session_id", sessionId).eq("participant_id", savedToken.participant_id).maybeSingle();
        if (duplicate) return json({ already_confirmed: true, marked_at: duplicate.marked_at });
      }
      console.error("Attendance insert failed:", insertError.message);
      return json({ error: "Kehadiran tidak berjaya direkodkan. Sila cuba semula." }, 500);
    }
    return json({ already_confirmed: false, marked_at: inserted.marked_at });
  } catch (error) {
    console.error("public-camp-attendance error:", error);
    return json({ error: "Ralat pelayan semasa memproses kehadiran." }, 500);
  }
});
