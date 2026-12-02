import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

type SettingsProps = {
  user: User;
  accessEnabled: boolean;
};

export default function Settings({ user, accessEnabled }: SettingsProps) {
  const [displayName, setDisplayName] = useState("");
  const [savedName, setSavedName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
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

  return (
    <section className="settings-module">
      <div className="settings-intro">
        <div>
          <div className="eyebrow">AKAUN & KESELAMATAN</div>
          <h2>Tetapan akaun staf</h2>
          <p>Kemaskini maklumat profil dan lindungi akaun yang digunakan untuk mengurus kem.</p>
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
            <div className="settings-avatar">{(displayName || user.email || "S").trim().charAt(0).toUpperCase()}</div>
            <div>
              <div className="eyebrow">PROFIL PERIBADI</div>
              <h3>Maklumat staf</h3>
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
            <label>
              E-mel akaun
              <input value={user.email ?? ""} readOnly disabled />
              <small>E-mel ini digunakan untuk log masuk. Perubahan e-mel belum disediakan di modul ini.</small>
            </label>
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
            <strong>E-mel dan kata laluan</strong>
          </div>
          <p className="settings-security-note">Status akses ditetapkan oleh pentadbir. Tetapan ini hanya membolehkan anda mengurus profil dan kata laluan sendiri.</p>
        </section>
      </div>
    </section>
  );
}
