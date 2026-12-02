import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";

type CampOption = { id: string; camp_name: string };
type AuditLog = {
  id: number;
  table_name: string;
  record_id: string;
  camp_id: string | null;
  action: "INSERT" | "UPDATE" | "DELETE";
  actor_id: string | null;
  changed_fields: string[];
  occurred_at: string;
};

type ActivityLogProps = {
  camps: CampOption[];
  currentUserId: string;
};

const moduleLabels: Record<string, string> = {
  camps: "Pengurusan kem",
  training_sessions: "Sesi latihan",
  camp_program_items: "Jadual program",
  participants: "Peserta",
  camp_participants: "Pendaftaran peserta",
  attendance: "Kehadiran",
  participant_daily_arrow_counts: "Kiraan anak panah",
  participant_jogging_records: "Jogging & rekod PB",
  participant_coach_assessments: "Penilaian jurulatih",
  scoring_ends: "Skor memanah",
  er_matches: "Elimination Round",
  er_match_ends: "End Elimination Round",
  er_match_end_submissions: "Serahan skor ER",
  participant_merit_ledger: "Mata merit",
  camp_announcements: "Pengumuman",
  camp_checkin_config: "Tetapan QR kehadiran",
  camp_merit_rules: "Tetapan mata merit",
  participant_qr_tokens: "Kad QR peserta",
};

const actionLabels: Record<AuditLog["action"], string> = {
  INSERT: "Dicipta",
  UPDATE: "Dikemas kini",
  DELETE: "Dipadam",
};

function fieldLabel(value: string) {
  const labels: Record<string, string> = {
    camp_name: "nama kem",
    camp_code: "kod kem",
    full_name: "nama peserta",
    attendance_status: "status kehadiran",
    session_title: "nama sesi",
    activity_title: "aktiviti",
    status: "status",
    title: "tajuk",
    message: "kandungan",
    is_published: "status penerbitan",
    total_arrows: "jumlah anak panah",
    distance_km: "jarak jogging",
    duration_seconds: "tempoh jogging",
    overall_score: "skor penilaian",
    merit_points: "mata merit",
    arrow_scores: "skor anak panah",
    total_score: "jumlah skor",
    distance_m: "jarak",
    registration_status: "status pendaftaran",
    winner_participant_id: "pemenang",
    center_lat: "latitud lokasi",
    center_lng: "longitud lokasi",
    radius_m: "jejari geofence",
    daily_arrow_target: "sasaran anak panah",
    points: "mata merit",
    revoked_at: "status QR",
    photo_path: "gambar profil",
  };
  return labels[value] ?? value.replaceAll("_", " ");
}

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat("ms-MY", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kuala_Lumpur",
  }).format(new Date(value));
}

