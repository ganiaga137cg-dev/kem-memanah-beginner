import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { scoreDisplayName } from "../lib/participantNames";

type PublicSession = {
  id: string; session_title: string; session_date: string; start_time: string | null;
  attendance_confirmed: boolean; marked_at: string | null;
  checkin_window_open: boolean; checkin_window_reason: string;
};
type PublicProgramItem = {
  id: string;
  program_date: string;
  start_time: string | null;
  end_time: string | null;
  activity_title: string;
  activity_details: string | null;
  activity_category: string;
  display_order: number;
  is_parallel: boolean;
};
type ArrowCountRecord = {
  id: string;
  record_date: string;
  total_arrows: number;
  status: "submitted" | "verified" | "rejected";
  participant_note: string | null;
  coach_note: string | null;
  submitted_at: string;
  reviewed_at: string | null;
};
type ScoreEndRecord = {
  id: string; session_id: string; distance_m: number; set_number: number; end_number: number;
  arrow_scores: number[]; total_score: number; verified_at: string | null; updated_at: string;
};
type ERMatchRecord = {
  id: string; camp_id: string; stage_name: string; match_number: number;
  participant_a_id: string; participant_b_id: string | null; score_a: number | null; score_b: number | null;
  winner_participant_id: string | null; scheduled_at: string | null; venue: string | null;
  status: "scheduled" | "in_progress" | "completed" | "walkover" | "cancelled"; notes: string | null;
};
type ERMatchEndRecord = {
  id: string; match_id: string; end_number: number; is_shoot_off: boolean;
  arrow_scores_a: number[]; arrow_scores_b: number[]; total_score_a: number; total_score_b: number;
  set_points_a: number; set_points_b: number; shoot_off_distance_a_mm: number | null;
  shoot_off_distance_b_mm: number | null; winner_side: "a" | "b" | "tie" | "pending";
};
type ERSubmissionRecord = {
  id: string; match_id: string; participant_id: string; end_number: number; is_shoot_off: boolean;
  arrow_scores: number[]; shoot_off_distance_mm: number | null; submitted_at: string;
};
type EROpponent = { id: string; full_name: string; nickname: string | null; participant_code: string };
type CampAnnouncement = {
  id: string;
  title: string;
  message: string;
  category: "general" | "schedule" | "urgent" | "equipment";
  publish_at: string;
  expires_at: string | null;
};
function normalizedGender(value: string | null | undefined) {
  const gender = (value ?? "").trim().toLowerCase();
  if (["lelaki", "male", "m"].includes(gender)) return "lelaki";
  if (["perempuan", "female", "f"].includes(gender)) return "perempuan";
  return "other";
}
type ParticipantRanking = {
  participant_id: string;
  full_name: string;
  nickname: string | null;
  gender: string | null;
  rank_position: number | null;
  rank_male: number | null;
  rank_female: number | null;
};
type MeritLedgerRecord = {
  event_type: string;
  points: number;
  note: string | null;
  created_at: string;
};
type ScoringMeritReview = {
  id: string;
  session_id: string;
  distance_m: number;
  total_score: number;
  merit_points: number;
  status: "pending" | "approved";
  reviewed_at: string | null;
};
type JoggingSubmission = {
  id: string;
  activity_date: string;
  distance_km: number;
  duration_seconds: number;
  status: "pending" | "approved" | "rejected";
  participant_note: string | null;
  coach_note: string | null;
  submitted_at: string;
  reviewed_at: string | null;
};
type LookupResponse = {
  participant: { id: string; full_name: string; nickname: string | null; photo_url: string | null };
  camp: { id: string; camp_name: string; start_date: string; end_date: string | null; location: string | null };
  sessions: PublicSession[];
  program: PublicProgramItem[];
  arrow_counts: ArrowCountRecord[];
  scoring_ends: ScoreEndRecord[];
  scoring_merit_reviews: ScoringMeritReview[];
  er_matches: ERMatchRecord[];
  er_match_ends: ERMatchEndRecord[];
  er_submissions: ERSubmissionRecord[];
  er_opponents: EROpponent[];
  rankings: ParticipantRanking[];
  announcements: CampAnnouncement[];
  merit_ledger: MeritLedgerRecord[];
  jogging_submissions: JoggingSubmission[];
  merit_points: number;
  arrow_rule: { daily_arrow_target: number; arrows_target_points: number; arrows_below_points: number };
};
type PhotoUploadResponse = { uploaded: boolean; photo_url: string | null };
type ArrowSubmitResponse = { submitted: boolean; record: ArrowCountRecord };
type CheckinResponse = { already_confirmed: boolean; marked_at: string };

function formatPoints(value: number) {
  return value > 0 ? `+${value}` : String(value);
}

function formatERStageName(value: string) {
  const match = value.match(/^Round Robin - Pusingan\s+(\d+)$/i);
  return match ? `Pusingan ${Number(match[1])}` : value;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ms-MY", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(new Date(value + "T00:00:00"));
}
function formatTime(value: string | null) {
  if (!value) return "Masa belum ditetapkan";
  const [hour, minute] = value.slice(0, 5).split(":").map(Number);
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return new Intl.DateTimeFormat("ms-MY", { hour: "numeric", minute: "2-digit", hour12: true }).format(date);
}
function formatTimeRange(start: string | null, end: string | null) {
  if (!start) return "Masa belum ditetapkan";
  return end ? formatTime(start) + " – " + formatTime(end) : formatTime(start) + " – Selesai";
}
const categoryLabels: Record<string, string> = {
  pendaftaran: "Pendaftaran",
  persediaan: "Persediaan",
  regangan: "Regangan",
  memanah: "Memanah",
  rehat: "Rehat",
  kecergasan: "Kecergasan",
  taklimat: "Taklimat",
  kebersihan: "Kebersihan",
  ibadah: "Ibadah",
  penutup: "Penutup",
  aktiviti: "Aktiviti",
};
function formatAnnouncementDate(value: string) {
  return new Intl.DateTimeFormat("ms-MY", {
    timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
  }).format(new Date(value));
}
function formatServerTimestamp(value: string) {
  return new Intl.DateTimeFormat("ms-MY", {
    timeZone: "Asia/Kuala_Lumpur", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true,
  }).format(new Date(value));
}
async function readFunctionError(error: unknown) {
  const value = error as { message?: string; context?: unknown };
  if (value?.context instanceof Response) {
    try {
      const body = await value.context.clone().json() as { error?: string };
      if (body.error) return body.error;
    } catch { /* Use the fallback message. */ }
  }
  return value?.message || "Permintaan tidak berjaya. Sila cuba semula.";
}
function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Telefon atau pelayar ini tidak menyokong pengesanan lokasi."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true, timeout: 20000, maximumAge: 0,
    });
  });
}

