import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { scoreDisplayName } from "../lib/participantNames";
import "./MeritManagement.css";

type CampOption = { id: string; camp_name: string; status: string; start_date: string; end_date: string | null };
type ParticipantOption = { id: string; full_name: string; nickname: string | null; participant_code: string; gender: string | null };
type MeritRow = { id: string; participant_id: string; event_type: string; source_key: string; points: number; note: string | null; created_at: string };
type RankingRow = {
  participant_id: string; full_name: string; participant_code: string; gender: string | null;
  merit_points: number; rank_position: number | null; rank_male: number | null; rank_female: number | null;
  verified_score_total: number; er_wins: number; er_matches_played: number;
};
type JoggingRow = {
  id: string; participant_id: string; activity_date: string; distance_km: number; duration_seconds: number;
  status: "pending" | "approved" | "rejected"; participant_note: string | null; coach_note: string | null;
  submitted_at: string; reviewed_at: string | null;
};
type StaffProfile = { id: string; display_name: string; access_enabled: boolean; role: "admin" | "coach"; can_view_merit_reports: boolean };
type ReportRow = { id: string; version_number: number; snapshot: Record<string, unknown>; generated_at: string };

function normalizedGender(value: string | null | undefined) {
  const gender = (value ?? "").trim().toLowerCase();
  if (["lelaki", "male", "m"].includes(gender)) return "lelaki";
  if (["perempuan", "female", "f"].includes(gender)) return "perempuan";
  return "other";
}
function pointsLabel(value: number) {
  return value > 0 ? `+${value}` : String(value);
}
function eventLabel(value: string) {
  const labels: Record<string, string> = {
    attendance_present: "Kehadiran",
    attendance_punctual: "Tepat masa",
    attendance_late: "Lewat",
    attendance_absent: "Tidak hadir",
    arrows_target_met: "Cukup 250 anak panah",
    scoring_points: "Scoring",
    er_points: "Ranking ER",
    jogging_points: "Jogging",
    coach_assessment: "Penilaian jurulatih",
    manual_adjustment: "Pelarasan manual",
    late: "Lewat",
  };
  return labels[value] ?? value;
}
function durationLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}
function dateLabel(value: string) {
  return new Intl.DateTimeFormat("ms-MY", { day: "numeric", month: "short", year: "numeric" })
    .format(new Date(value.includes("T") ? value : value + "T00:00:00"));
}
function downloadCsv(filename: string, rows: unknown[][]) {
  const csv = rows.map((row) => row.map((value) => {
    const raw = String(value ?? "");
    const text = typeof value === "number" ? raw
      : ["=", "+", "-", "@", "\\t", "\\r"].includes(raw.charAt(0)) ? "'" + raw : raw;
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function MeritManagement({
  camps, participants, defaultCampId, currentUserId,
}: {
  camps: CampOption[];
  participants: ParticipantOption[];
  defaultCampId: string;
  currentUserId: string;
}) {
  const client = supabase as any;
  const [campId, setCampId] = useState(defaultCampId);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [rankings, setRankings] = useState<RankingRow[]>([]);
  const [activeParticipantIds, setActiveParticipantIds] = useState<string[]>([]);
  const [ledger, setLedger] = useState<MeritRow[]>([]);
  const [jogging, setJogging] = useState<JoggingRow[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [selectedReportId, setSelectedReportId] = useState("");
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [category, setCategory] = useState<"all" | "lelaki" | "perempuan">("all");
  const [participantId, setParticipantId] = useState("");
  const [rating, setRating] = useState("8");
  const [assessmentNote, setAssessmentNote] = useState("");
  const [adjustParticipantId, setAdjustParticipantId] = useState("");
  const [adjustPoints, setAdjustPoints] = useState("1");
  const [adjustReason, setAdjustReason] = useState("");
  const [coachNotes, setCoachNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const selectedCamp = camps.find((camp) => camp.id === campId);
  const isAdmin = profile?.role === "admin";
  const canViewReports = isAdmin || Boolean(profile?.can_view_merit_reports);

  useEffect(() => {
    if (!campId && camps.length) setCampId(defaultCampId || camps[0].id);
  }, [campId, camps, defaultCampId]);

  async function loadData() {
    if (!client || !campId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    const profileResult = await client.from("profiles")
      .select("id,display_name,access_enabled,role,can_view_merit_reports")
      .eq("id", currentUserId).maybeSingle();
    if (profileResult.error) {
      setProfile(null);
      setError(`Profil akses tidak dapat dibaca: ${profileResult.error.message}`);
      setLoading(false);
      return;
    }
    const currentProfile = profileResult.data as StaffProfile | null;
    setProfile(currentProfile);
    if (!currentProfile?.access_enabled) {
      setActiveParticipantIds([]);
      setRankings([]);
      setLedger([]);
      setJogging([]);
      setReports([]);
      setLoading(false);
      return;
    }

    const [participantResult, joggingResult] = await Promise.all([
      client.from("camp_participants").select("participant_id")
        .eq("camp_id", campId).in("registration_status", ["active", "completed"]),
      client.from("participant_jogging_submissions")
        .select("id,participant_id,activity_date,distance_km,duration_seconds,status,participant_note,coach_note,submitted_at,reviewed_at")
        .eq("camp_id", campId).order("submitted_at", { ascending: false }),
    ]);
    if (participantResult.error || joggingResult.error) {
      setError(`Data KEM tidak berjaya dimuatkan: ${(participantResult.error || joggingResult.error)?.message}`);
    }
    const participantIds = (participantResult.data ?? []).map((row: { participant_id: string }) => row.participant_id);
    setActiveParticipantIds(participantIds);
    setJogging((joggingResult.data ?? []) as JoggingRow[]);

    const hasReportAccess = currentProfile.role === "admin" || currentProfile.can_view_merit_reports;
    if (hasReportAccess) {
      const [rankingResult, ledgerResult, reportResult] = await Promise.all([
        client.rpc("get_camp_participant_rankings", { p_camp_id: campId }),
        client.from("participant_merit_ledger")
          .select("id,participant_id,event_type,source_key,points,note,created_at")
          .eq("camp_id", campId).order("created_at", { ascending: false }),
        client.from("camp_final_merit_reports").select("id,version_number,snapshot,generated_at")
          .eq("camp_id", campId).order("version_number", { ascending: false }),
      ]);
      const firstError = rankingResult.error || ledgerResult.error;
      if (firstError) setError(`Data merit tidak berjaya dimuatkan: ${firstError.message}`);
      setRankings((rankingResult.data ?? []) as RankingRow[]);
      setLedger((ledgerResult.data ?? []) as MeritRow[]);
      if (reportResult.error) {
        setError((current) => current || `Laporan akhir tidak dapat dimuatkan: ${reportResult.error.message}`);
      }
      const reportRows = (reportResult.data ?? []) as ReportRow[];
      setReports(reportRows);
      setSelectedReportId(reportRows[0]?.id ?? "");
    } else {
      setRankings([]);
      setLedger([]);
      setReports([]);
      setSelectedReportId("");
    }
    setLoading(false);
  }

  useEffect(() => { void loadData(); }, [client, campId, currentUserId]);

  useEffect(() => {
    if (!isAdmin) {
      setStaff([]);
      return;
    }
    let active = true;
    void client.from("profiles")
      .select("id,display_name,access_enabled,role,can_view_merit_reports")
      .order("display_name")
      .then(({ data, error: queryError }: { data: StaffProfile[] | null; error: { message: string } | null }) => {
        if (!active) return;
        if (queryError) setError(`Senarai staf tidak dapat dimuatkan: ${queryError.message}`);
        setStaff(data ?? []);
      });
    return () => { active = false; };
  }, [client, isAdmin]);

  const participantById = useMemo(() => new Map(participants.map((item) => [item.id, item])), [participants]);
  const totalMerit = rankings.reduce((sum, item) => sum + Number(item.merit_points ?? 0), 0);
  const pendingJogging = jogging.filter((item) => item.status === "pending");
  const selectedReport = reports.find((report) => report.id === selectedReportId) ?? reports[0] ?? null;
  const reportSnapshot = selectedReport?.snapshot as {
    camp?: { camp_name?: string };
    overall?: RankingRow[];
    male?: RankingRow[];
    female?: RankingRow[];
    merit_breakdown?: { participant_id: string; event_type: string; points: number }[];
  } | undefined;
  const visibleRankings = useMemo(() => rankings
    .filter((item) => category === "all" || normalizedGender(item.gender) === category)
    .sort((a, b) => {
      const rankA = category === "lelaki" ? a.rank_male : category === "perempuan" ? a.rank_female : a.rank_position;
      const rankB = category === "lelaki" ? b.rank_male : category === "perempuan" ? b.rank_female : b.rank_position;
      return (rankA ?? Number.MAX_SAFE_INTEGER) - (rankB ?? Number.MAX_SAFE_INTEGER) ||
        a.full_name.localeCompare(b.full_name, "ms-MY");
    }), [rankings, category]);

  async function reviewJogging(record: JoggingRow, status: "approved" | "rejected") {
    if (!client || !profile || saving) return;
    setSaving(true);
    setMessage("");
    setError("");
    const { error: updateError } = await client.from("participant_jogging_submissions")
      .update({
        status,
        coach_note: coachNotes[record.id]?.trim() || null,
        reviewed_by: currentUserId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", record.id)
      .eq("status", "pending");
    setSaving(false);
    if (updateError) {
      setError(`Rekod jogging tidak berjaya dikemas kini: ${updateError.message}`);
      return;
    }
    setMessage(status === "approved" ? "Rekod jogging disahkan dan merit dikira." : "Rekod jogging ditolak.");
    await loadData();
  }

  async function submitAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !profile || !participantId) return;
    const score = Number(rating);
    if (!Number.isInteger(score) || score < 1 || score > 10) {
      setError("Markah penilaian mestilah antara 1 hingga 10.");
      return;
    }
    setSaving(true);
    setMessage("");
    setError("");
    const { error: insertError } = await client.from("participant_coach_assessments").insert({
      camp_id: campId, participant_id: participantId, rating: score,
      note: assessmentNote.trim() || null, created_by: currentUserId,
    });
    setSaving(false);
    if (insertError) {
      setError(`Penilaian tidak berjaya disimpan: ${insertError.message}`);
      return;
    }
    setAssessmentNote("");
    setMessage("Penilaian berjaya disimpan dan merit ditambah secara automatik.");
    await loadData();
  }

  async function submitAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !isAdmin || !adjustParticipantId) return;
    const points = Number(adjustPoints);
    const reason = adjustReason.trim();
    if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 1000 || !reason) {
      setError("Masukkan jumlah merit bukan sifar (maksimum 1,000) dan sebab pelarasan.");
      return;
    }
    setSaving(true);
    setMessage("");
    setError("");
    const { error: insertError } = await client.from("participant_merit_ledger").insert({
      camp_id: campId, participant_id: adjustParticipantId, event_type: "manual_adjustment",
      source_key: `manual-${crypto.randomUUID()}`, points, note: reason, created_by: currentUserId,
    });
    setSaving(false);
    if (insertError) {
      setError(`Pelarasan merit tidak berjaya disimpan: ${insertError.message}`);
      return;
    }
    setAdjustReason("");
    setMessage("Pelarasan merit berjaya direkodkan. Ranking telah dikemas kini.");
    await loadData();
  }

  async function updateStaffAccess(person: StaffProfile, changes: Partial<StaffProfile>) {
    if (!client || !isAdmin ||
        (person.id === currentUserId && (changes.role === "coach" || changes.access_enabled === false))) {
      setError("Akaun Admin semasa tidak boleh ditukar menjadi Jurulatih atau dinyahaktifkan.");
      return;
    }
    setSaving(true);
    setError("");
    const { error: updateError } = await client.rpc("admin_update_staff_access", {
      p_user_id: person.id,
      p_role: changes.role ?? person.role,
      p_can_view_merit_reports: changes.can_view_merit_reports ?? person.can_view_merit_reports,
      p_access_enabled: changes.access_enabled ?? person.access_enabled,
    });
    setSaving(false);
    if (updateError) {
      setError(`Akses staf tidak berjaya dikemas kini: ${updateError.message}`);
      return;
    }
    setMessage("Akses staf berjaya dikemas kini.");
    await loadData();
    const { data } = await client.from("profiles")
      .select("id,display_name,access_enabled,role,can_view_merit_reports").order("display_name");
    setStaff((data ?? []) as StaffProfile[]);
  }

  async function generateFinalReport() {
    if (!client || !isAdmin || selectedCamp?.status !== "completed") return;
    setSaving(true);
    setMessage("");
    setError("");
    const { error: rpcError } = await client.rpc("generate_camp_merit_report", { p_camp_id: campId });
    setSaving(false);
    if (rpcError) {
      setError(`Laporan akhir tidak berjaya dijana: ${rpcError.message}`);
      return;
    }
    setMessage("Laporan akhir berjaya dijana. Versi baharu disimpan bersama sejarah versi terdahulu.");
    await loadData();
    const { data: latestReport } = await client.from("camp_final_merit_reports")
      .select("id").eq("camp_id", campId).order("version_number", { ascending: false }).limit(1).maybeSingle();
    setSelectedReportId(latestReport?.id ?? "");
  }

  function exportFinalReport() {
    if (!reportSnapshot) return;
    const sections: Array<[string, RankingRow[], (row: RankingRow) => number | null]> = [
      ["Keseluruhan", reportSnapshot.overall ?? [], (row) => row.rank_position],
      ["Lelaki", reportSnapshot.male ?? [], (row) => row.rank_male],
      ["Perempuan", reportSnapshot.female ?? [], (row) => row.rank_female],
    ];
    const rows: unknown[][] = [["Kategori", "Kedudukan", "ID Atlet", "Nama", "Jumlah Merit"]];
    for (const [label, items, rankOf] of sections) {
      for (const item of items) rows.push([label, rankOf(item), item.participant_code, item.full_name, item.merit_points]);
    }
    rows.push([], ["Pecahan Merit"], ["ID Atlet", "Komponen", "Mata"]);
    for (const item of reportSnapshot.merit_breakdown ?? []) {
      rows.push([item.participant_id, eventLabel(item.event_type), item.points]);
    }
    downloadCsv(`laporan-akhir-${reportSnapshot.camp?.camp_name ?? selectedCamp?.camp_name ?? "kem"}-v${selectedReport?.version_number ?? 1}.csv`, rows);
  }

  function exportRanking() {
    const rows: unknown[][] = [
      ["Kedudukan", "ID Atlet", "Nama", "Jantina", "Jumlah Merit"],
      ...visibleRankings.map((item) => [
        category === "lelaki" ? item.rank_male : category === "perempuan" ? item.rank_female : item.rank_position,
        item.participant_code, item.full_name, item.gender, item.merit_points,
      ]),
    ];
    downloadCsv(`ranking-merit-${selectedCamp?.camp_name ?? "kem"}.csv`, rows);
  }

  if (!profile && loading) {
    return <section className="attendance-panel"><div className="empty-state"><strong>Memuatkan sistem merit…</strong><p>Menyemak peranan dan akses akaun.</p></div></section>;
  }
  if (!profile || !profile.access_enabled) {
    return <section className="attendance-panel"><div className="empty-state"><strong>Akses tidak dibenarkan</strong><p>Akaun ini tidak mempunyai akses staf KEM APP.</p></div></section>;
  }

  return (
    <section className="attendance-panel merit-management-panel">
      <div className="section-heading section-heading-top">
        <div><div className="eyebrow">PRESTASI ATLET · {selectedCamp?.camp_name ?? "KEM"}</div><h2>Sistem Merit Atlet</h2></div>
        <div className="merit-heading-actions">
          <span className="module-count">{profile.role === "admin" ? "ADMIN" : "JURULATIH"}</span>
          <button type="button" className="secondary-button" disabled={loading || saving || !campId} onClick={() => void loadData()}>Muat semula</button>
        </div>
      </div>

      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {message && <div className="notice" role="status">{message}</div>}

      <div className="attendance-filters">
        <label>Pilih KEM
          <select value={campId} onChange={(event) => setCampId(event.target.value)}>
            <option value="">Pilih KEM</option>
            {camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}
          </select>
        </label>
      </div>

      {selectedCamp && canViewReports && (
        <div className="merit-summary-grid">
          <article><span>ATLET AKTIF</span><strong>{rankings.length}</strong><small>{selectedCamp.camp_name}</small></article>
          <article><span>JUMLAH MERIT SEMUA ATLET</span><strong>{pointsLabel(totalMerit)}</strong><small>Merit yang telah disahkan</small></article>
          <article><span>JOGGING MENUNGGU</span><strong>{pendingJogging.length}</strong><small>Perlu semakan jurulatih</small></article>
          <article><span>REKOD MERIT</span><strong>{ledger.length}</strong><small>Lejar merit KEM ini</small></article>
        </div>
      )}

      {canViewReports && <section className="merit-card">
        <div className="merit-card-heading"><div><span className="eyebrow">KEDUDUKAN ATLET</span><h3>Ranking merit</h3></div>
          <button type="button" className="secondary-button" onClick={exportRanking} disabled={!rankings.length}>Eksport CSV</button>
        </div>
        <div className="merit-category-tabs">
          <button type="button" className={category === "all" ? "active" : ""} onClick={() => setCategory("all")}>Keseluruhan</button>
          <button type="button" className={category === "lelaki" ? "active" : ""} onClick={() => setCategory("lelaki")}>Lelaki</button>
          <button type="button" className={category === "perempuan" ? "active" : ""} onClick={() => setCategory("perempuan")}>Perempuan</button>
        </div>
        {loading ? <div className="empty-state"><strong>Memuatkan ranking…</strong></div> : (
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th>KEDUDUKAN</th><th>ATLET</th><th>JUMLAH MERIT</th><th>SCORING DISAHKAN</th><th>ER MENANG</th></tr></thead>
            <tbody>{visibleRankings.map((item) => {
              const position = category === "lelaki" ? item.rank_male : category === "perempuan" ? item.rank_female : item.rank_position;
              const athlete = participantById.get(item.participant_id);
              return <tr key={item.participant_id}>
                <td><strong>{position === null ? "—" : `#${position}`}</strong></td>
                <td><strong>{scoreDisplayName(item.full_name, athlete?.nickname)}</strong><small className="table-subline">{item.participant_code}</small></td>
                <td><strong className={item.merit_points < 0 ? "ranking-negative" : "ranking-points"}>{pointsLabel(item.merit_points)}</strong></td>
                <td>{item.verified_score_total}</td><td>{item.er_wins}/{item.er_matches_played}</td>
              </tr>;
            })}</tbody>
          </table></div>
        )}
        <p className="module-note">Kedudukan dikira berdasarkan jumlah merit sahaja. Jika jumlah merit sama, atlet berkongsi kedudukan yang sama.</p>
      </section>}

      <div className="merit-work-grid">
        <section className="merit-card">
          <div className="eyebrow">PENILAIAN JURULATIH</div><h3>Tambah penilaian atlet</h3>
          <p className="muted-copy">Penilaian boleh diberikan pada bila-bila masa. Setiap penilaian 1–10 mata akan ditambah kepada merit terkumpul.</p>
          <form className="form-stack" onSubmit={submitAssessment}>
            <label>Atlet<select required value={participantId} onChange={(event) => setParticipantId(event.target.value)}>
              <option value="">Pilih atlet</option>{participants.filter((person) => activeParticipantIds.includes(person.id)).map((person) =>
                <option key={person.id} value={person.id}>{scoreDisplayName(person.full_name, person.nickname)}</option>)}
            </select></label>
            <label>Markah penilaian (1–10)<input type="number" min="1" max="10" step="1" value={rating} onChange={(event) => setRating(event.target.value)} required /></label>
            <label>Catatan (pilihan)<textarea maxLength={500} value={assessmentNote} onChange={(event) => setAssessmentNote(event.target.value)} placeholder="Catatan prestasi atau sikap atlet" /></label>
            <button className="primary-button" type="submit" disabled={saving || !participantId}>Simpan penilaian</button>
          </form>
        </section>

        {isAdmin && (
          <section className="merit-card">
            <div className="eyebrow">PELARASAN ADMIN</div><h3>Tambah / tolak merit</h3>
            <p className="muted-copy">Setiap pelarasan memerlukan sebab dan direkodkan dalam sejarah audit.</p>
            <form className="form-stack" onSubmit={submitAdjustment}>
              <label>Atlet<select required value={adjustParticipantId} onChange={(event) => setAdjustParticipantId(event.target.value)}>
                <option value="">Pilih atlet</option>{participants.filter((person) => activeParticipantIds.includes(person.id)).map((person) =>
                  <option key={person.id} value={person.id}>{scoreDisplayName(person.full_name, person.nickname)}</option>)}
              </select></label>
              <label>Jumlah merit (positif / negatif)<input type="number" step="1" min="-1000" max="1000" value={adjustPoints} onChange={(event) => setAdjustPoints(event.target.value)} required /></label>
              <label>Sebab pelarasan<textarea maxLength={500} value={adjustReason} onChange={(event) => setAdjustReason(event.target.value)} placeholder="Wajib diisi" required /></label>
              <button className="primary-button" type="submit" disabled={saving || !adjustParticipantId}>Simpan pelarasan</button>
            </form>
          </section>
        )}
      </div>

      {canViewReports && <section className="merit-card">
        <div className="merit-card-heading"><div><span className="eyebrow">LEJAR MERIT</span><h3>Sejarah merit atlet</h3></div>
          <span className="module-count">{ledger.length} REKOD</span>
        </div>
        {ledger.length === 0 ? <div className="empty-state"><strong>Belum ada rekod merit</strong><p>Merit akan dipaparkan selepas aktiviti disahkan atau penilaian dibuat.</p></div> : (
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th>TARIKH</th><th>ATLET</th><th>KOMPONEN</th><th>MERIT</th><th>CATATAN</th></tr></thead>
            <tbody>{ledger.slice(0, 200).map((item) => {
              const athlete = participantById.get(item.participant_id);
              return <tr key={item.id}>
                <td>{dateLabel(item.created_at)}</td>
                <td><strong>{athlete ? scoreDisplayName(athlete.full_name, athlete.nickname) : "Atlet"}</strong></td>
                <td>{eventLabel(item.event_type)}</td>
                <td><strong className={item.points < 0 ? "ranking-negative" : "ranking-points"}>{pointsLabel(item.points)}</strong></td>
                <td>{item.note || "—"}</td>
              </tr>;
            })}</tbody>
          </table></div>
        )}
      </section>}

      <section className="merit-card">
        <div className="merit-card-heading"><div><span className="eyebrow">PENGESAHAN KECERGASAN</span><h3>Rekod jogging atlet</h3></div>
          <span className="module-count">{pendingJogging.length} MENUNGGU</span>
        </div>
        {jogging.length === 0 ? <div className="empty-state"><strong>Belum ada rekod jogging</strong><p>Rekod yang dihantar atlet melalui kad QR akan dipaparkan di sini.</p></div> : (
          <div className="table-wrap"><table className="data-table">
            <thead><tr><th>ATLET</th><th>TARIKH</th><th>JARAK</th><th>MASA</th><th>STATUS</th><th>CATATAN COACH</th><th>TINDAKAN</th></tr></thead>
            <tbody>{jogging.map((item) => {
              const athlete = participantById.get(item.participant_id);
              return <tr key={item.id}>
                <td><strong>{athlete ? scoreDisplayName(athlete.full_name, athlete.nickname) : "Atlet"}</strong></td>
                <td>{dateLabel(item.activity_date)}</td><td>{Number(item.distance_km).toFixed(1)} km</td><td>{durationLabel(item.duration_seconds)}</td>
                <td><span className={`merit-status merit-status-${item.status}`}>{item.status === "pending" ? "Menunggu" : item.status === "approved" ? "Disahkan" : "Ditolak"}</span></td>
                <td><input className="merit-coach-note" value={coachNotes[item.id] ?? item.coach_note ?? ""} onChange={(event) => setCoachNotes((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="Catatan coach" disabled={item.status !== "pending"} /></td>
                <td>{item.status === "pending" ? <div className="merit-review-actions">
                  <button type="button" className="primary-button" disabled={saving} onClick={() => void reviewJogging(item, "approved")}>Sahkan</button>
                  <button type="button" className="subtle-button" disabled={saving} onClick={() => void reviewJogging(item, "rejected")}>Tolak</button>
                </div> : "—"}</td>
              </tr>;
            })}</tbody>
          </table></div>
        )}
        <p className="module-note">2.5 km lengkap = +1; bawah 15 minit tambah +1. 4.8 km lengkap = +2; bawah 40 minit tambah +2. Masa tepat 15:00 atau 40:00 tidak mendapat bonus masa.</p>
      </section>

      {canViewReports && (
        <section className="merit-card">
          <div className="merit-card-heading"><div><span className="eyebrow">LAPORAN PRESTASI</span><h3>Laporan akhir KEM</h3></div>
            {isAdmin && <button type="button" className="primary-button" disabled={saving || selectedCamp?.status !== "completed"} onClick={() => void generateFinalReport()}>
              {saving ? "Menjana…" : "Jana Laporan Akhir"}
            </button>}
          </div>
          <p className="muted-copy">Laporan akhir hanya boleh dijana oleh Admin selepas KEM ditamatkan. Setiap penjanaan menghasilkan versi baharu dan mengekalkan versi terdahulu.</p>
          {selectedCamp?.status !== "completed" && <p className="module-note">Tamatkan status KEM terlebih dahulu untuk mengaktifkan penjanaan laporan.</p>}
          {reports.length === 0 ? <div className="empty-state"><strong>Belum ada laporan akhir</strong><p>Admin boleh menjana laporan selepas KEM tamat.</p></div> : (
            <>
              <div className="merit-report-list">{reports.map((report) => (
                <article key={report.id}>
                  <div><strong>Versi {report.version_number}</strong><small>Dijana pada {dateLabel(report.generated_at)}</small></div>
                  <button type="button" className="secondary-button" onClick={() => setSelectedReportId(report.id)}>
                    {selectedReport?.id === report.id ? "Laporan dipilih" : "Lihat laporan"}
                  </button>
                </article>
              ))}</div>
              {selectedReport && reportSnapshot && (
                <div className="merit-report-preview">
                  <div className="merit-card-heading">
                    <div><h4>{reportSnapshot.camp?.camp_name ?? selectedCamp?.camp_name} · Versi {selectedReport.version_number}</h4><small>Dijana {dateLabel(selectedReport.generated_at)}</small></div>
                    <div className="merit-review-actions">
                      <button type="button" className="secondary-button" onClick={exportFinalReport}>Eksport CSV</button>
                      <button type="button" className="secondary-button" onClick={() => window.print()}>Cetak / Simpan PDF</button>
                    </div>
                  </div>
                  {([
                    ["Ranking keseluruhan", reportSnapshot.overall ?? [], (row: RankingRow) => row.rank_position],
                    ["Ranking lelaki", reportSnapshot.male ?? [], (row: RankingRow) => row.rank_male],
                    ["Ranking perempuan", reportSnapshot.female ?? [], (row: RankingRow) => row.rank_female],
                  ] as const).map(([heading, items, rankOf]) => (
                    <div className="merit-report-section" key={heading}>
                      <h4>{heading}</h4>
                      <div className="table-wrap"><table className="data-table">
                        <thead><tr><th>KEDUDUKAN</th><th>ATLET</th><th>JUMLAH MERIT</th><th>SKOR DISAHKAN</th><th>ER MENANG</th></tr></thead>
                        <tbody>{items.map((item) => <tr key={item.participant_id}>
                          <td>#{rankOf(item) ?? "—"}</td>
                          <td>{item.full_name}<small className="table-subline">{item.participant_code}</small></td>
                          <td>{pointsLabel(item.merit_points)}</td><td>{item.verified_score_total}</td><td>{item.er_wins}/{item.er_matches_played}</td>
                        </tr>)}</tbody>
                      </table></div>
                    </div>
                  ))}
                  <div className="merit-report-section">
                    <h4>Pecahan merit mengikut komponen</h4>
                    <div className="table-wrap"><table className="data-table">
                      <thead><tr><th>ATLET</th><th>KOMPONEN</th><th>JUMLAH MERIT</th></tr></thead>
                      <tbody>{(reportSnapshot.merit_breakdown ?? []).map((item, index) => {
                        const athlete = participantById.get(item.participant_id);
                        return <tr key={item.participant_id + item.event_type + index}>
                          <td>{athlete ? scoreDisplayName(athlete.full_name, athlete.nickname) : item.participant_id.slice(0, 8)}</td>
                          <td>{eventLabel(item.event_type)}</td>
                          <td>{pointsLabel(item.points)}</td>
                        </tr>;
                      })}</tbody>
                    </table></div>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {isAdmin && (
        <section className="merit-card">
          <div className="eyebrow">PENGURUSAN AKSES</div><h3>Akses laporan jurulatih</h3>
          <p className="muted-copy">Admin boleh memilih jurulatih yang dibenarkan melihat laporan prestasi merit penuh.</p>
          {staff.length === 0 ? <div className="empty-state"><strong>Tiada akaun staf lain</strong><p>Akaun jurulatih yang aktif akan dipaparkan di sini.</p></div> : (
            <div className="table-wrap"><table className="data-table">
              <thead><tr><th>NAMA AKAUN</th><th>AKSES APP</th><th>PERANAN</th><th>AKSES LAPORAN</th></tr></thead>
              <tbody>{staff.map((person) => <tr key={person.id}>
                <td><strong>{person.display_name || `Akaun ${person.id.slice(0, 8)}`}</strong>{person.id === currentUserId && <small className="table-subline">Akaun semasa</small>}</td>
                <td><label className="merit-access-toggle"><input type="checkbox" checked={person.access_enabled} disabled={saving || person.id === currentUserId} onChange={(event) => void updateStaffAccess(person, { access_enabled: event.target.checked })} /> Aktif</label></td>
                <td><select value={person.role} disabled={saving || person.id === currentUserId || !person.access_enabled} onChange={(event) => void updateStaffAccess(person, { role: event.target.value as "admin" | "coach" })}>
                  <option value="admin">Admin</option><option value="coach">Jurulatih</option>
                </select></td>
                <td><label className="merit-access-toggle"><input type="checkbox" checked={person.role === "admin" || person.can_view_merit_reports} disabled={saving || person.role === "admin" || !person.access_enabled} onChange={(event) => void updateStaffAccess(person, { can_view_merit_reports: event.target.checked })} /> Boleh lihat laporan</label></td>
              </tr>)}</tbody>
            </table></div>
          )}
        </section>
      )}
    </section>
  );
}
