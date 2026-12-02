import { useEffect, useMemo, useRef, useState } from "react";
import type { Json } from "../types/database";
import { supabase } from "../lib/supabase";
import { scoreDisplayName } from "../lib/participantNames";
import "./EliminationRound.css";

type CampOption = { id: string; camp_name: string };
type ParticipantOption = { id: string; full_name: string; nickname: string | null; participant_code: string };
type MembershipOption = { camp_id: string; participant_id: string; registration_status: string };
type ERMatchStatus = "scheduled" | "in_progress" | "completed" | "walkover" | "cancelled";
type ERMatch = {
  id: string;
  camp_id: string;
  stage_name: string;
  match_number: number;
  participant_a_id: string;
  participant_b_id: string | null;
  score_a: number | null;
  score_b: number | null;
  winner_participant_id: string | null;
  scheduled_at: string | null;
  venue: string | null;
  status: ERMatchStatus;
  notes: string | null;
};
type ERMatchEnd = {
  id: string;
  match_id: string;
  end_number: number;
  is_shoot_off: boolean;
  arrow_scores_a: Json;
  arrow_scores_b: Json;
  total_score_a: number;
  total_score_b: number;
  set_points_a: number;
  set_points_b: number;
  shoot_off_distance_a_mm: number | null;
  shoot_off_distance_b_mm: number | null;
  winner_side: "a" | "b" | "tie" | "pending";
};
type EliminationProps = {
  camps: CampOption[];
  participants: ParticipantOption[];
  memberships: MembershipOption[];
  defaultCampId: string;
  view?: "dashboard" | "ranking";
};
type EndDraft = {
  a: string[];
  b: string[];
  distanceA: string;
  distanceB: string;
};
type NextEnd = { endNumber: number; isShootOff: boolean };
const ROUND_ROBIN_PREFIX = "Round Robin - Pusingan";

function isRoundRobinStage(stageName: string) {
  return stageName.startsWith(ROUND_ROBIN_PREFIX);
}

function getRoundNumber(stageName: string) {
  const match = stageName.match(/Pusingan\s+(\d+)/i);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}
const STATUS_LABELS: Record<ERMatchStatus, string> = {
  scheduled: "Dijadualkan",
  in_progress: "Sedang berlangsung",
  completed: "Selesai",
  walkover: "Menang percuma",
  cancelled: "Dibatalkan",
};

function matchOrder(a: ERMatch, b: ERMatch) {
  return getRoundNumber(a.stage_name) - getRoundNumber(b.stage_name) ||
    a.match_number - b.match_number ||
    a.stage_name.localeCompare(b.stage_name);
}

function getWinnerLabel(match: ERMatch, byId: Map<string, ParticipantOption>) {
  if (!match.winner_participant_id) return "";
  const winner = byId.get(match.winner_participant_id);
  return winner ? scoreDisplayName(winner.full_name, winner.nickname) : "Pemenang";
}

function stageGroupLabel(stage: string) {
  const round = getRoundNumber(stage);
  return Number.isFinite(round) && round !== Number.MAX_SAFE_INTEGER
    ? `PUSINGAN ${round}`
    : stage.toLocaleUpperCase("ms-MY");
}

function draftKey(matchId: string, endNumber: number) {
  return `${matchId}:${endNumber}`;
}

function emptyDraft(isShootOff: boolean): EndDraft {
  const count = isShootOff ? 1 : 3;
  return {
    a: Array(count).fill(""),
    b: Array(count).fill(""),
    distanceA: "",
    distanceB: "",
  };
}

function endDescription(end: ERMatchEnd) {
  return end.is_shoot_off ? `Shoot-off ${end.end_number - 5}` : `End ${end.end_number}`;
}

function formatArrowScores(value: Json) {
  return Array.isArray(value) ? value.map((item) => String(item)).join(" · ") : "—";
}

