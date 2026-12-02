import { useEffect, useMemo, useState } from "react";
import type { Tables } from "../types/database";
import { supabase } from "../lib/supabase";
import { scoreDisplayName } from "../lib/participantNames";

type CampOption = { id: string; camp_name: string; start_date: string; end_date: string | null };
type RankingRow = Tables<"camp_participant_rankings">;

type RankingBoardProps = {
  camps: CampOption[];
  defaultCampId: string;
  currentUserId: string;
};

function formatPoints(value: number) {
  return value > 0 ? `+${value}` : String(value);
}
function normalizedGender(value: string | null | undefined) {
  const gender = (value ?? "").trim().toLowerCase();
  if (["lelaki", "male", "m"].includes(gender)) return "lelaki";
  if (["perempuan", "female", "f"].includes(gender)) return "perempuan";
  return "other";
}
function rankFor(row: RankingRow, genderFilter: string) {
  return genderFilter === "lelaki" ? row.rank_male
    : genderFilter === "perempuan" ? row.rank_female : row.rank_position;
}

export default function RankingBoard({ camps, defaultCampId, currentUserId }: RankingBoardProps) {
  const client = supabase as any;
  const [campId, setCampId] = useState(defaultCampId);
  const [rows, setRows] = useState<RankingRow[]>([]);
  const [nicknameById, setNicknameById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [genderFilter, setGenderFilter] = useState("all");
  const [authorized, setAuthorized] = useState<boolean | null>(null);

  const selectedCamp = camps.find((item) => item.id === campId);

  useEffect(() => {
    if (!campId && camps.length) setCampId(defaultCampId || camps[0].id);
  }, [campId, camps, defaultCampId]);

  async function loadRanking(activeCheck?: () => boolean) {
    if (!client || !campId) {
      setRows([]);
      setNicknameById({});
      return;
    }
    setLoading(true);
    setError("");
    const { data: profile, error: profileError } = await client.from("profiles")
      .select("access_enabled,role,can_view_merit_reports")
      .eq("id", currentUserId).maybeSingle();
    if (activeCheck && !activeCheck()) return;
    if (profileError) {
      setAuthorized(false);
      setError(`Akses laporan tidak dapat disemak: ${profileError.message}`);
      setLoading(false);
      return;
    }
    const hasAccess = Boolean(profile?.access_enabled) &&
      (profile?.role === "admin" || profile?.can_view_merit_reports === true);
    setAuthorized(hasAccess);
    if (!hasAccess) {
      setRows([]);
      setNicknameById({});
      setLoading(false);
      return;
    }
    const { data, error: queryError } = await client.rpc("get_camp_participant_rankings", { p_camp_id: campId });
    if (activeCheck && !activeCheck()) return;
    if (queryError) {
      setRows([]);
      setNicknameById({});
      setError(`Ranking tidak berjaya dimuatkan: ${queryError.message}`);
      setLoading(false);
      return;
    }
    const rankingRows = (data ?? []) as RankingRow[];
    const participantIds = rankingRows.map((row) => row.participant_id);
    const profileResult = participantIds.length
      ? await client.from("participants").select("id,nickname").in("id", participantIds)
      : { data: [], error: null };
    if (activeCheck && !activeCheck()) return;
    if (profileResult.error) {
      setError(`Nama panggilan peserta gagal dimuatkan: ${profileResult.error.message}`);
    }
    setRows(rankingRows);
    const nicknameRows = (profileResult.data ?? []) as Array<{ id: string; nickname: string | null }>;
    setNicknameById(Object.fromEntries(nicknameRows
      .filter((item) => Boolean(item.nickname?.trim()))
      .map((item) => [item.id, item.nickname!.trim()])));
    setLoading(false);
  }

  useEffect(() => {
    let active = true;
    void loadRanking(() => active);
    return () => { active = false; };
  }, [client, campId, currentUserId]);

  const sortedRows = useMemo(() => [...rows].sort((a, b) => {
    const rankA = rankFor(a, genderFilter);
    const rankB = rankFor(b, genderFilter);
    if (rankA === null && rankB !== null) return 1;
    if (rankB === null && rankA !== null) return -1;
    return (rankA ?? Number.MAX_SAFE_INTEGER) - (rankB ?? Number.MAX_SAFE_INTEGER) ||
      a.full_name.localeCompare(b.full_name);
  }), [rows, genderFilter]);

  const visibleRows = useMemo(() => sortedRows.filter((row) => {
    const matchesSearch = [row.full_name, nicknameById[row.participant_id] ?? "", row.participant_code]
      .some((value) => value.toLocaleLowerCase("ms-MY").includes(search.toLocaleLowerCase("ms-MY")));
    const matchesGender = genderFilter === "all" || normalizedGender(row.gender) === genderFilter;
    return matchesSearch && matchesGender;
  }), [sortedRows, search, genderFilter, nicknameById]);

  const rankedCount = rows.filter((row) => rankFor(row, genderFilter) !== null).length;
  const verifiedArrowCount = rows.reduce((sum, row) => sum + row.verified_arrow_count, 0);
  const totalMerit = rows.reduce((sum, row) => sum + row.merit_points, 0);
  const topThree = sortedRows.filter((row) => rankFor(row, genderFilter) !== null).slice(0, 3);

  if (authorized === false) {
    return <section className="attendance-panel ranking-panel">
      <div className="empty-state"><strong>Akses laporan merit terhad</strong><p>Ranking penuh hanya boleh dilihat oleh Admin dan jurulatih yang diberi akses laporan.</p></div>
    </section>;
  }

  return (
    <section className="attendance-panel ranking-panel">
      <div className="section-heading section-heading-top ranking-heading">
        <div>
          <div className="eyebrow">PRESTASI & MATA MERIT</div>
          <h2>Ranking Merit Atlet</h2>
        </div>
        <button type="button" className="secondary-button ranking-refresh" disabled={loading || !campId}
          onClick={() => {
            void loadRanking();
          }}>
          {loading ? "Memuatkan…" : "Muat semula"}
        </button>
      </div>

      <p className="muted-copy ranking-intro">
        Kedudukan dikira berdasarkan jumlah merit sahaja. Jika jumlah merit sama, atlet berkongsi kedudukan yang sama. Pilih kategori untuk melihat ranking keseluruhan, lelaki atau perempuan.
      </p>

      <div className="attendance-filters ranking-filters">
        <label>Pilih kem
          <select value={campId} onChange={(event) => setCampId(event.target.value)}>
            <option value="">Pilih kem</option>
            {camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}
          </select>
        </label>
        <label>Tapis kategori
          <select value={genderFilter} onChange={(event) => setGenderFilter(event.target.value)}>
            <option value="all">Semua pemanah</option>
            <option value="lelaki">Lelaki</option>
            <option value="perempuan">Perempuan</option>
            <option value="tidak_dinyatakan">Tidak dinyatakan</option>
          </select>
        </label>
        <label className="ranking-search-label">Cari pemanah
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nama atau ID pemanah…" />
        </label>
      </div>

      {!selectedCamp ? (
        <div className="empty-state"><strong>Pilih kem terlebih dahulu</strong><p>Senarai ranking akan dipaparkan mengikut kem.</p></div>
      ) : (
        <>
          <div className="ranking-summary-grid">
            <article><span>JUMLAH PESERTA AKTIF</span><strong>{rows.length}</strong><small>{selectedCamp.camp_name}</small></article>
            <article><span>SUDAH ADA KEDUDUKAN</span><strong>{rankedCount}</strong><small>Rekod prestasi atau merit tersedia</small></article>
            <article><span>MATA MERIT BERSIH</span><strong>{formatPoints(totalMerit)}</strong><small>Jumlah semua peserta</small></article>
            <article><span>ANAK PANAH DISAHKAN</span><strong>{verifiedArrowCount.toLocaleString("ms-MY")}</strong><small>Skor Scorecard yang disahkan</small></article>
          </div>

          {topThree.length > 0 && (
            <div className="ranking-podium" aria-label="Tiga kedudukan teratas">
              {topThree.map((row) => (
                <article className={`ranking-podium-card ranking-podium-${rankFor(row, genderFilter)}`} key={row.participant_id}>
                  <span>{rankFor(row, genderFilter) === 1 ? "KEDUDUKAN 1" : rankFor(row, genderFilter) === 2 ? "KEDUDUKAN 2" : "KEDUDUKAN 3"}</span>
                  <strong>{scoreDisplayName(row.full_name, nicknameById[row.participant_id])}</strong>
                  <small>{row.full_name}</small><small>{row.participant_code}</small>
                  <b>{formatPoints(row.merit_points)} mata merit</b>
                </article>
              ))}
            </div>
          )}

          {error && <div className="notice notice-error ranking-notice" role="status">{error}</div>}
          {loading ? (
            <div className="empty-state"><strong>Memuatkan ranking…</strong><p>Sedang mengira mata merit dan prestasi peserta.</p></div>
          ) : rows.length === 0 ? (
            <div className="empty-state"><strong>Tiada peserta aktif</strong><p>Tiada peserta aktif didaftarkan dalam kem ini.</p></div>
          ) : (
            <div className="table-wrap ranking-table-wrap">
              <table className="data-table ranking-table">
                <thead><tr>
                  <th>KEDUDUKAN</th><th>PEMANAH</th><th>MATA MERIT</th>
                  <th>PURATA / ANAK PANAH</th><th>SCORECARD</th><th>ER MENANG</th>
                </tr></thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const hasRecord = rankFor(row, genderFilter) !== null;
                    return <tr key={row.participant_id}>
                      <td>{hasRecord ? <span className={(rankFor(row, genderFilter) ?? 99) <= 3 ? "ranking-position ranking-position-top" : "ranking-position"}>#{rankFor(row, genderFilter)}</span> : <span className="ranking-unranked">—</span>}</td>
                      <td><strong>{scoreDisplayName(row.full_name, nicknameById[row.participant_id])}</strong><small className="table-subline">{row.full_name}</small><small className="table-subline">{row.participant_code}</small></td>
                      <td><strong className={row.merit_points < 0 ? "ranking-negative" : "ranking-points"}>{formatPoints(row.merit_points)}</strong></td>
                      <td>{row.average_arrow_score === null ? "—" : <strong>{Number(row.average_arrow_score).toFixed(2)} / 10</strong>}</td>
                      <td><strong>{row.verified_score_total}</strong><small className="table-subline">{row.verified_end_count} end · {row.verified_arrow_count} anak panah</small></td>
                      <td><strong>{row.er_wins} / {row.er_matches_played}</strong><small className="table-subline">{row.er_win_rate === null ? "Belum bertanding" : `${Number(row.er_win_rate).toFixed(1)}% menang`}</small></td>
                    </tr>;
                  })}
                  {visibleRows.length === 0 && <tr><td colSpan={6} className="ranking-no-results">Tiada pemanah sepadan dengan carian atau kategori.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          <div className="ranking-method-note">
            <strong>Kaedah pengiraan</strong>
            <p>Mata merit mengambil jumlah semua rekod dalam lejar merit, termasuk ganjaran, penalti dan pelarasan. Scorecard hanya dikira selepas disahkan jurulatih. ER hanya dikira selepas perlawanan selesai; slot BYE tidak dikira sebagai perlawanan. Rekod yang belum ada markah tidak diberi kedudukan.</p>
          </div>
        </>
      )}
    </section>
  );
}
