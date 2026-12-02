import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import "./JoggingModule.css";
import { scoreDisplayName } from "../lib/participantNames";
import { supabase } from "../lib/supabase";

type Camp = { id: string; camp_name: string; start_date: string; end_date: string | null };
type Participant = { id: string; participant_code: string; full_name: string; nickname: string | null };
type Membership = { camp_id: string; participant_id: string; registration_status: string };
type JoggingRecord = {
  id: string; camp_id: string; participant_id: string; record_date: string;
  distance_km: number; duration_seconds: number; pace_seconds_per_km: number;
  participant_note: string | null; coach_note: string | null; status: "submitted" | "verified" | "rejected";
  merit_points: number; personal_best: boolean;
};
type Props = { camps: Camp[]; participants: Participant[]; memberships: Membership[]; defaultCampId: string };

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const durationLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const paceLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} min/km`;

export default function JoggingModule({ camps, participants, memberships, defaultCampId }: Props) {
  const [campId, setCampId] = useState(defaultCampId);
  const [participantId, setParticipantId] = useState("");
  const [recordDate, setRecordDate] = useState(today);
  const [distance, setDistance] = useState("2.5");
  const [minutes, setMinutes] = useState("15");
  const [seconds, setSeconds] = useState("0");
  const [note, setNote] = useState("");
  const [coachNotes, setCoachNotes] = useState<Record<string, string>>({});
  const [records, setRecords] = useState<JoggingRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reviewing, setReviewing] = useState("");
  const [message, setMessage] = useState("");

  const roster = useMemo(() => memberships
    .filter((item) => item.camp_id === campId && item.registration_status === "active")
    .map((item) => participants.find((person) => person.id === item.participant_id))
    .filter((person): person is Participant => Boolean(person))
    .sort((a, b) => a.full_name.localeCompare(b.full_name)), [campId, memberships, participants]);

  async function loadRecords() {
    if (!supabase || !campId) { setRecords([]); return; }
    setLoading(true);
    const { data, error } = await supabase.from("participant_jogging_records")
      .select("id,camp_id,participant_id,record_date,distance_km,duration_seconds,pace_seconds_per_km,participant_note,coach_note,status,merit_points,personal_best")
      .eq("camp_id", campId).order("record_date", { ascending: false }).order("created_at", { ascending: false });
    if (error) setMessage(`Rekod jogging gagal dimuatkan: ${error.message}`);
    else {
      const rows = (data ?? []) as JoggingRecord[];
      setRecords(rows);
      setCoachNotes(Object.fromEntries(rows.map((row) => [row.id, row.coach_note ?? ""])));
    }
    setLoading(false);
  }

  useEffect(() => { void loadRecords(); }, [campId]);

  async function submitRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const totalSeconds = Number(minutes) * 60 + Number(seconds);
    const km = Number(distance);
    if (!participantId || !recordDate || !Number.isFinite(km) || km <= 0 || totalSeconds <= 0 || totalSeconds > 86400) {
      setMessage("Lengkapkan peserta, tarikh, jarak dan masa yang sah.");
      return;
    }
    setSaving(true); setMessage("");
    const { data: userData } = await supabase.auth.getUser();
    const { error } = await supabase.from("participant_jogging_records").insert({
      camp_id: campId, participant_id: participantId, record_date: recordDate,
      distance_km: km, duration_seconds: totalSeconds, participant_note: note.trim() || null,
      created_by: userData.user?.id ?? null,
    });
    setSaving(false);
    if (error) setMessage(`Rekod tidak berjaya disimpan: ${error.message}`);
    else {
      setMessage("Rekod jogging dihantar dan menunggu pengesahan jurulatih.");
      setNote(""); await loadRecords();
    }
  }

  async function review(record: JoggingRecord, status: "verified" | "rejected") {
    if (!supabase || record.status !== "submitted") return;
    setReviewing(record.id); setMessage("");
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setMessage(userError?.message ?? "Sesi log masuk tidak sah."); setReviewing(""); return;
    }
    const { error } = await supabase.from("participant_jogging_records").update({
      status, coach_note: coachNotes[record.id]?.trim() || null,
      reviewed_by: userData.user.id, reviewed_at: new Date().toISOString(),
    }).eq("id", record.id).eq("status", "submitted");
    setReviewing("");
    if (error) setMessage(`Semakan gagal: ${error.message}`);
    else { setMessage(status === "verified" ? "Rekod disahkan. Mata merit dikira secara automatik." : "Rekod ditolak."); await loadRecords(); }
  }

  const pending = records.filter((record) => record.status === "submitted").length;
  const verified = records.filter((record) => record.status === "verified");
  const totalKm = verified.reduce((sum, record) => sum + Number(record.distance_km), 0);
  const totalMerit = verified.reduce((sum, record) => sum + record.merit_points, 0);

  return (
    <section className="attendance-panel jogging-panel">
      <div className="section-heading section-heading-top">
        <div><div className="eyebrow">KECERGASAN & PRESTASI</div><h2>Rekod jogging atlet</h2></div>
        <span className="module-count">PENGESAHAN JURULATIH</span>
      </div>
      <p className="muted-copy">Masukkan jarak dan masa larian. Pace dikira automatik. Rekod hanya menyumbang mata merit selepas disahkan.</p>
      <div className="attendance-filters">
        <label>Pilih kem<select value={campId} onChange={(event) => { setCampId(event.target.value); setParticipantId(""); }}><option value="">Pilih kem</option>{camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}</select></label>
        <label>Tarikh rekod<input type="date" value={recordDate} onChange={(event) => setRecordDate(event.target.value)} /></label>
      </div>
      <div className="stats-grid arrow-stats-grid">
        <article className="stat-card"><span className="stat-label">MENUNGGU SEMAKAN</span><strong>{pending}</strong><span className="stat-caption">Rekod belum disahkan</span></article>
        <article className="stat-card"><span className="stat-label">JUMLAH JARAK</span><strong>{totalKm.toFixed(1)} km</strong><span className="stat-caption">Rekod yang disahkan</span></article>
        <article className="stat-card"><span className="stat-label">MATA MERIT</span><strong>{totalMerit}</strong><span className="stat-caption">Dikira secara automatik</span></article>
        <article className="stat-card"><span className="stat-label">REKOD TERBAIK</span><strong>{verified.filter((record) => record.personal_best).length}</strong><span className="stat-caption">PB baharu disahkan</span></article>
      </div>
      <form className="jogging-entry-form" onSubmit={submitRecord}>
        <div className="jogging-form-title"><strong>Tambah rekod jogging</strong><span>Rekod bagi kem yang dipilih</span></div>
        <label>Nama atlet<select required value={participantId} onChange={(event) => setParticipantId(event.target.value)} disabled={!campId}><option value="">Pilih atlet</option>{roster.map((person) => <option key={person.id} value={person.id}>{scoreDisplayName(person.full_name, person.nickname)} · {person.participant_code}</option>)}</select></label>
        <label>Jarak (km)<input type="number" inputMode="decimal" min="0.1" max="100" step="0.1" required value={distance} onChange={(event) => setDistance(event.target.value)} /></label>
        <div className="jogging-time-fields"><label>Minit<input type="number" min="0" max="1439" required value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label><label>Saat<input type="number" min="0" max="59" required value={seconds} onChange={(event) => setSeconds(event.target.value)} /></label></div>
        <label className="jogging-note-field">Catatan (pilihan)<input maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Contoh: larian pagi / trek sekolah" /></label>
        <div className="jogging-pace-preview"><span>PACE DIKIRA AUTOMATIK</span><strong>{Number(distance) > 0 && Number.isFinite(Number(distance)) ? paceLabel(Math.round((Number(minutes) * 60 + Number(seconds)) / Number(distance))) : "—"}</strong></div>
        <button className="primary-button" type="submit" disabled={saving || !campId || roster.length === 0}>{saving ? "Menyimpan…" : "Hantar rekod jogging"}</button>
      </form>
      {message && <div className="notice jogging-notice" role="status">{message}</div>}
      <div className="section-heading jogging-list-heading"><div><div className="eyebrow">SEMAKAN & SEJARAH</div><h3>Rekod larian</h3></div><button className="secondary-button" type="button" onClick={() => void loadRecords()} disabled={loading}>{loading ? "Memuatkan…" : "Muat semula"}</button></div>
      {loading ? <div className="empty-state">Memuatkan rekod jogging…</div> : records.length === 0 ? <div className="empty-state"><strong>Belum ada rekod jogging</strong><p>Rekod yang dihantar akan dipaparkan di sini.</p></div> : (
        <div className="table-wrap"><table className="data-table jogging-table"><thead><tr><th>TARIKH</th><th>ATLET</th><th>JARAK</th><th>MASA</th><th>PACE</th><th>MERIT / STATUS</th><th>SEMAKAN</th></tr></thead><tbody>
          {records.map((record) => {
            const person = participants.find((item) => item.id === record.participant_id);
            return <tr key={record.id}>
              <td>{record.record_date}</td><td><strong>{person ? scoreDisplayName(person.full_name, person.nickname) : "Atlet"}</strong></td>
              <td>{Number(record.distance_km).toFixed(1)} km</td><td>{durationLabel(record.duration_seconds)}</td><td>{paceLabel(record.pace_seconds_per_km)}</td>
              <td><strong>{record.merit_points} mata</strong><small className="table-subline">{record.status === "submitted" ? "Menunggu" : record.status === "verified" ? record.personal_best ? "Disahkan · PB" : "Disahkan" : "Ditolak"}</small></td>
              <td>{record.status === "submitted" ? <div className="jogging-review-cell"><input aria-label="Catatan jurulatih" maxLength={300} placeholder="Catatan jurulatih" value={coachNotes[record.id] ?? ""} onChange={(event) => setCoachNotes((current) => ({ ...current, [record.id]: event.target.value }))} /><div><button className="secondary-button" type="button" disabled={reviewing === record.id} onClick={() => void review(record, "verified")}>Sahkan</button><button className="subtle-button" type="button" disabled={reviewing === record.id} onClick={() => void review(record, "rejected")}>Tolak</button></div></div> : record.coach_note || "—"}</td>
            </tr>;
          })}
        </tbody></table></div>
      )}
      <div className="jogging-merit-rules"><strong>Peraturan merit jogging</strong><span>2.5 km: +1 mata · bawah 15 minit: +1 bonus</span><span>4.8 km: +2 mata · bawah 40 minit: +2 bonus</span><span>PB baharu pada jarak sama: +1 mata (masa lebih pantas)</span><small>Semua mata hanya dikira selepas pengesahan. Rekod ditolak tidak menyumbang merit.</small></div>
    </section>
  );
}
