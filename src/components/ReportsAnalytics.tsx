import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { scoreDisplayName } from "../lib/participantNames";

type CampOption = { id: string; camp_name: string; start_date: string; end_date: string | null };
type RosterRow = { participant_id: string; registration_status: string };
type ParticipantRow = { id: string; participant_code: string; full_name: string; nickname: string | null; gender: string | null; school_name: string | null };
type SessionRow = { id: string; session_title: string; session_date: string; status: string };
type AttendanceRow = { participant_id: string; session_id: string; attendance_status: string; marked_at: string };
type ArrowRow = { participant_id: string; record_date: string; total_arrows: number; status: string };
type ScoreRow = { participant_id: string; session_id: string; distance_m: number; total_score: number; arrow_scores: number[]; verified_at: string | null };
type MatchRow = { participant_a_id: string; participant_b_id: string | null; winner_participant_id: string | null; status: string };
type MeritRow = { participant_id: string; event_type: string; points: number; created_at: string };
type RankingRow = {
  participant_id: string; participant_code: string; full_name: string; gender: string | null;
  merit_points: number; verified_end_count: number; verified_arrow_count: number; verified_score_total: number;
  average_arrow_score: number | null; er_matches_played: number; er_wins: number; er_win_rate: number | null;
  er_set_points: number; rank_position: number | null; rank_male: number | null; rank_female: number | null;
};
type ParticipantReport = {
  participant_id: string; participant_code: string; full_name: string; nickname: string | null; gender: string;
  rank_position: number | null; rank_male: number | null; rank_female: number | null;
  school_name: string; attendance_present: number; attendance_late: number; attendance_absent: number;
  attendance_excused: number; verified_arrows: number; pending_arrow_days: number;
  verified_score: number; verified_ends: number; er_matches: number; er_wins: number; merit_points: number;
};

type ReportData = {
  roster: RosterRow[]; participants: ParticipantRow[]; sessions: SessionRow[]; attendance: AttendanceRow[];
  arrows: ArrowRow[]; scores: ScoreRow[]; matches: MatchRow[]; merit: MeritRow[]; rankings: RankingRow[];
};

const emptyData: ReportData = {
  roster: [], participants: [], sessions: [], attendance: [], arrows: [], scores: [], matches: [], merit: [], rankings: [],
};

