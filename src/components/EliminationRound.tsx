import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Json } from "../types/database";
import { supabase } from "../lib/supabase";
import "./EliminationRound.css";

type CampOption = { id: string; camp_name: string };
type ParticipantOption = { id: string; full_name: string; participant_code: string };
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
};
type EndDraft = {
  a: string[];
  b: string[];
  distanceA: string;
  distanceB: string;
};
type NextEnd = { endNumber: number; isShootOff: boolean };
const STAGES = [
  "Pusingan 16",
  "Suku Akhir",
  "Separuh Akhir",
  "Penentuan Tempat Ketiga",
  "Final",
];
const STATUS_LABELS: Record<ERMatchStatus, string> = {
  scheduled: "Dijadualkan",
  in_progress: "Sedang berlangsung",
  completed: "Selesai",
  walkover: "Menang percuma",
  cancelled: "Dibatalkan",
};

function matchOrder(a: ERMatch, b: ERMatch) {
  const stageA = STAGES.indexOf(a.stage_name);
  const stageB = STAGES.indexOf(b.stage_name);
  const priorityA = stageA < 0 ? STAGES.length : stageA;
  const priorityB = stageB < 0 ? STAGES.length : stageB;
  return priorityA - priorityB || a.stage_name.localeCompare(b.stage_name) || a.match_number - b.match_number;
}

function getWinnerLabel(match: ERMatch, byId: Map<string, ParticipantOption>) {
  if (!match.winner_participant_id) return "";
  return byId.get(match.winner_participant_id)?.full_name ?? "Pemenang";
}

