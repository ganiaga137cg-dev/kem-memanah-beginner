import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type PublicSession = {
  id: string; session_title: string; session_date: string; start_time: string | null;
  attendance_confirmed: boolean; marked_at: string | null;
  checkin_window_open: boolean; checkin_window_reason: string;
};
type LookupResponse = {
  participant: { full_name: string };
  camp: { camp_name: string; start_date: string; end_date: string | null; location: string | null };
  sessions: PublicSession[];
};
type CheckinResponse = { already_confirmed: boolean; marked_at: string };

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
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"utama" | "jadual" | "kehadiran" | "anakpanah" | "profil" | "skor" | "er" | "ranking">("utama");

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

  const sessions = data?.sessions ?? [];
  const dates = Array.from(new Set(sessions.map((item) => item.session_date)));
  const confirmedCount = sessions.filter((item) => item.attendance_confirmed).length;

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
      <h2>Assalamualaikum, {data.participant.full_name}</h2>
      <p>{data.camp.location || "Lokasi kem"} · {formatDate(data.camp.start_date)}{data.camp.end_date ? " hingga " + formatDate(data.camp.end_date) : ""}</p>
      <div className="public-progress"><strong>{confirmedCount} / {sessions.length}</strong><span>pengesahan sesi direkodkan</span></div>
    </div>
    <nav className="participant-portal-menu" aria-label="Menu peserta">
      {([
        ["utama", "Papan Pemuka"], ["jadual", "Jadual Program"], ["kehadiran", "Kehadiran"],
        ["anakpanah", "Kiraan Anak Panah"], ["profil", "Profil Peserta"],
        ["skor", "Skor Memanah"], ["er", "Elimination Round"], ["ranking", "Ranking"],
      ] as const).map(([key, label]) => (
        <button key={key} type="button" className={activeTab === key ? "participant-menu-active" : ""} onClick={() => setActiveTab(key)}>{label}</button>
      ))}
    </nav>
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
      <section className="participant-coming-panel">
        <span className="eyebrow">JADUAL PROGRAM</span><h3>Jadual harian kem</h3>
        <p>Jadual program penuh akan dipaparkan di sini selepas urus setia memasukkan masa dan aktiviti setiap hari.</p>
        <div className="participant-schedule-preview">{dates.map((date) => <div key={date}><strong>{formatDate(date)}</strong><span>{sessions.filter((item) => item.session_date === date).length} sesi latihan</span></div>)}</div>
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
      <section className="participant-coming-panel">
        <span className="eyebrow">KIRAAN ANAK PANAH</span><h3>Sasaran 250 anak panah sehari</h3>
        <p>Peserta akan masukkan jumlah anak panah yang ditembak setiap hari. Jurulatih menyemak dan mengesahkan rekod sebelum mata merit dikira.</p>
        <div className="participant-rule-row"><span>Capai 250 atau lebih</span><strong>+1 mata</strong></div>
        <div className="participant-rule-row"><span>Kurang daripada 250</span><strong>-1 mata</strong></div>
        <span className="participant-module-note">Borang rekod harian akan diaktifkan selepas kaedah pengesahan jurulatih ditetapkan.</span>
      </section>
    )}
    {activeTab === "profil" && (
      <section className="participant-coming-panel">
        <span className="eyebrow">PROFIL PESERTA</span><h3>{data.participant.full_name}</h3>
        <p>Profil ini akan menyediakan ruang gambar peserta dan maklumat asas. Peserta boleh muat naik atau kemas kini gambar sendiri melalui kad QR masing-masing.</p>
        <span className="participant-module-note">Muat naik gambar akan diaktifkan dalam fasa profil peserta.</span>
      </section>
    )}
    {(["skor", "er", "ranking"] as const).includes(activeTab as "skor" | "er" | "ranking") && (
      <section className="participant-coming-panel">
        <span className="eyebrow">{activeTab === "skor" ? "SKOR MEMANAH" : activeTab === "er" ? "ELIMINATION ROUND" : "RANKING KESELURUHAN"}</span>
        <h3>{activeTab === "skor" ? "Rekod skor latihan" : activeTab === "er" ? "Perlawanan dan keputusan" : "Kedudukan peserta"}</h3>
        <p>{activeTab === "skor" ? "Skor setiap jarak, set, end dan anak panah akan direkodkan di sini." : activeTab === "er" ? "Carta perlawanan, lawan, keputusan dan pemenang akan dipaparkan di sini." : "Ranking akan menggabungkan prestasi dan mata merit berdasarkan peraturan kem."}</p>
        <span className="participant-module-note">Modul ini akan diaktifkan selepas format pertandingan ditetapkan.</span>
      </section>
    )}
    {notice && <div className="public-notice public-notice-success">{notice}</div>}
    {error && <div className="public-notice public-notice-error">{error}</div>}
    <p className="public-security-note">Kehadiran hanya dibuka pada tarikh dan waktu sesi. Data yang dipaparkan adalah milik peserta yang menggunakan kad QR ini.</p>
    <footer className="public-footer">SISTEM KEM MEMANAH BEGINNER · MASA DIREKODKAN OLEH PELAYAN</footer>
  </section></main>;
}
