import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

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
type LookupResponse = {
  participant: { full_name: string; photo_url: string | null };
  camp: { camp_name: string; start_date: string; end_date: string | null; location: string | null };
  sessions: PublicSession[];
  program: PublicProgramItem[];
  arrow_counts: ArrowCountRecord[];
  merit_points: number;
  arrow_rule: { daily_arrow_target: number; arrows_target_points: number; arrows_below_points: number };
};
type PhotoUploadResponse = { uploaded: boolean; photo_url: string | null };
type ArrowSubmitResponse = { submitted: boolean; record: ArrowCountRecord };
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
    if (!/^(0|[1-9]\\d{0,3}|5000)$/.test(normalized)) {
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