export default function ActivityLog({ camps, currentUserId }: ActivityLogProps) {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [campFilter, setCampFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [search, setSearch] = useState("");

  async function loadLogs() {
    if (!supabase) {
      setError("Sambungan database belum dikonfigurasikan.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    const { data, error: queryError } = await supabase
      .from("audit_logs")
      .select("id,table_name,record_id,camp_id,action,actor_id,changed_fields,occurred_at")
      .order("occurred_at", { ascending: false })
      .limit(250);

    if (queryError) {
      setError(`Rekod aktiviti tidak dapat dimuatkan: ${queryError.message}`);
      setLogs([]);
    } else {
      setLogs((data ?? []) as AuditLog[]);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadLogs();
  }, []);

  const filteredLogs = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return logs.filter((item) => {
      if (campFilter !== "all" && item.camp_id !== campFilter) return false;
      if (actionFilter !== "all" && item.action !== actionFilter) return false;
      if (moduleFilter !== "all" && item.table_name !== moduleFilter) return false;
      if (!needle) return true;
      const searchable = [
        item.record_id,
        moduleLabels[item.table_name] ?? item.table_name,
        ...item.changed_fields,
      ].join(" ").toLowerCase();
      return searchable.includes(needle);
    });
  }, [logs, campFilter, actionFilter, moduleFilter, search]);

  const modulesInLogs = useMemo(
    () => [...new Set(logs.map((item) => item.table_name))].sort((a, b) =>
      (moduleLabels[a] ?? a).localeCompare(moduleLabels[b] ?? b, "ms"),
    ),
    [logs],
  );

  return (
    <section className="activity-module">
      <header className="activity-heading">
        <div>
          <div className="eyebrow">PEMANTAUAN SISTEM</div>
          <h2>Jejak aktiviti</h2>
          <p>Rekod tindakan pada data kem untuk rujukan dan semakan pentadbir.</p>
        </div>
        <div className="activity-heading-actions">
          <span className="activity-count">{filteredLogs.length} REKOD DIPAPARKAN</span>
          <button className="secondary-button" type="button" onClick={() => void loadLogs()} disabled={loading}>
            {loading ? "Memuatkan…" : "Muat semula"}
          </button>
        </div>
      </header>

      <div className="activity-privacy-note">
        <strong>Privasi rekod:</strong> Sistem menyimpan jenis tindakan dan nama medan yang berubah sahaja. Nilai data peribadi peserta tidak disalin ke dalam log ini.
      </div>

      <div className="activity-filters">
        <label>
          Kem
          <select value={campFilter} onChange={(event) => setCampFilter(event.target.value)}>
            <option value="all">Semua kem</option>
            {camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}
          </select>
        </label>
        <label>
          Tindakan
          <select value={actionFilter} onChange={(event) => setActionFilter(event.target.value)}>
            <option value="all">Semua tindakan</option>
            <option value="INSERT">Cipta</option>
            <option value="UPDATE">Kemas kini</option>
            <option value="DELETE">Padam</option>
          </select>
        </label>
        <label>
          Modul
          <select value={moduleFilter} onChange={(event) => setModuleFilter(event.target.value)}>
            <option value="all">Semua modul</option>
            {modulesInLogs.map((name) => <option key={name} value={name}>{moduleLabels[name] ?? name}</option>)}
          </select>
        </label>
        <label className="activity-search">
          Carian
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari modul, ID rekod atau medan…" />
        </label>
      </div>

      {error && <div className="activity-error" role="alert">{error}</div>}
      {loading ? (
        <div className="activity-empty">Memuatkan rekod aktiviti…</div>
      ) : filteredLogs.length === 0 ? (
        <div className="activity-empty">
          <strong>Belum ada rekod untuk dipaparkan</strong>
          <p>Aktiviti baharu akan direkodkan secara automatik apabila data kem dicipta, dikemas kini atau dipadam.</p>
        </div>
      ) : (
        <div className="activity-table-wrap">
          <table className="activity-table">
            <thead>
              <tr>
                <th>MASA</th>
                <th>MODUL</th>
                <th>TINDAKAN</th>
                <th>ID REKOD</th>
                <th>MEDAN TERLIBAT</th>
                <th>PELAKU</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.map((item) => (
                <tr key={item.id}>
                  <td><span className="activity-date">{formatTimestamp(item.occurred_at)}</span></td>
                  <td><strong>{moduleLabels[item.table_name] ?? item.table_name}</strong></td>
                  <td><span className={`activity-action activity-action-${item.action.toLowerCase()}`}>{actionLabels[item.action]}</span></td>
                  <td><code title={item.record_id}>{item.record_id.slice(0, 8)}</code></td>
                  <td><div className="activity-fields">{item.changed_fields.length ? item.changed_fields.map(fieldLabel).join(", ") : "—"}</div></td>
                  <td>{item.actor_id === currentUserId ? "Admin" : item.actor_id ? "Staf" : "Sistem / QR"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="activity-footnote">Paparan memuatkan sehingga 250 rekod terkini. Log bermula selepas fungsi audit diaktifkan dan bukan rekod sejarah sebelum ini.</p>
    </section>
  );
}
