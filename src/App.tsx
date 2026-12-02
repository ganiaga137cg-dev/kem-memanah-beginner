import type { FormEvent } from "react";
import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import { scoreDisplayName } from "./lib/participantNames";
import QRCode from "qrcode";
import PublicAttendance from "./components/PublicAttendance";
import ScoringCard from "./components/ScoringCard";
import EliminationRound from "./components/EliminationRound";
import RankingBoard from "./components/RankingBoard";
import ReportsAnalytics from "./components/ReportsAnalytics";
import Announcements from "./components/Announcements";
import Settings from "./components/Settings";
import ActivityLog from "./components/ActivityLog";
import JoggingModule from "./components/JoggingModule";
import CoachAssessment from "./components/CoachAssessment";
import AthletePerformance from "./components/AthletePerformance";

type Page = "dashboard" | "camps" | "program" | "participants" | "attendance" | "arrows" | "jogging" | "assessment" | "athlete-profile" | "scoring" | "elimination" | "er-ranking" | "ranking" | "reports" | "announcements" | "activity" | "settings";

const navSections: { label: string; items: { page: Page; label: string; icon: string; available: boolean }[] }[] = [
  { label: "UTAMA", items: [
    { page: "dashboard", label: "Papan Pemuka", icon: "▦", available: true },
    { page: "camps", label: "Pengurusan Kem", icon: "⌂", available: true },
    { page: "program", label: "Jadual Program", icon: "◷", available: true },
    { page: "participants", label: "Senarai Peserta", icon: "◎", available: true },
  ] },
  { label: "PENGURUSAN LATIHAN", items: [
    { page: "attendance", label: "Kehadiran", icon: "✓", available: true },
    { page: "arrows", label: "Kiraan Anak Panah", icon: "➶", available: true },
    { page: "jogging", label: "Jogging & PB", icon: "🏃", available: true },
    { page: "assessment", label: "Penilaian Coach", icon: "★", available: true },
    { page: "scoring", label: "Skor Memanah", icon: "⊙", available: true },
    { page: "elimination", label: "Pertandingan Rotate (ER)", icon: "⚔", available: true },
  ] },
  { label: "PRESTASI", items: [
    { page: "er-ranking", label: "Ranking ER", icon: "🏆", available: true },
    { page: "ranking", label: "Ranking Keseluruhan", icon: "↗", available: true },
    { page: "athlete-profile", label: "Profil Prestasi Atlet", icon: "◎", available: true },
    { page: "reports", label: "Laporan", icon: "▤", available: true },
  ] },
  { label: "SISTEM", items: [
    { page: "announcements", label: "Pengumuman", icon: "◉", available: true },
    { page: "activity", label: "Log Aktiviti", icon: "◴", available: true },
    { page: "settings", label: "Tetapan", icon: "⚙", available: true },
  ] },
];

const pageTitles: Record<Page, string> = {
  dashboard: "Papan Pemuka",
  camps: "Pengurusan Kem",
  program: "Jadual Program",
  participants: "Senarai Peserta",
  attendance: "Rekod Kehadiran",
  arrows: "Kiraan Anak Panah",
  jogging: "Jogging & Rekod PB",
  assessment: "Penilaian Jurulatih",
  "athlete-profile": "Profil Prestasi Atlet",
  scoring: "Skor Memanah",
  elimination: "Pertandingan Rotate (ER)",
  "er-ranking": "Ranking ER",
  ranking: "Ranking Keseluruhan",
  reports: "Laporan & Analitik",
  announcements: "Pengumuman",
  activity: "Jejak Aktiviti",
  settings: "Tetapan Sistem",
};

const pageDescriptions: Record<Page, string> = {
  dashboard: "Ringkasan keseluruhan aktiviti kem memanah.",
  camps: "Daftar dan urus siri kem memanah.",
  program: "Jadual harian, masa latihan, aktiviti dan pengisian program kem.",
  participants: "Pangkalan data peserta, profil dan gambar pemanah.",
  attendance: "Rekod kehadiran peserta mengikut sesi latihan.",
  arrows: "Rekod jumlah anak panah harian dan pengesahan jurulatih.",
  jogging: "Rekod jarak, masa, pace dan rekod peribadi atlet dengan pengesahan jurulatih.",
  assessment: "Penilaian teknik, konsistensi, disiplin, komitmen dan perkembangan atlet.",
  "athlete-profile": "Gabungan rekod skor, kehadiran, ER, jogging, penilaian coach dan mata merit setiap atlet.",
  scoring: "Rekod skor memanah mengikut jarak, set, end dan anak panah.",
  elimination: "Jadual rotate semua lawan semua, keputusan dan rekod perlawanan ER.",
  "er-ranking": "Leaderboard liga ER berdasarkan jumlah kemenangan atlet.",
  ranking: "Kedudukan keseluruhan berdasarkan prestasi dan mata merit.",
  reports: "Hasilkan ringkasan kem, prestasi dan laporan PDF.",
  announcements: "Hebahan jadual, perubahan masa dan makluman rasmi kem.",
  activity: "Semak sejarah perubahan data dan tindakan dalam sistem.",
  settings: "Profil akaun Admin dan keselamatan akses sistem.",
};
type Camp = {
  id: string;
  camp_code: string | null;
  camp_name: string;
  location: string | null;
  start_date: string;
  end_date: string | null;
  status: "draft" | "planned" | "ongoing" | "completed" | "cancelled";
};
type Participant = {
  id: string;
  participant_code: string;
  full_name: string;
  nickname: string | null;
  gender: "lelaki" | "perempuan" | "tidak_dinyatakan" | null;
  birth_date: string | null;
  school_name: string | null;
  school_level?: string | null;
  age_years?: number | null;
  special_case?: boolean;
  experience_level?: string | null;
  shooting_distances?: string[];
  shooting_distance_note?: string | null;
  shirt_size?: string | null;
  previous_coach?: string | null;
  meal_required?: boolean;
  meal_fee_per_day?: number;
};
type CampParticipant = {
  id: string;
  camp_id: string;
  participant_id: string;
  registration_status: "active" | "completed" | "withdrawn";
};
type TrainingSession = {
  id: string;
  camp_id: string;
  session_title: string;
  session_date: string;
  session_type: string;
  start_time: string | null;
  end_time: string | null;
  status: string;
  venue: string | null;
};
type ProgramItem = {
  id: string;
  camp_id: string;
  program_date: string;
  start_time: string | null;
  end_time: string | null;
  activity_title: string;
  activity_details: string | null;
  activity_category: string;
  display_order: number;
  is_parallel: boolean;
};
type AttendanceStatus = "hadir" | "tidak_hadir" | "lewat" | "bersebab";
type ArrowCountRecord = {
  id: string;
  camp_id: string;
  participant_id: string;
  record_date: string;
  total_arrows: number;
  status: "submitted" | "verified" | "rejected";
  participant_note: string | null;
  coach_note: string | null;
  submitted_at: string;
  reviewed_at: string | null;
};
type QRCard = { fullName: string; participantCode: string; campName: string; image: string };

const statusLabels: Record<Camp["status"], string> = {
  draft: "Draf",
  planned: "Dirancang",
  ongoing: "Sedang berlangsung",
  completed: "Selesai",
  cancelled: "Dibatalkan",
};
const attendanceLabels: Record<AttendanceStatus, string> = {
  hadir: "Hadir",
  tidak_hadir: "Tidak hadir",
  lewat: "Lewat",
  bersebab: "Tidak hadir bersebab",
};

