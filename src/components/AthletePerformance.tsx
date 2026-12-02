import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { scoreDisplayName } from "../lib/participantNames";
import "./AthletePerformance.css";

type Camp = { id: string; camp_name: string; start_date: string; end_date: string | null };
type Participant = { id: string; participant_code: string; full_name: string; nickname: string | null; gender: string | null; birth_date: string | null; school_name: string | null; school_level?: string | null; experience_level?: string | null; shooting_distances?: string[] | null };
type Membership = { camp_id: string; participant_id: string; registration_status: string };
type ScoreEnd = { id: string; distance_m: number; set_number: number; end_number: number; arrow_scores: unknown; total_score: number; verified_by: string | null; created_at: string };
type Attendance = { id: string; attendance_status: string; marked_at: string; session_id: string };
type ArrowRecord = { id: string; record_date: string; total_arrows: number; status: string };
type Jogging = { id: string; record_date: string; distance_km: number; duration_seconds: number; pace_seconds_per_km: number; status: string; merit_points: number; personal_best: boolean };
type Assessment = { id: string; assessment_date: string; overall_score: number; merit_points: number; coach_comment: string | null };
type Match = { id: string; status: string; winner_participant_id: string | null; participant_a_id: string; participant_b_id: string; score_a: number; score_b: number };
type Merit = { id: string; event_type: string; points: number; note: string | null; created_at: string };
type Props = { camps: Camp[]; participants: Participant[]; memberships: Membership[]; defaultCampId: string; initialParticipantId?: string; onClearInitial?: () => void };

const dateLabel = (v: string) => new Intl.DateTimeFormat("ms-MY",{day:"numeric",month:"short",year:"numeric"}).format(new Date(v+"T00:00:00"));
const durationLabel = (seconds: number) => { const m=Math.floor(seconds/60); return `${m}m ${String(seconds%60).padStart(2,"0")}s`; };
const scoreArray = (v: unknown): number[] => Array.isArray(v) ? v.map(Number).filter(Number.isFinite) : [];
const eventLabel: Record<string,string> = { late:"Lewat",arrows_target_met:"Sasaran anak panah",arrows_below_target:"Kiraan anak panah",scoring_points:"Skor memanah",er_points:"Mata ER",manual_adjustment:"Pelarasan",jogging_points:"Jogging & PB",coach_assessment:"Penilaian Coach" };

