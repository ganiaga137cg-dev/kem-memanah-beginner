import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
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
type EliminationProps = {
  camps: CampOption[];
  participants: ParticipantOption[];
  memberships: MembershipOption[];
  defaultCampId: string;
};
type ScoreDraft = { a: string; b: string };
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

export default function EliminationRound({
  camps,
  participants,
  memberships,
  defaultCampId,
}: EliminationProps) {
  const client = supabase;
  const [campId, setCampId] = useState(defaultCampId);
  const loadRequestRef = useRef(0);
  const [matches, setMatches] = useState<ERMatch[]>([]);
  const [drafts, setDrafts] = useState<Record<string, ScoreDraft>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyMatchId, setBusyMatchId] = useState("");
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [stageFilter, setStageFilter] = useState("all");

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
      setDrafts({});
      setMessage(`Gagal memuatkan perlawanan: ${error.message}`);
      setMessageIsError(true);
      setLoading(false);
      return;
    }
    const rows = (data ?? []) as ERMatch[];
    setMatches(rows);
    setDrafts(Object.fromEntries(rows.map((item) => [item.id, {
      a: item.score_a === null ? "" : String(item.score_a),
      b: item.score_b === null ? "" : String(item.score_b),
    }])));
    setLoading(false);
  }

  useEffect(() => {
    void loadMatches();
    return () => { loadRequestRef.current += 1; };
  }, [client, campId]);

  function setScoreDraft(matchId: string, side: "a" | "b", value: string) {
    setDrafts((current) => ({
      ...current,
      [matchId]: {
        a: current[matchId]?.a ?? "",
        b: current[matchId]?.b ?? "",
        [side]: value,
      },
    }));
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

  async function saveResult(match: ERMatch) {
    if (!client || !match.participant_b_id || match.status === "cancelled" || match.status === "walkover") return;
    const draft = drafts[match.id] ?? { a: "", b: "" };
    const scoreA = Number(draft.a);
    const scoreB = Number(draft.b);
    const validA = draft.a.trim() !== "" && Number.isInteger(scoreA) && scoreA >= 0;
    const validB = draft.b.trim() !== "" && Number.isInteger(scoreB) && scoreB >= 0;

    if (!validA || !validB) {
      setMessage("Masukkan skor nombor bulat bagi kedua-dua pemanah. Skor 0 dibenarkan.");
      setMessageIsError(true);
      return;
    }
    if (scoreA === scoreB) {
      setMessage("Skor seri. Tentukan keputusan shoot-off dahulu sebelum mengesahkan pemenang.");
      setMessageIsError(true);
      return;
    }

    const winnerId = scoreA > scoreB ? match.participant_a_id : match.participant_b_id;
    setBusyMatchId(match.id);
    setMessage("");
    const { error } = await client.from("er_matches")
      .update({
        score_a: scoreA,
        score_b: scoreB,
        winner_participant_id: winnerId,
        status: "completed",
      })
      .eq("id", match.id)
      .eq("camp_id", campId);
    setBusyMatchId("");

    if (error) {
      setMessage(`Keputusan tidak berjaya disimpan: ${error.message}`);
      setMessageIsError(true);
      return;
    }
    setMessage("Keputusan disimpan. Pemenang telah direkodkan.");
    setMessageIsError(false);
    await loadMatches();
  }

  async function awardWalkover(match: ERMatch, winnerId: string) {
    if (!client || !winnerId || !match.participant_b_id || match.status === "cancelled") return;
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
        score_a: null,
        score_b: null,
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
    setMessage("Perlawanan telah dibatalkan.");
    setMessageIsError(false);
    await loadMatches();
  }

  return (
    <section className="attendance-panel elimination-panel">
      <div className="section-heading section-heading-top elimination-heading">
        <div>
          <div className="eyebrow">PENGURUSAN PERTANDINGAN</div>
          <h2>Elimination Round</h2>
        </div>
        <span className="module-count">SISTEM KALAH MATI</span>
      </div>

      <p className="muted-copy elimination-intro">
        Urus pasangan, jadual, skor dan pemenang bagi setiap pusingan. Keputusan yang disimpan akan menjadi rujukan semasa menyediakan pusingan seterusnya.
      </p>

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
                  const draft = drafts[match.id] ?? { a: "", b: "" };
                  const isClosed = match.status === "cancelled";
                  return (
                    <article className="elimination-match-card" key={match.id}>
                      <div className="elimination-match-top">
                        <span>PERLAWANAN {match.match_number}</span>
                        <span className={`elimination-status elimination-status-${match.status}`}>{STATUS_LABELS[match.status]}</span>
                      </div>
                      <div className={`elimination-player ${match.winner_participant_id === match.participant_a_id ? "elimination-winner" : ""}`}>
                        <div><small>A</small><strong>{playerA?.full_name ?? "Pemanah tidak ditemui"}</strong><em>{playerA?.participant_code ?? ""}</em></div>
                        {match.score_a !== null && <b>{match.score_a}</b>}
                      </div>
                      <div className={`elimination-player ${match.winner_participant_id && match.winner_participant_id === match.participant_b_id ? "elimination-winner" : ""}`}>
                        <div>
                          <small>B</small>
                          <strong>{playerB?.full_name ?? (match.participant_b_id ? "Pemanah tidak ditemui" : "BYE / Tiada lawan")}</strong>
                          <em>{playerB?.participant_code ?? ""}</em>
                        </div>
                        {match.score_b !== null && <b>{match.score_b}</b>}
                      </div>
                      {match.winner_participant_id && (
                        <div className="elimination-winner-line">Pemenang: <strong>{winnerName}</strong></div>
                      )}
                      {match.notes && <p className="elimination-match-note">{match.notes}</p>}

                      {match.status !== "walkover" && !isClosed && match.participant_b_id && (
                        <div className="elimination-score-editor">
                          <label>Skor A<input type="number" min="0" step="1" inputMode="numeric" value={draft.a} onChange={(event) => setScoreDraft(match.id, "a", event.target.value)} /></label>
                          <label>Skor B<input type="number" min="0" step="1" inputMode="numeric" value={draft.b} onChange={(event) => setScoreDraft(match.id, "b", event.target.value)} /></label>
                          <div className="elimination-actions">
                            <button type="button" className="primary-button" onClick={() => void saveResult(match)} disabled={isBusy || saving}>{isBusy ? "Menyimpan…" : "Simpan keputusan"}</button>
                            <button type="button" className="secondary-button" onClick={() => void markInProgress(match)} disabled={isBusy || match.status === "in_progress"}>Mula</button>
                          </div>
                          <div className="elimination-walkover-actions">
                            <span>Walkover:</span>
                            <button type="button" className="subtle-button" onClick={() => void awardWalkover(match, match.participant_a_id)} disabled={isBusy}>A menang</button>
                            <button type="button" className="subtle-button" onClick={() => void awardWalkover(match, match.participant_b_id!)} disabled={isBusy}>B menang</button>
                            <button type="button" className="subtle-button elimination-cancel" onClick={() => void cancelMatch(match)} disabled={isBusy}>Batal</button>
                          </div>
                        </div>
                      )}
                      {match.participant_b_id === null && match.status === "walkover" && !isClosed && (
                        <button type="button" className="subtle-button elimination-cancel-bye" onClick={() => void cancelMatch(match)} disabled={isBusy}>Batalkan rekod BYE</button>
                      )}
                      {match.status === "cancelled" && <span className="elimination-cancelled-copy">Perlawanan ini tidak dikira dalam keputusan.</span>}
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
            <strong>Perhatian</strong>
            <p>Skor seri tidak boleh disahkan sebagai keputusan akhir. Rekodkan keputusan selepas shoot-off. Pemenang perlu dipilih semula secara manual apabila menyediakan perlawanan pusingan berikutnya.</p>
          </div>
        </aside>
      </div>
      <p className="module-note elimination-footnote">{cancelledCount} perlawanan dibatalkan. Semua keputusan disimpan ke pangkalan data dan hanya staf aktif boleh menguruskannya.</p>
    </section>
  );
}
