import { useEffect, useMemo, useState, type FormEvent } from "react";
import { scoreDisplayName } from "../lib/participantNames";
import { supabase } from "../lib/supabase";
import "./CoachAssessment.css";

type Camp = { id: string; camp_name: string };
type Participant = { id: string; participant_code: string; full_name: string; nickname: string | null };
type Membership = { camp_id: string; participant_id: string; registration_status: string };
type Assessment = {
  id: string; camp_id: string; participant_id: string; assessment_date: string;
  stance_score: number; posture_score: number; anchor_score: number; release_score: number;
  grouping_score: number; consistency_score: number; discipline_score: number;
  commitment_score: number; development_score: number; overall_score: number;
  coach_comment: string | null; merit_points: number; status: string; created_at: string;
};
type Props = { camps: Camp[]; participants: Participant[]; memberships: Membership[]; defaultCampId: string };
const criteria = [
  { key: "stance_score", label: "Stance", group: "Teknik memanah", detail: "Kedudukan kaki dan imbangan badan" },
  { key: "posture_score", label: "Postur", group: "Teknik memanah", detail: "Kestabilan badan ketika membuat shot" },
  { key: "anchor_score", label: "Anchor", group: "Teknik memanah", detail: "Konsisten pada titik anchor" },
  { key: "release_score", label: "Release", group: "Teknik memanah", detail: "Lepasan tali dan follow-through" },
  { key: "grouping_score", label: "Grouping", group: "Konsistensi", detail: "Kumpulan anak panah pada target" },
  { key: "consistency_score", label: "Kestabilan", group: "Konsistensi", detail: "Ulangan teknik yang konsisten" },
  { key: "discipline_score", label: "Disiplin", group: "Sikap atlet", detail: "Patuh arahan dan peraturan latihan" },
  { key: "commitment_score", label: "Komitmen", group: "Sikap atlet", detail: "Kesungguhan dan fokus semasa latihan" },
  { key: "development_score", label: "Perkembangan", group: "Sikap atlet", detail: "Kemajuan berbanding penilaian terdahulu" },
] as const;
type ScoreKey = typeof criteria[number]["key"];
type Scores = Record<ScoreKey, number>;
const initialScores: Scores = {
  stance_score: 5, posture_score: 5, anchor_score: 5, release_score: 5,
  grouping_score: 5, consistency_score: 5, discipline_score: 5, commitment_score: 5, development_score: 5,
};
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const nameOf = (id: string, people: Participant[]) => {
  const person = people.find((item) => item.id === id);
  return person ? scoreDisplayName(person.full_name, person.nickname) : "Atlet";
};