function formatDate(value?: string | null) {
  if (!value) return "Belum ditetapkan";
  return new Intl.DateTimeFormat("ms-MY", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${value}T00:00:00`));
}
function formatClock(value: string | null) {
  if (!value) return "Masa belum ditetapkan";
  const [hour, minute] = value.slice(0, 5).split(":").map(Number);
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return new Intl.DateTimeFormat("ms-MY", { hour: "numeric", minute: "2-digit", hour12: true }).format(date);
}
const programCategoryLabels: Record<string, string> = {
  pendaftaran: "Pendaftaran", persediaan: "Persediaan", regangan: "Regangan",
  memanah: "Memanah", rehat: "Rehat", kecergasan: "Kecergasan",
  taklimat: "Taklimat", kebersihan: "Kebersihan", ibadah: "Ibadah",
  penutup: "Penutup", aktiviti: "Aktiviti",
};


function App() {
  const client = supabase;
  const adminLoginEmail = (import.meta.env.VITE_ADMIN_LOGIN_EMAIL ?? "").trim();
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [accessAllowed, setAccessAllowed] = useState<boolean | null>(null);
  const [accessCheckReady, setAccessCheckReady] = useState(false);
  const [page, setPage] = useState<Page>("dashboard");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [camps, setCamps] = useState<Camp[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [memberships, setMemberships] = useState<CampParticipant[]>([]);
  const [trainingSessions, setTrainingSessions] = useState<TrainingSession[]>([]);
  const [programItems, setProgramItems] = useState<ProgramItem[]>([]);
  const [selectedCampId, setSelectedCampId] = useState("");
  const [attendanceCampId, setAttendanceCampId] = useState("");
  const [attendanceSessionId, setAttendanceSessionId] = useState("");
  const [attendanceValues, setAttendanceValues] = useState<Record<string, AttendanceStatus>>({});
  const [arrowRecordDate, setArrowRecordDate] = useState(() => new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date()));
  const [arrowRecords, setArrowRecords] = useState<ArrowCountRecord[]>([]);
  const [arrowCoachNotes, setArrowCoachNotes] = useState<Record<string, string>>({});
  const [arrowLoading, setArrowLoading] = useState(false);
  const [arrowReviewBusyId, setArrowReviewBusyId] = useState("");
  const [search, setSearch] = useState("");
  const [nicknameEditor, setNicknameEditor] = useState<{ id: string; full_name: string; nickname: string } | null>(null);
  const [performanceParticipantId, setPerformanceParticipantId] = useState("");

  const [password, setPassword] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");

  const [campForm, setCampForm] = useState({
    camp_code: "",
    camp_name: "",
    location: "",
    start_date: "",
    end_date: "",
  });
  const [participantForm, setParticipantForm] = useState({
    full_name: "",
    nickname: "",
    gender: "lelaki",
    birth_date: "",
    school_name: "",
    school_level: "",
    guardian_name: "",
    guardian_phone: "",
    contact_phone: "",
  });
  const [sessionForm, setSessionForm] = useState({
    session_title: "",
    session_date: "",
    start_time: "",
    end_time: "",
    venue: "",
  });
  const [newMemberId, setNewMemberId] = useState("");
  const publicQrToken = useMemo(() => new URLSearchParams(window.location.search).get("qr")?.trim() ?? "", []);
  const [qrCard, setQrCard] = useState<QRCard | null>(null);

  useEffect(() => {
    if (!client) {
      setAuthReady(true);
      return;
    }
    let mounted = true;
    client.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data.session);
        setAuthReady(true);
      }
    });
    const { data: { subscription } } = client.auth.onAuthStateChange((event, nextSession) => {
      if (event === "PASSWORD_RECOVERY") setRecoveryMode(true);
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [client]);

  async function loadWorkspace() {
    if (!client) return;
    const [campResult, participantResult, memberResult, sessionResult, programResult] = await Promise.all([
      client.from("camps").select("*").order("start_date", { ascending: false }),
      client.from("participants").select("id,participant_code,full_name,nickname,gender,birth_date,school_name,school_level,age_years,special_case,experience_level,shooting_distances,shooting_distance_note,shirt_size,previous_coach,meal_required,meal_fee_per_day").order("full_name"),
      client.from("camp_participants").select("id,camp_id,participant_id,registration_status"),
      client.from("training_sessions").select("id,camp_id,session_title,session_date,session_type,start_time,end_time,status,venue").order("session_date", { ascending: false }),
      client.from("camp_program_items").select("id,program_date,start_time,end_time,activity_title,activity_details,activity_category,display_order,is_parallel,camp_id").order("program_date").order("display_order"),
    ]);
    const firstError = campResult.error || participantResult.error || memberResult.error || sessionResult.error || programResult.error;
    if (firstError) {
      setNotice(`Gagal memuatkan data: ${firstError.message}`);
      return;
    }
    const nextCamps = (campResult.data ?? []) as Camp[];
    setCamps(nextCamps);
    setParticipants((participantResult.data ?? []) as Participant[]);
    setMemberships((memberResult.data ?? []) as CampParticipant[]);
    setTrainingSessions((sessionResult.data ?? []) as TrainingSession[]);
    setProgramItems((programResult.data ?? []) as ProgramItem[]);
    setSelectedCampId((current) => current || nextCamps[0]?.id || "");
    setAttendanceCampId((current) => current || nextCamps[0]?.id || "");
  }

  useEffect(() => {
    const currentClient = client;
    const userId = session?.user.id ?? "";
    if (!currentClient || !userId) {
      setAccessAllowed(null);
      setAccessCheckReady(false);
      setCamps([]);
      setParticipants([]);
      setMemberships([]);
      setTrainingSessions([]);
      setProgramItems([]);
      return;
    }
    let active = true;
    setAccessAllowed(null);
    setAccessCheckReady(false);
    async function checkAccess() {
      const { data, error } = await currentClient!
        .from("profiles")
        .select("access_enabled")
        .eq("id", userId)
        .maybeSingle();
      if (!active) return;
      const allowed = !error && data?.access_enabled === true;
      setAccessAllowed(allowed);
      setAccessCheckReady(true);
      if (error) {
        setNotice(`Semakan akses gagal: ${error.message}`);
      } else if (allowed) {
        await loadWorkspace();
      } else {
        setNotice("Akaun anda telah dikenal pasti, tetapi akses sistem belum diaktifkan oleh pentadbir.");
      }
    }
    void checkAccess();
    return () => { active = false; };
    // loadWorkspace reads the current Supabase session and refreshes the shared workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, session?.user.id]);

  useEffect(() => {
    const currentClient = client;
    const currentSessionId = attendanceSessionId;
    if (!currentClient || !currentSessionId) {
      setAttendanceValues({});
      return;
    }
    let active = true;
    async function loadAttendance() {
      const { data, error } = await currentClient!
        .from("attendance")
        .select("participant_id,attendance_status")
        .eq("session_id", currentSessionId);
      if (!active) return;
      if (error) {
        setNotice(`Gagal memuatkan kehadiran: ${error.message}`);
        return;
      }
      const values: Record<string, AttendanceStatus> = {};
      for (const row of data ?? []) {
        values[row.participant_id] = row.attendance_status as AttendanceStatus;
      }
      setAttendanceValues(values);
    }
    void loadAttendance();
    return () => { active = false; };
  }, [client, attendanceSessionId]);

  useEffect(() => {
    if (page !== "arrows" || !client || !selectedCampId || !arrowRecordDate) return;
    let active = true;
    setArrowLoading(true);
    async function loadArrowRecords() {
      const { data, error } = await client!
        .from("participant_daily_arrow_counts")
        .select("id,camp_id,participant_id,record_date,total_arrows,status,participant_note,coach_note,submitted_at,reviewed_at")
        .eq("camp_id", selectedCampId)
        .eq("record_date", arrowRecordDate)
        .order("submitted_at", { ascending: true });
      if (!active) return;
      if (error) {
        setNotice(`Gagal memuatkan kiraan anak panah: ${error.message}`);
        setArrowRecords([]);
        setArrowLoading(false);
        return;
      }
      const rows = (data ?? []) as ArrowCountRecord[];
      setArrowRecords(rows);
      setArrowCoachNotes(Object.fromEntries(rows.map((item) => [item.id, item.coach_note ?? ""])));
      setArrowLoading(false);
    }
    void loadArrowRecords();
    return () => { active = false; };
  }, [page, client, selectedCampId, arrowRecordDate]);

  const selectedCamp = camps.find((camp) => camp.id === selectedCampId);
  const recurveCamp = camps.find((camp) => camp.camp_code === "KMB-REC-2026-S1");
  const recurveProgramItems = programItems.filter((item) => item.camp_id === recurveCamp?.id);
  const selectedCampMembers = memberships.filter((item) => item.camp_id === selectedCampId && item.registration_status === "active");
  const availableParticipants = participants.filter((participant) => !selectedCampMembers.some((member) => member.participant_id === participant.id));
  const sessionsForAttendance = useMemo(
    () => trainingSessions.filter((item) => item.camp_id === attendanceCampId),
    [trainingSessions, attendanceCampId],
  );
  const currentAttendanceSession = sessionsForAttendance.find((item) => item.id === attendanceSessionId);
  const attendanceRoster = memberships
    .filter((item) => item.camp_id === attendanceCampId && item.registration_status === "active")
    .map((item) => participants.find((person) => person.id === item.participant_id))
    .filter((person): person is Participant => Boolean(person))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  const filteredParticipants = participants.filter((person) =>
    [person.full_name, person.nickname ?? "", person.participant_code, person.school_name ?? "", person.experience_level ?? ""].some((value) => value.toLowerCase().includes(search.toLowerCase())),
  );
  const arrowRoster = memberships
    .filter((item) => item.camp_id === selectedCampId && item.registration_status === "active")
    .map((item) => participants.find((person) => person.id === item.participant_id))
    .filter((person): person is Participant => Boolean(person))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  const arrowRecordsByParticipant = new Map(arrowRecords.map((item) => [item.participant_id, item]));
  const arrowVerifiedCount = arrowRecords.filter((item) => item.status === "verified").length;
  const arrowPendingCount = arrowRecords.filter((item) => item.status === "submitted").length;
  const arrowRejectedCount = arrowRecords.filter((item) => item.status === "rejected").length;
  const arrowDayInCamp = Boolean(selectedCamp && arrowRecordDate >= selectedCamp.start_date &&
    arrowRecordDate <= (selectedCamp.end_date ?? selectedCamp.start_date));

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    if (!adminLoginEmail) {
      setNotice("Tetapan dalaman akaun Admin belum disediakan. Hubungi pentadbir sistem.");
      return;
    }
    setBusy(true);
    setNotice("");
    const { error } = await client.auth.signInWithPassword({ email: adminLoginEmail, password });
    setBusy(false);
    if (error) setNotice("Log masuk tidak berjaya. Semak kata laluan dan cuba lagi.");
  }
  async function handleSaveNewPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || newPassword.length < 8) {
      setNotice("Kata laluan baharu mesti sekurang-kurangnya 8 aksara.");
      return;
    }
    setBusy(true);
    const { error } = await client.auth.updateUser({ password: newPassword });
    setBusy(false);
    if (error) {
      setNotice(`Gagal menetapkan kata laluan: ${error.message}`);
      return;
    }
    setRecoveryMode(false);
    setNewPassword("");
    setNotice("Kata laluan Admin berjaya dikemas kini. Sila log masuk.");
    await client.auth.signOut();
  }
  async function handleResetPassword() {
    if (!client || !adminLoginEmail) {
      setNotice("Fungsi pemulihan kata laluan belum dikonfigurasikan untuk akaun Admin.");
      return;
    }
    setBusy(true);
    const { error } = await client.auth.resetPasswordForEmail(adminLoginEmail, { redirectTo: "https://kem-recurve-kedah.netlify.app" });
    setBusy(false);
    setNotice(error ? "Permintaan pemulihan kata laluan tidak berjaya." : "Pautan pemulihan telah dihantar ke e-mel pemulihan akaun Admin.");
  }
  async function handleSignOut() {
    if (!client) return;
    await client.auth.signOut();
    setPage("dashboard");
  }

  async function createCamp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    setBusy(true);
    setNotice("");
    const { error } = await client.from("camps").insert({
      camp_code: campForm.camp_code.trim() || null,
      camp_name: campForm.camp_name.trim(),
      location: campForm.location.trim() || null,
      start_date: campForm.start_date,
      end_date: campForm.end_date || null,
    });
    setBusy(false);
    if (error) {
      setNotice(`Kem tidak berjaya disimpan: ${error.message}`);
      return;
    }
    setCampForm({ camp_code: "", camp_name: "", location: "", start_date: "", end_date: "" });
    setNotice("Kem baharu berjaya didaftarkan.");
    await loadWorkspace();
  }

  async function createParticipant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    setBusy(true);
    setNotice("");
    const { error } = await client.from("participants").insert({
      full_name: participantForm.full_name.trim(),
      nickname: participantForm.nickname.trim() || null,
      gender: participantForm.gender,
      birth_date: participantForm.birth_date || null,
      school_name: participantForm.school_name.trim() || null,
      school_level: participantForm.school_level.trim() || null,
      guardian_name: participantForm.guardian_name.trim() || null,
      guardian_phone: participantForm.guardian_phone.trim() || null,
      contact_phone: participantForm.contact_phone.trim() || null,
    });
    setBusy(false);
    if (error) {
      setNotice(`Peserta tidak berjaya disimpan: ${error.message}`);
      return;
    }
    setParticipantForm({
      full_name: "", nickname: "", gender: "lelaki", birth_date: "", school_name: "",
      school_level: "", guardian_name: "", guardian_phone: "", contact_phone: "",
    });
    setNotice("Peserta berjaya didaftarkan.");
    await loadWorkspace();
  }

  async function saveParticipantNickname(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !nicknameEditor) return;
    const selected = nicknameEditor;
    const nickname = selected.nickname.trim();
    if (nickname.length > 40) {
      setNotice("Nama panggilan tidak boleh melebihi 40 aksara.");
      return;
    }
    setBusy(true);
    setNotice("");
    const { error } = await client.from("participants")
      .update({ nickname: nickname || null })
      .eq("id", selected.id);
    setBusy(false);
    if (error) {
      setNotice(`Nama panggilan tidak berjaya dikemas kini: ${error.message}`);
      return;
    }
    setParticipants((current) => current.map((person) =>
      person.id === selected.id ? { ...person, nickname: nickname || null } : person
    ));
    setNicknameEditor(null);
    setNotice(`Nama panggilan profil ${selected.full_name} berjaya dikemas kini.`);
  }

  async function addParticipantToCamp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !selectedCampId || !newMemberId) return;
    setBusy(true);
    const { error } = await client.from("camp_participants").insert({
      camp_id: selectedCampId,
      participant_id: newMemberId,
    });
    setBusy(false);
    if (error) {
      setNotice(`Peserta tidak berjaya dimasukkan ke dalam kem: ${error.message}`);
      return;
    }
    setNewMemberId("");
    setNotice("Peserta berjaya dimasukkan ke dalam senarai kem.");
    await loadWorkspace();
  }

  async function generateParticipantQr(person: Participant) {
    if (!client || !selectedCampId || !selectedCamp) return;
    setBusy(true);
    setNotice("");
    try {
      const { data, error } = await client.functions.invoke<{
        token: string;
        participant: { full_name: string; participant_code: string };
        camp: { camp_name: string };
      }>("issue-camp-participant-qr", {
        body: { camp_id: selectedCampId, participant_id: person.id },
      });
      if (error || !data?.token) {
        setNotice(error?.message || "QR peserta tidak berjaya dijana.");
        return;
      }
      const attendeeUrl = new URL(window.location.href);
      attendeeUrl.search = "";
      attendeeUrl.hash = "";
      attendeeUrl.searchParams.set("qr", data.token);
      const image = await QRCode.toDataURL(attendeeUrl.toString(), { width: 420, margin: 2, errorCorrectionLevel: "H" });
      setQrCard({
        fullName: data.participant.full_name,
        participantCode: data.participant.participant_code,
        campName: data.camp.camp_name,
        image,
      });
      setNotice("Kad QR berjaya dijana. Cetak dan serahkan kepada peserta.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Ralat semasa menjana kad QR.");
    } finally {
      setBusy(false);
    }
  }

  async function createTrainingSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !selectedCampId) return;
    setBusy(true);
    const { error } = await client.from("training_sessions").insert({
      camp_id: selectedCampId,
      session_title: sessionForm.session_title.trim(),
      session_date: sessionForm.session_date,
      start_time: sessionForm.start_time || null,
      end_time: sessionForm.end_time || null,
      venue: sessionForm.venue.trim() || null,
    });
    setBusy(false);
    if (error) {
      setNotice(`Sesi latihan tidak berjaya disimpan: ${error.message}`);
      return;
    }
    setSessionForm({ session_title: "", session_date: "", start_time: "", end_time: "", venue: "" });
    setNotice("Sesi latihan berjaya dijadualkan.");
    await loadWorkspace();
  }

  async function updateAttendance(participantId: string, status: AttendanceStatus) {
    if (!client || !currentAttendanceSession) return;
    const previousStatus = attendanceValues[participantId];
    setAttendanceValues((current) => ({ ...current, [participantId]: status }));
    const { error } = await client.from("attendance").upsert({
      camp_id: attendanceCampId,
      session_id: currentAttendanceSession.id,
      participant_id: participantId,
      attendance_status: status,
      marked_by: session?.user.id ?? null,
    }, { onConflict: "session_id,participant_id" });
    if (error) {
      setNotice(`Kehadiran tidak berjaya dikemas kini: ${error.message}`);
      setAttendanceValues((current) => {
        const next = { ...current };
        if (previousStatus) next[participantId] = previousStatus;
        else delete next[participantId];
        return next;
      });
    } else {
      setNotice("Rekod kehadiran berjaya dikemas kini.");
    }
  }

  async function reviewArrowCount(record: ArrowCountRecord, status: "verified" | "rejected") {
    if (!client || !session?.user.id || arrowReviewBusyId) return;
    setArrowReviewBusyId(record.id);
    const coachNote = (arrowCoachNotes[record.id] ?? "").trim();
    const { data, error } = await client.from("participant_daily_arrow_counts")
      .update({
        status,
        coach_note: coachNote || null,
        reviewed_by: session.user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", record.id)
      .neq("status", "verified")
      .select("id,status,coach_note,reviewed_at")
      .maybeSingle();
    setArrowReviewBusyId("");
    if (error || !data) {
      setNotice(error ? `Rekod tidak berjaya dikemas kini: ${error.message}` : "Rekod ini telah disahkan atau berubah. Muat semula senarai.");
      return;
    }
    setArrowRecords((current) => current.map((item) => item.id === record.id ? {
      ...item,
      status: data.status as ArrowCountRecord["status"],
      coach_note: data.coach_note,
      reviewed_at: data.reviewed_at,
    } : item));
    setNotice(status === "verified"
      ? "Kiraan disahkan. Mata merit telah dikira secara automatik."
      : "Kiraan ditolak. Peserta boleh menghantar semula rekod yang dibetulkan.");
  }

  if (!authReady) {
    return <div className="loading-screen"><div className="loading-mark">KB</div><p>Memulakan sistem…</p></div>;
  }

  if (!isSupabaseConfigured || !client) {
    return (
      <div className="setup-screen">
        <div className="setup-card">
          <div className="brand-mark setup-mark">KB</div>
          <p className="eyebrow">KEM MEMANAH BEGINNER</p>
          <h1>Sambungan Supabase belum ditetapkan</h1>
          <p>Masukkan URL projek dan publishable key Supabase ke dalam pemboleh ubah persekitaran sebelum menjalankan aplikasi.</p>
          <code>VITE_SUPABASE_URL</code>
          <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>
        </div>
      </div>
    );
  }

  if (publicQrToken) return <PublicAttendance token={publicQrToken} />;

  if (recoveryMode) {
    return (
      <div className="login-screen"><div className="login-panel"><div className="login-form-wrap">
        <p className="eyebrow">PEMULIHAN AKAUN ADMIN</p><h2>Tetapkan kata laluan baharu</h2>
        <p className="login-subtitle">Masukkan kata laluan baharu untuk akaun Admin KEM Recurve.</p>
        <form onSubmit={handleSaveNewPassword} className="form-stack">
          <label>Kata laluan baharu<input type="password" autoComplete="new-password" minLength={8} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="Minimum 8 aksara" /></label>
          <button className="primary-button" type="submit" disabled={busy}>{busy ? "Menyimpan…" : "Simpan kata laluan"}</button>
        </form>
        {notice && <div className="notice notice-error">{notice}</div>}
      </div></div></div>
    );
  }

  if (session && (!accessCheckReady || accessAllowed === null)) {
    return <div className="loading-screen"><div className="loading-mark">KB</div><p>Menyemak akses akaun…</p></div>;
  }

  if (session && accessAllowed === false) {
    return (
      <div className="setup-screen">
        <div className="setup-card access-card">
          <div className="brand-mark setup-mark">KB</div>
          <p className="eyebrow">KEM MEMANAH BEGINNER</p>
          <h1>Akses belum diaktifkan</h1>
          <p>Akaun <strong>{session.user.email}</strong> telah berjaya log masuk, tetapi belum diberi kebenaran untuk melihat data kem. Minta pentadbir mengaktifkan akses akaun ini di Supabase.</p>
          <button className="primary-button" type="button" onClick={handleSignOut}>Log keluar</button>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="login-screen">
        <div className="login-art">
          <div className="brand brand-login"><div className="brand-mark">KB</div><div><strong>KEM MEMANAH</strong><span>BEGINNER</span></div></div>
          <div className="login-art-copy">
            <span>LATIHAN • DISIPLIN • PRESTASI</span>
            <h1>Mulakan langkah<br />sebagai pemanah.</h1>
            <p>Satu ruang untuk mengurus kem, peserta dan perkembangan latihan memanah.</p>
            <div className="login-programs">
              <div className="login-program-featured">
                <span className="program-kicker">PROGRAM TERDEKAT</span>
                <strong>Kem Recurve Siri 1</strong>
                <span className="program-date">8–12 Disember 2026</span>
              </div>
              <div className="login-program-next">
                <span className="program-kicker">SETERUSNYA</span>
                <strong>Kem Recurve Siri 2</strong>
                <span className="program-status">Akan datang</span>
              </div>
            </div>
          </div>
          <div className="login-target" aria-hidden="true"><div><div><div /></div></div></div>
          <span className="login-art-foot">SISTEM PENGURUSAN KEM MEMANAH</span>
        </div>
        <div className="login-panel">
          <div className="login-form-wrap">
            <p className="eyebrow">SELAMAT DATANG</p>
            <h2>Log masuk</h2>
            <p className="login-subtitle">Akses pentadbir sistem. Masukkan kata laluan untuk meneruskan.</p>
            <form onSubmit={handleLogin} className="form-stack">
              <label>Kata laluan<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Masukkan kata laluan Admin" /></label>
              <button className="primary-button" type="submit" disabled={busy}>{busy ? "Sedang log masuk…" : "Log masuk ke sistem"}</button>
            </form>
            <button className="text-button" type="button" onClick={handleResetPassword} disabled={busy}>Lupa kata laluan?</button>
            {notice && <div className="notice notice-error">{notice}</div>}
            <div className="participant-access-note"><strong>Peserta Kem Recurve Siri 1?</strong><p>Tiada login diperlukan. Imbas kod QR pada kad peserta menggunakan kamera telefon untuk membuka ruang peserta.</p></div>
            <div className="login-footnote">Akses staf terhad kepada pengguna yang telah dijemput oleh pentadbir.</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">KB</div>
          <div><strong>KEM MEMANAH</strong><span>BEGINNER</span></div>
        </div>
        <div className="sidebar-caption">RUANG KERJA PENGURUSAN</div>
        <nav className="navigation" aria-label="Menu utama">
          {navSections.map((section) => (
            <div className="nav-section" key={section.label}>
              <div className="nav-label">{section.label}</div>
              {section.items.map((item) => (
                <button
                  key={item.page}
                  className={page === item.page ? "nav-link active" : "nav-link"}
                  onClick={() => {
                    setPage(item.page);
                    if (!item.available) setNotice(`Modul ${item.label} akan dibangunkan dalam fasa seterusnya.`);
                  }}
                  type="button"
                >
                  <span className="nav-icon">{item.icon}</span>
                  <span className="nav-text">{item.label}</span>
                  {!item.available && <span className="nav-coming">Akan datang</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="status-dot" />
          <span>Sistem pengurusan kem</span>
          <small>Versi 0.1 · Fasa 1</small>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div>
            <div className="eyebrow">SISTEM PENGURUSAN LATIHAN</div>
            <h1>{pageTitles[page]}</h1><p className="topbar-subtitle">{pageDescriptions[page]}</p>
          </div>
          <div className="topbar-right">
            <div className="user-email">Pentadbir</div>
            <button className="signout-button" type="button" onClick={handleSignOut}>Log keluar</button>
          </div>
        </header>

        {notice && <div className={notice.includes("tidak berjaya") || notice.includes("Gagal") ? "notice notice-error" : "notice"}>{notice}<button type="button" aria-label="Tutup notis" onClick={() => setNotice("")}>×</button></div>}

        {page === "dashboard" && (
          <>
            <section className="welcome-card">
              <div className="welcome-copy">
                <div className="welcome-tag">PLATFORM PENGURUSAN KEM</div>
                <h2>Asas yang kukuh untuk<br />melahirkan pemanah baharu.</h2>
                <p>Urus peserta, rekod latihan dan pantau perkembangan pemanah dalam satu sistem.</p>
                <button className="primary-link" onClick={() => setPage("camps")}>Urus kem <span>→</span></button>
              </div>
              <div className="target-art" aria-hidden="true"><div className="target-ring ring-one"><div className="target-ring ring-two"><div className="target-ring ring-three"><div className="target-center" /></div></div></div><div className="arrow-line" /></div>
              <div className="welcome-index">01 / 06</div>
            </section>

            <section className="featured-program-section">
              <div className="section-heading featured-heading">
                <div><div className="eyebrow">KALENDAR PROGRAM</div><h2>Kem Recurve</h2></div>
                <span className="module-count">SIRI PROGRAM</span>
              </div>
              <div className="featured-program-grid">
                <article className="featured-program-card featured-program-primary">
                  <div className="featured-program-top">
                    <span className="program-kicker">PROGRAM TERDEKAT</span>
                    <span className="program-status program-status-confirmed">Akan berlangsung</span>
                  </div>
                  <div className="featured-program-body">
                    <span className="program-series">SIRI 01</span>
                    <h3>Kem Recurve Siri 1</h3>
                    <div className="program-date-large"><span className="date-icon">▦</span><span>8–12 Disember 2026</span></div>
                    <p>Program latihan asas recurve untuk peserta kem memanah beginner.</p>
                  </div>
                  <button className="program-action" type="button" onClick={() => {
                    const featuredCamp = camps.find((camp) => camp.camp_code === "KMB-REC-2026-S1" || camp.camp_name === "Kem Recurve Siri 1");
                    if (featuredCamp) setSelectedCampId(featuredCamp.id);
                    setPage("camps");
                  }}>Lihat maklumat kem <span>→</span></button>
                </article>
                <article className="featured-program-card featured-program-upcoming">
                  <div className="featured-program-top">
                    <span className="program-kicker">PROGRAM SETERUSNYA</span>
                    <span className="program-status">Akan datang</span>
                  </div>
                  <div className="featured-program-body">
                    <span className="program-series">SIRI 02</span>
                    <h3>Kem Recurve Siri 2</h3>
                    <div className="upcoming-date"><span>◷</span> Tarikh akan diumumkan</div>
                    <p>Maklumat pendaftaran dan tarikh program akan dikemas kini kemudian.</p>
                  </div>
                  <span className="program-action program-action-muted">Maklumat menyusul</span>
                </article>
              </div>
            </section>

            <section className="stats-grid">
              <article className="stat-card"><span className="stat-label">JUMLAH KEM</span><strong>{camps.length}</strong><span className="stat-caption">Semua siri kem</span></article>
              <article className="stat-card"><span className="stat-label">JUMLAH PESERTA</span><strong>{participants.length}</strong><span className="stat-caption">Rekod peserta unik</span></article>
              <article className="stat-card"><span className="stat-label">SESI LATIHAN</span><strong>{trainingSessions.length}</strong><span className="stat-caption">Sesi direkodkan</span></article>
              <article className="stat-card"><span className="stat-label">PENDAFTARAN KEM</span><strong>{memberships.filter((item) => item.registration_status === "active").length}</strong><span className="stat-caption">Penyertaan aktif</span></article>
            </section>

            <section className="dashboard-lower-grid">
              <div className="dashboard-panel">
                <div className="panel-heading"><div><div className="eyebrow">RINGKASAN</div><h2>Kem terkini</h2></div><button className="subtle-button" onClick={() => setPage("camps")}>Lihat semua →</button></div>
                {camps.length === 0 ? <div className="dashboard-empty compact-empty"><span className="empty-icon">⌂</span><strong>Belum ada kem lain didaftarkan</strong><p>Rekod kem baharu akan dipaparkan di sini.</p><button className="secondary-button" onClick={() => setPage("camps")}>Urus senarai kem</button></div> :
                  <div className="camp-list">{camps.slice(0, 4).map((camp) => <button className="camp-row" key={camp.id} onClick={() => { setSelectedCampId(camp.id); setPage("camps"); }}><span className="camp-row-icon">⌂</span><span className="camp-row-main"><strong>{camp.camp_name}</strong><small>{camp.location || "Lokasi belum ditetapkan"} · {formatDate(camp.start_date)}</small></span><span className={`camp-status status-${camp.status}`}>{statusLabels[camp.status]}</span><span className="row-arrow">→</span></button>)}</div>
                }
              </div>
              <div className="dashboard-panel">
                <div className="panel-heading"><div><div className="eyebrow">JADUAL LATIHAN</div><h2>Sesi terkini</h2></div><button className="subtle-button" onClick={() => setPage("camps")}>Urus sesi →</button></div>
                {trainingSessions.length === 0 ? <div className="dashboard-empty compact-empty"><span className="empty-icon">◷</span><strong>Belum ada sesi latihan</strong><p>Sesi latihan yang dijadualkan akan muncul di sini.</p><button className="secondary-button" onClick={() => setPage("camps")}>Jadualkan sesi</button></div> :
                  <div className="agenda-list">{trainingSessions.slice(0, 5).map((item) => <div className="agenda-row" key={item.id}><div className="agenda-date"><strong>{new Date(`${item.session_date}T00:00:00`).getDate()}</strong><span>{new Intl.DateTimeFormat("ms-MY", { month: "short" }).format(new Date(`${item.session_date}T00:00:00`))}</span></div><div className="agenda-content"><strong>{item.session_title}</strong><small>{formatDate(item.session_date)} · {item.start_time?.slice(0, 5) || "Masa belum ditetapkan"}</small></div></div>)}</div>
                }
              </div>
            </section>
          </>
        )}

        {page === "camps" && (
          <div className="content-grid">
            <section className="content-column">
              <div className="section-heading section-heading-top"><div><div className="eyebrow">PENGURUSAN PROGRAM</div><h2>Senarai kem</h2></div><span className="module-count">{camps.length} KEM</span></div>
              {camps.length === 0 ? <div className="empty-state"><div className="empty-icon">⌂</div><strong>Belum ada kem</strong><p>Daftarkan kem pertama menggunakan borang di sebelah.</p></div> :
                <div className="camp-cards">{camps.map((camp) => <button key={camp.id} className={selectedCampId === camp.id ? "camp-card selected" : "camp-card"} onClick={() => setSelectedCampId(camp.id)}><div className="camp-card-top"><span>{camp.camp_code || "KEM"}</span><span className={`camp-status status-${camp.status}`}>{statusLabels[camp.status]}</span></div><strong>{camp.camp_name}</strong><small>{camp.location || "Lokasi belum ditetapkan"}</small><div className="camp-card-bottom">{formatDate(camp.start_date)}{camp.end_date ? ` – ${formatDate(camp.end_date)}` : ""}<span>Butiran →</span></div></button>)}</div>
              }
              {selectedCamp && <section className="detail-card">
                <div className="detail-heading"><div><div className="eyebrow">BUTIRAN KEM</div><h3>{selectedCamp.camp_name}</h3></div><span>{selectedCampMembers.length} peserta</span></div>
                <div className="detail-meta"><span>Lokasi: {selectedCamp.location || "Belum ditetapkan"}</span><span>Tarikh: {formatDate(selectedCamp.start_date)}{selectedCamp.end_date ? ` – ${formatDate(selectedCamp.end_date)}` : ""}</span></div>
                <div className="detail-subheading">Peserta berdaftar</div>
                {selectedCampMembers.length === 0 ? <p className="muted-copy">Belum ada peserta dalam kem ini.</p> : <div className="mini-list">{selectedCampMembers.map((membership) => { const person = participants.find((item) => item.id === membership.participant_id); return person ? <div className="mini-member-row" key={membership.id}><span className="mini-avatar">{scoreDisplayName(person.full_name, person.nickname).charAt(0).toUpperCase()}</span><span className="mini-member-copy"><strong>{scoreDisplayName(person.full_name, person.nickname)}</strong><small>{person.full_name} · {person.participant_code}</small></span><button className="mini-qr-button" type="button" disabled={busy} onClick={() => void generateParticipantQr(person)}>Kad QR</button></div> : null; })}</div>}
                <form className="inline-form" onSubmit={addParticipantToCamp}>
                  <select value={newMemberId} onChange={(event) => setNewMemberId(event.target.value)} required>
                    <option value="">Pilih peserta untuk dimasukkan</option>
                    {availableParticipants.map((person) => <option key={person.id} value={person.id}>{scoreDisplayName(person.full_name, person.nickname)} — {person.full_name} ({person.participant_code})</option>)}
                  </select>
                  <button className="secondary-button" type="submit" disabled={busy || !newMemberId}>Tambah peserta</button>
                </form>
                <div className="detail-subheading session-subheading">Jadual sesi latihan</div>
                {trainingSessions.filter((item) => item.camp_id === selectedCampId).length === 0 ? <p className="muted-copy">Tiada sesi latihan dijadualkan.</p> : <div className="session-list">{trainingSessions.filter((item) => item.camp_id === selectedCampId).map((item) => <div key={item.id}><span className="session-date">{formatDate(item.session_date)}</span><span><strong>{item.session_title}</strong><small>{item.start_time?.slice(0, 5) || "Masa belum ditetapkan"} · {item.venue || "Lokasi belum ditetapkan"}</small></span></div>)}</div>}
                <form className="session-form" onSubmit={createTrainingSession}>
                  <strong>Tambah sesi latihan</strong>
                  <input required placeholder="Nama sesi" value={sessionForm.session_title} onChange={(event) => setSessionForm({ ...sessionForm, session_title: event.target.value })} />
                  <div className="form-two"><label>Tarikh<input type="date" required value={sessionForm.session_date} onChange={(event) => setSessionForm({ ...sessionForm, session_date: event.target.value })} /></label><label>Tempat<input placeholder="Contoh: Padang sekolah" value={sessionForm.venue} onChange={(event) => setSessionForm({ ...sessionForm, venue: event.target.value })} /></label></div>
                  <div className="form-two"><label>Mula<input type="time" value={sessionForm.start_time} onChange={(event) => setSessionForm({ ...sessionForm, start_time: event.target.value })} /></label><label>Tamat<input type="time" value={sessionForm.end_time} onChange={(event) => setSessionForm({ ...sessionForm, end_time: event.target.value })} /></label></div>
                  <button className="secondary-button" disabled={busy} type="submit">Simpan sesi</button>
                </form>
              </section>}
            </section>
            <aside className="side-form-card">
              <div className="eyebrow">PENDAFTARAN BAHARU</div><h3>Daftar kem baharu</h3><p>Masukkan maklumat asas untuk mewujudkan satu siri kem.</p>
              <form className="form-stack" onSubmit={createCamp}>
                <label>Nama kem<input required value={campForm.camp_name} onChange={(event) => setCampForm({ ...campForm, camp_name: event.target.value })} placeholder="Contoh: Kem Memanah Beginner Siri 1" /></label>
                <label>Kod kem <span className="optional">(pilihan)</span><input value={campForm.camp_code} onChange={(event) => setCampForm({ ...campForm, camp_code: event.target.value })} placeholder="Contoh: KMB-01" /></label>
                <label>Lokasi<input value={campForm.location} onChange={(event) => setCampForm({ ...campForm, location: event.target.value })} placeholder="Lokasi kem" /></label>
                <label>Tarikh mula<input type="date" required value={campForm.start_date} onChange={(event) => setCampForm({ ...campForm, start_date: event.target.value })} /></label>
                <label>Tarikh tamat <span className="optional">(pilihan)</span><input type="date" min={campForm.start_date || undefined} value={campForm.end_date} onChange={(event) => setCampForm({ ...campForm, end_date: event.target.value })} /></label>
                <button className="primary-button" type="submit" disabled={busy}>{busy ? "Menyimpan…" : "Daftar kem"}</button>
              </form>
            </aside>
          </div>
        )}

        {page === "participants" && (
          <div className="content-grid participant-grid">
            <section className="content-column">
              <div className="section-heading section-heading-top"><div><div className="eyebrow">PANGKALAN DATA</div><h2>Senarai peserta</h2></div><span className="module-count">{participants.length} PESERTA</span></div>
              <div className="search-wrap"><span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama, ID atau sekolah…" /></div>
              {filteredParticipants.length === 0 ? <div className="empty-state"><div className="empty-icon">◎</div><strong>Tiada rekod peserta</strong><p>Daftar peserta baharu menggunakan borang di sebelah.</p></div> :
                <div className="table-wrap"><table className="data-table"><thead><tr><th>ID PESERTA</th><th>NAMA / PROFIL</th><th>UMUR</th><th>SEKOLAH</th><th>PENGALAMAN</th><th>JARAK</th><th>BAJU</th><th>MAKAN</th></tr></thead><tbody>{filteredParticipants.map((person) => <tr key={person.id}><td><span className="participant-code">{person.participant_code}</span></td><td><strong>{person.full_name}</strong><small className="table-subline">{person.nickname ? `Nama panggilan: ${person.nickname}` : "Nama panggilan belum ditetapkan"}</small><button type="button" className="subtle-button participant-nickname-edit" onClick={() => setNicknameEditor({ id: person.id, full_name: person.full_name, nickname: person.nickname ?? "" })}>Ubah nama panggilan</button><button type="button" className="subtle-button participant-nickname-edit" onClick={() => { setPerformanceParticipantId(person.id); setPage("athlete-profile"); }}>Lihat profil prestasi</button>{person.previous_coach && <small className="table-subline">Coach: {person.previous_coach}</small>}{person.special_case && <small className="table-subline">Kes khas</small>}</td><td>{person.age_years ? person.age_years + " tahun" : "—"}</td><td>{person.school_name || "—"}<small className="table-subline">{person.school_level || ""}</small></td><td>{person.experience_level || "—"}</td><td>{person.shooting_distances?.length ? person.shooting_distances.join(", ") : person.shooting_distance_note || "—"}</td><td>{person.shirt_size || "—"}</td><td>{person.meal_required ? "Ya · RM" + Number(person.meal_fee_per_day ?? 0).toFixed(0) + "/hari" : "Bawa bekal"}</td></tr>)}</tbody></table></div>
              }
            </section>
            <aside className="side-form-card">
              <div className="eyebrow">PENDAFTARAN BAHARU</div><h3>Daftar peserta</h3><p>ID peserta akan dijana secara automatik oleh sistem.</p>
              <form className="form-stack" onSubmit={createParticipant}>
                <label>Nama penuh<input required value={participantForm.full_name} onChange={(event) => setParticipantForm({ ...participantForm, full_name: event.target.value })} placeholder="Nama seperti dalam rekod" /></label>
                <label>Nama panggilan <span className="optional">(pilihan)</span><input maxLength={40} value={participantForm.nickname} onChange={(event) => setParticipantForm({ ...participantForm, nickname: event.target.value })} placeholder="Contoh: Mujahid" /></label>
                <label>Jantina<select value={participantForm.gender} onChange={(event) => setParticipantForm({ ...participantForm, gender: event.target.value })}><option value="lelaki">Lelaki</option><option value="perempuan">Perempuan</option><option value="tidak_dinyatakan">Tidak dinyatakan</option></select></label>
                <label>Tarikh lahir<input type="date" value={participantForm.birth_date} onChange={(event) => setParticipantForm({ ...participantForm, birth_date: event.target.value })} /></label>
                <label>Nama sekolah<input value={participantForm.school_name} onChange={(event) => setParticipantForm({ ...participantForm, school_name: event.target.value })} placeholder="Nama sekolah" /></label>
                <label>Tingkatan / Tahun<input value={participantForm.school_level} onChange={(event) => setParticipantForm({ ...participantForm, school_level: event.target.value })} placeholder="Contoh: Tingkatan 1" /></label>
                <label>Nama penjaga<input value={participantForm.guardian_name} onChange={(event) => setParticipantForm({ ...participantForm, guardian_name: event.target.value })} /></label>
                <label>No. telefon penjaga<input type="tel" value={participantForm.guardian_phone} onChange={(event) => setParticipantForm({ ...participantForm, guardian_phone: event.target.value })} /></label>
                <label>No. telefon peserta <span className="optional">(pilihan)</span><input type="tel" value={participantForm.contact_phone} onChange={(event) => setParticipantForm({ ...participantForm, contact_phone: event.target.value })} /></label>
                <button className="primary-button" type="submit" disabled={busy}>{busy ? "Menyimpan…" : "Daftar peserta"}</button>
              </form>
            </aside>
            {nicknameEditor && (
              <div className="participant-profile-modal" role="presentation" onMouseDown={(event) => {
                if (event.target === event.currentTarget && !busy) setNicknameEditor(null);
              }}>
                <section className="participant-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="participant-nickname-title">
                  <div className="participant-profile-dialog-top">
                    <div><span className="eyebrow">PROFIL ATLET</span><h3 id="participant-nickname-title">Nama panggilan</h3></div>
                    <button type="button" className="participant-profile-close" aria-label="Tutup" onClick={() => setNicknameEditor(null)} disabled={busy}>×</button>
                  </div>
                  <p className="participant-profile-fullname">{nicknameEditor.full_name}</p>
                  <form className="form-stack" onSubmit={saveParticipantNickname}>
                    <label>Nama panggilan<input autoFocus maxLength={40} value={nicknameEditor.nickname} onChange={(event) => setNicknameEditor({ ...nicknameEditor, nickname: event.target.value })} placeholder="Contoh: Mujahid" /></label>
                    <small className="participant-profile-hint">Nama penuh dan ID peserta kekal seperti dalam rekod rasmi. Kosongkan ruangan ini untuk membuang nama panggilan.</small>
                    <div className="participant-profile-actions">
                      <button type="button" className="secondary-button" onClick={() => setNicknameEditor(null)} disabled={busy}>Batal</button>
                      <button type="submit" className="primary-button" disabled={busy}>{busy ? "Menyimpan…" : "Simpan profil"}</button>
                    </div>
                  </form>
                </section>
              </div>
            )}
          </div>
        )}

        {page === "attendance" && (
          <section className="attendance-panel">
            <div className="section-heading section-heading-top"><div><div className="eyebrow">PENGURUSAN LATIHAN</div><h2>Rekod kehadiran peserta</h2></div></div>
            <div className="attendance-filters">
              <label>Pilih kem<select value={attendanceCampId} onChange={(event) => { setAttendanceCampId(event.target.value); setAttendanceSessionId(""); }}><option value="">Pilih kem</option>{camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}</select></label>
              <label>Pilih sesi latihan<select value={attendanceSessionId} onChange={(event) => setAttendanceSessionId(event.target.value)}><option value="">Pilih sesi</option>{sessionsForAttendance.map((item) => <option key={item.id} value={item.id}>{formatDate(item.session_date)} — {item.session_title}</option>)}</select></label>
            </div>
            {currentAttendanceSession ? <>
              <div className="attendance-session-title"><div><strong>{currentAttendanceSession.session_title}</strong><span>{formatDate(currentAttendanceSession.session_date)} · {attendanceRoster.length} peserta berdaftar</span></div><span className="auto-save-label"><span className="status-dot" /> Simpan automatik</span></div>
              {attendanceRoster.length === 0 ? <div className="empty-state"><strong>Tiada peserta berdaftar</strong><p>Masukkan peserta ke dalam kem terlebih dahulu.</p></div> :
                <div className="table-wrap"><table className="data-table attendance-table"><thead><tr><th>ID PESERTA</th><th>NAMA</th><th>STATUS KEHADIRAN</th></tr></thead><tbody>{attendanceRoster.map((person) => <tr key={person.id}><td><span className="participant-code">{person.participant_code}</span></td><td><strong>{scoreDisplayName(person.full_name, person.nickname)}</strong><small className="table-subline">{person.full_name}</small></td><td><select value={attendanceValues[person.id] || ""} onChange={(event) => void updateAttendance(person.id, event.target.value as AttendanceStatus)}><option value="" disabled>Pilih status</option>{Object.entries(attendanceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td></tr>)}</tbody></table></div>
              }
            </> : <div className="empty-state attendance-empty"><div className="empty-icon">✓</div><strong>Pilih kem dan sesi latihan</strong><p>Senarai peserta akan dipaparkan untuk rekod kehadiran.</p></div>}
          </section>
        )}

        {page === "arrows" && (
          <section className="attendance-panel arrow-management-panel">
            <div className="section-heading section-heading-top">
              <div><div className="eyebrow">PENGURUSAN LATIHAN</div><h2>Semakan kiraan anak panah</h2></div>
              <span className="module-count">SASARAN 250 / HARI</span>
            </div>
            <p className="muted-copy">Peserta menghantar jumlah tembakan melalui kad QR. Jurulatih mengesahkan rekod sebelum mata merit diberikan.</p>
            <div className="attendance-filters">
              <label>Pilih kem
                <select value={selectedCampId} onChange={(event) => setSelectedCampId(event.target.value)}>
                  <option value="">Pilih kem</option>
                  {camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}
                </select>
              </label>
              <label>Tarikh rekod
                <input type="date" value={arrowRecordDate} onChange={(event) => setArrowRecordDate(event.target.value)} />
              </label>
            </div>
            {selectedCamp && <div className="stats-grid arrow-stats-grid">
              <article className="stat-card"><span className="stat-label">PESERTA BERDAFTAR</span><strong>{arrowRoster.length}</strong><span className="stat-caption">Penyertaan aktif</span></article>
              <article className="stat-card"><span className="stat-label">MENUNGGU SEMAKAN</span><strong>{arrowPendingCount}</strong><span className="stat-caption">Belum disahkan</span></article>
              <article className="stat-card"><span className="stat-label">DISAHKAN</span><strong>{arrowVerifiedCount}</strong><span className="stat-caption">Layak dikira merit</span></article>
              <article className="stat-card"><span className="stat-label">PERLU PEMBETULAN</span><strong>{arrowRejectedCount}</strong><span className="stat-caption">Boleh dihantar semula</span></article>
            </div>}
            {!selectedCamp ? (
              <div className="empty-state"><strong>Pilih kem terlebih dahulu</strong><p>Pilih kem untuk melihat senarai peserta dan rekod kiraan anak panah.</p></div>
            ) : !arrowDayInCamp ? (
              <div className="empty-state"><strong>Tarikh di luar tempoh kem</strong><p>Tarikh yang dipilih bukan dalam tempoh {formatDate(selectedCamp.start_date)}{selectedCamp.end_date ? " hingga " + formatDate(selectedCamp.end_date) : ""}.</p></div>
            ) : arrowLoading ? (
              <div className="empty-state"><strong>Memuatkan rekod…</strong><p>Sistem sedang mendapatkan kiraan peserta bagi tarikh ini.</p></div>
            ) : arrowRoster.length === 0 ? (
              <div className="empty-state"><strong>Tiada peserta berdaftar</strong><p>Tiada peserta aktif dalam kem ini.</p></div>
            ) : (
              <div className="table-wrap">
                <table className="data-table arrow-count-table">
                  <thead><tr><th>ID PESERTA</th><th>NAMA PESERTA</th><th>JUMLAH</th><th>CATATAN PESERTA</th><th>STATUS</th><th>CATATAN JURULATIH</th><th>TINDAKAN</th></tr></thead>
                  <tbody>{arrowRoster.map((person) => {
                    const record = arrowRecordsByParticipant.get(person.id);
                    return <tr key={person.id}>
                      <td><span className="participant-code">{person.participant_code}</span></td>
                      <td><strong>{scoreDisplayName(person.full_name, person.nickname)}</strong><small className="table-subline">{person.full_name}</small></td>
                      <td>{record ? <strong>{record.total_arrows}</strong> : "—"}</td>
                      <td>{record?.participant_note || "—"}</td>
                      <td>{record ? <span className={"arrow-status arrow-status-" + record.status}>{record.status === "submitted" ? "Menunggu" : record.status === "verified" ? "Disahkan" : "Ditolak"}</span> : <span className="muted-copy">Belum hantar</span>}</td>
                      <td>
                        {record ? <textarea
                          rows={2} maxLength={500}
                          value={arrowCoachNotes[record.id] ?? ""}
                          onChange={(event) => setArrowCoachNotes((current) => ({ ...current, [record.id]: event.target.value }))}
                          placeholder="Catatan jurulatih"
                          disabled={record.status === "verified" || arrowReviewBusyId === record.id}
                        /> : "—"}
                      </td>
                      <td>
                        {record && record.status !== "verified" ? <div className="arrow-review-actions">
                          <button type="button" className="secondary-button" disabled={arrowReviewBusyId === record.id} onClick={() => void reviewArrowCount(record, "verified")}>Sahkan</button>
                          <button type="button" className="subtle-button arrow-reject-button" disabled={arrowReviewBusyId === record.id} onClick={() => void reviewArrowCount(record, "rejected")}>Tolak</button>
                        </div> : record?.status === "verified" ? <span className="auto-save-label"><span className="status-dot" /> Selesai</span> : "—"}
                      </td>
                    </tr>;
                  })}</tbody>
                </table>
              </div>
            )}
            <p className="module-note">Mata merit dikira hanya selepas status ditukar kepada Disahkan. Capai sasaran mendapat +1 mata; kurang daripada sasaran mendapat −1 mata.</p>
          </section>
        )}

        {page === "jogging" && (
          <JoggingModule camps={camps} participants={participants} memberships={memberships} defaultCampId={selectedCampId} />
        )}

        {page === "athlete-profile" && (
          <AthletePerformance camps={camps} participants={participants} memberships={memberships} defaultCampId={selectedCampId} initialParticipantId={performanceParticipantId} onClearInitial={() => setPerformanceParticipantId("")} />
        )}

        {page === "assessment" && (
          <CoachAssessment camps={camps} participants={participants} memberships={memberships} defaultCampId={selectedCampId} />
        )}

        {page === "program" && (
          <section className="admin-program-readonly">
            <div className="section-heading section-heading-top">
              <div><div className="eyebrow">PROGRAM KEM · TEAM RECURVE KEDAH</div><h2>Jadual Program 8–12 Disember 2026</h2></div>
              <span className="program-readonly-admin-tag">BACA SAHAJA</span>
            </div>
            <p className="admin-program-intro">Jadual ini dipaparkan kepada peserta sebagai rujukan rasmi. Perubahan kandungan perlu diuruskan melalui urus setia dan dikemas kini di pangkalan data.</p>
            {Array.from(new Set(recurveProgramItems.map((item) => item.program_date))).map((date, index) => (
              <article className="program-day-card" key={date}>
                <header className="program-day-header">
                  <div className="program-day-number">{String(index + 1).padStart(2, "0")}</div>
                  <div><span className="eyebrow">HARI {index + 1}</span><h4>{formatDate(date)}</h4></div>
                  <span className="program-day-count">{recurveProgramItems.filter((item) => item.program_date === date).length} aktiviti</span>
                </header>
                <div className="program-timeline">
                  {recurveProgramItems.filter((item) => item.program_date === date).map((item) => (
                    <div className={"program-timeline-item category-" + item.activity_category} key={item.id}>
                      <div className="program-time-column"><strong>{item.start_time ? formatClock(item.start_time) : "—"}</strong><span>{item.end_time ? formatClock(item.end_time) : item.start_time ? "tamat belum ditetapkan" : "masa belum ditetapkan"}</span></div>
                      <div className="program-timeline-marker"><span /></div>
                      <div className="program-activity-card">
                        <div className="program-activity-top"><span className="program-category">{programCategoryLabels[item.activity_category] ?? "Aktiviti"}</span>{item.is_parallel && <span className="program-parallel">Aktiviti serentak</span>}</div>
                        <strong>{item.activity_title}</strong>
                        {item.activity_details && <p>{item.activity_details}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </section>
        )}

        {page === "scoring" && (
          <ScoringCard
            camps={camps}
            participants={participants}
            memberships={memberships}
            trainingSessions={trainingSessions}
            defaultCampId={selectedCampId}
          />
        )}

        {page === "elimination" && (
          <EliminationRound
            camps={camps}
            participants={participants}
            memberships={memberships}
            defaultCampId={selectedCampId}
          />
        )}

        {page === "er-ranking" && (
          <EliminationRound
            view="ranking"
            camps={camps}
            participants={participants}
            memberships={memberships}
            defaultCampId={selectedCampId}
          />
        )}

        {page === "ranking" && (
          <RankingBoard camps={camps} defaultCampId={selectedCampId} />
        )}

        {page === "reports" && (
          <ReportsAnalytics camps={camps} defaultCampId={selectedCampId} />
        )}

        {page === "announcements" && (
          <Announcements camps={camps} defaultCampId={selectedCampId} />
        )}

        {page === "activity" && session?.user && (
          <ActivityLog camps={camps} currentUserId={session.user.id} />
        )}

        {page === "settings" && session?.user && (
          <Settings user={session.user} accessEnabled={accessAllowed === true} camps={camps} defaultCampId={selectedCampId} />
        )}



        {qrCard && (
          <div className="qr-modal-backdrop" role="dialog" aria-modal="true" aria-label="Kad QR peserta">
            <section className="qr-modal">
              <button className="qr-modal-close" type="button" onClick={() => setQrCard(null)}>Tutup ✕</button>
              <div className="qr-print-card">
                <div className="qr-print-brand">KEM MEMANAH BEGINNER</div>
                <div className="qr-print-camp">{qrCard.campName}</div>
                <h2>{qrCard.fullName}</h2>
                <div className="qr-print-id">{qrCard.participantCode}</div>
                <img src={qrCard.image} alt={"Kod QR kehadiran untuk " + qrCard.fullName} />
                <strong>Imbas menggunakan kamera telefon untuk membuka ruang peserta.</strong>
                <p>Kad ini milik peserta berdaftar. Jangan kongsi kod QR dengan orang lain.</p>
              </div>
              <div className="qr-modal-actions">
                <button className="primary-button" type="button" onClick={() => window.print()}>Cetak Kad QR</button>
                <button className="secondary-button" type="button" onClick={() => setQrCard(null)}>Tutup</button>
              </div>
              <p className="qr-modal-warning">Jika QR dijana semula, kad QR lama akan terbatal.</p>
            </section>
          </div>
        )}

        <footer className="page-footer"><span>KEM MEMANAH BEGINNER</span><span>FASA 1 · PENGURUSAN KEM & PESERTA</span></footer>
      </section>
    </main>
  );
}

export default App;