export default function EliminationRound({
  camps,
  participants,
  memberships,
  defaultCampId,
  view = "dashboard",
}: EliminationProps) {
  const client = supabase;
  const [campId, setCampId] = useState(defaultCampId);
  const [matches, setMatches] = useState<ERMatch[]>([]);
  const [matchEnds, setMatchEnds] = useState<ERMatchEnd[]>([]);
  const [drafts, setDrafts] = useState<Record<string, EndDraft>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyMatchId, setBusyMatchId] = useState("");
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [stageFilter, setStageFilter] = useState("all");
  const [venue, setVenue] = useState("");
  const loadRequestRef = useRef(0);

  const roster = useMemo(() => {
    const activeIds = new Set(
      memberships
        .filter((item) => item.camp_id === campId && item.registration_status === "active")
        .map((item) => item.participant_id),
    );
    return participants
      .filter((item) => activeIds.has(item.id))
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [memberships, participants, campId]);

  const participantById = useMemo(
    () => new Map(participants.map((item) => [item.id, item])),
    [participants],
  );

  const roundRobinMatches = useMemo(
    () => matches.filter((item) => isRoundRobinStage(item.stage_name)),
    [matches],
  );
  const sortedMatches = useMemo(() => [...roundRobinMatches].sort(matchOrder), [roundRobinMatches]);
  const availableStages = useMemo(
    () => [...new Set(sortedMatches.map((item) => item.stage_name))],
    [sortedMatches],
  );
  const visibleMatches = stageFilter === "all"
    ? sortedMatches
    : sortedMatches.filter((item) => item.stage_name === stageFilter);
  const groupedMatches = useMemo(() => {
    const groups = new Map<string, ERMatch[]>();
    for (const match of visibleMatches) {
      const current = groups.get(match.stage_name) ?? [];
      current.push(match);
      groups.set(match.stage_name, current);
    }
    return [...groups.entries()];
  }, [visibleMatches]);

  const completedCount = roundRobinMatches.filter((item) => item.status === "completed" || item.status === "walkover").length;
  const cancelledCount = roundRobinMatches.filter((item) => item.status === "cancelled").length;
  const expectedRounds = roster.length > 1 ? (roster.length % 2 === 0 ? roster.length - 1 : roster.length) : 0;
  const expectedMatchCount = roster.length > 1 ? roster.length * (roster.length - 1) / 2 : 0;
  const hasRoundRobinSchedule = roundRobinMatches.length > 0;
  const activeMatch = sortedMatches.find((item) => item.status === "in_progress") ??
    sortedMatches.find((item) => item.status === "scheduled") ?? null;

  const rankingRows = useMemo(() => {
    const stats = new Map(roster.map((person) => [person.id, {
      participant: person, played: 0, wins: 0, losses: 0, setPoints: 0, arrowsFor: 0, arrowsAgainst: 0,
    }]));
    const matchById = new Map(roundRobinMatches.map((match) => [match.id, match]));
    for (const match of roundRobinMatches) {
      if (!match.participant_b_id || match.status === "cancelled") continue;
      const a = stats.get(match.participant_a_id);
      const b = stats.get(match.participant_b_id);
      if (!a || !b) continue;
      if (match.status === "completed" || match.status === "walkover") {
        a.played += 1; b.played += 1;
        if (match.winner_participant_id === match.participant_a_id) { a.wins += 1; b.losses += 1; }
        else if (match.winner_participant_id === match.participant_b_id) { b.wins += 1; a.losses += 1; }
      }
      a.setPoints += match.score_a ?? 0;
      b.setPoints += match.score_b ?? 0;
    }
    for (const end of matchEnds) {
      const match = matchById.get(end.match_id);
      if (!match || match.status === "cancelled") continue;
      const a = stats.get(match.participant_a_id);
      const b = match.participant_b_id ? stats.get(match.participant_b_id) : undefined;
      if (a && b) {
        a.arrowsFor += end.total_score_a; a.arrowsAgainst += end.total_score_b;
        b.arrowsFor += end.total_score_b; b.arrowsAgainst += end.total_score_a;
      }
    }
    const ordered = [...stats.values()].sort((a, b) =>
      Number(b.played > 0) - Number(a.played > 0) ||
      b.wins - a.wins ||
      a.participant.full_name.localeCompare(b.participant.full_name, "ms-MY")
    );
    let previousWins = -1;
    let currentRank = 0;
    return ordered.map((item, index) => {
      if (item.played > 0 && item.wins !== previousWins) currentRank = index + 1;
      if (item.played > 0) previousWins = item.wins;
      return { ...item, rank: item.played > 0 ? currentRank : null, winRate: item.played > 0 ? item.wins / item.played * 100 : 0 };
    });
  }, [roster, roundRobinMatches, matchEnds]);

  useEffect(() => {
    if (!campId && camps.length) setCampId(defaultCampId || camps[0].id);
  }, [campId, camps, defaultCampId]);

async function loadMatches() {
    const requestId = ++loadRequestRef.current;
    if (!client || !campId) {
      setMatches([]);
      setMatchEnds([]);
      setDrafts({});
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await client
      .from("er_matches")
      .select("id,camp_id,stage_name,match_number,participant_a_id,participant_b_id,score_a,score_b,winner_participant_id,scheduled_at,venue,status,notes")
      .eq("camp_id", campId)
      .order("stage_name")
      .order("match_number");

    if (requestId !== loadRequestRef.current) return;
    if (error) {
      setMatches([]);
      setMatchEnds([]);
      setDrafts({});
      setMessage(`Gagal memuatkan perlawanan: ${error.message}`);
      setMessageIsError(true);
      setLoading(false);
      return;
    }

    const rows = (data ?? []) as ERMatch[];
    const ids = rows.map((item) => item.id);
    let endRows: ERMatchEnd[] = [];
    if (ids.length) {
      const { data: endData, error: endError } = await client
        .from("er_match_ends")
        .select("id,match_id,end_number,is_shoot_off,arrow_scores_a,arrow_scores_b,total_score_a,total_score_b,set_points_a,set_points_b,shoot_off_distance_a_mm,shoot_off_distance_b_mm,winner_side")
        .in("match_id", ids)
        .order("match_id")
        .order("end_number");
      if (requestId !== loadRequestRef.current) return;
      if (endError) {
        setMessage(`Gagal memuatkan skor end: ${endError.message}`);
        setMessageIsError(true);
        setLoading(false);
        return;
      }
      endRows = (endData ?? []) as ERMatchEnd[];
    }

    setMatches(rows);
    setMatchEnds(endRows);
    setLoading(false);
  }

  useEffect(() => {
    void loadMatches();
    return () => { loadRequestRef.current += 1; };
  }, [client, campId]);

  function endsForMatch(matchId: string) {
    return matchEnds
      .filter((item) => item.match_id === matchId)
      .sort((a, b) => a.end_number - b.end_number);
  }

  function nextEndForMatch(match: ERMatch): NextEnd | null {
    if (match.status === "completed" || match.status === "walkover" || match.status === "cancelled" || !match.participant_b_id) {
      return null;
    }
    const ends = endsForMatch(match.id);
    const normalEnds = ends.filter((item) => !item.is_shoot_off);
    const shootOffEnds = ends.filter((item) => item.is_shoot_off);
    if (normalEnds.length < 5) {
      return { endNumber: normalEnds.length + 1, isShootOff: false };
    }
    if ((match.score_a ?? 0) === 5 && (match.score_b ?? 0) === 5) {
      const lastShootOff = shootOffEnds[shootOffEnds.length - 1];
      if (!lastShootOff || lastShootOff.winner_side === "pending") {
        return { endNumber: 6 + shootOffEnds.length, isShootOff: true };
      }
    }
    return null;
  }

  function draftFor(match: ERMatch, nextEnd: NextEnd) {
    return drafts[draftKey(match.id, nextEnd.endNumber)] ?? emptyDraft(nextEnd.isShootOff);
  }

  function updateDraft(
    match: ERMatch,
    nextEnd: NextEnd,
    side: "a" | "b",
    arrowIndex: number,
    value: string,
  ) {
    const key = draftKey(match.id, nextEnd.endNumber);
    setDrafts((current) => {
      const base = current[key] ?? emptyDraft(nextEnd.isShootOff);
      const next = [...base[side]];
      next[arrowIndex] = value;
      return { ...current, [key]: { ...base, [side]: next } };
    });
  }

  function updateShootDistance(match: ERMatch, nextEnd: NextEnd, side: "a" | "b", value: string) {
    const key = draftKey(match.id, nextEnd.endNumber);
    setDrafts((current) => {
      const base = current[key] ?? emptyDraft(true);
      return {
        ...current,
        [key]: { ...base, [side === "a" ? "distanceA" : "distanceB"]: value },
      };
    });
  }

  async function generateRoundRobin() {
    if (!client || !campId || saving) return;
    if (roster.length < 2) {
      setMessage("Sekurang-kurangnya dua atlet aktif diperlukan untuk menjana jadual.");
      setMessageIsError(true); return;
    }
    if (matches.length > 0) {
      setMessage("Kem ini sudah mempunyai rekod perlawanan. Jadual baharu tidak dijana supaya keputusan sedia ada tidak bertindih.");
      setMessageIsError(true); return;
    }
    const rotation: (string | null)[] = roster.map((person) => person.id);
    if (rotation.length % 2 !== 0) rotation.push(null);
    const totalRounds = rotation.length - 1;
    const fixtures: {
      camp_id: string; stage_name: string; match_number: number; participant_a_id: string;
      participant_b_id: string; venue: string | null; status: "scheduled"; notes: string;
    }[] = [];
    let rotating = [...rotation];
    const pairKeys = new Set<string>();
    for (let roundIndex = 0; roundIndex < totalRounds; roundIndex += 1) {
      const stage = `${ROUND_ROBIN_PREFIX} ${String(roundIndex + 1).padStart(2, "0")}`;
      let matchNumber = 0;
      for (let slot = 0; slot < rotating.length / 2; slot += 1) {
        let playerA = rotating[slot];
        let playerB = rotating[rotating.length - 1 - slot];
        if (!playerA || !playerB) continue;
        if (roundIndex % 2 === 1) [playerA, playerB] = [playerB, playerA];
        const pairKey = [playerA, playerB].sort().join(":");
        if (pairKeys.has(pairKey)) {
          setMessage("Sistem mengesan pasangan berulang semasa menjana jadual. Sila semak senarai peserta.");
          setMessageIsError(true); return;
        }
        pairKeys.add(pairKey);
        matchNumber += 1;
        fixtures.push({
          camp_id: campId, stage_name: stage, match_number: matchNumber,
          participant_a_id: playerA, participant_b_id: playerB, venue: venue.trim() || null,
          status: "scheduled", notes: "Jadual Round Robin · semua atlet bertemu sekali",
        });
      }
      const fixed = rotating[0];
      const movable = rotating.slice(1);
      rotating = [fixed, movable[movable.length - 1], ...movable.slice(0, -1)];
    }
    if (fixtures.length !== expectedMatchCount) {
      setMessage("Jumlah perlawanan yang dijana tidak sepadan dengan bilangan atlet. Jadual tidak disimpan.");
      setMessageIsError(true); return;
    }
    setSaving(true); setMessage("");
    const { error } = await client.from("er_matches").insert(fixtures);
    setSaving(false);
    if (error) {
      setMessage(error.code === "23505" ? "Pasangan perlawanan telah wujud. Jadual tidak dijana semula." : `Jadual Round Robin tidak berjaya disimpan: ${error.message}`);
      setMessageIsError(true); return;
    }
    await loadMatches();
    setMessage(`Jadual Round Robin berjaya dijana: ${fixtures.length} perlawanan untuk ${roster.length} atlet dalam ${totalRounds} pusingan.` +
      (roster.length % 2 !== 0 ? " Setiap pusingan mempunyai seorang atlet rehat; rehat bukan kemenangan BYE." : ""));
    setMessageIsError(false);
  }

  async function markInProgress(match: ERMatch) {
    if (!client || match.status === "completed" || match.status === "walkover" || match.status === "cancelled") return;
    setBusyMatchId(match.id);
    const { error } = await client.from("er_matches")
      .update({ status: "in_progress" })
      .eq("id", match.id)
      .eq("camp_id", campId);
    setBusyMatchId("");
    if (error) {
      setMessage(`Status perlawanan tidak berjaya dikemas kini: ${error.message}`);
      setMessageIsError(true);
      return;
    }
    setMessage("Perlawanan ditandakan sedang berlangsung.");
    setMessageIsError(false);
    await loadMatches();
  }

  async function saveEnd(match: ERMatch, nextEnd: NextEnd) {
    if (!client || !match.participant_b_id) return;
    const draft = draftFor(match, nextEnd);
    const count = nextEnd.isShootOff ? 1 : 3;
    const scoresA = draft.a.slice(0, count).map((value) => value.trim() === "" ? Number.NaN : Number(value));
    const scoresB = draft.b.slice(0, count).map((value) => value.trim() === "" ? Number.NaN : Number(value));
    const valid = [...scoresA, ...scoresB].every((value) => Number.isInteger(value) && value >= 0 && value <= 10);
    if (!valid) {
      setMessage(nextEnd.isShootOff
        ? "Masukkan satu skor anak panah yang sah (0 hingga 10) bagi kedua-dua pemanah."
        : "Lengkapkan ketiga-tiga skor anak panah bagi kedua-dua pemanah (0 hingga 10).");
      setMessageIsError(true);
      return;
    }

    const totalA = scoresA.reduce((sum, value) => sum + value, 0);
    const totalB = scoresB.reduce((sum, value) => sum + value, 0);
    let distanceA: number | null = null;
    let distanceB: number | null = null;
    if (nextEnd.isShootOff && totalA === totalB) {
      distanceA = draft.distanceA.trim() === "" ? Number.NaN : Number(draft.distanceA);
      distanceB = draft.distanceB.trim() === "" ? Number.NaN : Number(draft.distanceB);
      if (!Number.isFinite(distanceA) || !Number.isFinite(distanceB) || distanceA < 0 || distanceB < 0) {
        setMessage("Skor shoot-off seri. Masukkan jarak kedua-dua anak panah dari pusat sasaran dalam mm.");
        setMessageIsError(true);
        return;
      }
    }

    setBusyMatchId(match.id);
    setMessage("");
    const { error } = await client.from("er_match_ends").insert({
      match_id: match.id,
      end_number: nextEnd.endNumber,
      is_shoot_off: nextEnd.isShootOff,
      arrow_scores_a: scoresA as Json,
      arrow_scores_b: scoresB as Json,
      shoot_off_distance_a_mm: distanceA,
      shoot_off_distance_b_mm: distanceB,
    });
    setBusyMatchId("");

    if (error) {
      setMessage(error.code === "23505"
        ? "End ini sudah direkodkan. Muat semula perlawanan untuk melihat keputusan terkini."
        : `Skor end tidak berjaya disimpan: ${error.message}`);
      setMessageIsError(true);
      return;
    }

    setDrafts((current) => {
      const next = { ...current };
      delete next[draftKey(match.id, nextEnd.endNumber)];
      return next;
    });
    setMessage(nextEnd.isShootOff && totalA === totalB && distanceA === distanceB
      ? "Shoot-off masih seri. Rekodkan shoot-off tambahan dengan satu anak panah seorang."
      : nextEnd.isShootOff
        ? "Shoot-off selesai dan pemenang telah ditentukan."
        : `End ${nextEnd.endNumber} disimpan. Mata set telah dikira secara automatik.`);
    setMessageIsError(false);
    await loadMatches();
  }

  async function awardWalkover(match: ERMatch, winnerId: string) {
    if (!client || !winnerId || !match.participant_b_id || endsForMatch(match.id).length || match.status === "cancelled") return;
    setBusyMatchId(match.id);
    const { error } = await client.from("er_matches")
      .update({
        score_a: null,
        score_b: null,
        winner_participant_id: winnerId,
        status: "walkover",
        notes: "Kemenangan walkover",
      })
      .eq("id", match.id)
      .eq("camp_id", campId);
    setBusyMatchId("");
    if (error) {
      setMessage(`Walkover tidak berjaya direkodkan: ${error.message}`);
      setMessageIsError(true);
      return;
    }
    setMessage("Kemenangan walkover telah direkodkan.");
    setMessageIsError(false);
    await loadMatches();
  }

  async function cancelMatch(match: ERMatch) {
    if (!client) return;
    setBusyMatchId(match.id);
    const { error } = await client.from("er_matches")
      .update({
        status: "cancelled",
        winner_participant_id: null,
      })
      .eq("id", match.id)
      .eq("camp_id", campId);
    setBusyMatchId("");
    if (error) {
      setMessage(`Perlawanan tidak berjaya dibatalkan: ${error.message}`);
      setMessageIsError(true);
      return;
    }
    setMessage("Perlawanan telah dibatalkan. Rekod end dikekalkan sebagai sejarah.");
    setMessageIsError(false);
    await loadMatches();
  }

  if (view === "ranking") {
    return (
      <section className="attendance-panel elimination-panel er-ranking-page">
        <div className="er-anime-hero">
          <div className="er-hero-copy"><span>KEM RECURVE BEGINNER · SIRI 1</span><h2>RANKING ER</h2>
            <p>Semua atlet bersaing dalam liga Round Robin. Kemenangan paling banyak berada di kedudukan teratas.</p>
            <b>ALL VS ALL · NO KNOCKOUT</b></div>
          <div className="er-hero-art" aria-hidden="true"><span>🏹</span><i>🌸</i><strong>🎯</strong></div>
        </div>
        <div className="er-page-title-row"><div><span className="eyebrow">KEDUDUKAN SEMASA</span><h2>Ranking ER (Semasa)</h2>
          <p>Ranking dikira daripada perlawanan yang telah selesai dan disahkan.</p></div><span className="er-league-pill">🏆 ROUND ROBIN LEAGUE</span></div>
        <div className="attendance-filters elimination-camp-filter">
          <label>Pilih kem<select value={campId} onChange={(event) => setCampId(event.target.value)}>
            <option value="">Pilih kem</option>{camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}
          </select></label>
          <div className="er-ranking-summary"><span>ATLET</span><strong>{roster.length}</strong><span>PERLAWANAN SELESAI</span><strong>{completedCount}</strong></div>
        </div>
        {message && <div className={messageIsError ? "notice notice-error elimination-notice" : "notice elimination-notice"} role="status">{message}</div>}
        <div className="er-ranking-board">
          <div className="er-ranking-board-heading"><div><span>🌸 LEADERBOARD LIGA</span><h3>Siapa paling banyak menang?</h3></div><span>{rankingRows.filter((item) => item.played > 0).length} atlet ada keputusan</span></div>
          <div className="er-ranking-table-wrap"><table className="er-ranking-table">
            <thead><tr><th>KED.</th><th>ATLET</th><th>MAIN</th><th>MENANG</th><th>KALAH</th><th>WIN RATE</th><th>MATA SET</th></tr></thead>
            <tbody>{rankingRows.map((item) => (
              <tr key={item.participant.id} className={item.rank !== null && item.rank <= 3 ? `er-rank-top er-rank-${item.rank}` : ""}>
                <td data-label="Kedudukan"><span className="er-rank-medal">{item.rank === 1 ? "🥇" : item.rank === 2 ? "🥈" : item.rank === 3 ? "🥉" : item.rank === null ? "—" : item.rank}</span></td>
                <td data-label="Atlet"><div className="er-rank-person"><span>{scoreDisplayName(item.participant.full_name, item.participant.nickname).slice(0,1).toUpperCase()}</span><div><strong>{scoreDisplayName(item.participant.full_name, item.participant.nickname)}</strong><small>{item.participant.full_name}</small><small>{item.participant.participant_code}</small></div></div></td>
                <td data-label="Main">{item.played}</td><td data-label="Menang"><strong className="er-wins-count">{item.wins}</strong></td><td data-label="Kalah">{item.losses}</td>
                <td data-label="Win rate">{item.played ? `${item.winRate.toFixed(1)}%` : "—"}</td><td data-label="Mata set">{item.setPoints}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <p className="er-ranking-note">Jumlah kemenangan paling tinggi mendapat kedudukan paling atas. Atlet dengan jumlah kemenangan sama berkongsi kedudukan yang sama. Perlawanan belum selesai dan dibatalkan tidak dikira.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="attendance-panel elimination-panel">
      <div className="er-anime-hero">
        <div className="er-hero-copy"><span>KEM RECURVE BEGINNER · SIRI 1</span><h2>ROUND ROBIN LEAGUE</h2>
          <p>Setiap atlet bertemu semua lawan. Kumpul kemenangan untuk naik ke ranking teratas!</p>
          <b>🌸 SEMUA LAWAN SEMUA · TIADA KALAH MATI 🌸</b></div>
        <div className="er-hero-art" aria-hidden="true"><span>🏹</span><i>🌸</i><strong>🎯</strong></div>
      </div>
      <div className="section-heading section-heading-top elimination-heading">
        <div><div className="eyebrow">SISTEM PERTANDINGAN</div><h2>Pertandingan Rotate (ER)</h2></div>
        <span className="module-count">🏆 ROUND ROBIN</span>
      </div>
      <p className="muted-copy elimination-intro">Sistem menjana semua pasangan atlet secara automatik. Setiap pasangan bertemu sekali sahaja.
        Ranking ditentukan berdasarkan jumlah kemenangan. Setiap end menggunakan 3 anak panah dan shoot-off dibuka jika mata set 5–5.</p>

      <div className="elimination-rules-strip">
        <div><strong>{roster.length}</strong><span>ATLET AKTIF</span></div>
        <div><strong>{expectedRounds}</strong><span>PUSINGAN</span></div>
        <div><strong>{expectedMatchCount}</strong><span>JUMLAH PERLAWANAN</span></div>
        <div><strong>{roster.length > 1 ? roster.length - 1 : 0}</strong><span>LAWAN / ATLET</span></div>
      </div>

      <div className="attendance-filters elimination-camp-filter">
        <label>Pilih kem
          <select value={campId} onChange={(event) => setCampId(event.target.value)}>
            <option value="">Pilih kem</option>
            {camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}
          </select>
        </label>
        <label>Tapis pusingan
          <select value={stageFilter} onChange={(event) => setStageFilter(event.target.value)}>
            <option value="all">Semua pusingan</option>
            {availableStages.map((stage) => <option key={stage} value={stage}>{stageGroupLabel(stage)}</option>)}
          </select>
        </label>
      </div>

      {campId && (
        <div className="elimination-stats er-league-stats">
          <article><span>ATLET BERDAFTAR</span><strong>{roster.length}</strong></article>
          <article><span>PERLAWANAN DIJANA</span><strong>{roundRobinMatches.length} / {expectedMatchCount}</strong></article>
          <article><span>SELESAI</span><strong>{completedCount}</strong></article>
          <article><span>BERBAKI</span><strong>{Math.max(0, roundRobinMatches.length - completedCount - cancelledCount)}</strong></article>
        </div>
      )}

      {message && <div className={messageIsError ? "notice notice-error elimination-notice" : "notice elimination-notice"} role="status">{message}</div>}

      <div className="er-dashboard-grid">
        <section className="er-ranking-preview">
          <div className="er-card-heading"><div><span>🏆 RANKING ER</span><h3>Ranking semasa</h3></div><span className="er-live-dot">LIVE</span></div>
          <div className="er-ranking-preview-list">
            {rankingRows.slice(0,5).map((item) => <div className="er-ranking-preview-row" key={item.participant.id}>
              <span className="er-preview-rank">{item.rank === 1 ? "🥇" : item.rank === 2 ? "🥈" : item.rank === 3 ? "🥉" : item.rank ?? "—"}</span>
              <span className="er-preview-avatar">{scoreDisplayName(item.participant.full_name, item.participant.nickname).slice(0,1).toUpperCase()}</span>
              <span className="er-preview-person"><strong>{scoreDisplayName(item.participant.full_name, item.participant.nickname)}</strong><small>{item.participant.full_name}</small></span><b>{item.wins} <small>W</small></b>
            </div>)}
            {!rankingRows.length && <p className="muted-copy">Daftar atlet aktif untuk memulakan ranking ER.</p>}
          </div>
          <div className="er-ranking-preview-footer">Kemenangan tertinggi berada di ranking paling atas.</div>
        </section>
        <section className="er-current-match">
          <div className="er-card-heading"><div><span>⚔ PERLAWANAN ROTATE (ER)</span><h3>{activeMatch ? `Perlawanan #${activeMatch.match_number}` : "Perlawanan seterusnya"}</h3></div>
            <span className={activeMatch?.status === "in_progress" ? "er-live-dot" : "er-upcoming-dot"}>{activeMatch?.status === "in_progress" ? "● LIVE" : "AKAN DATANG"}</span></div>
          {activeMatch ? (() => {
            const a = participantById.get(activeMatch.participant_a_id);
            const b = activeMatch.participant_b_id ? participantById.get(activeMatch.participant_b_id) : null;
            return <div className="er-versus-card">
              <div className="er-versus-player"><span>{scoreDisplayName(a?.full_name ?? "Pemanah A", a?.nickname).slice(0,1).toUpperCase()}</span><strong>{scoreDisplayName(a?.full_name ?? "Pemanah A", a?.nickname)}</strong>{a?.nickname && <small>{a.full_name}</small>}</div>
              <b className="er-versus-text">VS</b>
              <div className="er-versus-player"><span>{scoreDisplayName(b?.full_name ?? "Pemanah B", b?.nickname).slice(0,1).toUpperCase()}</span><strong>{scoreDisplayName(b?.full_name ?? "Pemanah B", b?.nickname)}</strong>{b?.nickname && <small>{b.full_name}</small>}</div>
              <div className="er-versus-meta"><span>{stageGroupLabel(activeMatch.stage_name)}</span><span>Set {activeMatch.score_a ?? 0} – {activeMatch.score_b ?? 0}</span><span>{STATUS_LABELS[activeMatch.status]}</span></div>
            </div>;
          })() : <p className="muted-copy">Jana jadual Round Robin untuk melihat perlawanan pertama.</p>}
        </section>
      </div>
      <div className="elimination-layout">
        <div className="elimination-match-list">
          <div className="elimination-list-heading">
            <div><span className="eyebrow">ROUND ROBIN · SEMUA LAWAN SEMUA</span><h3>Jadual perlawanan</h3></div>
            <span>{roundRobinMatches.length} perlawanan</span>
          </div>

          {loading ? (
            <div className="empty-state"><strong>Memuatkan perlawanan…</strong><p>Sistem sedang mendapatkan bracket kem ini.</p></div>
          ) : groupedMatches.length === 0 ? (
            <div className="empty-state er-empty-state"><div className="empty-icon">🌸</div><strong>Jadual belum dijana</strong><p>Tekan butang Jana Jadual Round Robin. Sistem akan susun semua pasangan secara automatik tanpa perlawanan berulang.</p></div>
          ) : groupedMatches.map(([stage, stageMatches]) => (
            <section className="elimination-stage" key={stage}>
              <header><strong>{stageGroupLabel(stage)}</strong><span>{stageMatches.length} perlawanan · setiap atlet satu giliran</span></header>
              <div className="elimination-fixtures">
                {stageMatches.map((match) => {
                  const playerA = participantById.get(match.participant_a_id);
                  const playerB = match.participant_b_id ? participantById.get(match.participant_b_id) : null;
                  const winnerName = getWinnerLabel(match, participantById);
                  const isBusy = busyMatchId === match.id;
                  const history = endsForMatch(match.id);
                  const nextEnd = nextEndForMatch(match);
                  const scoreA = match.score_a ?? 0;
                  const scoreB = match.score_b ?? 0;
                  const latestShootOff = history.filter((item) => item.is_shoot_off).at(-1);
                  const currentDraft = nextEnd ? draftFor(match, nextEnd) : null;
                  return (
                    <article className="elimination-match-card" key={match.id}>
                      <div className="elimination-match-top">
                        <span>PERLAWANAN {match.match_number}</span>
                        <span className={`elimination-status elimination-status-${match.status}`}>{STATUS_LABELS[match.status]}</span>
                      </div>
                      <div className={`elimination-player ${match.winner_participant_id === match.participant_a_id ? "elimination-winner" : ""}`}>
                        <div><small>A</small><strong>{scoreDisplayName(playerA?.full_name ?? "Pemanah tidak ditemui", playerA?.nickname)}</strong>{playerA?.nickname && <em>{playerA.full_name}</em>}<em>{playerA?.participant_code ?? ""}</em></div>
                        <b>{match.status === "walkover" ? "WO" : scoreA}</b>
                      </div>
                      <div className={`elimination-player ${match.winner_participant_id && match.winner_participant_id === match.participant_b_id ? "elimination-winner" : ""}`}>
                        <div>
                          <small>B</small>
                          <strong>{match.participant_b_id ? scoreDisplayName(playerB?.full_name ?? "Pemanah tidak ditemui", playerB?.nickname) : "BYE / Tiada lawan"}</strong>
                          {playerB?.nickname && <em>{playerB.full_name}</em>}<em>{playerB?.participant_code ?? ""}</em>
                        </div>
                        <b>{match.participant_b_id ? scoreB : "—"}</b>
                      </div>
                      <div className="elimination-score-caption">MATA SET · setiap end bernilai 2 / 1 / 0</div>
                      {match.winner_participant_id && (
                        <div className="elimination-winner-line">Pemenang: <strong>{winnerName}</strong></div>
                      )}
                      {match.notes && <p className="elimination-match-note">{match.notes}</p>}

                      {history.length > 0 && (
                        <div className="elimination-end-history">
                          <strong>Rekod end</strong>
                          {history.map((end) => (
                            <div className="elimination-end-history-row" key={end.id}>
                              <span>{endDescription(end)}</span>
                              <b>{end.total_score_a} – {end.total_score_b}</b>
                              <em>{end.is_shoot_off
                                ? end.winner_side === "a" ? "A menang" : end.winner_side === "b" ? "B menang" : "Seri · perlu shoot-off lagi"
                                : `Mata set ${end.set_points_a}–${end.set_points_b}`}</em>
                              <div className="elimination-end-arrow-details">
                                <span>A: {formatArrowScores(end.arrow_scores_a)} = <strong>{end.total_score_a}</strong></span>
                                <span>B: {formatArrowScores(end.arrow_scores_b)} = <strong>{end.total_score_b}</strong></span>
                              </div>
                              {end.is_shoot_off && (end.shoot_off_distance_a_mm !== null || end.shoot_off_distance_b_mm !== null) &&
                                <small className="elimination-shoot-distances">Jarak pusat: A {end.shoot_off_distance_a_mm ?? "—"} mm · B {end.shoot_off_distance_b_mm ?? "—"} mm</small>}
                            </div>
                          ))}
                        </div>
                      )}

                      {nextEnd && currentDraft && (
                        <div className={nextEnd.isShootOff ? "elimination-end-entry elimination-shoot-entry" : "elimination-end-entry"}>
                          <div className="elimination-end-entry-heading">
                            <strong>{nextEnd.isShootOff ? `SHOOT-OFF ${nextEnd.endNumber - 5}` : `END ${nextEnd.endNumber} · 3 ANAK PANAH`}</strong>
                            <span>{nextEnd.isShootOff ? "1 anak panah seorang" : "Jumlah anak panah dikira automatik"}</span>
                          </div>
                          <div className="elimination-end-players">
                            {([
                              ["a", "Pemanah A", scoreDisplayName(playerA?.full_name ?? "Pemanah A", playerA?.nickname)],
                              ["b", "Pemanah B", scoreDisplayName(playerB?.full_name ?? "Pemanah B", playerB?.nickname)],
                            ] as const).map(([side, label, name]) => (
                              <div className="elimination-end-player-input" key={side}>
                                <label>{label} · {name}</label>
                                <div className="elimination-arrow-inputs">
                                  {currentDraft[side].map((value, index) => (
                                    <input
                                      key={index}
                                      aria-label={`${label}, ${nextEnd.isShootOff ? "shoot-off" : "end " + nextEnd.endNumber}, anak panah ${index + 1}`}
                                      type="number"
                                      min="0"
                                      max="10"
                                      step="1"
                                      inputMode="numeric"
                                      placeholder={nextEnd.isShootOff ? "0–10" : `A${index + 1}`}
                                      value={value}
                                      disabled={isBusy || saving}
                                      onChange={(event) => updateDraft(match, nextEnd, side, index, event.target.value)}
                                    />
                                  ))}
                                </div>
                                {nextEnd.isShootOff && (
                                  <label className="elimination-distance-label">
                                    Jarak ke pusat (mm) <span className="optional">jika skor seri</span>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.1"
                                      inputMode="decimal"
                                      placeholder="Contoh: 12.5"
                                      value={side === "a" ? currentDraft.distanceA : currentDraft.distanceB}
                                      disabled={isBusy || saving}
                                      onChange={(event) => updateShootDistance(match, nextEnd, side, event.target.value)}
                                    />
                                  </label>
                                )}
                              </div>
                            ))}
                          </div>
                          <div className="elimination-end-preview">
                            <span>Jumlah anak panah</span>
                            <strong>{currentDraft.a.reduce((sum, value) => sum + (value === "" ? 0 : Number(value)), 0)} – {currentDraft.b.reduce((sum, value) => sum + (value === "" ? 0 : Number(value)), 0)}</strong>
                            {!nextEnd.isShootOff && <em>Pemenang end: +2 mata set · Seri: +1 setiap seorang</em>}
                          </div>
                          <button type="button" className="primary-button elimination-save-end" onClick={() => void saveEnd(match, nextEnd)} disabled={isBusy || saving}>
                            {isBusy ? "Menyimpan…" : nextEnd.isShootOff ? "Simpan keputusan shoot-off" : `Simpan End ${nextEnd.endNumber}`}
                          </button>
                        </div>
                      )}

                      {match.status !== "completed" && match.status !== "walkover" && match.status !== "cancelled" && match.participant_b_id && (
                        <div className="elimination-match-actions">
                          <button type="button" className="secondary-button" onClick={() => void markInProgress(match)} disabled={isBusy || match.status === "in_progress"}>Mula perlawanan</button>
                          {!history.length && (
                            <>
                              <button type="button" className="subtle-button" onClick={() => void awardWalkover(match, match.participant_a_id)} disabled={isBusy}>A menang WO</button>
                              <button type="button" className="subtle-button" onClick={() => void awardWalkover(match, match.participant_b_id!)} disabled={isBusy}>B menang WO</button>
                            </>
                          )}
                          <button type="button" className="subtle-button elimination-cancel" onClick={() => void cancelMatch(match)} disabled={isBusy}>Batal</button>
                        </div>
                      )}
                      {match.participant_b_id === null && match.status === "walkover" && (
                        <button type="button" className="subtle-button elimination-cancel-bye" onClick={() => void cancelMatch(match)} disabled={isBusy}>Batalkan rekod BYE</button>
                      )}
                      {match.status === "cancelled" && <span className="elimination-cancelled-copy">Perlawanan ini dibatalkan.</span>}
                      {match.status === "in_progress" && history.filter((item) => !item.is_shoot_off).length === 5 && scoreA === 5 && scoreB === 5 && latestShootOff?.winner_side === "pending" && (
                        <div className="elimination-shoot-pending">Shoot-off masih seri. Rekod satu anak panah tambahan bagi setiap pemanah.</div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        <aside className="elimination-create-card er-generate-card">
          <div className="eyebrow">PENJANA JADUAL AUTOMATIK</div><h3>Semua lawan semua</h3>
          <p>Sistem akan memusingkan giliran atlet supaya setiap peserta bertemu setiap lawan sekali sahaja.</p>
          <div className="er-schedule-preview">
            <div><span>Atlet aktif</span><strong>{roster.length}</strong></div>
            <div><span>Jumlah pusingan</span><strong>{expectedRounds}</strong></div>
            <div><span>Perlawanan</span><strong>{expectedMatchCount}</strong></div>
            <div><span>Perlawanan / atlet</span><strong>{Math.max(0, roster.length - 1)}</strong></div>
          </div>
          <label className="er-venue-field">Lokasi / sasaran <span className="optional">(pilihan)</span>
            <input value={venue} onChange={(event) => setVenue(event.target.value)} placeholder="Contoh: Lorong 1" maxLength={120} />
          </label>
          {roster.length < 2 ? <div className="empty-state"><strong>Belum cukup atlet</strong><p>Daftarkan sekurang-kurangnya dua peserta aktif dalam kem.</p></div>
          : hasRoundRobinSchedule ? <div className="er-schedule-locked"><span>✓</span><div><strong>Jadual telah dijana</strong><p>Jadual dikunci supaya pasangan tidak berulang dan keputusan tidak hilang.</p></div></div>
          : matches.length > 0 ? <div className="er-schedule-locked"><span>!</span><div><strong>Rekod perlawanan sedia ada</strong><p>Jadual baru tidak dijana bagi mengelakkan pertembungan dengan rekod lama.</p></div></div>
          : <button className="primary-button er-generate-button" type="button" onClick={() => void generateRoundRobin()} disabled={saving || !campId}>{saving ? "Menjana jadual…" : "🌸 Jana Jadual Round Robin"}</button>}
          {roster.length % 2 !== 0 && roster.length > 1 && <p className="er-bye-explainer">Bilangan atlet ganjil: seorang atlet berehat setiap pusingan. Rehat bukan kemenangan dan tidak menambah rekod menang.</p>}
          <div className="elimination-guidance"><strong>Peraturan ER</strong><p>Setiap end: 3 anak panah. Menang end +2 mata set, seri +1 setiap pemanah. Pemanah pertama mencapai 6 mata set menang. Jika 5–5 selepas lima end, shoot-off satu anak panah seorang. Jika skor sama, jarak paling hampir ke pusat sasaran menang.</p></div>
        </aside>
      </div>
      <p className="module-note elimination-footnote">{cancelledCount} perlawanan dibatalkan. Mata set dan pemenang dikira di pangkalan data; hanya staf aktif boleh menguruskannya. Skor atlet dihantar melalui portal QR peserta.</p>
    </section>
  );
}