export default function CoachAssessment({ camps, participants, memberships, defaultCampId }: Props) {
  const [campId, setCampId] = useState(defaultCampId);
  const [participantId, setParticipantId] = useState("");
  const [assessmentDate, setAssessmentDate] = useState(today);
  const [scores, setScores] = useState<Scores>(initialScores);
  const [comment, setComment] = useState("");
  const [records, setRecords] = useState<Assessment[]>([]);
  const [filterParticipant, setFilterParticipant] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const roster = useMemo(() => memberships.filter((m) => m.camp_id === campId && m.registration_status === "active")
    .map((m) => participants.find((p) => p.id === m.participant_id))
    .filter((p): p is Participant => Boolean(p))
    .sort((a, b) => a.full_name.localeCompare(b.full_name)), [campId, memberships, participants]);
  const average = Math.round(Object.values(scores).reduce((sum, value) => sum + value, 0) / criteria.length);
  const grouped = useMemo(() => criteria.reduce<Record<string, typeof criteria[number][]>>((acc, item) => {
    (acc[item.group] ??= []).push(item); return acc;
  }, {}), []);

  async function loadRecords() {
    if (!supabase || !campId) { setRecords([]); return; }
    setLoading(true);
    const { data, error } = await supabase.from("participant_coach_assessments")
      .select("id,camp_id,participant_id,assessment_date,stance_score,posture_score,anchor_score,release_score,grouping_score,consistency_score,discipline_score,commitment_score,development_score,overall_score,coach_comment,merit_points,status,created_at")
      .eq("camp_id", campId).order("assessment_date", { ascending: false }).order("created_at", { ascending: false });
    if (error) setMessage(`Penilaian gagal dimuatkan: ${error.message}`);
    else setRecords((data ?? []) as Assessment[]);
    setLoading(false);
  }
  useEffect(() => { void loadRecords(); }, [campId]);

  async function saveAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !participantId || !campId) return;
    setSaving(true); setMessage("");
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      setMessage(authError?.message ?? "Sesi jurulatih tidak sah."); setSaving(false); return;
    }
    const { error } = await supabase.from("participant_coach_assessments").insert({
      camp_id: campId, participant_id: participantId, assessment_date: assessmentDate,
      ...scores, coach_comment: comment.trim() || null, status: "verified", coach_id: authData.user.id,
    });
    setSaving(false);
    if (error) setMessage(`Penilaian tidak berjaya disimpan: ${error.message}`);
    else {
      setMessage("Penilaian disimpan. Mata merit telah dikreditkan secara automatik.");
      setScores(initialScores); setComment(""); await loadRecords();
    }
  }

  const verified = records.filter((r) => r.status === "verified");
  const visible = filterParticipant ? records.filter((r) => r.participant_id === filterParticipant) : records;
  const totalMerit = verified.reduce((sum, r) => sum + r.merit_points, 0);

  return <section className="attendance-panel coach-assessment-panel">
    <div className="section-heading section-heading-top"><div><div className="eyebrow">PEMBANGUNAN ATLET</div><h2>Penilaian jurulatih</h2></div><span className="module-count">SKALA 1–10</span></div>
    <p className="muted-copy">Jurulatih menilai teknik, konsistensi, disiplin, komitmen dan perkembangan atlet. Setiap penilaian disimpan dalam sejarah kem.</p>
    <div className="attendance-filters">
      <label>Pilih kem<select value={campId} onChange={(e) => { setCampId(e.target.value); setParticipantId(""); }}><option value="">Pilih kem</option>{camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}</select></label>
      <label>Tarikh penilaian<input type="date" value={assessmentDate} onChange={(e) => setAssessmentDate(e.target.value)} /></label>
    </div>
    <div className="stats-grid arrow-stats-grid">
      <article className="stat-card"><span className="stat-label">JUMLAH PENILAIAN</span><strong>{verified.length}</strong><span className="stat-caption">Penilaian disahkan</span></article>
      <article className="stat-card"><span className="stat-label">PURATA SKOR</span><strong>{verified.length ? (verified.reduce((s,r)=>s+r.overall_score,0)/verified.length).toFixed(1) : "—"}/10</strong><span className="stat-caption">Keseluruhan atlet</span></article>
      <article className="stat-card"><span className="stat-label">MATA MERIT</span><strong>{totalMerit}</strong><span className="stat-caption">Dikreditkan automatik</span></article>
    </div>
    <form className="coach-assessment-form" onSubmit={saveAssessment}>
      <div className="coach-assessment-form-head"><div><strong>Penilaian baharu</strong><span>Isi skor setiap kriteria untuk atlet</span></div><div className="assessment-total"><small>SKOR KESELURUHAN</small><strong>{average}<small>/10</small></strong><span>+{average} mata merit</span></div></div>
      <label className="assessment-athlete">Nama atlet<select required value={participantId} onChange={(e)=>setParticipantId(e.target.value)}><option value="">Pilih atlet</option>{roster.map((p)=><option key={p.id} value={p.id}>{scoreDisplayName(p.full_name,p.nickname)} · {p.participant_code}</option>)}</select></label>
      {Object.entries(grouped).map(([group, items])=><div className="assessment-group" key={group}><h3>{group}</h3><div className="assessment-score-grid">{items.map((item)=><label className="assessment-score-card" key={item.key}><span>{item.label}</span><small>{item.detail}</small><div className="assessment-score-control"><input type="range" min="1" max="10" step="1" value={scores[item.key]} onChange={(e)=>setScores((current)=>({...current,[item.key]:Number(e.target.value)}))}/><strong>{scores[item.key]}</strong></div></label>)}</div></div>)}
      <label className="assessment-comment">Ulasan jurulatih<textarea rows={3} maxLength={1000} value={comment} onChange={(e)=>setComment(e.target.value)} placeholder="Catat kekuatan, perkara yang perlu diperbaiki dan fokus latihan seterusnya…" /></label>
      <button className="primary-button" type="submit" disabled={saving || !campId || !participantId || roster.length===0}>{saving ? "Menyimpan…" : "Simpan penilaian & merit"}</button>
    </form>
    {message && <div className="notice jogging-notice" role="status">{message}</div>}
    <div className="section-heading jogging-list-heading"><div><div className="eyebrow">REKOD KEM</div><h3>Sejarah penilaian atlet</h3></div><button className="secondary-button" type="button" onClick={()=>void loadRecords()} disabled={loading}>{loading?"Memuatkan…":"Muat semula"}</button></div>
    <div className="attendance-filters assessment-history-filter"><label>Tapis atlet<select value={filterParticipant} onChange={(e)=>setFilterParticipant(e.target.value)}><option value="">Semua atlet</option>{roster.map((p)=><option key={p.id} value={p.id}>{scoreDisplayName(p.full_name,p.nickname)}</option>)}</select></label></div>
    {loading ? <div className="empty-state">Memuatkan penilaian…</div> : visible.length===0 ? <div className="empty-state"><strong>Belum ada penilaian</strong><p>Penilaian yang disimpan akan dipaparkan di sini.</p></div> : <div className="table-wrap"><table className="data-table assessment-history-table"><thead><tr><th>TARIKH</th><th>ATLET</th><th>TEKNIK</th><th>KONSISTENSI</th><th>SIKAP</th><th>SKOR</th><th>MERIT</th><th>ULASAN</th></tr></thead><tbody>{visible.map((r)=><tr key={r.id}><td>{r.assessment_date}</td><td><strong>{nameOf(r.participant_id,participants)}</strong></td><td>{Math.round((r.stance_score+r.posture_score+r.anchor_score+r.release_score)/4)}/10</td><td>{Math.round((r.grouping_score+r.consistency_score)/2)}/10</td><td>{Math.round((r.discipline_score+r.commitment_score+r.development_score)/3)}/10</td><td><strong>{r.overall_score}/10</strong></td><td>+{r.merit_points}</td><td>{r.coach_comment||"—"}</td></tr>)}</tbody></table></div>}
    <div className="jogging-merit-rules"><strong>Kaedah pemarkahan & merit</strong><span>9 kriteria dinilai pada skala 1 hingga 10.</span><span>Skor keseluruhan ialah purata 9 kriteria, dibundarkan kepada nombor terdekat.</span><span>Merit +1 hingga +10 dikreditkan bagi setiap penilaian yang disahkan.</span><small>Penilaian berulang dibenarkan sepanjang kem. Setiap rekod mempunyai ID sumber tersendiri untuk mengelakkan kredit berganda.</small></div>
  </section>;
}