export default function AthletePerformance({ camps, participants, memberships, defaultCampId, initialParticipantId, onClearInitial }: Props) {
  const [campId,setCampId]=useState(defaultCampId);
  const [participantId,setParticipantId]=useState(initialParticipantId ?? "");
  const [scores,setScores]=useState<ScoreEnd[]>([]);
  const [attendance,setAttendance]=useState<Attendance[]>([]);
  const [arrows,setArrows]=useState<ArrowRecord[]>([]);
  const [jogging,setJogging]=useState<Jogging[]>([]);
  const [assessments,setAssessments]=useState<Assessment[]>([]);
  const [matches,setMatches]=useState<Match[]>([]);
  const [merits,setMerits]=useState<Merit[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const selected=participants.find(p=>p.id===participantId);
  const roster=useMemo(()=>memberships.filter(m=>m.camp_id===campId && m.registration_status==="active").map(m=>participants.find(p=>p.id===m.participant_id)).filter((p):p is Participant=>Boolean(p)).sort((a,b)=>a.full_name.localeCompare(b.full_name)),[campId,memberships,participants]);
  useEffect(()=>{ if(initialParticipantId){setParticipantId(initialParticipantId);onClearInitial?.();}},[initialParticipantId,onClearInitial]);
  useEffect(()=>{if(!roster.some(p=>p.id===participantId))setParticipantId("");},[campId,roster,participantId]);
  useEffect(()=>{
    if(!supabase||!campId||!participantId){setScores([]);setAttendance([]);setArrows([]);setJogging([]);setAssessments([]);setMatches([]);setMerits([]);return;}
    let active=true; setLoading(true);setError("");
    async function load(){
      const [s,a,ar,j,as,er,m]=await Promise.all([
        supabase!.from("scoring_ends").select("id,distance_m,set_number,end_number,arrow_scores,total_score,verified_by,created_at").eq("camp_id",campId).eq("participant_id",participantId).not("verified_by","is",null).order("created_at",{ascending:false}),
        supabase!.from("attendance").select("id,attendance_status,marked_at,session_id").eq("camp_id",campId).eq("participant_id",participantId).order("marked_at",{ascending:false}),
        supabase!.from("participant_daily_arrow_counts").select("id,record_date,total_arrows,status").eq("camp_id",campId).eq("participant_id",participantId).eq("status","verified").order("record_date",{ascending:false}),
        supabase!.from("participant_jogging_records").select("id,record_date,distance_km,duration_seconds,pace_seconds_per_km,status,merit_points,personal_best").eq("camp_id",campId).eq("participant_id",participantId).eq("status","verified").order("record_date",{ascending:false}),
        supabase!.from("participant_coach_assessments").select("id,assessment_date,overall_score,merit_points,coach_comment").eq("camp_id",campId).eq("participant_id",participantId).eq("status","verified").order("assessment_date",{ascending:false}),
        supabase!.from("er_matches").select("id,status,winner_participant_id,participant_a_id,participant_b_id,score_a,score_b").eq("camp_id",campId).eq("status","completed").or(`participant_a_id.eq.${participantId},participant_b_id.eq.${participantId}`),
        supabase!.from("participant_merit_ledger").select("id,event_type,points,note,created_at").eq("camp_id",campId).eq("participant_id",participantId).order("created_at",{ascending:false}),
      ]);
      if(!active)return;
      const failure=[s,a,ar,j,as,er,m].find(r=>r.error);
      if(failure?.error){setError(`Sebahagian data prestasi gagal dimuatkan: ${failure.error.message}`);}
      setScores((s.data??[]) as ScoreEnd[]);setAttendance((a.data??[]) as Attendance[]);setArrows((ar.data??[]) as ArrowRecord[]);
      setJogging((j.data??[]) as Jogging[]);setAssessments((as.data??[]) as Assessment[]);setMatches((er.data??[]) as Match[]);setMerits((m.data??[]) as Merit[]);
      setLoading(false);
    }
    void load();return()=>{active=false;};
  },[campId,participantId]);

  const arrowTotals=useMemo(()=>scores.reduce((acc,row)=>{const values=scoreArray(row.arrow_scores);const key=String(row.distance_m);const item=acc[key]??{arrows:0,score:0,ends:0};item.arrows+=values.length;item.score+=row.total_score;item.ends++;acc[key]=item;return acc;},{} as Record<string,{arrows:number;score:number;ends:number}>),[scores]);
  const verifiedArrows=arrows.reduce((sum,r)=>sum+r.total_arrows,0);
  const scoredArrows=Object.values(arrowTotals).reduce((sum,v)=>sum+v.arrows,0);
  const scoreTotal=scores.reduce((sum,r)=>sum+r.total_score,0);
  const avgArrow=scoredArrows?scoreTotal/scoredArrows:0;
  const present=attendance.filter(r=>r.attendance_status==="hadir").length;
  const late=attendance.filter(r=>r.attendance_status==="lewat").length;
  const absent=attendance.filter(r=>r.attendance_status==="tidak_hadir").length;
  const attendanceRate=attendance.length?(present+late)/attendance.length*100:0;
  const wins=matches.filter(m=>m.winner_participant_id===participantId).length;
  const meritTotal=merits.reduce((sum,r)=>sum+r.points,0);
  const bestJogging=[...jogging].sort((a,b)=>a.pace_seconds_per_km-b.pace_seconds_per_km)[0];
  const bestAssessment=assessments.length?assessments.reduce((a,b)=>a.overall_score>b.overall_score?a:b):null;
  const maxScore=Math.max(1,...Object.values(arrowTotals).map(v=>v.score/v.ends));
  return <section className="attendance-panel athlete-performance">
    <div className="section-heading section-heading-top"><div><div className="eyebrow">DASHBOARD INDIVIDU ATLET</div><h2>Profil prestasi menyeluruh</h2></div><button className="secondary-button" type="button" disabled={loading||!participantId} onClick={()=>{setParticipantId(p=>p);}}>Muat semula</button></div>
    <div className="attendance-filters"><label>Pilih kem<select value={campId} onChange={e=>setCampId(e.target.value)}><option value="">Pilih kem</option>{camps.map(c=><option key={c.id} value={c.id}>{c.camp_name}</option>)}</select></label><label>Pilih atlet<select value={participantId} onChange={e=>setParticipantId(e.target.value)}><option value="">Pilih atlet</option>{roster.map(p=><option key={p.id} value={p.id}>{scoreDisplayName(p.full_name,p.nickname)} · {p.participant_code}</option>)}</select></label></div>
    {!selected?<div className="empty-state"><strong>Pilih kem dan atlet</strong><p>Semua rekod latihan, skor, kehadiran, jogging dan merit akan digabungkan dalam satu profil.</p></div>:<>
      <div className="athlete-profile-banner"><div className="athlete-profile-avatar">{scoreDisplayName(selected.full_name,selected.nickname).slice(0,1).toUpperCase()}</div><div className="athlete-profile-identity"><span>PROFIL ATLET · {selected.participant_code}</span><h3>{scoreDisplayName(selected.full_name,selected.nickname)}</h3><p>{selected.full_name}{selected.school_name? ` · ${selected.school_name}`:""}</p><div>{selected.experience_level||"Tahap pengalaman belum direkod"}{selected.shooting_distances?.length? ` · Jarak ${selected.shooting_distances.join(", ")}m`:""}</div></div><div className="athlete-profile-merit"><small>JUMLAH MERIT</small><strong>{meritTotal>0?"+":""}{meritTotal}</strong><span>Mata terkumpul kem ini</span></div></div>
      {error&&<div className="notice notice-error" role="status">{error}</div>}
      {loading?<div className="empty-state">Memuatkan semua rekod prestasi…</div>:<>
        <div className="athlete-kpi-grid">
          <article><span>SKOR MEMANAH</span><strong>{avgArrow?avgArrow.toFixed(2):"—"}</strong><small>Purata mata setiap anak panah</small></article>
          <article><span>ANAK PANAH</span><strong>{(scoredArrows+verifiedArrows).toLocaleString("ms-MY")}</strong><small>{scoredArrows} scorecard · {verifiedArrows} latihan disahkan</small></article>
          <article><span>KEHADIRAN</span><strong>{attendance.length?`${attendanceRate.toFixed(0)}%`:"—"}</strong><small>{present} hadir · {late} lewat · {absent} tidak hadir</small></article>
          <article><span>PERTANDINGAN ER</span><strong>{matches.length?wins+"/"+matches.length:"—"}</strong><small>{matches.length? `${(wins/matches.length*100).toFixed(0)}% kemenangan`:"Belum bertanding"}</small></article>
          <article><span>JOGGING</span><strong>{jogging.reduce((sum,r)=>sum+r.distance_km,0).toFixed(1)} km</strong><small>{jogging.length} rekod disahkan</small></article>
          <article><span>PENILAIAN COACH</span><strong>{bestAssessment?`${bestAssessment.overall_score}/10`:"—"}</strong><small>{assessments.length} penilaian · skor terbaik</small></article>
        </div>
        <div className="athlete-performance-grid">
          <section className="athlete-data-card"><div className="athlete-card-heading"><div><span>PRESTASI MEMANAH</span><h3>Analisis mengikut jarak</h3></div><b>{scores.length} end</b></div>
            {Object.keys(arrowTotals).length===0?<p className="muted-copy">Belum ada scorecard yang disahkan.</p>:Object.entries(arrowTotals).sort((a,b)=>Number(b[0])-Number(a[0])).map(([distance,v])=><div className="athlete-distance-row" key={distance}><div><strong>{distance}m</strong><small>{v.ends} end · {v.arrows} anak panah</small></div><div className="athlete-distance-track"><i style={{width:`${Math.min(100,(v.score/v.ends/60)*100)}%`}}/></div><b>{(v.score/v.ends).toFixed(1)}<small>/60</small></b></div>)}
            <div className="athlete-stat-foot">Jumlah skor disahkan: <strong>{scoreTotal}</strong> · Purata setiap anak panah: <strong>{avgArrow?avgArrow.toFixed(2):"—"}</strong></div>
          </section>
          <section className="athlete-data-card"><div className="athlete-card-heading"><div><span>KECERGASAN</span><h3>Jogging & rekod peribadi</h3></div><b>{jogging.length} rekod</b></div>
            {jogging.length===0?<p className="muted-copy">Belum ada rekod jogging disahkan.</p>:jogging.slice(0,5).map(r=><div className="athlete-history-row" key={r.id}><div><strong>{r.distance_km} km</strong><small>{dateLabel(r.record_date)}{r.personal_best?" · PB baharu":""}</small></div><b>{durationLabel(r.duration_seconds)}<small>{Math.floor(r.pace_seconds_per_km/60)}:{String(r.pace_seconds_per_km%60).padStart(2,"0")} /km</small></b></div>)}
          </section>
          <section className="athlete-data-card"><div className="athlete-card-heading"><div><span>PEMBANGUNAN ATLET</span><h3>Penilaian jurulatih</h3></div><b>{assessments.length} penilaian</b></div>
            {assessments.length===0?<p className="muted-copy">Belum ada penilaian jurulatih.</p>:assessments.slice(0,5).map(r=><div className="athlete-history-row" key={r.id}><div><strong>{r.overall_score}/10 · +{r.merit_points} merit</strong><small>{dateLabel(r.assessment_date)}</small>{r.coach_comment&&<small>{r.coach_comment}</small>}</div></div>)}
          </section>
          <section className="athlete-data-card"><div className="athlete-card-heading"><div><span>LEJAR MERIT</span><h3>Sejarah mata merit</h3></div><b>{merits.length} transaksi</b></div>
            {merits.length===0?<p className="muted-copy">Belum ada transaksi merit.</p>:merits.slice(0,8).map(r=><div className="athlete-history-row" key={r.id}><div><strong>{eventLabel[r.event_type]??r.event_type}</strong><small>{r.note||dateLabel(r.created_at.slice(0,10))}</small></div><b className={r.points<0?"athlete-negative":"athlete-positive"}>{r.points>0?"+":""}{r.points}</b></div>)}
          </section>
        </div>
        <div className="athlete-profile-footnote">Semua angka merujuk rekod kem yang dipilih. Hanya scorecard, jogging, kiraan anak panah dan penilaian yang disahkan dipaparkan sebagai rekod rasmi.</div>
      </>}
    </>}
  </section>;
}
