import { useEffect, useMemo, useState } from "react";
import type { Json } from "../types/database";
import { supabase } from "../lib/supabase";
import { scoreDisplayName } from "../lib/participantNames";
import "./ScoringCard.css";

type CampOption = { id: string; camp_name: string };
type ParticipantOption = { id: string; full_name: string; nickname: string | null; participant_code: string };
type MembershipOption = { camp_id: string; participant_id: string; registration_status: string };
type SessionOption = {
  id: string;
  camp_id: string;
  session_title: string;
  session_date: string;
  start_time: string | null;
};

type ScoreEnd = {
  id: string;
  camp_id: string;
  session_id: string;
  participant_id: string;
  distance_m: number;
  set_number: number;
  end_number: number;
  arrow_scores: Json;
  total_score: number;
  remarks: string | null;
  verified_by: string | null;
  verified_at: string | null;
};

type ScorecardProps = {
  camps: CampOption[];
  participants: ParticipantOption[];
  memberships: MembershipOption[];
  trainingSessions: SessionOption[];
  defaultCampId: string;
};

type SupabaseClient = NonNullable<typeof supabase>;

const DISTANCES = [70, 60, 50, 40, 30];
const SETS = [1, 2];
const ENDS = [1, 2, 3, 4, 5, 6];
const EMPTY_ARROWS = ["", "", "", "", "", ""];

