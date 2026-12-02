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
    admin.from("participants").select("full_name,nickname")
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
    if (!["lookup", "checkin", "upload_photo", "arrow_submit", "score_submit", "er_submit", "jogging_submit"].includes(String(action))) {
      return json({ error: "Tindakan tidak disokong." }, 400);
    }
    const identity = await getParticipantByToken(token);
    if ("error" in identity) return json({ error: identity.error }, identity.status);
    const { savedToken, participant, camp, config } = identity;

    if (action === "lookup") {
      const announcementNow = new Date().toISOString();
      const [sessionsResult, attendanceResult, programResult, participantPhotoResult, arrowCountsResult, meritLedgerResult, meritRulesResult, scoreRowsResult, matchesResult, announcementsResult, joggingResult, scoringMeritResult] = await Promise.all([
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
        admin.from("participant_merit_ledger").select("event_type,points,note,created_at")
          .eq("camp_id", savedToken.camp_id).eq("participant_id", savedToken.participant_id)
          .order("created_at", { ascending: false }),
        admin.from("camp_merit_rules").select("daily_arrow_target,arrows_target_points,arrows_below_points")
          .eq("camp_id", savedToken.camp_id).maybeSingle(),
        admin.from("scoring_ends")
          .select("id,session_id,distance_m,set_number,end_number,arrow_scores,total_score,verified_at,updated_at")
          .eq("camp_id", savedToken.camp_id).eq("participant_id", savedToken.participant_id)
          .order("distance_m").order("set_number").order("end_number"),
        admin.from("er_matches")
          .select("id,camp_id,stage_name,match_number,participant_a_id,participant_b_id,score_a,score_b,winner_participant_id,scheduled_at,venue,status,notes")
          .eq("camp_id", savedToken.camp_id)
          .or(`participant_a_id.eq.${savedToken.participant_id},participant_b_id.eq.${savedToken.participant_id}`)
          .order("stage_name").order("match_number"),

        admin.from("camp_announcements")
          .select("id,title,message,category,publish_at,expires_at")
          .eq("camp_id", savedToken.camp_id)
          .eq("is_published", true)
          .lte("publish_at", announcementNow)
          .or("expires_at.is.null,expires_at.gt." + announcementNow)
          .order("publish_at", { ascending: false })
          .limit(20),
        admin.from("participant_jogging_submissions")
          .select("id,activity_date,distance_km,duration_seconds,status,participant_note,coach_note,submitted_at,reviewed_at")
          .eq("camp_id", savedToken.camp_id).eq("participant_id", savedToken.participant_id)
          .order("submitted_at", { ascending: false }),
        admin.from("participant_scoring_merit_reviews")
          .select("id,session_id,distance_m,total_score,merit_points,status,reviewed_at")
          .eq("camp_id", savedToken.camp_id).eq("participant_id", savedToken.participant_id)
          .order("updated_at", { ascending: false }),
      ]);
      if (sessionsResult.error || attendanceResult.error || programResult.error || participantPhotoResult.error ||
          arrowCountsResult.error || meritLedgerResult.error || meritRulesResult.error || scoreRowsResult.error || matchesResult.error || announcementsResult.error || joggingResult.error || scoringMeritResult.error) {
        return json({ error: "Maklumat peserta, jadual atau rekod latihan gagal dimuatkan." }, 500);
      }
      const rankingsResult = await admin.from("camp_participant_rankings")
        .select("participant_id,full_name,gender,rank_position,rank_male,rank_female")
        .eq("camp_id", savedToken.camp_id)
        .order("rank_position", { ascending: true, nullsFirst: false });
      if (rankingsResult.error) {
        console.error("Participant rankings lookup failed:", rankingsResult.error.message);
        return json({ error: "Ranking peserta tidak dapat dimuatkan." }, 500);
      }
      const rankedParticipantIds = (rankingsResult.data ?? []).map((item) => item.participant_id);
      const rankingProfilesResult = rankedParticipantIds.length
        ? await admin.from("participants").select("id,nickname").in("id", rankedParticipantIds)
        : { data: [], error: null };
      if (rankingProfilesResult.error) {
        console.error("Participant nickname lookup failed:", rankingProfilesResult.error.message);
        return json({ error: "Nama panggilan peserta tidak dapat dimuatkan." }, 500);
      }
      const nicknameByParticipantId = new Map(
        (rankingProfilesResult.data ?? []).map((item) => [item.id, item.nickname])
      );
      const rankings = (rankingsResult.data ?? []).map((item) => ({
        ...item,
        nickname: nicknameByParticipantId.get(item.participant_id) ?? null,
      }));
      const participantMatches = matchesResult.data ?? [];
      const matchIds = participantMatches.map((item) => item.id);
      let erEnds: Record<string, unknown>[] = [];
      let ownErSubmissions: Record<string, unknown>[] = [];
      let opponents: Record<string, unknown>[] = [];
      if (matchIds.length) {
        const opponentIds = [...new Set(participantMatches.map((item) =>
          item.participant_a_id === savedToken.participant_id ? item.participant_b_id : item.participant_a_id
        ).filter((id): id is string => Boolean(id)))];
        const [erEndsResult, ownSubmissionsResult, opponentsResult] = await Promise.all([
          admin.from("er_match_ends")
            .select("id,match_id,end_number,is_shoot_off,arrow_scores_a,arrow_scores_b,total_score_a,total_score_b,set_points_a,set_points_b,shoot_off_distance_a_mm,shoot_off_distance_b_mm,winner_side")
            .in("match_id", matchIds).order("match_id").order("end_number"),
          admin.from("er_match_end_submissions")
            .select("id,match_id,participant_id,end_number,is_shoot_off,arrow_scores,shoot_off_distance_mm,submitted_at")
            .in("match_id", matchIds).eq("participant_id", savedToken.participant_id).order("end_number"),
          opponentIds.length
            ? admin.from("participants").select("id,full_name,nickname,participant_code").in("id", opponentIds)
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (erEndsResult.error || ownSubmissionsResult.error || opponentsResult.error) {
          return json({ error: "Rekod Elimination Round gagal dimuatkan." }, 500);
        }
        erEnds = (erEndsResult.data ?? []) as unknown as Record<string, unknown>[];
        ownErSubmissions = (ownSubmissionsResult.data ?? []) as unknown as Record<string, unknown>[];
        opponents = (opponentsResult.data ?? []) as unknown as Record<string, unknown>[];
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
        participant: { id: savedToken.participant_id, full_name: participant.full_name, nickname: participant.nickname, photo_url: photoUrl },
        camp: { id: savedToken.camp_id, camp_name: camp.camp_name, start_date: camp.start_date, end_date: camp.end_date, location: camp.location },
        sessions,
        program: programResult.data ?? [],
        arrow_counts: arrowCountsResult.data ?? [],
        scoring_ends: scoreRowsResult.data ?? [],
        er_matches: participantMatches,
        er_match_ends: erEnds,
        er_submissions: ownErSubmissions,
        er_opponents: opponents,
        rankings,
        announcements: announcementsResult.data ?? [],
        jogging_submissions: joggingResult.data ?? [],
        scoring_merit_reviews: scoringMeritResult.data ?? [],
        merit_ledger: meritLedgerResult.data ?? [],
        merit_points: (meritLedgerResult.data ?? []).reduce((sum, item) => sum + Number(item.points ?? 0), 0),
        arrow_rule: {
          daily_arrow_target: meritRulesResult.data?.daily_arrow_target ?? 250,
          arrows_target_points: meritRulesResult.data?.arrows_target_points ?? 1,
          arrows_below_points: 0,
        },
      });
    }


    if (action === "jogging_submit") {
      const distanceKm = Number(body?.distance_km);
      const durationSeconds = Number(body?.duration_seconds);
      const participantNote = typeof body?.participant_note === "string" ? body.participant_note.trim() : "";
      if (![2.5, 4.8].includes(distanceKm) ||
          !Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 86400 ||
          participantNote.length > 500) {
        return json({ error: "Pilih jarak 2.5 km atau 4.8 km dan masukkan masa yang sah." }, 400);
      }

      const localDate = getLocalClock(config.timezone).date;
      const campEndDate = camp.end_date ?? camp.start_date;
      if (camp.status !== "active") {
        return json({ error: "KEM belum aktif atau telah ditamatkan." }, 409);
      }
      if (localDate < camp.start_date || localDate > campEndDate) {
        return json({ error: "Rekod jogging hanya boleh dihantar dalam tempoh KEM." }, 409);
      }

      const { data: existingJogging, error: existingJoggingError } = await admin
        .from("participant_jogging_submissions")
        .select("id,status")
        .eq("camp_id", savedToken.camp_id)
        .eq("participant_id", savedToken.participant_id)
        .eq("activity_date", localDate)
        .eq("distance_km", distanceKm)
        .maybeSingle();
      if (existingJoggingError) {
        console.error("Jogging lookup failed:", existingJoggingError.message);
        return json({ error: "Rekod jogging tidak dapat disemak." }, 500);
      }
      if (existingJogging?.status === "approved") {
        return json({ error: "Rekod jogging untuk jarak ini telah disahkan dan tidak boleh dihantar semula." }, 409);
      }

      const joggingValues = {
        duration_seconds: durationSeconds,
        participant_note: participantNote || null,
        status: "pending",
        coach_note: null,
        reviewed_by: null,
        reviewed_at: null,
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      let savedJogging: Record<string, unknown> | null = null;
      if (existingJogging?.id) {
        const { data: updatedJogging, error: updateJoggingError } = await admin
          .from("participant_jogging_submissions").update(joggingValues)
          .eq("id", existingJogging.id).in("status", ["pending", "rejected"])
          .select("id,activity_date,distance_km,duration_seconds,status,participant_note,coach_note,submitted_at,reviewed_at")
          .maybeSingle();
        if (updateJoggingError || !updatedJogging) {
          return json({ error: "Rekod jogging telah berubah. Muat semula dan cuba semula." }, 409);
        }
        savedJogging = updatedJogging;
      } else {
        const { data: insertedJogging, error: insertJoggingError } = await admin
          .from("participant_jogging_submissions")
          .insert({
            camp_id: savedToken.camp_id,
            participant_id: savedToken.participant_id,
            activity_date: localDate,
            distance_km: distanceKm,
            ...joggingValues,
          })
          .select("id,activity_date,distance_km,duration_seconds,status,participant_note,coach_note,submitted_at,reviewed_at")
          .maybeSingle();
        if (insertJoggingError?.code === "23505") {
          return json({ error: "Rekod jogging untuk jarak ini sudah dihantar hari ini." }, 409);
        }
        if (insertJoggingError || !insertedJogging) {
          console.error("Jogging submit failed:", insertJoggingError?.message);
          return json({ error: "Rekod jogging tidak berjaya dihantar." }, 500);
        }
        savedJogging = insertedJogging;
      }
      return json({ submitted: true, record: savedJogging });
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


    if (action === "score_submit") {
      const sessionId = typeof body?.session_id === "string" ? body.session_id : "";
      const distance = Number(body?.distance_m);
      const setNumber = Number(body?.set_number);
      const endNumber = Number(body?.end_number);
      const arrowScores = body?.arrow_scores;
      if (!sessionId || ![70, 60, 50, 40, 30].includes(distance) ||
          !Number.isInteger(setNumber) || setNumber < 1 || setNumber > 2 ||
          !Number.isInteger(endNumber) || endNumber < 1 || endNumber > 6 ||
          !Array.isArray(arrowScores) || arrowScores.length !== 6 ||
          !arrowScores.every((value: unknown) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 10)) {
        return json({ error: "Lengkapkan enam skor anak panah yang sah (0 hingga 10) dan pilih sesi, jarak, set serta end." }, 400);
      }
      const { data: targetSession, error: sessionError } = await admin.from("training_sessions")
        .select("id,status").eq("id", sessionId).eq("camp_id", savedToken.camp_id).maybeSingle();
      if (sessionError || !targetSession || targetSession.status === "cancelled") {
        return json({ error: "Sesi latihan tidak sah atau telah dibatalkan." }, 404);
      }
      const keyFilter = (query: any) => query
        .eq("camp_id", savedToken.camp_id)
        .eq("session_id", sessionId)
        .eq("participant_id", savedToken.participant_id)
        .eq("distance_m", distance)
        .eq("set_number", setNumber)
        .eq("end_number", endNumber);
      const { data: existing, error: existingError } = await keyFilter(
        admin.from("scoring_ends").select("id,verified_at").maybeSingle()
      );
      if (existingError) {
        console.error("Scorecard lookup failed:", existingError.message);
        return json({ error: "Rekod scorecard tidak dapat disemak." }, 500);
      }
      if (existing?.verified_at) {
        return json({ error: "End ini telah disahkan jurulatih dan dikunci." }, 409);
      }
      const values = { arrow_scores: arrowScores, updated_at: new Date().toISOString() };
      let savedScore: Record<string, unknown> | null = null;
      if (existing?.id) {
        const { data: updated, error: updateError } = await admin.from("scoring_ends")
          .update(values).eq("id", existing.id).is("verified_at", null)
          .select("id,session_id,distance_m,set_number,end_number,arrow_scores,total_score,verified_at,updated_at").maybeSingle();
        if (updateError || !updated) {
          return json({ error: "Skor telah berubah atau telah dikunci. Muat semula scorecard." }, 409);
        }
        savedScore = updated;
      } else {
        const { data: inserted, error: insertError } = await admin.from("scoring_ends").insert({
          camp_id: savedToken.camp_id,
          session_id: sessionId,
          participant_id: savedToken.participant_id,
          distance_m: distance,
          set_number: setNumber,
          end_number: endNumber,
          arrow_scores: arrowScores,
        }).select("id,session_id,distance_m,set_number,end_number,arrow_scores,total_score,verified_at,updated_at").maybeSingle();
        if (insertError?.code === "23505") {
          return json({ error: "Skor end ini baru sahaja dihantar. Muat semula scorecard." }, 409);
        }
        if (insertError || !inserted) {
          console.error("Scorecard submit failed:", insertError?.message);
          return json({ error: "Skor tidak berjaya disimpan." }, 500);
        }
        savedScore = inserted;
      }
      return json({ submitted: true, record: savedScore });
    }

    if (action === "er_submit") {
      const matchId = typeof body?.match_id === "string" ? body.match_id : "";
      const endNumber = Number(body?.end_number);
      const isShootOff = body?.is_shoot_off === true;
      const arrowScores = body?.arrow_scores;
      const distanceValue = body?.shoot_off_distance_mm;
      const shootOffDistance = distanceValue === null || distanceValue === undefined || distanceValue === ""
        ? null : Number(distanceValue);
      const expectedCount = isShootOff ? 1 : 3;
      if (!matchId || !Number.isInteger(endNumber) || endNumber < 1 ||
          !Array.isArray(arrowScores) || arrowScores.length !== expectedCount ||
          !arrowScores.every((value: unknown) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 10) ||
          (shootOffDistance !== null && (!Number.isFinite(shootOffDistance) || shootOffDistance < 0))) {
        return json({ error: isShootOff
          ? "Masukkan satu skor shoot-off yang sah (0 hingga 10) dan jarak ke pusat jika diketahui."
          : "Lengkapkan ketiga-tiga skor anak panah yang sah (0 hingga 10)." }, 400);
      }
      const { data: targetMatch, error: matchError } = await admin.from("er_matches")
        .select("id,camp_id,participant_a_id,participant_b_id,score_a,score_b,status")
        .eq("id", matchId).eq("camp_id", savedToken.camp_id).maybeSingle();
      if (matchError || !targetMatch || savedToken.participant_id !== targetMatch.participant_a_id &&
          savedToken.participant_id !== targetMatch.participant_b_id) {
        return json({ error: "Perlawanan ini bukan milik rekod pemanah anda." }, 403);
      }
      if (!targetMatch.participant_b_id || targetMatch.status !== "in_progress") {
        return json({ error: "Skor hanya boleh dihantar selepas jurulatih memulakan perlawanan." }, 409);
      }
      const { data: history, error: historyError } = await admin.from("er_match_ends")
        .select("end_number,is_shoot_off,winner_side")
        .eq("match_id", matchId).order("end_number");
      if (historyError) return json({ error: "Sejarah end tidak dapat disemak." }, 500);
      const ends = history ?? [];
      const normalEndCount = ends.filter((item) => !item.is_shoot_off).length;
      const shootOffHistory = ends.filter((item) => item.is_shoot_off);
      let expectedEnd = 0;
      let expectedShootOff = false;
      if (normalEndCount < 5) {
        expectedEnd = normalEndCount + 1;
      } else if (Number(targetMatch.score_a ?? 0) === 5 && Number(targetMatch.score_b ?? 0) === 5) {
        const lastShootOff = shootOffHistory[shootOffHistory.length - 1];
        if (!lastShootOff || lastShootOff.winner_side === "pending") {
          expectedEnd = 6 + shootOffHistory.length;
          expectedShootOff = true;
        }
      }
      if (!expectedEnd || endNumber !== expectedEnd || isShootOff !== expectedShootOff) {
        return json({ error: "End ini belum dibuka atau perlawanan telah selesai. Muat semula keputusan." }, 409);
      }
      const { data: finalEnd, error: finalEndError } = await admin.from("er_match_ends")
        .select("id").eq("match_id", matchId).eq("end_number", endNumber).maybeSingle();
      if (finalEndError) return json({ error: "Status end tidak dapat disemak." }, 500);
      if (finalEnd) return json({ error: "End ini telah dimuktamadkan dan dikunci." }, 409);

      const { error: saveError } = await admin.from("er_match_end_submissions").upsert({
        match_id: matchId,
        participant_id: savedToken.participant_id,
        end_number: endNumber,
        is_shoot_off: isShootOff,
        arrow_scores: arrowScores,
        shoot_off_distance_mm: isShootOff ? shootOffDistance : null,
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: "match_id,participant_id,end_number" });
      if (saveError) {
        console.error("ER participant submission failed:", saveError.message);
        return json({ error: "Skor anda tidak berjaya disimpan. Muat semula dan cuba semula." }, 500);
      }

      const { data: pairSubmissions, error: pairError } = await admin.from("er_match_end_submissions")
        .select("participant_id,is_shoot_off,arrow_scores,shoot_off_distance_mm")
        .eq("match_id", matchId).eq("end_number", endNumber);
      if (pairError) return json({ error: "Status penghantaran kedua-dua pemanah tidak dapat disemak." }, 500);
      const submissionA = (pairSubmissions ?? []).find((item) => item.participant_id === targetMatch.participant_a_id);
      const submissionB = (pairSubmissions ?? []).find((item) => item.participant_id === targetMatch.participant_b_id);
      if (!submissionA || !submissionB) {
        return json({ submitted: true, waiting_for_opponent: true, own_submission: true });
      }
      if (submissionA.is_shoot_off !== isShootOff || submissionB.is_shoot_off !== isShootOff) {
        return json({ error: "Format end kedua-dua pemanah tidak sepadan. Hubungi jurulatih." }, 409);
      }
      const scoreA = (submissionA.arrow_scores as number[]).reduce((sum, value) => sum + Number(value), 0);
      const scoreB = (submissionB.arrow_scores as number[]).reduce((sum, value) => sum + Number(value), 0);
      if (isShootOff && scoreA === scoreB &&
          (submissionA.shoot_off_distance_mm === null || submissionB.shoot_off_distance_mm === null)) {
        return json({
          submitted: true,
          waiting_for_opponent: false,
          needs_shoot_off_distance: true,
          message: "Skor shoot-off seri. Kedua-dua pemanah perlu masukkan jarak anak panah dari pusat sasaran dalam mm.",
        });
      }

      const { data: createdEnd, error: createEndError } = await admin.from("er_match_ends").insert({
        match_id: matchId,
        end_number: endNumber,
        is_shoot_off: isShootOff,
        arrow_scores_a: submissionA.arrow_scores,
        arrow_scores_b: submissionB.arrow_scores,
        shoot_off_distance_a_mm: isShootOff ? submissionA.shoot_off_distance_mm : null,
        shoot_off_distance_b_mm: isShootOff ? submissionB.shoot_off_distance_mm : null,
      }).select("id,match_id,end_number,is_shoot_off,arrow_scores_a,arrow_scores_b,total_score_a,total_score_b,set_points_a,set_points_b,shoot_off_distance_a_mm,shoot_off_distance_b_mm,winner_side").maybeSingle();
      if (createEndError?.code === "23505") {
        const { data: racedEnd } = await admin.from("er_match_ends").select("*")
          .eq("match_id", matchId).eq("end_number", endNumber).maybeSingle();
        return json({ submitted: true, waiting_for_opponent: false, end: racedEnd ?? null });
      }
      if (createEndError || !createdEnd) {
        console.error("ER final end creation failed:", createEndError?.message);
        return json({ error: "Skor kedua-dua pemanah telah diterima tetapi end gagal dimuktamadkan. Maklumkan jurulatih." }, 500);
      }
      return json({ submitted: true, waiting_for_opponent: false, end: createdEnd });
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

    const localClock = getLocalClock(config.timezone);
    const sessionStartMinutes = parseTime(targetSession.start_time);
    const attendanceStatus = sessionStartMinutes !== null && localClock.minutes > sessionStartMinutes
      ? "lewat"
      : "hadir";
    const { data: inserted, error: insertError } = await admin.from("attendance").insert({
      camp_id: savedToken.camp_id, session_id: sessionId, participant_id: savedToken.participant_id,
      attendance_status: attendanceStatus, marked_by: null,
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