function csvCell(value: unknown) {
  const raw = String(value ?? "");
  const firstCharacter = raw.charAt(0);
  const text = ["=", "+", "-", "@", "\t", "\r"].includes(firstCharacter) ? "'" + raw : raw;
  return '"' + text.replace(/"/g, '""') + '"';
}
function downloadCsv(filename: string, rows: unknown[][]) {
  const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}
function percent(numerator: number, denominator: number) {
  return denominator > 0 ? Math.min(100, Math.round((numerator / denominator) * 100)) : 0;
}
function dateLabel(value: string) {
  return new Intl.DateTimeFormat("ms-MY", { day: "numeric", month: "short" }).format(new Date(value + "T00:00:00"));
}
function formatNumber(value: number) {
  return value.toLocaleString("ms-MY");
}

export default function ReportsAnalytics({ camps, defaultCampId, currentUserId }: { camps: CampOption[]; defaultCampId: string; currentUserId: string }) {
  const client = supabase as any;
  const [campId, setCampId] = useState(defaultCampId);
  const [data, setData] = useState<ReportData>(emptyData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");
  const [authorized, setAuthorized] = useState<boolean | null>(null);

  useEffect(() => {
    if (!campId && camps.length) setCampId(defaultCampId || camps[0].id);
  }, [campId, camps, defaultCampId]);

  async function loadReport() {
    if (!client || !campId) {
      setData(emptyData);
      return;
    }
    setLoading(true);
    setError("");
    const { data: profile, error: profileError } = await client.from("profiles")
      .select("access_enabled,role,can_view_merit_reports")
      .eq("id", currentUserId).maybeSingle();
    if (profileError) {
      setAuthorized(false);
      setData(emptyData);
      setError(`Akses laporan tidak dapat disemak: ${profileError.message}`);
      setLoading(false);
      return;
    }
    const hasAccess = Boolean(profile?.access_enabled) &&
      (profile?.role === "admin" || profile?.can_view_merit_reports === true);
    setAuthorized(hasAccess);
    if (!hasAccess) {
      setData(emptyData);
      setLoading(false);
      return;
    }
    const [
      rosterResult, participantResult, sessionResult, attendanceResult,
      arrowResult, scoreResult, matchResult, meritResult, rankingResult,
    ] = await Promise.all([
      client.from("camp_participants").select("participant_id,registration_status").eq("camp_id", campId),
      client.from("participants").select("id,participant_code,full_name,nickname,gender,school_name").order("full_name"),
      client.from("training_sessions").select("id,session_title,session_date,status").eq("camp_id", campId).order("session_date"),
      client.from("attendance").select("participant_id,session_id,attendance_status,marked_at").eq("camp_id", campId),
      client.from("participant_daily_arrow_counts").select("participant_id,record_date,total_arrows,status").eq("camp_id", campId),
      client.from("scoring_ends").select("participant_id,session_id,distance_m,total_score,arrow_scores,verified_at").eq("camp_id", campId),
      client.from("er_matches").select("participant_a_id,participant_b_id,winner_participant_id,status").eq("camp_id", campId),
      client.from("participant_merit_ledger").select("participant_id,event_type,points,created_at").eq("camp_id", campId),
      client.rpc("get_camp_participant_rankings", { p_camp_id: campId }),
    ]);
    const firstError = rosterResult.error || participantResult.error || sessionResult.error ||
      attendanceResult.error || arrowResult.error || scoreResult.error || matchResult.error ||
      meritResult.error || rankingResult.error;
    if (firstError) {
      setData(emptyData);
      setError(`Laporan tidak berjaya dimuatkan: ${firstError.message}`);
      setLoading(false);
      return;
    }
    setData({
      roster: (rosterResult.data ?? []) as RosterRow[],
      participants: (participantResult.data ?? []) as ParticipantRow[],
      sessions: (sessionResult.data ?? []) as SessionRow[],
      attendance: (attendanceResult.data ?? []) as AttendanceRow[],
      arrows: (arrowResult.data ?? []) as ArrowRow[],
      scores: (scoreResult.data ?? []) as ScoreRow[],
      matches: (matchResult.data ?? []) as MatchRow[],
      merit: (meritResult.data ?? []) as MeritRow[],
      rankings: (rankingResult.data ?? []) as RankingRow[],
    });
    setLastUpdated(new Date().toISOString());
    setLoading(false);
  }

  useEffect(() => { void loadReport(); }, [campId, currentUserId]);

  const selectedCamp = camps.find((camp) => camp.id === campId);
  const activeIds = useMemo(
    () => new Set(data.roster.filter((row) => ["active", "completed"].includes(row.registration_status)).map((row) => row.participant_id)),
    [data.roster],
  );
  const participantById = useMemo(() => new Map(data.participants.map((item) => [item.id, item])), [data.participants]);
  const rankingById = useMemo(() => new Map(data.rankings.map((item) => [item.participant_id, item])), [data.rankings]);

  const reportRows = useMemo<ParticipantReport[]>(() => {
    return [...activeIds].map((id) => {
      const person = participantById.get(id);
      const attendance = data.attendance.filter((item) => item.participant_id === id);
      const arrows = data.arrows.filter((item) => item.participant_id === id);
      const scores = data.scores.filter((item) => item.participant_id === id && Boolean(item.verified_at));
      const matches = data.matches.filter((item) =>
        (item.participant_a_id === id || item.participant_b_id === id) &&
        item.participant_b_id !== null && ["completed", "walkover"].includes(item.status),
      );
      const ledger = data.merit.filter((item) => item.participant_id === id);
      const ranking = rankingById.get(id);
      return {
        participant_id: id,
        rank_position: ranking?.rank_position ?? null,
        rank_male: ranking?.rank_male ?? null,
        rank_female: ranking?.rank_female ?? null,
        participant_code: person?.participant_code ?? "",
        full_name: person?.full_name ?? "Peserta tidak ditemui",
        nickname: person?.nickname ?? null,
        gender: person?.gender ?? "",
        school_name: person?.school_name ?? "",
        attendance_present: attendance.filter((item) => item.attendance_status === "hadir").length,
        attendance_late: attendance.filter((item) => item.attendance_status === "lewat").length,
        attendance_absent: attendance.filter((item) => item.attendance_status === "tidak_hadir").length,
        attendance_excused: attendance.filter((item) => item.attendance_status === "bersebab").length,
        verified_arrows: sum(arrows.filter((item) => item.status === "verified").map((item) => item.total_arrows)),
        pending_arrow_days: arrows.filter((item) => item.status === "submitted").length,
        verified_score: sum(scores.map((item) => item.total_score)),
        verified_ends: scores.length,
        er_matches: matches.length,
        er_wins: matches.filter((item) => item.winner_participant_id === id).length,
        merit_points: sum(ledger.map((item) => item.points)),
      };
    }).sort((a, b) => (a.rank_position ?? Number.MAX_SAFE_INTEGER) - (b.rank_position ?? Number.MAX_SAFE_INTEGER) || a.full_name.localeCompare(b.full_name));
  }, [activeIds, participantById, rankingById, data]);

  const activeCount = activeIds.size;
  const validSessions = data.sessions.filter((item) => item.status !== "cancelled").length;
  const presentCount = data.attendance.filter((item) => ["hadir", "lewat"].includes(item.attendance_status)).length;
  const expectedAttendance = activeCount * validSessions;
  const verifiedArrowRows = data.arrows.filter((item) => item.status === "verified");
  const pendingArrowCount = data.arrows.filter((item) => item.status === "submitted").length;
  const verifiedScoreRows = data.scores.filter((item) => Boolean(item.verified_at));
  const completedMatches = data.matches.filter((item) => ["completed", "walkover"].includes(item.status) && item.participant_b_id !== null);
  const cancelledMatches = data.matches.filter((item) => item.status === "cancelled").length;
  const totalMerit = sum(data.merit.map((item) => item.points));
  const attendanceRate = percent(presentCount, expectedAttendance);
  const scoreByDistance = [70, 60, 50, 40, 30].map((distance) => {
    const entries = verifiedScoreRows.filter((item) => item.distance_m === distance);
    return { distance, ends: entries.length, score: sum(entries.map((item) => item.total_score)), arrows: sum(entries.map((item) => item.arrow_scores.length)) };
  });
  const distanceMax = Math.max(1, ...scoreByDistance.map((item) => item.score));
  const statusBars = [
    { label: "Hadir", count: data.attendance.filter((item) => item.attendance_status === "hadir").length },
    { label: "Lewat", count: data.attendance.filter((item) => item.attendance_status === "lewat").length },
    { label: "Tidak hadir", count: data.attendance.filter((item) => item.attendance_status === "tidak_hadir").length },
    { label: "Bersebab", count: data.attendance.filter((item) => item.attendance_status === "bersebab").length },
  ];
  const attendanceMax = Math.max(1, ...statusBars.map((item) => item.count));
  const arrowTrend = Array.from(
    data.arrows.filter((item) => item.status === "verified").reduce((map, item) => {
      map.set(item.record_date, (map.get(item.record_date) ?? 0) + item.total_arrows);
      return map;
    }, new Map<string, number>()),
  ).sort(([a], [b]) => a.localeCompare(b)).slice(-7);
  const bestPerformers = [...data.rankings]
    .filter((item) => item.rank_position !== null)
    .sort((a, b) => (a.rank_position ?? 999999) - (b.rank_position ?? 999999))
    .slice(0, 5);
  const eventLabels: Record<string, string> = {
    late: "Lewat", arrows_target_met: "Capai sasaran anak panah", arrows_below_target: "Tidak capai sasaran",
    scoring_points: "Mata Scorecard", er_points: "Mata ER", manual_adjustment: "Pelarasan manual",
  };
  const meritBreakdown = Object.entries(data.merit.reduce((map, item) => {
    map[item.event_type] = (map[item.event_type] ?? 0) + item.points;
    return map;
  }, {} as Record<string, number>)).sort((a, b) => b[1] - a[1]);

  function exportParticipants() {
    const rows: unknown[][] = [
      ["ID Pemanah", "Nama panggilan", "Nama penuh", "Jantina", "Sekolah", "Hadir", "Lewat", "Tidak hadir", "Bersebab",
        "Anak panah disahkan", "Hari anak panah menunggu", "Skor Scorecard disahkan", "End disahkan",
        "Perlawanan ER selesai", "Kemenangan ER", "Mata merit"],
      ...reportRows.map((row) => [
        row.participant_code, row.nickname ?? "", row.full_name, row.gender, row.school_name,
        row.attendance_present, row.attendance_late, row.attendance_absent, row.attendance_excused,
        row.verified_arrows, row.pending_arrow_days, row.verified_score, row.verified_ends,
        row.er_matches, row.er_wins, row.merit_points,
      ]),
    ];
    downloadCsv(`laporan-kem-${selectedCamp?.camp_name ?? "memanah"}.csv`, rows);
  }

  function exportAttendance() {
    const rows: unknown[][] = [
      ["Tarikh direkod", "Sesi", "ID Pemanah", "Nama", "Status"],
      ...data.attendance.map((item) => [
        item.marked_at, data.sessions.find((session) => session.id === item.session_id)?.session_title ?? "",
        participantById.get(item.participant_id)?.participant_code ?? "",
        participantById.get(item.participant_id)?.full_name ?? "",
        item.attendance_status,
      ]),
    ];
    downloadCsv(`kehadiran-kem-${selectedCamp?.camp_name ?? "memanah"}.csv`, rows);
  }

  if (authorized === false) {
    return <section className="attendance-panel reports-panel">
      <div className="empty-state"><strong>Akses laporan terhad</strong><p>Laporan prestasi merit hanya boleh dilihat oleh Admin dan jurulatih yang diberi akses.</p></div>
    </section>;
  }

  return (
    <section className="attendance-panel reports-panel">
      <div className="section-heading section-heading-top reports-heading">
        <div><div className="eyebrow">ANALITIK PRESTASI & OPERASI</div><h2>Laporan & Analitik</h2></div>
        <div className="reports-actions">
          <button type="button" className="secondary-button" disabled={loading || !campId} onClick={() => void loadReport()}>
            {loading ? "Memuatkan…" : "Muat semula"}
          </button>
          <button type="button" className="secondary-button" disabled={!campId || loading} onClick={() => window.print()}>Cetak PDF</button>
        </div>
      </div>

      <div className="attendance-filters reports-filters">
        <label>Pilih kem
          <select value={campId} onChange={(event) => setCampId(event.target.value)}>
            <option value="">Pilih kem</option>
            {camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}
          </select>
        </label>
      </div>

      {error && <div className="notice notice-error" role="status">{error}</div>}
      {!selectedCamp ? (
        <div className="empty-state"><strong>Pilih kem untuk jana laporan</strong><p>Laporan akan dikira berdasarkan rekod kem yang dipilih.</p></div>
      ) : (
        <>
          <div className="reports-camp-header">
            <div><span className="eyebrow">LAPORAN KEM</span><strong>{selectedCamp.camp_name}</strong></div>
            <small>{selectedCamp.start_date}{selectedCamp.end_date ? ` hingga ${selectedCamp.end_date}` : ""}</small>
          </div>
          {loading && <div className="reports-loading">Mengemas kini data laporan…</div>}

          <div className="reports-kpi-grid">
            <article><span>PESERTA AKTIF</span><strong>{formatNumber(activeCount)}</strong><small>{data.roster.filter((item) => item.registration_status === "completed").length} selesai · {data.roster.filter((item) => item.registration_status === "withdrawn").length} tarik diri</small></article>
            <article><span>KADAR KEHADIRAN</span><strong>{attendanceRate}%</strong><small>{presentCount} daripada {expectedAttendance} slot kehadiran</small></article>
            <article><span>ANAK PANAH DISAHKAN</span><strong>{formatNumber(sum(verifiedArrowRows.map((item) => item.total_arrows)))}</strong><small>{verifiedArrowRows.length} rekod harian · {pendingArrowCount} menunggu semakan</small></article>
            <article><span>SKOR SCORECARD</span><strong>{formatNumber(sum(verifiedScoreRows.map((item) => item.total_score)))}</strong><small>{verifiedScoreRows.length} end disahkan · {data.scores.length - verifiedScoreRows.length} belum disahkan</small></article>
            <article><span>PERLAWANAN ER SELESAI</span><strong>{completedMatches.length}</strong><small>{data.matches.filter((item) => item.status === "in_progress").length} sedang berlangsung · {cancelledMatches} dibatalkan</small></article>
            <article><span>JUMLAH MATA MERIT</span><strong>{totalMerit > 0 ? "+" : ""}{formatNumber(totalMerit)}</strong><small>{data.merit.length} transaksi merit</small></article>
          </div>

          <div className="reports-grid">
            <article className="reports-card">
              <header><div><span className="eyebrow">KEHADIRAN</span><h3>Ringkasan status</h3></div><strong>{data.attendance.length} rekod</strong></header>
              {statusBars.map((item) => <div className="reports-bar-row" key={item.label}>
                <span>{item.label}</span><div className="reports-bar-track"><i style={{ width: `${(item.count / attendanceMax) * 100}%` }} /></div><b>{item.count}</b>
              </div>)}
              <small className="reports-card-note">Kadar kehadiran mengira status Hadir dan Lewat sebagai kehadiran.</small>
            </article>

            <article className="reports-card">
              <header><div><span className="eyebrow">SCORECARD</span><h3>Prestasi mengikut jarak</h3></div><strong>{verifiedScoreRows.length} end</strong></header>
              {scoreByDistance.map((item) => <div className="reports-distance-row" key={item.distance}>
                <span>{item.distance}m</span><div className="reports-bar-track"><i style={{ width: `${(item.score / distanceMax) * 100}%` }} /></div>
                <b>{formatNumber(item.score)}</b><small>{item.ends} end</small>
              </div>)}
              <small className="reports-card-note">Hanya skor yang telah disahkan jurulatih diambil kira.</small>
            </article>

            <article className="reports-card">
              <header><div><span className="eyebrow">ANAK PANAH</span><h3>Trend 7 tarikh terkini</h3></div><strong>{arrowTrend.length} hari</strong></header>
              {arrowTrend.length === 0 ? <p className="reports-empty">Belum ada kiraan yang disahkan.</p> : arrowTrend.map(([date, count]) => {
                const max = Math.max(1, ...arrowTrend.map((item) => item[1]));
                return <div className="reports-bar-row" key={date}>
                  <span>{dateLabel(date)}</span><div className="reports-bar-track"><i style={{ width: `${(count / max) * 100}%` }} /></div><b>{formatNumber(count)}</b>
                </div>;
              })}
              <small className="reports-card-note">Jumlah anak panah harian yang telah disahkan.</small>
            </article>

            <article className="reports-card">
              <header><div><span className="eyebrow">MATA MERIT</span><h3>Pecahan transaksi</h3></div><strong>{data.merit.length} transaksi</strong></header>
              {meritBreakdown.length === 0 ? <p className="reports-empty">Belum ada transaksi merit.</p> : meritBreakdown.map(([eventType, points]) => (
                <div className="reports-merit-row" key={eventType}><span>{eventLabels[eventType] ?? eventType}</span><b>{points > 0 ? "+" : ""}{points}</b></div>
              ))}
              <small className="reports-card-note">Nilai positif dan penalti negatif diambil daripada lejar merit.</small>
            </article>
          </div>

          <article className="reports-card reports-performer-card">
            <header><div><span className="eyebrow">PRESTASI PESERTA</span><h3>5 kedudukan teratas</h3></div><button type="button" className="secondary-button" onClick={exportParticipants}>Eksport CSV peserta</button></header>
            {bestPerformers.length === 0 ? <p className="reports-empty">Belum ada rekod merit atau prestasi yang membolehkan kedudukan ditentukan.</p> : (
              <div className="reports-performer-list">
                {bestPerformers.map((item) => <div key={item.participant_id}>
                  <span>#{item.rank_position}</span><strong>{scoreDisplayName(item.full_name, participantById.get(item.participant_id)?.nickname)}</strong><small>{item.full_name}</small><small>{item.participant_code}</small>
                  <b>{item.merit_points > 0 ? "+" : ""}{item.merit_points} merit</b>
                </div>)}
              </div>
            )}
          </article>

          <article className="reports-card reports-detail-card">
            <header><div><span className="eyebrow">LAPORAN TERPERINCI</span><h3>Ringkasan setiap pemanah</h3></div><button type="button" className="secondary-button" onClick={exportAttendance}>Eksport kehadiran</button></header>
            <div className="table-wrap reports-table-wrap">
              <table className="data-table reports-table">
                <thead><tr><th>PEMANAH</th><th>HADIR</th><th>LEWAT</th><th>ANAK PANAH</th><th>SKOR DISAHKAN</th><th>ER MENANG</th><th>MERIT</th></tr></thead>
                <tbody>
                  {reportRows.map((row) => <tr key={row.participant_id}>
                    <td><strong>{scoreDisplayName(row.full_name, participantById.get(row.participant_id)?.nickname)}</strong><small className="table-subline">{row.full_name}</small><small className="table-subline">{row.participant_code}</small></td>
                    <td>{row.attendance_present}</td><td>{row.attendance_late}</td>
                    <td>{formatNumber(row.verified_arrows)}</td><td>{formatNumber(row.verified_score)}<small className="table-subline">{row.verified_ends} end</small></td>
                    <td>{row.er_wins}/{row.er_matches}</td><td><strong>{row.merit_points > 0 ? "+" : ""}{row.merit_points}</strong></td>
                  </tr>)}
                  {reportRows.length === 0 && <tr><td colSpan={7} className="reports-empty-cell">Tiada peserta aktif didaftarkan.</td></tr>}
                </tbody>
              </table>
            </div>
          </article>
          <footer className="reports-footnote">
            Data dikira daripada rekod kem sebenar. Scorecard hanya dikira selepas pengesahan jurulatih; kiraan anak panah hanya dikira selepas status Disahkan; perlawanan BYE tidak dikira sebagai perlawanan. {lastUpdated ? `Kemas kini terakhir: ${new Intl.DateTimeFormat("ms-MY", { dateStyle: "medium", timeStyle: "short" }).format(new Date(lastUpdated))}.` : ""}
          </footer>
        </>
      )}
    </section>
  );
}