function rowKey(setNumber: number, endNumber: number) {
  return `${setNumber}-${endNumber}`;
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("ms-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00`));
}

function formatStartTime(value: string | null) {
  if (!value) return "";
  const [hour, minute] = value.slice(0, 5).split(":").map(Number);
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return new Intl.DateTimeFormat("ms-MY", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

async function readScoreRows(
  client: SupabaseClient,
  campId: string,
  sessionId: string,
  participantId: string,
  distance: number,
) {
  const { data, error } = await client
    .from("scoring_ends")
    .select("id,camp_id,session_id,participant_id,distance_m,set_number,end_number,arrow_scores,total_score,remarks,verified_by,verified_at")
    .eq("camp_id", campId)
    .eq("session_id", sessionId)
    .eq("participant_id", participantId)
    .eq("distance_m", distance)
    .order("set_number")
    .order("end_number");

  return {
    rows: (data ?? []) as unknown as ScoreEnd[],
    error: error?.message ?? "",
  };
}

function scoresToInputs(rows: ScoreEnd[]) {
  const next: Record<string, string[]> = {};
  for (const setNumber of SETS) {
    for (const endNumber of ENDS) {
      next[rowKey(setNumber, endNumber)] = [...EMPTY_ARROWS];
    }
  }
  for (const row of rows) {
    const key = rowKey(row.set_number, row.end_number);
    const scores = Array.isArray(row.arrow_scores) ? row.arrow_scores : [];
    next[key] = Array.from({ length: 6 }, (_, index) => {
      const value = scores[index];
      return value === null || value === undefined ? "" : String(value);
    });
  }
  return next;
}

export default function ScoringCard({
  camps,
  participants,
  memberships,
  trainingSessions,
  defaultCampId,
}: ScorecardProps) {
  const client = supabase;
  const [campId, setCampId] = useState(defaultCampId);
  const [sessionId, setSessionId] = useState("");
  const [participantId, setParticipantId] = useState("");
  const [distance, setDistance] = useState(70);
  const [records, setRecords] = useState<ScoreEnd[]>([]);
  const [arrowInputs, setArrowInputs] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifyingId, setVerifyingId] = useState("");
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);

  const sessionsForCamp = useMemo(
    () => trainingSessions
      .filter((item) => item.camp_id === campId)
      .sort((a, b) => a.session_date.localeCompare(b.session_date) ||
        (a.start_time ?? "").localeCompare(b.start_time ?? "") ||
        a.session_title.localeCompare(b.session_title)),
    [trainingSessions, campId],
  );

  const roster = useMemo(() => {
    const ids = new Set(
      memberships
        .filter((item) => item.camp_id === campId && item.registration_status === "active")
        .map((item) => item.participant_id),
    );
    return participants
      .filter((person) => ids.has(person.id))
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [memberships, participants, campId]);

  const selectedCamp = camps.find((item) => item.id === campId);
  const selectedSession = sessionsForCamp.find((item) => item.id === sessionId);
  const selectedParticipant = roster.find((item) => item.id === participantId);
  const recordsByKey = useMemo(
    () => new Map(records.map((row) => [rowKey(row.set_number, row.end_number), row])),
    [records],
  );

  useEffect(() => {
    if (!campId && camps.length) setCampId(defaultCampId || camps[0].id);
  }, [campId, camps, defaultCampId]);

  useEffect(() => {
    if (!sessionsForCamp.some((item) => item.id === sessionId)) {
      setSessionId(sessionsForCamp[0]?.id ?? "");
    }
  }, [sessionsForCamp, sessionId]);

  useEffect(() => {
    if (!roster.some((item) => item.id === participantId)) {
      setParticipantId(roster[0]?.id ?? "");
    }
  }, [roster, participantId]);

  useEffect(() => {
    if (!client || !campId || !sessionId || !participantId) {
      setRecords([]);
      setArrowInputs(scoresToInputs([]));
      return;
    }

    let active = true;
    setLoading(true);
    setMessage("");
    void readScoreRows(client, campId, sessionId, participantId, distance).then(({ rows, error }) => {
      if (!active) return;
      if (error) {
        setRecords([]);
        setArrowInputs(scoresToInputs([]));
        setMessage(`Gagal memuatkan scorecard: ${error}`);
        setMessageIsError(true);
      } else {
        setRecords(rows);
        setArrowInputs(scoresToInputs(rows));
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [client, campId, sessionId, participantId, distance]);

  function updateArrow(setNumber: number, endNumber: number, arrowIndex: number, value: string) {
    const key = rowKey(setNumber, endNumber);
    setArrowInputs((current) => {
      const next = [...(current[key] ?? EMPTY_ARROWS)];
      next[arrowIndex] = value;
      return { ...current, [key]: next };
    });
  }

  function getEndSummary(setNumber: number, endNumber: number) {
    const key = rowKey(setNumber, endNumber);
    const values = arrowInputs[key] ?? EMPTY_ARROWS;
    const filled = values.filter((value) => value.trim() !== "");
    const complete = filled.length === 6 && values.every((value) => {
      const number = Number(value);
      return value.trim() !== "" && Number.isInteger(number) && number >= 0 && number <= 10;
    });
    const total = complete ? values.reduce((sum, value) => sum + Number(value), 0) : null;
    const record = recordsByKey.get(key);
    const savedValues = Array.isArray(record?.arrow_scores) ? record.arrow_scores : [];
    const normalizedInputs = values.map((value) => value.trim() === "" ? "" : String(Number(value)));
    const normalizedSaved = Array.from({ length: 6 }, (_, index) =>
      savedValues[index] === null || savedValues[index] === undefined ? "" : String(Number(savedValues[index])),
    );
    const dirty = Boolean(record &&
      JSON.stringify(normalizedInputs) !== JSON.stringify(normalizedSaved));
    return { key, values, filledCount: filled.length, complete, total, record, dirty };
  }

  const setSummaries = SETS.map((setNumber) => {
    const endSummaries = ENDS.map((endNumber) => getEndSummary(setNumber, endNumber));
    const completed = endSummaries.filter((item) => item.complete);
    return {
      setNumber,
      completed: completed.length,
      total: completed.reduce((sum, item) => sum + (item.total ?? 0), 0),
    };
  });
  const scoredEndCount = setSummaries.reduce((sum, item) => sum + item.completed, 0);
  const overallTotal = setSummaries.reduce((sum, item) => sum + item.total, 0);
  const hasUnsavedEntries = SETS.some((setNumber) => ENDS.some((endNumber) => {
    const summary = getEndSummary(setNumber, endNumber);
    return summary.filledCount > 0 && (!summary.record || summary.dirty) && !summary.record?.verified_at;
  }));

  async function saveScorecard() {
    if (!client || !campId || !sessionId || !participantId) return;
    const payload: {
      camp_id: string;
      session_id: string;
      participant_id: string;
      distance_m: number;
      set_number: number;
      end_number: number;
      arrow_scores: number[];
      updated_at: string;
    }[] = [];

    for (const setNumber of SETS) {
      for (const endNumber of ENDS) {
        const summary = getEndSummary(setNumber, endNumber);
        if (summary.record?.verified_at || summary.filledCount === 0 || (summary.record && !summary.dirty)) continue;
        if (!summary.complete) {
          setMessage(`Set ${setNumber}, End ${endNumber}: lengkapkan keenam-enam skor anak panah sebelum simpan.`);
          setMessageIsError(true);
          return;
        }
        payload.push({
          camp_id: campId,
          session_id: sessionId,
          participant_id: participantId,
          distance_m: distance,
          set_number: setNumber,
          end_number: endNumber,
          arrow_scores: summary.values.map(Number),
          updated_at: new Date().toISOString(),
        });
      }
    }

    if (!payload.length) {
      setMessage("Belum ada end baharu atau perubahan skor untuk disimpan.");
      setMessageIsError(false);
      return;
    }

    setSaving(true);
    setMessage("");
    const { error } = await client
      .from("scoring_ends")
      .upsert(payload, {
        onConflict: "camp_id,session_id,participant_id,distance_m,set_number,end_number",
      });
    setSaving(false);

    if (error) {
      setMessage(`Skor tidak berjaya disimpan: ${error.message}`);
      setMessageIsError(true);
      return;
    }

    const { rows, error: readError } = await readScoreRows(client, campId, sessionId, participantId, distance);
    if (readError) {
      setMessage(`Skor disimpan, tetapi paparan semula gagal: ${readError}`);
      setMessageIsError(true);
      return;
    }
    setRecords(rows);
    setArrowInputs(scoresToInputs(rows));
    setMessage(`${payload.length} end berjaya disimpan. Sahkan setiap end selepas semakan jurulatih.`);
    setMessageIsError(false);
  }

  async function verifyEnd(record: ScoreEnd) {
    if (!client || record.verified_at) return;
    const summary = getEndSummary(record.set_number, record.end_number);
    if (!summary.complete || summary.dirty) {
      setMessage("Simpan perubahan skor dahulu sebelum mengesahkan end ini.");
      setMessageIsError(true);
      return;
    }

    setVerifyingId(record.id);
    setMessage("");
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      setVerifyingId("");
      setMessage(userError?.message ?? "Sesi log masuk tidak sah.");
      setMessageIsError(true);
      return;
    }

    const { data, error } = await client
      .from("scoring_ends")
      .update({
        verified_by: userData.user.id,
        verified_at: new Date().toISOString(),
      })
      .eq("id", record.id)
      .is("verified_at", null)
      .select("id")
      .maybeSingle();
    setVerifyingId("");

    if (error || !data) {
      setMessage(error?.message ?? "Rekod ini mungkin telah disahkan oleh jurulatih lain. Muat semula scorecard.");
      setMessageIsError(true);
      return;
    }

    const { rows, error: readError } = await readScoreRows(client, campId, sessionId, participantId, distance);
    if (!readError) {
      setRecords(rows);
      setArrowInputs(scoresToInputs(rows));
    }
    setMessage(readError ? `End disahkan, tetapi paparan semula gagal: ${readError}` : "End berjaya disahkan dan dikunci.");
    setMessageIsError(Boolean(readError));
  }

  return (
    <section className="attendance-panel scoring-panel">
      <div className="section-heading section-heading-top scoring-heading">
        <div>
          <div className="eyebrow">PENGURUSAN LATIHAN</div>
          <h2>Scorecard Memanah</h2>
        </div>
        <div className="scoring-heading-actions">
          <button type="button" className="secondary-button scoring-action-button" onClick={() => window.print()}>Cetak Scorecard</button>
          <span className="module-count">6 ANAK PANAH / END</span>
        </div>
      </div>

      <p className="muted-copy scoring-intro">
        Rekod enam anak panah bagi setiap end. Scorecard mempunyai 2 set dan 6 end (72 anak panah) untuk setiap jarak.
        Skor disahkan oleh jurulatih akan dikunci.
      </p>

      <div className="attendance-filters scoring-filters">
        <label>Pilih kem
          <select value={campId} onChange={(event) => {
            setCampId(event.target.value);
            setSessionId("");
            setParticipantId("");
          }}>
            <option value="">Pilih kem</option>
            {camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}
          </select>
        </label>
        <label>Pilih sesi latihan
          <select value={sessionId} onChange={(event) => setSessionId(event.target.value)} disabled={!sessionsForCamp.length}>
            <option value="">Pilih sesi</option>
            {sessionsForCamp.map((item) => (
              <option key={item.id} value={item.id}>
                {dateLabel(item.session_date)} · {item.session_title}{item.start_time ? ` · ${formatStartTime(item.start_time)}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label>Pilih pemanah
          <select value={participantId} onChange={(event) => setParticipantId(event.target.value)} disabled={!roster.length}>
            <option value="">Pilih pemanah</option>
            {roster.map((person) => (
              <option key={person.id} value={person.id}>{scoreDisplayName(person.full_name, person.nickname)} ({person.participant_code})</option>
            ))}
          </select>
        </label>
        <label>Jarak
          <select value={distance} onChange={(event) => setDistance(Number(event.target.value))}>
            {DISTANCES.map((value) => <option key={value} value={value}>{value} meter</option>)}
          </select>
        </label>
      </div>

      {selectedCamp && selectedSession && selectedParticipant ? (
        <>
          <div className="scoring-athlete-banner">
            <div>
              <span className="eyebrow">PEMANAH</span>
              <strong>{scoreDisplayName(selectedParticipant.full_name, selectedParticipant.nickname)}</strong>
              <small>{selectedParticipant.participant_code} · {selectedCamp.camp_name}</small>
            </div>
            <div className="scoring-session-meta">
              <span>{dateLabel(selectedSession.session_date)}</span>
              <strong>{selectedSession.session_title}</strong>
              <small>{distance} meter · Recurve</small>
            </div>
          </div>

          <div className="scoring-summary-grid">
            <article className="scoring-summary-card">
              <span>JUMLAH SKOR</span>
              <strong>{overallTotal}</strong>
              <small>Daripada {scoredEndCount * 60} mata maksimum bagi end lengkap</small>
            </article>
            <article className="scoring-summary-card">
              <span>END SELESAI</span>
              <strong>{scoredEndCount} / 12</strong>
              <small>6 end × 2 set · 72 anak panah</small>
            </article>
            <article className="scoring-summary-card">
              <span>SET TERBAIK</span>
              <strong>{Math.max(0, ...setSummaries.map((item) => item.total))}</strong>
              <small>Mata tertinggi dalam satu set</small>
            </article>
            <article className="scoring-summary-card">
              <span>DISAHKAN</span>
              <strong>{records.filter((item) => Boolean(item.verified_at)).length}</strong>
              <small>End yang telah dikunci jurulatih</small>
            </article>
          </div>

          <div className="scoring-set-summary" aria-label="Ringkasan skor mengikut set">
            {setSummaries.map((item) => (
              <div key={item.setNumber}>
                <span>SET {item.setNumber}</span>
                <strong>{item.total}</strong>
                <small>{item.completed}/6 end</small>
              </div>
            ))}
          </div>

          {message && <div className={messageIsError ? "notice notice-error scoring-notice" : "notice scoring-notice"} role="status">{message}</div>}

          {loading ? (
            <div className="empty-state"><strong>Memuatkan scorecard…</strong><p>Sistem sedang mendapatkan rekod skor pemanah.</p></div>
          ) : (
            <div className="table-wrap scoring-table-wrap">
              <table className="data-table scoring-table">
                <thead>
                  <tr>
                    <th>SET</th>
                    <th>END</th>
                    <th colSpan={6}>SKOR ANAK PANAH (0–10)</th>
                    <th>JUMLAH</th>
                    <th>STATUS / TINDAKAN</th>
                  </tr>
                  <tr className="scoring-arrow-head">
                    <th></th><th></th>
                    {Array.from({ length: 6 }, (_, index) => <th key={index}>A{index + 1}</th>)}
                    <th>/60</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  {SETS.map((setNumber) => ENDS.map((endNumber) => {
                    const summary = getEndSummary(setNumber, endNumber);
                    const isVerified = Boolean(summary.record?.verified_at);
                    return (
                      <tr key={summary.key} className={isVerified ? "scoring-verified-row" : ""}>
                        <td><span className="scoring-set-chip">{setNumber}</span></td>
                        <td><strong>{endNumber}</strong></td>
                        {summary.values.map((value, index) => (
                          <td key={index}>
                            <input
                              className="score-arrow-input"
                              aria-label={`Set ${setNumber}, End ${endNumber}, Anak panah ${index + 1}`}
                              type="number"
                              min="0"
                              max="10"
                              step="1"
                              inputMode="numeric"
                              value={value}
                              disabled={isVerified || loading || saving}
                              onChange={(event) => updateArrow(setNumber, endNumber, index, event.target.value)}
                              placeholder="–"
                            />
                          </td>
                        ))}
                        <td><strong className="scoring-end-total">{summary.total ?? "—"}</strong></td>
                        <td className="scoring-status-cell">
                          {isVerified ? (
                            <span className="scoring-verified-label">✓ Disahkan</span>
                          ) : summary.record ? (
                            <div className="scoring-row-actions">
                              <span className="scoring-saved-label">Tersimpan</span>
                              <button
                                type="button"
                                className="secondary-button scoring-verify-button"
                                onClick={() => void verifyEnd(summary.record!)}
                                disabled={saving || Boolean(verifyingId) || summary.dirty || !summary.complete}
                                title={summary.dirty ? "Simpan perubahan dahulu" : "Sahkan skor end ini"}
                              >{verifyingId === summary.record.id ? "Mengesahkan…" : "Sahkan"}</button>
                            </div>
                          ) : summary.filledCount > 0 ? (
                            <span className="scoring-unsaved-label">Belum disimpan</span>
                          ) : (
                            <span className="scoring-empty-label">Belum direkodkan</span>
                          )}
                        </td>
                      </tr>
                    );
                  }))}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={2}>JUMLAH SET</th>
                    <th colSpan={6}>Jumlah mata bagi end lengkap</th>
                    <th>{overallTotal}</th>
                    <th>{scoredEndCount}/24 end</th>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          <div className="scoring-footer-actions">
            <p>Nilai 0 bermaksud miss (M). Setiap anak panah menerima skor 0 hingga 10.</p>
            <button type="button" className="primary-button" onClick={() => void saveScorecard()} disabled={saving || loading || !hasUnsavedEntries}>
              {saving ? "Menyimpan skor…" : "Simpan Scorecard"}
            </button>
          </div>
        </>
      ) : (
        <div className="empty-state scoring-empty">
          <div className="empty-icon">⊙</div>
          <strong>{!camps.length ? "Tiada kem didaftarkan" : !sessionsForCamp.length ? "Tiada sesi latihan untuk kem ini" : !roster.length ? "Tiada pemanah berdaftar" : "Pilih sesi dan pemanah"}</strong>
          <p>Pilih kem, sesi latihan dan pemanah untuk membuka scorecard 2 set × 6 end.</p>
        </div>
      )}
    </section>
  );
}