export default function PublicAttendance({ token }: { token: string }) {
  const client = supabase;
  const [data, setData] = useState<LookupResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busySession, setBusySession] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [arrowBusy, setArrowBusy] = useState(false);
  const [arrowValue, setArrowValue] = useState("");
  const [arrowNote, setArrowNote] = useState("");
  const [scoreSessionId, setScoreSessionId] = useState("");
  const [scoreDistance, setScoreDistance] = useState(70);
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, string[]>>({});
  const [scoreBusyKey, setScoreBusyKey] = useState("");
  const [erDrafts, setErDrafts] = useState<Record<string, { arrows: string[]; distance: string }>>({});
  const [erBusyMatchId, setErBusyMatchId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"utama" | "pengumuman" | "jadual" | "kehadiran" | "anakpanah" | "profil" | "skor" | "er" | "merit" | "jogging" | "ranking">("utama");
  const [joggingDistance, setJoggingDistance] = useState("2.5");
  const [joggingMinutes, setJoggingMinutes] = useState("");
  const [joggingSeconds, setJoggingSeconds] = useState("00");
  const [joggingNote, setJoggingNote] = useState("");
  const [joggingBusy, setJoggingBusy] = useState(false);
  const [rankingCategory, setRankingCategory] = useState<"all" | "lelaki" | "perempuan">("all");

  async function loadRecords() {
    if (!client) {
      setError("Sambungan sistem belum tersedia. Sila hubungi urus setia.");
      setLoading(false);
      return;
    }
    const { data: result, error: requestError } = await client.functions.invoke<LookupResponse>(
      "public-camp-attendance", { body: { action: "lookup", token } },
    );
    if (requestError || !result) {
      setError(requestError ? await readFunctionError(requestError) : "Rekod peserta tidak dapat dimuatkan.");
    } else {
      setData(result);
      setScoreSessionId((current) => current && result.sessions.some((item) => item.id === current)
        ? current : result.sessions[0]?.id ?? "");
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
      }).format(new Date());
      const todayRecord = result.arrow_counts?.find((item) => item.record_date === today);
      setArrowValue(todayRecord ? String(todayRecord.total_arrows) : "");
      setArrowNote(todayRecord?.participant_note ?? "");
      setError("");
      if (result.sessions.some((item) => item.checkin_window_open && !item.attendance_confirmed)) {
        setActiveTab("kehadiran");
      }
    }
    setLoading(false);
  }

  useEffect(() => { void loadRecords(); }, [token]);

  async function confirmAttendance(session: PublicSession) {
    if (!client || busySession || session.attendance_confirmed || !session.checkin_window_open) return;
    setNotice("");
    setError("");
    setBusySession(session.id);
    try {
      const position = await getPosition();
      const { data: result, error: requestError } = await client.functions.invoke<CheckinResponse>(
        "public-camp-attendance",
        { body: {
          action: "checkin", token, session_id: session.id,
          latitude: position.coords.latitude, longitude: position.coords.longitude,
          accuracy_m: position.coords.accuracy,
        } },
      );
      if (requestError || !result?.marked_at) {
        setError(requestError ? await readFunctionError(requestError) : "Kehadiran tidak berjaya disahkan.");
      } else {
        setData((current) => current ? {
          ...current,
          sessions: current.sessions.map((item) => item.id === session.id ? {
            ...item, attendance_confirmed: true, marked_at: result.marked_at,
          } : item),
        } : current);
        setActiveTab("utama");
        setNotice(result.already_confirmed
          ? "Kehadiran sesi ini memang telah disahkan sebelum ini."
          : "Kehadiran berjaya disahkan. Selamat datang ke Papan Pemuka Peserta.");
      }
    } catch (locationError) {
      const geoError = locationError as GeolocationPositionError | Error;
      if ("code" in geoError) {
        if (geoError.code === 1) setError("Kebenaran lokasi ditolak. Benarkan akses lokasi untuk mengesahkan kehadiran.");
        else if (geoError.code === 2) setError("Lokasi telefon tidak dapat dikesan. Hidupkan GPS dan cuba semula.");
        else if (geoError.code === 3) setError("Pengesanan lokasi mengambil masa terlalu lama. Cuba di kawasan terbuka.");
        else setError(geoError.message || "Lokasi telefon tidak dapat dibaca.");
      } else setError(geoError.message || "Lokasi telefon tidak dapat dibaca.");
    } finally {
      setBusySession("");
    }
  }

  async function submitArrowCount() {
    if (!client || arrowBusy) return;
    const normalized = arrowValue.trim();
    if (!/^(0|[1-9]\d{0,3}|5000)$/.test(normalized)) {
      setError("Masukkan jumlah anak panah bulat antara 0 hingga 5,000.");
      return;
    }
    const totalArrows = Number(normalized);
    if (!Number.isInteger(totalArrows) || totalArrows < 0 || totalArrows > 5000) {
      setError("Jumlah anak panah mesti antara 0 hingga 5,000.");
      return;
    }
    if (arrowNote.trim().length > 500) {
      setError("Catatan tidak boleh melebihi 500 aksara.");
      return;
    }

    setArrowBusy(true);
    setError("");
    setNotice("");
    try {
      const { data: result, error: requestError } = await client.functions.invoke<ArrowSubmitResponse>(
        "public-camp-attendance",
        { body: { action: "arrow_submit", token, total_arrows: totalArrows, participant_note: arrowNote.trim() } },
      );
      if (requestError || !result?.record) {
        setError(requestError ? await readFunctionError(requestError) : "Kiraan anak panah tidak berjaya dihantar.");
      } else {
        setData((current) => {
          if (!current) return current;
          const remaining = current.arrow_counts.filter((item) => item.record_date !== result.record.record_date);
          return { ...current, arrow_counts: [...remaining, result.record].sort((a, b) => a.record_date.localeCompare(b.record_date)) };
        });
        setNotice("Kiraan anak panah berjaya dihantar. Menunggu pengesahan jurulatih.");
      }
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Ralat semasa menghantar kiraan anak panah.");
    } finally {
      setArrowBusy(false);
    }
  }

  async function submitJogging(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || joggingBusy) return;
    const minutes = Number(joggingMinutes);
    const seconds = Number(joggingSeconds);
    const durationSeconds = minutes * 60 + seconds;
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440 ||
        !Number.isInteger(seconds) || seconds < 0 || seconds > 59 ||
        durationSeconds < 1 || durationSeconds > 86400) {
      setError("Masukkan masa jogging yang sah dalam minit dan saat.");
      return;
    }
    if (joggingNote.trim().length > 500) {
      setError("Catatan jogging tidak boleh melebihi 500 aksara.");
      return;
    }
    setJoggingBusy(true);
    setError("");
    setNotice("");
    const { data: result, error: requestError } = await client.functions.invoke<{ submitted: boolean; record: JoggingSubmission }>(
      "public-camp-attendance",
      { body: {
        action: "jogging_submit", token, distance_km: Number(joggingDistance),
        duration_seconds: durationSeconds, participant_note: joggingNote.trim(),
      } },
    );
    setJoggingBusy(false);
    if (requestError || !result?.record) {
      setError(requestError ? await readFunctionError(requestError) : "Rekod jogging tidak berjaya dihantar.");
      return;
    }
    setData((current) => current ? {
      ...current,
      jogging_submissions: [
        result.record,
        ...current.jogging_submissions.filter((item) =>
          !(item.activity_date === result.record.activity_date && item.distance_km === result.record.distance_km)
        ),
      ],
    } : current);
    setJoggingNote("");
    setNotice("Rekod jogging berjaya dihantar. Merit akan dikira selepas jurulatih mengesahkan rekod.");
  }

  function scoreKey(setNumber: number, endNumber: number) {
    return `${scoreSessionId}:${scoreDistance}:${setNumber}:${endNumber}`;
  }

  function scoreValues(setNumber: number, endNumber: number) {
    const saved = data?.scoring_ends.find((item) =>
      item.session_id === scoreSessionId && item.distance_m === scoreDistance &&
      item.set_number === setNumber && item.end_number === endNumber
    );
    return scoreDrafts[scoreKey(setNumber, endNumber)] ??
      (saved ? saved.arrow_scores.map(String) : ["", "", "", "", "", ""]);
  }

  async function submitScoreEnd(setNumber: number, endNumber: number) {
    if (!client || scoreBusyKey) return;
    const key = scoreKey(setNumber, endNumber);
    const values = scoreValues(setNumber, endNumber);
    const scores = values.map((value) => value.trim() === "" ? Number.NaN : Number(value));
    if (scores.length !== 6 || !scores.every((value) => Number.isInteger(value) && value >= 0 && value <= 10)) {
      setError(`Set ${setNumber}, End ${endNumber}: lengkapkan keenam-enam skor (0 hingga 10).`);
      return;
    }
    const saved = data?.scoring_ends.find((item) =>
      item.session_id === scoreSessionId && item.distance_m === scoreDistance &&
      item.set_number === setNumber && item.end_number === endNumber
    );
    if (saved?.verified_at) {
      setError("End ini telah disahkan jurulatih dan dikunci.");
      return;
    }
    setScoreBusyKey(key);
    setError("");
    setNotice("");
    const { data: result, error: requestError } = await client.functions.invoke<{ submitted: boolean; record: ScoreEndRecord }>(
      "public-camp-attendance",
      { body: {
        action: "score_submit", token, session_id: scoreSessionId, distance_m: scoreDistance,
        set_number: setNumber, end_number: endNumber, arrow_scores: scores,
      } },
    );
    setScoreBusyKey("");
    if (requestError || !result?.record) {
      setError(requestError ? await readFunctionError(requestError) : "Skor tidak berjaya disimpan.");
      return;
    }
    setData((current) => {
      if (!current) return current;
      const remaining = current.scoring_ends.filter((item) =>
        !(item.session_id === scoreSessionId && item.distance_m === scoreDistance &&
          item.set_number === setNumber && item.end_number === endNumber)
      );
      return { ...current, scoring_ends: [...remaining, result.record] };
    });
    setNotice(`Set ${setNumber}, End ${endNumber} berjaya disimpan. Jurulatih boleh menyemak dan mengesahkan skor ini.`);
    await loadRecords();
  }

  function erNextEnd(match: ERMatchRecord) {
    if (match.status !== "in_progress" || !match.participant_b_id) return null;
    const history = (data?.er_match_ends ?? [])
      .filter((item) => item.match_id === match.id)
      .sort((a, b) => a.end_number - b.end_number);
    const normalEnds = history.filter((item) => !item.is_shoot_off);
    const shootOffEnds = history.filter((item) => item.is_shoot_off);
    if (normalEnds.length < 5) return { endNumber: normalEnds.length + 1, isShootOff: false };
    if ((match.score_a ?? 0) === 5 && (match.score_b ?? 0) === 5) {
      const lastShootOff = shootOffEnds[shootOffEnds.length - 1];
      if (!lastShootOff || lastShootOff.winner_side === "pending") {
        return { endNumber: 6 + shootOffEnds.length, isShootOff: true };
      }
    }
    return null;
  }

  function erDraftKey(matchId: string, endNumber: number) {
    return `${matchId}:${endNumber}`;
  }

  async function submitERScore(match: ERMatchRecord, nextEnd: { endNumber: number; isShootOff: boolean }) {
    if (!client || erBusyMatchId) return;
    const key = erDraftKey(match.id, nextEnd.endNumber);
    const ownSaved = data?.er_submissions.find((item) =>
      item.match_id === match.id && item.end_number === nextEnd.endNumber
    );
    const draft = erDrafts[key] ?? {
      arrows: ownSaved ? ownSaved.arrow_scores.map(String) : Array(nextEnd.isShootOff ? 1 : 3).fill(""),
      distance: ownSaved?.shoot_off_distance_mm === null || ownSaved?.shoot_off_distance_mm === undefined
        ? "" : String(ownSaved.shoot_off_distance_mm),
    };
    const scores = draft.arrows.map((value) => value.trim() === "" ? Number.NaN : Number(value));
    const expectedCount = nextEnd.isShootOff ? 1 : 3;
    if (scores.length !== expectedCount ||
        !scores.every((value) => Number.isInteger(value) && value >= 0 && value <= 10)) {
      setError(nextEnd.isShootOff
        ? "Masukkan satu skor shoot-off yang sah (0 hingga 10)."
        : "Lengkapkan ketiga-tiga skor anak panah (0 hingga 10).");
      return;
    }
    const distance = draft.distance.trim() === "" ? null : Number(draft.distance);
    if (distance !== null && (!Number.isFinite(distance) || distance < 0)) {
      setError("Jarak ke pusat sasaran mesti nombor positif dalam mm.");
      return;
    }
    setErBusyMatchId(match.id);
    setError("");
    setNotice("");
    const { data: result, error: requestError } = await client.functions.invoke<{
      submitted: boolean; waiting_for_opponent?: boolean; needs_shoot_off_distance?: boolean;
      message?: string; end?: ERMatchEndRecord | null;
    }>("public-camp-attendance", {
      body: {
        action: "er_submit", token, match_id: match.id, end_number: nextEnd.endNumber,
        is_shoot_off: nextEnd.isShootOff, arrow_scores: scores,
        shoot_off_distance_mm: distance,
      },
    });
    setErBusyMatchId("");
    if (requestError || !result?.submitted) {
      setError(requestError ? await readFunctionError(requestError) : "Skor Elimination Round tidak berjaya dihantar.");
      return;
    }
    await loadRecords();
    if (result.needs_shoot_off_distance) {
      setNotice(result.message ?? "Skor shoot-off seri. Masukkan jarak ke pusat sasaran dalam mm.");
    } else if (result.waiting_for_opponent) {
      setNotice("Skor anda telah direkodkan. Menunggu pemanah lawan menghantar skor bagi end ini.");
    } else {
      setNotice(`Skor kedua-dua pemanah untuk ${nextEnd.isShootOff ? "shoot-off" : "End " + nextEnd.endNumber} telah diterima. Keputusan dikira secara automatik.`);
    }
  }

  async function uploadParticipantPhoto(file: File) {
    if (!client || photoBusy) return;
    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setError("Pilih gambar dalam format JPEG, PNG atau WebP.");
      return;
    }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      setError("Saiz gambar mesti tidak melebihi 5 MB.");
      return;
    }

    setPhotoBusy(true);
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.set("action", "upload_photo");
      form.set("token", token);
      form.set("photo", file);
      const { data: result, error: requestError } = await client.functions.invoke<PhotoUploadResponse>(
        "public-camp-attendance", { body: form },
      );
      if (requestError || !result?.uploaded) {
        setError(requestError ? await readFunctionError(requestError) : "Gambar profil tidak berjaya disimpan.");
      } else {
        setData((current) => current ? {
          ...current,
          participant: { ...current.participant, photo_url: result.photo_url },
        } : current);
        setNotice("Gambar profil berjaya dikemas kini.");
      }
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Ralat semasa memuat naik gambar.");
    } finally {
      setPhotoBusy(false);
    }
  }

  const sessions = data?.sessions ?? [];
  const dates = Array.from(new Set(sessions.map((item) => item.session_date)));
  const program = data?.program ?? [];
  const programDates = Array.from(new Set(program.map((item) => item.program_date)));
  const confirmedCount = sessions.filter((item) => item.attendance_confirmed).length;
  const todayArrowDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const todayArrowRecord = data?.arrow_counts?.find((item) => item.record_date === todayArrowDate);
  const arrowDayOpen = Boolean(data && todayArrowDate >= data.camp.start_date &&
    todayArrowDate <= (data.camp.end_date ?? data.camp.start_date));
  const arrowStatusLabels: Record<ArrowCountRecord["status"], string> = {
    submitted: "Menunggu pengesahan",
    verified: "Disahkan jurulatih",
    rejected: "Perlu pembetulan",
  };

  if (loading) return <main className="public-attendance-shell"><div className="public-loading"><div className="brand-mark">KB</div><p>Menyemak kad QR peserta…</p></div></main>;

  if (error && !data) {
    return <main className="public-attendance-shell"><section className="public-attendance-card public-error-card">
      <div className="brand-mark">KB</div><span className="eyebrow">KEM MEMANAH BEGINNER</span>
      <h1>Kad QR tidak dapat disahkan</h1><p>{error}</p>
      <p className="public-help-copy">Gunakan kad QR asal yang diberikan oleh urus setia. Hubungi urus setia jika kad hilang atau rosak.</p>
    </section></main>;
  }
  if (!data) return null;

  return <main className="public-attendance-shell"><section className="public-attendance-card">
    <header className="public-attendance-header"><div className="brand-mark">KB</div>
      <div><span className="eyebrow">KEM MEMANAH BEGINNER</span><h1>{data.camp.camp_name}</h1></div>
    </header>
    <div className="public-welcome">
      <span className="public-chip">KAD QR PESERTA</span>
      <h2>Assalamualaikum, {scoreDisplayName(data.participant.full_name, data.participant.nickname)}</h2>
      <p>{data.camp.location || "Lokasi kem"} · {formatDate(data.camp.start_date)}{data.camp.end_date ? " hingga " + formatDate(data.camp.end_date) : ""}</p>
      <div className="public-progress"><strong>{confirmedCount} / {sessions.length}</strong><span>pengesahan sesi direkodkan</span></div>
    </div>
    <nav className="participant-portal-menu" aria-label="Menu peserta">
      {([
        ["utama", "Papan Pemuka"], ["pengumuman", "Pengumuman"], ["jadual", "Jadual Program"], ["kehadiran", "Kehadiran"],
        ["anakpanah", "Kiraan Anak Panah"], ["profil", "Profil Peserta"],
        ["skor", "Skor Memanah"], ["er", "Elimination Round"], ["merit", "Merit Saya"], ["jogging", "Jogging"], ["ranking", "Ranking"],
      ] as const).map(([key, label]) => (
        <button key={key} type="button" className={activeTab === key ? "participant-menu-active" : ""} onClick={() => setActiveTab(key)}>{label}</button>
      ))}
    </nav>
    {activeTab === "pengumuman" && (
      <section className="participant-announcements">
        <div className="public-section-heading">
          <div><span className="eyebrow">HEBAHAN RASMI KEM</span><h3>Pengumuman & makluman</h3></div>
          <button className="public-refresh" type="button" onClick={() => { setLoading(true); void loadRecords(); }}>Muat semula</button>
        </div>
        {data.announcements.length === 0 ? (
          <p className="participant-module-note">Tiada pengumuman aktif buat masa ini.</p>
        ) : (
          <div className="participant-announcement-list">
            {data.announcements.map((item) => (
              <article className={"participant-announcement-card participant-announcement-" + item.category} key={item.id}>
                <div className="participant-announcement-top">
                  <span>{item.category === "urgent" ? "PENTING" : item.category === "schedule" ? "JADUAL" : item.category === "equipment" ? "PERALATAN" : "UMUM"}</span>
                  <time dateTime={item.publish_at}>{formatAnnouncementDate(item.publish_at)}</time>
                </div>
                <h4>{item.title}</h4>
                <p>{item.message}</p>
                {item.expires_at && <small>Makluman ini sah sehingga {formatAnnouncementDate(item.expires_at)}</small>}
              </article>
            ))}
          </div>
        )}
      </section>
    )}
    {activeTab === "utama" && (
      <section className="participant-dashboard-grid">
        <article className="participant-dashboard-tile">
          <span className="eyebrow">KEHADIRAN</span><strong>{confirmedCount} / {sessions.length}</strong>
          <p>Sesi yang telah disahkan sepanjang kem.</p>
          <button type="button" onClick={() => setActiveTab("kehadiran")}>Semak kehadiran →</button>
        </article>
        <article className="participant-dashboard-tile">
          <span className="eyebrow">KIRAAN ANAK PANAH</span><strong>250 / hari</strong>
          <p>Sasaran harian. Rekod mata hanya selepas disahkan jurulatih.</p>
          <button type="button" onClick={() => setActiveTab("anakpanah")}>Buka rekod →</button>
        </article>
        <article className="participant-dashboard-tile">
          <span className="eyebrow">PRESTASI</span><strong>Skor & ER</strong>
          <p>Semak rekod skor dan keputusan perlawanan apabila modul dibuka.</p>
          <button type="button" onClick={() => setActiveTab("skor")}>Lihat modul →</button>
        </article>
      </section>
    )}
    {activeTab === "jadual" && (
      <section className="program-readonly">
        <div className="program-readonly-hero">
          <span className="eyebrow">JADUAL RASMI KEM</span>
          <h3>Program latihan 5 hari</h3>
          <p>8–12 Disember 2026 · Team Recurve Kedah</p>
          <span className="program-readonly-tag">Paparan sahaja · Tidak boleh diedit oleh peserta</span>
        </div>
        {programDates.map((date, index) => (
          <article className="program-day-card" key={date}>
            <header className="program-day-header">
              <div className="program-day-number">{String(index + 1).padStart(2, "0")}</div>
              <div><span className="eyebrow">HARI {index + 1}</span><h4>{formatDate(date)}</h4></div>
              <span className="program-day-count">{program.filter((item) => item.program_date === date).length} aktiviti</span>
            </header>
            <div className="program-timeline">
              {program.filter((item) => item.program_date === date).map((item) => (
                <div className={"program-timeline-item category-" + item.activity_category} key={item.id}>
                  <div className="program-time-column">
                    <strong>{item.start_time ? formatTime(item.start_time) : "—"}</strong>
                    <span>{item.end_time ? formatTime(item.end_time) : item.start_time ? "tamat belum ditetapkan" : "masa belum ditetapkan"}</span>
                  </div>
                  <div className="program-timeline-marker"><span /></div>
                  <div className="program-activity-card">
                    <div className="program-activity-top">
                      <span className="program-category">{categoryLabels[item.activity_category] ?? "Aktiviti"}</span>
                      {item.is_parallel && <span className="program-parallel">Aktiviti serentak</span>}
                    </div>
                    <strong>{item.activity_title}</strong>
                    {item.activity_details && <p>{item.activity_details}</p>}
                    {item.start_time && <small>{formatTimeRange(item.start_time, item.end_time)}</small>}
                  </div>
                </div>
              ))}
            </div>
          </article>
        ))}
        <p className="program-readonly-footnote">Jadual ini ialah rujukan rasmi peserta. Sebarang perubahan akan dimaklumkan oleh urus setia atau jurulatih.</p>
      </section>
    )}
    {activeTab === "kehadiran" && (    <section className="public-sessions">
      <div className="public-section-heading"><div><span className="eyebrow">REKOD KEHADIRAN</span><h3>Jadual sesi kem</h3></div>
        <button className="public-refresh" type="button" onClick={() => { setLoading(true); void loadRecords(); }}>Muat semula</button>
      </div>
      {dates.map((date) => <div className="public-day-group" key={date}>
        <h4>{formatDate(date)}</h4>
        {sessions.filter((item) => item.session_date === date).map((item) => <article className="public-session-card" key={item.id}>
          <div className="public-session-top"><div><strong>{item.session_title}</strong><span>{formatTime(item.start_time)}</span></div>
            {item.attendance_confirmed ? <span className="public-status-confirmed">Hadir disahkan</span> : <span className="public-status-pending">Belum disahkan</span>}
          </div>
          {item.attendance_confirmed && item.marked_at
            ? <div className="public-confirmed-time"><span className="public-check-icon">✓</span> Kehadiran disahkan pada <strong>{formatServerTimestamp(item.marked_at)}</strong></div>
            : <>
              <p className="public-session-hint">{item.checkin_window_reason}</p>
              <button className="public-checkin-button" type="button" disabled={!item.checkin_window_open || Boolean(busySession)} onClick={() => void confirmAttendance(item)}>
                {busySession === item.id ? "Mengesan lokasi…" : "Sahkan Kehadiran"}
              </button>
            </>}
        </article>)}
      </div>)}
    </section>)}
    {activeTab === "anakpanah" && (
      <section className="participant-coming-panel participant-arrow-panel">
        <span className="eyebrow">KIRAAN ANAK PANAH HARIAN</span>
        <h3>Rekod tembakan hari ini</h3>
        <div className="participant-rule-row">
          <span>Sasaran harian</span><strong>{data.arrow_rule.daily_arrow_target} anak panah</strong>
        </div>
        <div className="participant-rule-row">
          <span>Jumlah mata merit terkumpul</span><strong>{data.merit_points > 0 ? "+" : ""}{data.merit_points} mata</strong>
        </div>
        {todayArrowRecord ? (
          <div className="public-arrow-current">
            <div><span>REKOD {formatDate(todayArrowRecord.record_date)}</span><strong>{todayArrowRecord.total_arrows} anak panah</strong></div>
            <span className={"public-arrow-status public-arrow-status-" + todayArrowRecord.status}>{arrowStatusLabels[todayArrowRecord.status]}</span>
            {todayArrowRecord.coach_note && <p>Catatan jurulatih: {todayArrowRecord.coach_note}</p>}
          </div>
        ) : (
          <p>Belum ada kiraan dihantar untuk hari ini.</p>
        )}
        {arrowDayOpen && todayArrowRecord?.status !== "verified" ? (
          <div className="public-arrow-form">
            <label>Jumlah anak panah ditembak
              <input
                type="number" min="0" max="5000" step="1" inputMode="numeric"
                value={arrowValue} onChange={(event) => setArrowValue(event.target.value)}
                placeholder="Contoh: 250" disabled={arrowBusy}
              />
            </label>
            <label>Catatan peserta <span>(pilihan)</span>
              <textarea
                maxLength={500} rows={3} value={arrowNote}
                onChange={(event) => setArrowNote(event.target.value)}
                placeholder="Contoh: Berhenti awal kerana hujan" disabled={arrowBusy}
              />
            </label>
            <button className="public-checkin-button" type="button" disabled={arrowBusy || arrowValue.trim() === ""} onClick={() => void submitArrowCount()}>
              {arrowBusy ? "Menghantar rekod…" : todayArrowRecord ? "Kemas kini kiraan" : "Hantar kiraan anak panah"}
            </button>
            <small>Rekod hanya akan dikira sebagai mata merit selepas disahkan jurulatih.</small>
          </div>
        ) : !arrowDayOpen ? (
          <span className="participant-module-note">Borang akan dibuka pada tarikh kem berlangsung.</span>
        ) : (
          <span className="participant-module-note">Rekod hari ini telah dikunci selepas pengesahan jurulatih.</span>
        )}
        <div className="public-arrow-history">
          <h4>Rekod sepanjang kem</h4>
          {data.arrow_counts.length === 0 ? <p>Belum ada rekod dihantar.</p> : data.arrow_counts.map((item) => (
            <div className="public-arrow-history-row" key={item.id}>
              <span>{formatDate(item.record_date)}</span>
              <strong>{item.total_arrows} anak panah</strong>
              <small className={"public-arrow-status public-arrow-status-" + item.status}>{arrowStatusLabels[item.status]}</small>
            </div>
          ))}
        </div>
      </section>
    )}
    {activeTab === "profil" && (
      <section className="participant-coming-panel">
        <span className="eyebrow">PROFIL PESERTA</span>
        <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap", margin: "12px 0 18px" }}>
          {data.participant.photo_url ? (
            <img
              src={data.participant.photo_url}
              alt={"Gambar profil " + data.participant.full_name}
              style={{ width: 112, height: 112, borderRadius: "50%", objectFit: "cover", border: "3px solid #dce8df" }}
            />
          ) : (
            <div
              aria-label="Belum ada gambar profil"
              style={{ width: 112, height: 112, borderRadius: "50%", display: "grid", placeItems: "center", background: "#e9f0eb", color: "#315b43", fontSize: 38, fontWeight: 700 }}
            >
              {data.participant.full_name.charAt(0).toUpperCase()}
            </div>
          )}
          <div style={{ minWidth: 0, flex: "1 1 220px" }}>
            <h3 style={{ margin: "0 0 6px" }}>{data.participant.full_name}</h3>
            <p style={{ margin: "0 0 7px", color: "#176b73", fontWeight: 800 }}>Nama panggilan: {scoreDisplayName(data.participant.full_name, data.participant.nickname)}</p>
            <p style={{ margin: 0 }}>Gambar profil ini hanya boleh dikemas kini melalui kad QR peserta berdaftar.</p>
          </div>
        </div>
        <label style={{ display: "grid", gap: 8, maxWidth: 420, fontWeight: 600 }}>
          {photoBusy ? "Sedang memuat naik gambar…" : "Pilih gambar profil"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={photoBusy}
            onChange={(event) => {
              const selected = event.currentTarget.files?.[0];
              if (selected) void uploadParticipantPhoto(selected);
              event.currentTarget.value = "";
            }}
          />
        </label>
        <span className="participant-module-note">Format JPEG, PNG atau WebP · Maksimum 5 MB. Gambar disimpan dalam storan peribadi dan pautan paparannya mempunyai tempoh sah terhad.</span>
      </section>
    )}
    {activeTab === "skor" && (
      <section className="participant-coming-panel participant-score-panel">
        <div className="public-score-heading">
          <div><span className="eyebrow">SCORECARD PESERTA</span><h3>Rekod skor latihan</h3></div>
          <button className="public-refresh" type="button" onClick={() => { setLoading(true); void loadRecords(); }}>Muat semula</button>
        </div>
        <p>Masukkan skor enam anak panah bagi setiap end. Setiap jarak mempunyai 2 set × 6 end (72 anak panah). Jumlah dikira secara automatik. Skor akan dikunci selepas disahkan jurulatih.</p>
        <div className="public-score-filters">
          <label>Sesi latihan
            <select value={scoreSessionId} onChange={(event) => setScoreSessionId(event.target.value)}>
              <option value="">Pilih sesi latihan</option>
              {data.sessions.map((item) => <option key={item.id} value={item.id}>{formatDate(item.session_date)} · {item.session_title}</option>)}
            </select>
          </label>
          <label>Jarak
            <select value={scoreDistance} onChange={(event) => setScoreDistance(Number(event.target.value))}>
              {[70, 60, 50, 40, 30].map((distance) => <option key={distance} value={distance}>{distance} meter</option>)}
            </select>
          </label>
        </div>
        {!scoreSessionId ? <p className="participant-module-note">Tiada sesi latihan tersedia untuk kem ini.</p> : (
          <>
            <div className="public-score-total-grid">
              {[1, 2].map((setNumber) => {
                const completed = [1, 2, 3, 4, 5, 6].map((endNumber) =>
                  data.scoring_ends.find((item) =>
                    item.session_id === scoreSessionId && item.distance_m === scoreDistance &&
                    item.set_number === setNumber && item.end_number === endNumber
                  )
                ).filter((item) => Boolean(item));
                const total = completed.reduce((sum, item) => sum + Number(item?.total_score ?? 0), 0);
                return <article key={setNumber}><span>SET {setNumber}</span><strong>{total}</strong><small>{completed.length}/6 end direkodkan</small></article>;
              })}
              <article className="public-score-total-overall">
                <span>JUMLAH KESELURUHAN</span>
                <strong>{data.scoring_ends.filter((item) => item.session_id === scoreSessionId && item.distance_m === scoreDistance).reduce((sum, item) => sum + Number(item.total_score ?? 0), 0)}</strong>
                <small>{scoreDistance} meter</small>
              </article>
            </div>
            {([70, 50, 30] as number[]).includes(scoreDistance) && (() => {
              const review = data.scoring_merit_reviews.find((item) =>
                item.session_id === scoreSessionId && item.distance_m === scoreDistance
              );
              const rules = scoreDistance === 70
                ? "600–610: +5 · 611–619: +8 · 620–629: +10 · 630–639: +12 · 640 ke atas: +15"
                : scoreDistance === 50
                  ? "600–615: +1 · 616–629: +2 · 630 ke atas: +3"
                  : "620–639: +1 · 640–659: +2 · 660 ke atas: +3";
              return <div className="public-score-merit">
                <div><strong>MERIT SCORING {scoreDistance}M</strong><small>{rules}</small></div>
                {review ? <>
                  <span className={review.status === "approved" ? "public-score-status verified" : "public-score-status pending"}>
                    {review.status === "approved" ? "Disahkan coach" : "Menunggu pengesahan coach"}
                  </span>
                  <strong>{review.total_score}/720 · {review.merit_points > 0 ? "+" : ""}{review.merit_points} mata merit</strong>
                </> : <small>Lengkapkan 12 end (72 anak panah). Merit dikira selepas semua skor disahkan coach.</small>}
              </div>;
            })()}
            {([60, 40] as number[]).includes(scoreDistance) && (
              <div className="public-score-merit"><strong>Tiada merit scoring ditetapkan untuk jarak {scoreDistance}m.</strong></div>
            )}
            <div className="public-score-table-wrap">
              <table className="public-score-table">
                <thead><tr><th>SET</th><th>END</th>{[1, 2, 3, 4, 5, 6].map((index) => <th key={index}>A{index}</th>)}<th>JUMLAH</th><th>STATUS</th><th></th></tr></thead>
                <tbody>
                  {[1, 2].flatMap((setNumber) => [1, 2, 3, 4, 5, 6].map((endNumber) => {
                    const saved = data.scoring_ends.find((item) =>
                      item.session_id === scoreSessionId && item.distance_m === scoreDistance &&
                      item.set_number === setNumber && item.end_number === endNumber
                    );
                    const values = scoreValues(setNumber, endNumber);
                    const complete = values.length === 6 && values.every((value) =>
                      value.trim() !== "" && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 10
                    );
                    const total = complete ? values.reduce((sum, value) => sum + Number(value), 0) : null;
                    const key = scoreKey(setNumber, endNumber);
                    return <tr key={key} className={saved?.verified_at ? "public-score-verified" : ""}>
                      <td><strong>{setNumber}</strong></td><td>{endNumber}</td>
                      {values.map((value, index) => <td key={index}><input
                        aria-label={`Set ${setNumber}, End ${endNumber}, Anak panah ${index + 1}`}
                        type="number" min="0" max="10" step="1" inputMode="numeric"
                        value={value} placeholder="–"
                        disabled={Boolean(saved?.verified_at) || scoreBusyKey === key}
                        onChange={(event) => setScoreDrafts((current) => ({ ...current, [key]: values.map((item, i) => i === index ? event.target.value : item) }))}
                      /></td>)}
                      <td><strong>{total ?? saved?.total_score ?? "—"}</strong></td>
                      <td>{saved?.verified_at ? <span className="public-score-status verified">Disahkan</span> : saved ? <span className="public-score-status pending">Menunggu semakan</span> : <span className="public-score-status empty">Belum direkodkan</span>}</td>
                      <td><button type="button" className="public-score-save" disabled={Boolean(saved?.verified_at) || scoreBusyKey === key || !complete}
                        onClick={() => void submitScoreEnd(setNumber, endNumber)}>
                        {scoreBusyKey === key ? "Simpan…" : saved ? "Kemas kini" : "Simpan"}
                      </button></td>
                    </tr>;
                  }))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    )}
    {activeTab === "er" && (
      <section className="participant-coming-panel participant-er-panel">
        <div className="public-score-heading">
          <div><span className="eyebrow">ROUND ROBIN LEAGUE</span><h3>Jadual perlawanan saya</h3></div>
          <button className="public-refresh" type="button" onClick={() => { setLoading(true); void loadRecords(); }}>Muat semula</button>
        </div>
        <p>Masukkan skor anak panah sendiri sahaja. Skor Pemanah A dan B akan digabungkan selepas kedua-dua pihak menghantar rekod. Mata set dan pemenang dikira secara automatik.</p>
        {data.er_matches.length === 0 ? <p className="participant-module-note">Belum ada perlawanan didaftarkan untuk anda.</p> : (
          <div className="public-er-match-list">
            {data.er_matches.map((match) => {
              const isA = match.participant_a_id === data.participant.id;
              const side = isA ? "A" : "B";
              const opponentId = isA ? match.participant_b_id : match.participant_a_id;
              const opponent = data.er_opponents.find((item) => item.id === opponentId);
              const history = data.er_match_ends.filter((item) => item.match_id === match.id).sort((a, b) => a.end_number - b.end_number);
              const next = erNextEnd(match);
              const ownSaved = next ? data.er_submissions.find((item) => item.match_id === match.id && item.end_number === next.endNumber) : undefined;
              const key = next ? erDraftKey(match.id, next.endNumber) : "";
              const draft = next ? erDrafts[key] ?? {
                arrows: ownSaved ? ownSaved.arrow_scores.map(String) : Array(next.isShootOff ? 1 : 3).fill(""),
                distance: ownSaved?.shoot_off_distance_mm === null || ownSaved?.shoot_off_distance_mm === undefined ? "" : String(ownSaved.shoot_off_distance_mm),
              } : null;
              const ownTotal = draft ? draft.arrows.reduce((sum, value) => sum + (value.trim() === "" ? 0 : Number(value)), 0) : 0;
              const winnerName = match.winner_participant_id === data.participant.id ? scoreDisplayName(data.participant.full_name, data.participant.nickname) :
                match.winner_participant_id ? scoreDisplayName(opponent?.full_name ?? "Pemenang", opponent?.nickname) : "";
              return <article className="public-er-match-card" key={match.id}>
                <header><div><span className="eyebrow">{formatERStageName(match.stage_name)}</span><h4>Perlawanan {match.match_number}</h4></div>
                  <span className={`public-er-status public-er-status-${match.status}`}>{match.status === "in_progress" ? "Sedang berlangsung" : match.status === "completed" ? "Selesai" : match.status === "walkover" ? "Walkover" : match.status === "cancelled" ? "Dibatalkan" : "Dijadualkan"}</span>
                </header>
                <div className="public-er-score-line">
                  <div className={match.winner_participant_id === match.participant_a_id ? "winner" : ""}><span>A · {isA ? scoreDisplayName(data.participant.full_name, data.participant.nickname) : scoreDisplayName(opponent?.full_name ?? "Pemanah A", opponent?.nickname)}</span><strong>{match.score_a ?? 0}</strong></div>
                  <b>—</b>
                  <div className={match.winner_participant_id === match.participant_b_id ? "winner" : ""}><span>B · {!isA ? scoreDisplayName(data.participant.full_name, data.participant.nickname) : scoreDisplayName(opponent?.full_name ?? "Pemanah B", opponent?.nickname)}</span><strong>{match.score_b ?? 0}</strong></div>
                </div>
                <small className="public-er-score-caption">MATA SET · keputusan setiap end: 2 / 1 / 0</small>
                {winnerName && <p className="public-er-winner">Pemenang: <strong>{winnerName}</strong></p>}
                {history.length > 0 && <div className="public-er-history">
                  <strong>Butiran setiap end</strong>
                  {history.map((end) => <div className="public-er-history-row" key={end.id}>
                    <div className="public-er-history-heading">
                      <strong>{end.is_shoot_off ? `Shoot-off ${end.end_number - 5}` : `End ${end.end_number}`}</strong>
                      <span>{end.total_score_a} – {end.total_score_b}</span>
                      <small>{end.is_shoot_off ? end.winner_side === "a" ? "A menang" : end.winner_side === "b" ? "B menang" : "Seri" : `Mata set +${end.set_points_a} : +${end.set_points_b}`}</small>
                    </div>
                    <div className="public-er-arrow-detail"><span>A: {end.arrow_scores_a.join(" · ")} = <strong>{end.total_score_a}</strong></span><span>B: {end.arrow_scores_b.join(" · ")} = <strong>{end.total_score_b}</strong></span></div>
                    {end.is_shoot_off && (end.shoot_off_distance_a_mm !== null || end.shoot_off_distance_b_mm !== null) &&
                      <small className="public-er-distance-detail">Jarak ke pusat: A {end.shoot_off_distance_a_mm ?? "—"} mm · B {end.shoot_off_distance_b_mm ?? "—"} mm</small>}
                  </div>)}
                </div>}
                {next && draft && <div className="public-er-entry">
                  <div className="public-er-entry-title"><strong>{next.isShootOff ? `SHOOT-OFF ${next.endNumber - 5}` : `END ${next.endNumber}`}</strong><span>{next.isShootOff ? "1 anak panah" : "3 anak panah"}</span></div>
                  <p>Masukkan skor Pemanah {side} ({scoreDisplayName(data.participant.full_name, data.participant.nickname)})</p>
                  <div className="public-er-arrow-inputs">
                    {draft.arrows.map((value, index) => <label key={index}>A{index + 1}
                      <input type="number" min="0" max="10" step="1" inputMode="numeric" value={value} placeholder="0–10"
                        disabled={erBusyMatchId === match.id}
                        onChange={(event) => setErDrafts((current) => ({ ...current, [key]: { ...draft, arrows: draft.arrows.map((item, i) => i === index ? event.target.value : item) } }))} />
                    </label>)}
                  </div>
                  {next.isShootOff && <label className="public-er-distance-input">Jarak ke pusat sasaran (mm) <span>Isi jika skor sama</span>
                    <input type="number" min="0" step="0.1" inputMode="decimal" value={draft.distance} placeholder="Contoh: 12.5"
                      disabled={erBusyMatchId === match.id}
                      onChange={(event) => setErDrafts((current) => ({ ...current, [key]: { ...draft, distance: event.target.value } }))} />
                  </label>}
                  {ownSaved && <small className="public-er-pending-note">Skor anda telah dihantar untuk end ini. Anda masih boleh mengemas kini sehingga keputusan end dimuktamadkan.</small>}
                  <div className="public-er-entry-total"><span>Jumlah skor anda</span><strong>{ownTotal}</strong></div>
                  <button type="button" className="public-score-save public-er-submit" disabled={erBusyMatchId === match.id}
                    onClick={() => void submitERScore(match, next)}>
                    {erBusyMatchId === match.id ? "Menghantar…" : ownSaved ? "Kemas kini skor saya" : "Hantar skor saya"}
                  </button>
                </div>}
                {!next && match.status === "scheduled" && <p className="participant-module-note">Menunggu jurulatih memulakan perlawanan sebelum skor boleh dihantar.</p>}
                {!next && (match.status === "completed" || match.status === "walkover") && <p className="participant-module-note">Perlawanan telah selesai. Semak butiran setiap end di atas.</p>}
                {match.venue && <small className="public-er-venue">Lokasi: {match.venue}</small>}
              </article>;
            })}
          </div>
        )}
      </section>
    )}
    {activeTab === "merit" && (
      <section className="participant-coming-panel participant-ranking-panel">
        <div className="public-score-heading">
          <div><span className="eyebrow">MERIT PERIBADI</span><h3>Merit saya</h3></div>
          <button className="public-refresh" type="button" onClick={() => { setLoading(true); void loadRecords(); }}>Muat semula</button>
        </div>
        <div className="public-ranking-mine">
          <span>JUMLAH MERIT DISAHKAN</span>
          <strong>{formatPoints(data.merit_points)}</strong>
          <small>Hanya merit yang telah disahkan dikira.</small>
        </div>
        {data.merit_ledger.length === 0 ? <p className="participant-module-note">Belum ada merit yang disahkan untuk KEM ini.</p> : (
          <div className="public-ranking-list">
            {data.merit_ledger.map((item, index) => (
              <article className="public-ranking-item" key={item.event_type + item.created_at + index}>
                <div className="public-ranking-person">
                  <strong>{({
                    attendance_present: "Kehadiran",
                    attendance_punctual: "Tepat masa",
                    attendance_late: "Lewat",
                    attendance_absent: "Tidak hadir",
                    arrows_target_met: "Cukup 250 anak panah",
                    scoring_points: "Scoring",
                    er_points: "Ranking ER",
                    jogging_points: "Jogging",
                    coach_assessment: "Penilaian jurulatih",
                    manual_adjustment: "Pelarasan merit",
                    late: "Lewat",
                  } as Record<string, string>)[item.event_type] ?? item.event_type}</strong>
                  <small>{item.note || "Rekod merit"} · {formatAnnouncementDate(item.created_at)}</small>
                </div>
                <strong>{formatPoints(item.points)}</strong>
              </article>
            ))}
          </div>
        )}
      </section>
    )}
    {activeTab === "jogging" && (
      <section className="participant-coming-panel participant-ranking-panel">
        <div className="public-score-heading">
          <div><span className="eyebrow">KECERGASAN FIZIKAL</span><h3>Hantar rekod jogging</h3></div>
          <button className="public-refresh" type="button" onClick={() => { setLoading(true); void loadRecords(); }}>Muat semula</button>
        </div>
        <p>Masukkan jarak dan masa yang dicapai. Rekod akan disemak oleh jurulatih sebelum merit diberikan.</p>
        <form className="public-jogging-form" onSubmit={submitJogging}>
          <label>Jarak
            <select value={joggingDistance} onChange={(event) => setJoggingDistance(event.target.value)}>
              <option value="2.5">2.5 km</option><option value="4.8">4.8 km</option>
            </select>
          </label>
          <div className="public-jogging-time">
            <label>Minit<input type="number" min="0" max="1440" inputMode="numeric" value={joggingMinutes} onChange={(event) => setJoggingMinutes(event.target.value)} placeholder="Minit" required /></label>
            <label>Saat<input type="number" min="0" max="59" inputMode="numeric" value={joggingSeconds} onChange={(event) => setJoggingSeconds(event.target.value)} placeholder="00" required /></label>
          </div>
          <label>Catatan (pilihan)<textarea maxLength={500} value={joggingNote} onChange={(event) => setJoggingNote(event.target.value)} placeholder="Catatan ringkas jika perlu" /></label>
          <button className="primary-button" type="submit" disabled={joggingBusy || !joggingMinutes.trim()}>
            {joggingBusy ? "Menghantar…" : "Hantar rekod jogging"}
          </button>
        </form>
        <div className="public-jogging-rules">
          <p><strong>2.5 km:</strong> lengkap +1 mata; bawah 15:00 tambah +1.</p>
          <p><strong>4.8 km:</strong> lengkap +2 mata; bawah 40:00 tambah +2.</p>
          <small>Rekod hanya masuk dalam merit selepas jurulatih mengesahkan.</small>
        </div>
        <h4>Sejarah rekod saya</h4>
        {data.jogging_submissions.length === 0 ? <p className="participant-module-note">Belum ada rekod jogging.</p> : (
          <div className="public-ranking-list">
            {data.jogging_submissions.map((item) => (
              <article className="public-ranking-item" key={item.id}>
                <div className="public-ranking-person">
                  <strong>{Number(item.distance_km).toFixed(1)} km · {Math.floor(item.duration_seconds / 60)}:{String(item.duration_seconds % 60).padStart(2, "0")}</strong>
                  <small>{formatAnnouncementDate(item.activity_date)}{item.coach_note ? " · " + item.coach_note : ""}</small>
                </div>
                <span className={`merit-status merit-status-${item.status}`}>{item.status === "pending" ? "Menunggu" : item.status === "approved" ? "Disahkan" : "Ditolak"}</span>
              </article>
            ))}
          </div>
        )}
      </section>
    )}
    {activeTab === "ranking" && (
      <section className="participant-coming-panel participant-ranking-panel">
        <div className="public-score-heading">
          <div><span className="eyebrow">RANKING KEM</span><h3>Kedudukan peserta</h3></div>
          <button className="public-refresh" type="button" onClick={() => { setLoading(true); void loadRecords(); }}>Muat semula</button>
        </div>
        <p>Ranking menunjukkan kedudukan sahaja. Jumlah merit dan pecahan markah atlet lain tidak dipaparkan.</p>
        <div className="merit-category-tabs">
          <button type="button" className={rankingCategory === "all" ? "active" : ""} onClick={() => setRankingCategory("all")}>Keseluruhan</button>
          <button type="button" className={rankingCategory === "lelaki" ? "active" : ""} onClick={() => setRankingCategory("lelaki")}>Lelaki</button>
          <button type="button" className={rankingCategory === "perempuan" ? "active" : ""} onClick={() => setRankingCategory("perempuan")}>Perempuan</button>
        </div>
        {(() => {
          const rankOf = (item: ParticipantRanking) => rankingCategory === "lelaki"
            ? item.rank_male
            : rankingCategory === "perempuan" ? item.rank_female : item.rank_position;
          const mine = data.rankings.find((item) => item.participant_id === data.participant.id);
          const minePosition = mine ? rankOf(mine) : null;
          const visible = data.rankings
            .filter((item) => rankingCategory === "all" || normalizedGender(item.gender) === rankingCategory)
            .sort((a, b) => (rankOf(a) ?? Number.MAX_SAFE_INTEGER) - (rankOf(b) ?? Number.MAX_SAFE_INTEGER) ||
              a.full_name.localeCompare(b.full_name, "ms-MY"));
          return <>
            {mine && <div className="public-ranking-mine">
              <span>KEDUDUKAN ANDA</span>
              <strong>{minePosition === null ? "Belum ada kedudukan" : `#${minePosition}`}</strong>
            </div>}
            {visible.length === 0 ? <p className="participant-module-note">Belum ada peserta aktif untuk dipaparkan.</p> : (
              <div className="public-ranking-list">
                {visible.map((item) => (
                  <article className={item.participant_id === data.participant.id ? "public-ranking-item public-ranking-item-mine" : "public-ranking-item"} key={item.participant_id}>
                    <span className="public-ranking-position">{rankOf(item) === null ? "—" : `#${rankOf(item)}`}</span>
                    <div className="public-ranking-person"><strong>{scoreDisplayName(item.full_name, item.nickname)}</strong></div>
                  </article>
                ))}
              </div>
            )}
          </>;
        })()}
        <small className="participant-module-note">Jika jumlah merit sama, atlet berkongsi kedudukan yang sama.</small>
      </section>
    )}
    {notice && <div className="public-notice public-notice-success">{notice}</div>}
    {error && <div className="public-notice public-notice-error">{error}</div>}
    <p className="public-security-note">Kehadiran hanya dibuka pada tarikh dan waktu sesi. Data yang dipaparkan adalah milik peserta yang menggunakan kad QR ini.</p>
    <footer className="public-footer">SISTEM KEM MEMANAH BEGINNER · MASA DIREKODKAN OLEH PELAYAN</footer>
  </section></main>;
}
