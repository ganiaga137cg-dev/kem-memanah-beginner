import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

type CampOption = { id: string; camp_name: string };
type SettingsProps = {
  user: User;
  accessEnabled: boolean;
  camps: CampOption[];
  defaultCampId: string;
};

type CheckinForm = {
  center_lat: string;
  center_lng: string;
  radius_m: string;
  max_accuracy_m: string;
  window_before_minutes: string;
  window_after_minutes: string;
  coordinate_note: string;
};

type MeritForm = {
  daily_arrow_target: string;
  arrows_target_points: string;
  arrows_below_points: string;
  late_penalty: string;
};

const emptyCheckin: CheckinForm = {
  center_lat: "",
  center_lng: "",
  radius_m: "150",
  max_accuracy_m: "50",
  window_before_minutes: "30",
  window_after_minutes: "120",
  coordinate_note: "",
};

const defaultMerit: MeritForm = {
  daily_arrow_target: "250",
  arrows_target_points: "1",
  arrows_below_points: "-1",
  late_penalty: "-1",
};

function toInteger(value: string) {
  return Number.parseInt(value, 10);
}

export default function Settings({ user, accessEnabled, camps, defaultCampId }: SettingsProps) {
  const [displayName, setDisplayName] = useState("");
  const [savedName, setSavedName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [selectedCampId, setSelectedCampId] = useState(defaultCampId);
  const [checkinForm, setCheckinForm] = useState<CheckinForm>(emptyCheckin);
  const [meritForm, setMeritForm] = useState<MeritForm>(defaultMerit);
  const [loadingCampSettings, setLoadingCampSettings] = useState(false);
  const [savingCheckin, setSavingCheckin] = useState(false);
  const [savingMerit, setSavingMerit] = useState(false);
  const [hasCheckinConfig, setHasCheckinConfig] = useState(false);
  const [hasMeritConfig, setHasMeritConfig] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      if (!supabase) {
        if (active) {
          setFeedback({ type: "error", text: "Sambungan sistem belum dikonfigurasi." });
          setLoadingProfile(false);
        }
        return;
      }

      const { data, error } = await supabase
        .from("profiles")
        .select("display_name")
        .eq("id", user.id)
        .maybeSingle();

      if (!active) return;
      if (error) {
        setFeedback({ type: "error", text: `Gagal memuatkan profil: ${error.message}` });
      } else {
        const name = data?.display_name ?? "";
        setDisplayName(name);
        setSavedName(name);
      }
      setLoadingProfile(false);
    }

    void loadProfile();
    return () => { active = false; };
  }, [user.id]);

  useEffect(() => {
    let active = true;

    async function loadCampSettings() {
      if (!supabase || !selectedCampId) {
        setCheckinForm(emptyCheckin);
        setMeritForm(defaultMerit);
        setHasCheckinConfig(false);
        setHasMeritConfig(false);
        return;
      }
      setLoadingCampSettings(true);
      setFeedback(null);
      const [checkinResult, meritResult] = await Promise.all([
        supabase.from("camp_checkin_config")
          .select("center_lat,center_lng,radius_m,max_accuracy_m,window_before_minutes,window_after_minutes,timezone,coordinate_note")
          .eq("camp_id", selectedCampId)
          .maybeSingle(),
        supabase.from("camp_merit_rules")
          .select("daily_arrow_target,arrows_target_points,arrows_below_points,late_penalty")
          .eq("camp_id", selectedCampId)
          .maybeSingle(),
      ]);
      if (!active) return;
      if (checkinResult.error) {
        setFeedback({ type: "error", text: `Gagal memuatkan tetapan QR: ${checkinResult.error.message}` });
      } else if (checkinResult.data) {
        const row = checkinResult.data;
        setCheckinForm({
          center_lat: String(row.center_lat),
          center_lng: String(row.center_lng),
          radius_m: String(row.radius_m),
          max_accuracy_m: String(row.max_accuracy_m),
          window_before_minutes: String(row.window_before_minutes),
          window_after_minutes: String(row.window_after_minutes),
          coordinate_note: row.coordinate_note ?? "",
        });
        setHasCheckinConfig(true);
      } else {
        setCheckinForm(emptyCheckin);
        setHasCheckinConfig(false);
      }

      if (meritResult.error) {
        setFeedback({ type: "error", text: `Gagal memuatkan peraturan merit: ${meritResult.error.message}` });
      } else if (meritResult.data) {
        const row = meritResult.data;
        setMeritForm({
          daily_arrow_target: String(row.daily_arrow_target),
          arrows_target_points: String(row.arrows_target_points),
          arrows_below_points: String(row.arrows_below_points),
          late_penalty: String(row.late_penalty),
        });
        setHasMeritConfig(true);
      } else {
        setMeritForm(defaultMerit);
        setHasMeritConfig(false);
      }
      setLoadingCampSettings(false);
    }

    void loadCampSettings();
    return () => { active = false; };
  }, [selectedCampId]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const cleanName = displayName.trim();
    if (!cleanName) {
      setFeedback({ type: "error", text: "Nama paparan tidak boleh kosong." });
      return;
    }
    setSavingProfile(true);
    setFeedback(null);
    const { error } = await supabase
      .from("profiles")
      .update({ display_name: cleanName, updated_at: new Date().toISOString() })
      .eq("id", user.id);
    setSavingProfile(false);

    if (error) {
      setFeedback({ type: "error", text: `Nama profil tidak berjaya dikemas kini: ${error.message}` });
      return;
    }
    setDisplayName(cleanName);
    setSavedName(cleanName);
    setFeedback({ type: "success", text: "Profil berjaya dikemas kini." });
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    if (newPassword.length < 8) {
      setFeedback({ type: "error", text: "Kata laluan baharu mesti sekurang-kurangnya 8 aksara." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: "error", text: "Pengesahan kata laluan tidak sepadan." });
      return;
    }

    setSavingPassword(true);
    setFeedback(null);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setSavingPassword(false);
    if (error) {
      setFeedback({ type: "error", text: `Kata laluan tidak berjaya ditukar: ${error.message}` });
      return;
    }
    setNewPassword("");
    setConfirmPassword("");
    setFeedback({ type: "success", text: "Kata laluan berjaya ditukar." });
  }

  async function saveCheckinConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !selectedCampId) return;
    const latitude = Number(checkinForm.center_lat);
    const longitude = Number(checkinForm.center_lng);
    const radius = toInteger(checkinForm.radius_m);
    const accuracy = toInteger(checkinForm.max_accuracy_m);
    const before = toInteger(checkinForm.window_before_minutes);
    const after = toInteger(checkinForm.window_after_minutes);

    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      setFeedback({ type: "error", text: "Masukkan koordinat GPS yang sah untuk pusat lokasi kem." });
      return;
    }
    if (!Number.isInteger(radius) || radius < 10 || radius > 2000 ||
        !Number.isInteger(accuracy) || accuracy < 5 || accuracy > 200 ||
        !Number.isInteger(before) || before < 0 || before > 240 ||
        !Number.isInteger(after) || after < 0 || after > 720) {
      setFeedback({ type: "error", text: "Semak julat radius, ketepatan GPS dan tempoh pengesahan." });
      return;
    }

    setSavingCheckin(true);
    setFeedback(null);
    const { error } = await supabase.from("camp_checkin_config").upsert({
      camp_id: selectedCampId,
      center_lat: latitude,
      center_lng: longitude,
      radius_m: radius,
      max_accuracy_m: accuracy,
      window_before_minutes: before,
      window_after_minutes: after,
      timezone: "Asia/Kuala_Lumpur",
      coordinate_note: checkinForm.coordinate_note.trim() || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "camp_id" });
    setSavingCheckin(false);

    if (error) {
      setFeedback({ type: "error", text: `Tetapan QR tidak berjaya disimpan: ${error.message}` });
      return;
    }
    setHasCheckinConfig(true);
    setFeedback({ type: "success", text: "Tetapan lokasi dan pengesahan QR berjaya disimpan." });
  }

  async function saveMeritRules(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !selectedCampId) return;
    const target = toInteger(meritForm.daily_arrow_target);
    const targetPoints = toInteger(meritForm.arrows_target_points);
    const belowPoints = toInteger(meritForm.arrows_below_points);
    const latePenalty = toInteger(meritForm.late_penalty);
    if (!Number.isInteger(target) || target < 1 || target > 10000 ||
        !Number.isInteger(targetPoints) || targetPoints < -100 || targetPoints > 100 ||
        !Number.isInteger(belowPoints) || belowPoints < -100 || belowPoints > 100 ||
        !Number.isInteger(latePenalty) || latePenalty < -100 || latePenalty > 0) {
      setFeedback({ type: "error", text: "Semak sasaran anak panah dan julat mata merit yang dibenarkan." });
      return;
    }

    setSavingMerit(true);
    setFeedback(null);
    const { error } = await supabase.from("camp_merit_rules").upsert({
      camp_id: selectedCampId,
      daily_arrow_target: target,
      arrows_target_points: targetPoints,
      arrows_below_points: belowPoints,
      late_penalty: latePenalty,
      updated_at: new Date().toISOString(),
    }, { onConflict: "camp_id" });
    setSavingMerit(false);

    if (error) {
      setFeedback({ type: "error", text: `Peraturan mata merit tidak berjaya disimpan: ${error.message}` });
      return;
    }
    setHasMeritConfig(true);
    setFeedback({ type: "success", text: "Peraturan mata merit berjaya disimpan." });
  }

  const selectedCamp = camps.find((camp) => camp.id === selectedCampId);

  return (
    <section className="settings-module">
      <div className="settings-intro">
        <div>
          <div className="eyebrow">AKAUN, KESELAMATAN & KONFIGURASI</div>
          <h2>Tetapan sistem dan kem</h2>
          <p>Urus profil Admin, keselamatan kata laluan dan peraturan operasi setiap kem.</p>
        </div>
        <div className="settings-access-pill">
          <span className={accessEnabled ? "settings-access-dot active" : "settings-access-dot"} />
          <span>{accessEnabled ? "Akses sistem aktif" : "Akses sistem belum aktif"}</span>
        </div>
      </div>

      {feedback && (
        <div className={`settings-feedback settings-feedback-${feedback.type}`} role="status">
          {feedback.text}
          <button type="button" aria-label="Tutup notis" onClick={() => setFeedback(null)}>×</button>
        </div>
      )}

      <div className="settings-grid">
        <section className="settings-card">
          <header className="settings-card-heading">
            <div className="settings-avatar">{(displayName || "A").trim().charAt(0).toUpperCase()}</div>
            <div>
              <div className="eyebrow">PROFIL PERIBADI</div>
              <h3>Maklumat akaun Admin</h3>
            </div>
          </header>
          <form className="settings-form" onSubmit={saveProfile}>
            <label>
              Nama paparan
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Masukkan nama paparan"
                maxLength={80}
                required
                disabled={loadingProfile || savingProfile}
              />
            </label>
            <p className="settings-security-note">Akaun Admin menggunakan log masuk kata laluan sahaja. Pengenalan dalaman akaun diuruskan oleh sistem dan tidak perlu dimasukkan semasa log masuk.</p>
            <div className="settings-form-actions">
              <button className="primary-button" type="submit" disabled={loadingProfile || savingProfile || !displayName.trim() || displayName.trim() === savedName}>
                {loadingProfile ? "Memuatkan…" : savingProfile ? "Menyimpan…" : "Simpan profil"}
              </button>
            </div>
          </form>
        </section>

        <section className="settings-card">
          <header className="settings-card-heading">
            <div className="settings-security-icon">⌑</div>
            <div>
              <div className="eyebrow">KESELAMATAN</div>
              <h3>Tukar kata laluan</h3>
            </div>
          </header>
          <form className="settings-form" onSubmit={changePassword}>
            <label>
              Kata laluan baharu
              <input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="Sekurang-kurangnya 8 aksara"
                autoComplete="new-password"
                minLength={8}
                required
                disabled={savingPassword}
              />
            </label>
            <label>
              Sahkan kata laluan baharu
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Masukkan semula kata laluan"
                autoComplete="new-password"
                minLength={8}
                required
                disabled={savingPassword}
              />
            </label>
            <p className="settings-security-note">Gunakan kata laluan yang unik dan sukar diteka. Jangan kongsi kata laluan dengan pengguna lain.</p>
            <div className="settings-form-actions">
              <button className="primary-button" type="submit" disabled={savingPassword || !newPassword || !confirmPassword}>
                {savingPassword ? "Mengemas kini…" : "Tukar kata laluan"}
              </button>
            </div>
          </form>
        </section>

        <section className="settings-card settings-account-card">
          <div className="eyebrow">STATUS AKAUN</div>
          <h3>Akses ke sistem KASS Kem</h3>
          <div className="settings-account-row">
            <span>Status pengesahan</span>
            <strong>{user.email_confirmed_at ? "E-mel disahkan" : "Belum disahkan"}</strong>
          </div>
          <div className="settings-account-row">
            <span>Status akses staf</span>
            <strong className={accessEnabled ? "settings-status-enabled" : "settings-status-disabled"}>{accessEnabled ? "Dibenarkan" : "Tidak dibenarkan"}</strong>
          </div>
          <div className="settings-account-row">
            <span>Kaedah log masuk</span>
            <strong>Kata laluan sahaja</strong>
          </div>
          <p className="settings-security-note">Status akses ditetapkan oleh pentadbir. Tetapan ini hanya membolehkan anda mengurus profil dan kata laluan sendiri.</p>
        </section>
      </div>

      <section className="settings-camp-section">
        <header className="settings-camp-heading">
          <div>
            <div className="eyebrow">KONFIGURASI OPERASI</div>
            <h2>Tetapan mengikut kem</h2>
            <p>Perubahan disimpan berasingan untuk setiap siri kem yang dipilih.</p>
          </div>
          <label className="settings-camp-picker">
            Pilih kem
            <select value={selectedCampId} onChange={(event) => setSelectedCampId(event.target.value)} disabled={camps.length === 0}>
              {camps.length === 0 ? <option value="">Tiada kem didaftarkan</option> : null}
              {camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}
            </select>
          </label>
        </header>

        {!selectedCamp ? (
          <div className="settings-no-camp">Daftarkan sekurang-kurangnya satu kem sebelum mengurus konfigurasi operasi.</div>
        ) : (
          <>
            <div className="settings-selected-camp">
              <strong>{selectedCamp.camp_name}</strong>
              <span>{hasCheckinConfig ? "Konfigurasi lokasi QR tersedia" : "Konfigurasi lokasi QR belum disediakan"}</span>
              <span>{hasMeritConfig ? "Peraturan merit tersedia" : "Peraturan merit menggunakan nilai lalai sehingga disimpan"}</span>
            </div>

            {loadingCampSettings ? (
              <div className="settings-no-camp">Memuatkan tetapan kem…</div>
            ) : (
              <div className="settings-camp-grid">
                <section className="settings-card settings-config-card">
                  <header className="settings-card-heading">
                    <div className="settings-config-icon">⌖</div>
                    <div>
                      <div className="eyebrow">PENGESAHAN KEHADIRAN</div>
                      <h3>Lokasi dan geofence QR</h3>
                    </div>
                  </header>
                  <form className="settings-form" onSubmit={saveCheckinConfig}>
                    <div className="settings-coordinate-grid">
                      <label>
                        Latitud pusat lokasi
                        <input type="number" step="any" min="-90" max="90" required value={checkinForm.center_lat} onChange={(event) => setCheckinForm({ ...checkinForm, center_lat: event.target.value })} placeholder="Contoh: 6.330429" />
                      </label>
                      <label>
                        Longitud pusat lokasi
                        <input type="number" step="any" min="-180" max="180" required value={checkinForm.center_lng} onChange={(event) => setCheckinForm({ ...checkinForm, center_lng: event.target.value })} placeholder="Contoh: 100.344428" />
                      </label>
                    </div>
                    <div className="settings-coordinate-grid">
                      <label>
                        Radius pengesahan (meter)
                        <input type="number" min="10" max="2000" step="1" required value={checkinForm.radius_m} onChange={(event) => setCheckinForm({ ...checkinForm, radius_m: event.target.value })} />
                      </label>
                      <label>
                        Ketepatan GPS maksimum (meter)
                        <input type="number" min="5" max="200" step="1" required value={checkinForm.max_accuracy_m} onChange={(event) => setCheckinForm({ ...checkinForm, max_accuracy_m: event.target.value })} />
                      </label>
                    </div>
                    <div className="settings-coordinate-grid">
                      <label>
                        Buka sebelum sesi (minit)
                        <input type="number" min="0" max="240" step="1" required value={checkinForm.window_before_minutes} onChange={(event) => setCheckinForm({ ...checkinForm, window_before_minutes: event.target.value })} />
                      </label>
                      <label>
                        Tutup selepas sesi bermula (minit)
                        <input type="number" min="0" max="720" step="1" required value={checkinForm.window_after_minutes} onChange={(event) => setCheckinForm({ ...checkinForm, window_after_minutes: event.target.value })} />
                      </label>
                    </div>
                    <label className="settings-full-label">
                      Catatan lokasi
                      <input maxLength={240} value={checkinForm.coordinate_note} onChange={(event) => setCheckinForm({ ...checkinForm, coordinate_note: event.target.value })} placeholder="Contoh: Titik pusat gelanggang utama" />
                    </label>
                    <div className="settings-timezone-note">Zon masa operasi: <strong>Asia/Kuala_Lumpur (Malaysia)</strong></div>
                    <p className="settings-security-note">Perubahan lokasi, radius dan masa check-in digunakan terus oleh sistem QR untuk kem yang dipilih.</p>
                    <div className="settings-form-actions">
                      <button className="primary-button" type="submit" disabled={savingCheckin || loadingCampSettings || !checkinForm.center_lat || !checkinForm.center_lng}>
                        {savingCheckin ? "Menyimpan…" : "Simpan tetapan QR"}
                      </button>
                    </div>
                  </form>
                </section>

                <section className="settings-card settings-config-card">
                  <header className="settings-card-heading">
                    <div className="settings-merit-icon">✦</div>
                    <div>
                      <div className="eyebrow">SISTEM GANJARAN</div>
                      <h3>Peraturan mata merit</h3>
                    </div>
                  </header>
                  <form className="settings-form" onSubmit={saveMeritRules}>
                    <label>
                      Sasaran anak panah harian
                      <input type="number" min="1" max="10000" step="1" required value={meritForm.daily_arrow_target} onChange={(event) => setMeritForm({ ...meritForm, daily_arrow_target: event.target.value })} />
                      <small>Jumlah minimum anak panah untuk mencapai sasaran harian.</small>
                    </label>
                    <div className="settings-coordinate-grid">
                      <label>
                        Mata apabila capai sasaran
                        <input type="number" min="-100" max="100" step="1" required value={meritForm.arrows_target_points} onChange={(event) => setMeritForm({ ...meritForm, arrows_target_points: event.target.value })} />
                      </label>
                      <label>
                        Mata jika bawah sasaran
                        <input type="number" min="-100" max="100" step="1" required value={meritForm.arrows_below_points} onChange={(event) => setMeritForm({ ...meritForm, arrows_below_points: event.target.value })} />
                      </label>
                    </div>
                    <label>
                      Penalti mata kerana lewat
                      <input type="number" min="-100" max="0" step="1" required value={meritForm.late_penalty} onChange={(event) => setMeritForm({ ...meritForm, late_penalty: event.target.value })} />
                      <small>Digunakan apabila status kehadiran peserta direkodkan sebagai lewat.</small>
                    </label>
                    <div className="settings-merit-preview">
                      <span>Contoh: capai sasaran</span><strong>{meritForm.arrows_target_points || "0"} mata</strong>
                      <span>Contoh: bawah sasaran</span><strong>{meritForm.arrows_below_points || "0"} mata</strong>
                      <span>Contoh: lewat hadir</span><strong>{meritForm.late_penalty || "0"} mata</strong>
                    </div>
                    <p className="settings-security-note">Peraturan merit dikira semula apabila rekod anak panah atau kehadiran disahkan atau dikemas kini. Rekod lama tidak berubah secara automatik hanya kerana tetapan ditukar.</p>
                    <div className="settings-form-actions">
                      <button className="primary-button" type="submit" disabled={savingMerit || loadingCampSettings}>
                        {savingMerit ? "Menyimpan…" : "Simpan peraturan merit"}
                      </button>
                    </div>
                  </form>
                </section>
              </div>
            )}
          </>
        )}
      </section>
    </section>
  );
}