function stageGroupLabel(stage: string) {
  return stage.toLocaleUpperCase("ms-MY");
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
  const loadRequestRef = useRef(0);

  const [stageName, setStageName] = useState(STAGES[0]);
  const [matchNumber, setMatchNumber] = useState("1");
  const [participantAId, setParticipantAId] = useState("");
  const [participantBId, setParticipantBId] = useState("");
  const [isBye, setIsBye] = useState(false);
  const [venue, setVenue] = useState("");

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

  const sortedMatches = useMemo(() => [...matches].sort(matchOrder), [matches]);
  const availableStages = useMemo(
    () => [...new Set([...STAGES, ...matches.map((item) => item.stage_name)])],
    [matches],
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

  const completedCount = matches.filter((item) => item.status === "completed" || item.status === "walkover").length;
  const inProgressCount = matches.filter((item) => item.status === "in_progress").length;
  const waitingCount = matches.filter((item) => item.status === "scheduled").length;
  const cancelledCount = matches.filter((item) => item.status === "cancelled").length;

  useEffect(() => {
    if (!campId && camps.length) setCampId(defaultCampId || camps[0].id);
  }, [campId, camps, defaultCampId]);

  useEffect(() => {
    if (!roster.some((item) => item.id === participantAId)) {
      setParticipantAId(roster[0]?.id ?? "");
    }
    if (!roster.some((item) => item.id === participantBId) || participantBId === participantAId) {
      setParticipantBId(roster.find((item) => item.id !== participantAId)?.id ?? "");
    }
  }, [roster, participantAId, participantBId]);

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

  async function createMatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !campId) return;
    const number = Number(matchNumber);
    if (!Number.isInteger(number) || number < 1) {
      setMessage("Nombor perlawanan mesti nombor bulat bermula daripada 1.");
      setMessageIsError(true);
      return;
    }
    if (!participantAId || (!isBye && !participantBId)) {
      setMessage("Pilih pemanah bagi kedua-dua slot perlawanan.");
      setMessageIsError(true);
      return;
    }
    if (!isBye && participantAId === participantBId) {
      setMessage("Seorang pemanah tidak boleh menentang dirinya sendiri.");
      setMessageIsError(true);
      return;
    }

    setSaving(true);
    setMessage("");
    const { error } = await client.from("er_matches").insert({
      camp_id: campId,
      stage_name: stageName.trim(),
      match_number: number,
      participant_a_id: participantAId,
      participant_b_id: isBye ? null : participantBId,
      venue: venue.trim() || null,
      status: isBye ? "walkover" : "scheduled",
      winner_participant_id: isBye ? participantAId : null,
      notes: isBye ? "Menang percuma (BYE)" : null,
    });
    setSaving(false);

    if (error) {
      setMessage(error.code === "23505"
        ? "Nombor perlawanan ini sudah digunakan dalam pusingan yang sama."
        : `Perlawanan tidak berjaya disimpan: ${error.message}`);
      setMessageIsError(true);
      return;
    }

    setMatchNumber(String(number + 1));
    setVenue("");
    setIsBye(false);
    setMessage("Perlawanan berjaya ditambah.");
    setMessageIsError(false);
    await loadMatches();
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

  return (
    <section className="attendance-panel elimination-panel">
      <div className="section-heading section-heading-top elimination-heading">
        <div>
          <div className="eyebrow">PENGURUSAN PERTANDINGAN</div>
          <h2>Elimination Round · Recurve</h2>
        </div>
        <span className="module-count">SISTEM 6 MATA SET</span>
      </div>

      <p className="muted-copy elimination-intro">
        Setiap end menggunakan 3 anak panah. Menang end mendapat 2 mata set, seri 1 mata setiap pemanah.
        Pemanah pertama mencapai 6 mata set menang. Selepas lima end, keputusan 5–5 akan masuk shoot-off.
      </p>

      <div className="elimination-rules-strip">
        <div><strong>3</strong><span>ANAK PANAH / END</span></div>
        <div><strong>2–1–0</strong><span>MATA SET</span></div>
        <div><strong>6</strong><span>MATA UNTUK MENANG</span></div>
        <div><strong>5</strong><span>MAKSIMUM END BIASA</span></div>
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
            {availableStages.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
          </select>
        </label>
      </div>

      {campId && (
        <div className="elimination-stats">
          <article><span>JUMLAH PERLAWANAN</span><strong>{matches.length}</strong></article>
          <article><span>MENUNGGU</span><strong>{waitingCount}</strong></article>
          <article><span>SEDANG BERLANGSUNG</span><strong>{inProgressCount}</strong></article>
          <article><span>SELESAI / WALKOVER</span><strong>{completedCount}</strong></article>
        </div>
      )}

      {message && <div className={messageIsError ? "notice notice-error elimination-notice" : "notice elimination-notice"} role="status">{message}</div>}

      <div className="elimination-layout">
        <div className="elimination-match-list">
          <div className="elimination-list-heading">
            <div><span className="eyebrow">BRACKET & KEPUTUSAN</span><h3>Senarai perlawanan</h3></div>
            <span>{matches.length} perlawanan</span>
          </div>

          {loading ? (
            <div className="empty-state"><strong>Memuatkan perlawanan…</strong><p>Sistem sedang mendapatkan bracket kem ini.</p></div>
          ) : groupedMatches.length === 0 ? (
            <div className="empty-state"><div className="empty-icon">⚔</div><strong>Belum ada perlawanan</strong><p>Tambah perlawanan di panel sebelah untuk mula membina bracket.</p></div>
          ) : groupedMatches.map(([stage, stageMatches]) => (
            <section className="elimination-stage" key={stage}>
              <header><strong>{stageGroupLabel(stage)}</strong><span>{stageMatches.length} perlawanan</span></header>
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
                        <div><small>A</small><strong>{playerA?.full_name ?? "Pemanah tidak ditemui"}</strong><em>{playerA?.participant_code ?? ""}</em></div>
                        <b>{match.status === "walkover" ? "WO" : scoreA}</b>
                      </div>
                      <div className={`elimination-player ${match.winner_participant_id && match.winner_participant_id === match.participant_b_id ? "elimination-winner" : ""}`}>
                        <div>
                          <small>B</small>
                          <strong>{playerB?.full_name ?? (match.participant_b_id ? "Pemanah tidak ditemui" : "BYE / Tiada lawan")}</strong>
                          <em>{playerB?.participant_code ?? ""}</em>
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
                              ["a", "Pemanah A", playerA?.full_name ?? "Pemanah A"],
                              ["b", "Pemanah B", playerB?.full_name ?? "Pemanah B"],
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

        <aside className="elimination-create-card">
          <div className="eyebrow">TAMBAH PERLAWANAN</div>
          <h3>Jadual baharu</h3>
          <p>Tambah pasangan pemanah mengikut pusingan. Nombor perlawanan unik dalam setiap pusingan.</p>
          {!roster.length ? (
            <div className="empty-state"><strong>Tiada pemanah aktif</strong><p>Daftarkan peserta dan masukkan mereka ke dalam kem terlebih dahulu.</p></div>
          ) : (
            <form className="form-stack" onSubmit={createMatch}>
              <label>Pusingan
                <select value={stageName} onChange={(event) => setStageName(event.target.value)}>
                  {availableStages.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
                </select>
              </label>
              <label>Nombor perlawanan
                <input type="number" min="1" step="1" value={matchNumber} onChange={(event) => setMatchNumber(event.target.value)} required />
              </label>
              <label>Pemanah A
                <select value={participantAId} onChange={(event) => setParticipantAId(event.target.value)} required>
                  <option value="">Pilih pemanah</option>
                  {roster.map((person) => <option key={person.id} value={person.id}>{person.full_name} · {person.participant_code}</option>)}
                </select>
              </label>
              <label>Pemanah B
                <select value={participantBId} onChange={(event) => setParticipantBId(event.target.value)} disabled={isBye || roster.length < 2} required={!isBye}>
                  <option value="">Pilih pemanah</option>
                  {roster.filter((person) => person.id !== participantAId).map((person) => <option key={person.id} value={person.id}>{person.full_name} · {person.participant_code}</option>)}
                </select>
              </label>
              <label className="elimination-bye-toggle">
                <input type="checkbox" checked={isBye} onChange={(event) => setIsBye(event.target.checked)} />
                <span>Slot BYE (menang percuma untuk Pemanah A)</span>
              </label>
              <label>Lokasi / sasaran <span className="optional">(pilihan)</span>
                <input value={venue} onChange={(event) => setVenue(event.target.value)} placeholder="Contoh: Lorong 1" maxLength={120} />
              </label>
              {isBye && <p className="elimination-bye-note">Pemanah A akan direkodkan sebagai pemenang automatik untuk mara ke pusingan seterusnya.</p>}
              <button className="primary-button" type="submit" disabled={saving || !campId}>{saving ? "Menyimpan…" : "Tambah perlawanan"}</button>
            </form>
          )}
          <div className="elimination-guidance">
            <strong>Peraturan pemarkahan</strong>
            <p>Setiap end: 3 anak panah. Jumlah tertinggi dapat 2 mata set; seri 1 mata setiap pemanah. Pemanah pertama 6 mata set menang. Jika 5–5 selepas end kelima, shoot-off satu anak panah seorang. Jika skor shoot-off sama, anak panah paling hampir ke pusat menentukan pemenang.</p>
          </div>
        </aside>
      </div>
      <p className="module-note elimination-footnote">{cancelledCount} perlawanan dibatalkan. Mata set dan pemenang dikira di pangkalan data; hanya staf aktif boleh menguruskannya.</p>
    </section>
  );
}
