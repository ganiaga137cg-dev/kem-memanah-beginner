import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "../lib/supabase";

type CampOption = { id: string; camp_name: string };
type AnnouncementCategory = "general" | "schedule" | "urgent" | "equipment";
type CampAnnouncement = {
  id: string;
  camp_id: string;
  title: string;
  message: string;
  category: AnnouncementCategory;
  publish_at: string;
  expires_at: string | null;
  is_published: boolean;
  created_at: string;
  updated_at: string;
};
type AnnouncementForm = {
  title: string;
  message: string;
  category: AnnouncementCategory;
  publish_at: string;
  expires_at: string;
  is_published: boolean;
};
const categoryLabels: Record<AnnouncementCategory, string> = {
  general: "Umum", schedule: "Jadual", urgent: "Penting", equipment: "Peralatan",
};
function localDateTimeInput(value?: string) {
  const date = value ? new Date(value) : new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
function emptyForm(): AnnouncementForm {
  return { title: "", message: "", category: "general", publish_at: localDateTimeInput(), expires_at: "", is_published: false };
}
function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("ms-MY", {
    timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
  }).format(new Date(value));
}
function announcementStatus(item: CampAnnouncement) {
  const now = Date.now();
  if (!item.is_published) return "Draf";
  if (item.expires_at && new Date(item.expires_at).getTime() <= now) return "Tamat tempoh";
  if (new Date(item.publish_at).getTime() > now) return "Dijadualkan";
  return "Diterbitkan";
}
export default function Announcements({ camps, defaultCampId }: { camps: CampOption[]; defaultCampId: string }) {
  const [selectedCampId, setSelectedCampId] = useState(defaultCampId);
  const [items, setItems] = useState<CampAnnouncement[]>([]);
  const [form, setForm] = useState<AnnouncementForm>(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [filter, setFilter] = useState<"all" | "published" | "draft">("all");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (defaultCampId) setSelectedCampId(defaultCampId);
  }, [defaultCampId]);

  useEffect(() => {
    let active = true;
    async function loadAnnouncements() {
      if (!supabase || !selectedCampId) {
        setItems([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError("");
      const { data, error: requestError } = await supabase.from("camp_announcements")
        .select("id,camp_id,title,message,category,publish_at,expires_at,is_published,created_at,updated_at")
        .eq("camp_id", selectedCampId).order("publish_at", { ascending: false });
      if (!active) return;
      if (requestError) {
        setError("Pengumuman tidak dapat dimuatkan: " + requestError.message);
        setItems([]);
      } else {
        setItems((data ?? []) as CampAnnouncement[]);
      }
      setLoading(false);
    }
    void loadAnnouncements();
    return () => { active = false; };
  }, [selectedCampId]);

  const visibleItems = useMemo(() => items.filter((item) => {
    if (filter === "published") return item.is_published;
    if (filter === "draft") return !item.is_published;
    return true;
  }), [items, filter]);

  function resetForm() {
    setForm(emptyForm());
    setEditingId("");
  }
  function editAnnouncement(item: CampAnnouncement) {
    setEditingId(item.id);
    setForm({
      title: item.title, message: item.message, category: item.category,
      publish_at: localDateTimeInput(item.publish_at),
      expires_at: item.expires_at ? localDateTimeInput(item.expires_at) : "",
      is_published: item.is_published,
    });
    setNotice("");
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveAnnouncement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !selectedCampId || saving) return;
    const title = form.title.trim();
    const message = form.message.trim();
    if (!title || title.length > 160 || !message || message.length > 4000) {
      setError("Tajuk mesti 1–160 aksara dan kandungan mesti 1–4,000 aksara.");
      return;
    }
    if (!form.publish_at) {
      setError("Tetapkan tarikh dan masa penerbitan.");
      return;
    }
    const publishAt = new Date(form.publish_at);
    const expiresAt = form.expires_at ? new Date(form.expires_at) : null;
    if (!Number.isFinite(publishAt.getTime()) || (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt <= publishAt))) {
      setError("Tarikh tamat mesti selepas tarikh penerbitan.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setSaving(false);
      setError("Sesi staf tidak sah. Log masuk semula dan cuba lagi.");
      return;
    }
    const values = {
      title, message, category: form.category,
      publish_at: publishAt.toISOString(),
      expires_at: expiresAt?.toISOString() ?? null,
      is_published: form.is_published,
      updated_at: new Date().toISOString(),
    };
    const result = editingId
      ? await supabase.from("camp_announcements").update(values).eq("id", editingId).eq("camp_id", selectedCampId).select("id").maybeSingle()
      : await supabase.from("camp_announcements").insert({
          ...values, camp_id: selectedCampId, created_by: userData.user.id,
        }).select("id").maybeSingle();
    if (result.error || !result.data) {
      setSaving(false);
      setError("Pengumuman tidak berjaya disimpan: " + (result.error?.message ?? "Rekod tidak dijumpai."));
      return;
    }
    setSaving(false);
    setNotice(form.is_published ? "Pengumuman berjaya disimpan untuk penerbitan." : "Draf pengumuman berjaya disimpan.");
    resetForm();
    const { data, error: reloadError } = await supabase.from("camp_announcements")
      .select("id,camp_id,title,message,category,publish_at,expires_at,is_published,created_at,updated_at")
      .eq("camp_id", selectedCampId).order("publish_at", { ascending: false });
    if (reloadError) setError("Pengumuman disimpan tetapi senarai gagal dikemas kini: " + reloadError.message);
    else setItems((data ?? []) as CampAnnouncement[]);
  }

  async function togglePublished(item: CampAnnouncement) {
    if (!supabase || busyId) return;
    setBusyId(item.id);
    setError("");
    setNotice("");
    const nextValue = !item.is_published;
    const { error: updateError } = await supabase.from("camp_announcements")
      .update({ is_published: nextValue, updated_at: new Date().toISOString() })
      .eq("id", item.id).eq("camp_id", selectedCampId);
    setBusyId("");
    if (updateError) {
      setError("Status penerbitan tidak berjaya dikemas kini: " + updateError.message);
      return;
    }
    setItems((current) => current.map((entry) => entry.id === item.id
      ? { ...entry, is_published: nextValue, updated_at: new Date().toISOString() }
      : entry));
    setNotice(nextValue ? "Pengumuman diterbitkan." : "Pengumuman ditukar kepada draf.");
  }

  if (!camps.length) {
    return <section className="announcement-module"><div className="announcement-empty"><strong>Tiada kem tersedia</strong><p>Daftar kem terlebih dahulu sebelum mengurus pengumuman.</p></div></section>;
  }
  return (
    <section className="announcement-module">
      <div className="announcement-toolbar">
        <div><span className="eyebrow">HEBAHAN RASMI KEM</span><h2>Pengumuman & Makluman</h2><p>Hebahan diterbitkan akan dipaparkan pada portal QR peserta kem yang dipilih.</p></div>
        <label className="announcement-camp-picker"><span>Pilih kem</span>
          <select value={selectedCampId} onChange={(event) => { setSelectedCampId(event.target.value); resetForm(); setNotice(""); }}>
            {camps.map((camp) => <option key={camp.id} value={camp.id}>{camp.camp_name}</option>)}
          </select>
        </label>
      </div>
      {notice && <div className="announcement-feedback announcement-feedback-success" role="status">{notice}</div>}
      {error && <div className="announcement-feedback announcement-feedback-error" role="alert">{error}</div>}
      <div className="announcement-layout">
        <form className="announcement-form-card" onSubmit={saveAnnouncement}>
          <div className="announcement-card-heading">
            <div><span className="eyebrow">{editingId ? "KEMAS KINI HEBAHAN" : "HEBAHAN BAHARU"}</span><h3>{editingId ? "Sunting pengumuman" : "Cipta pengumuman"}</h3></div>
            {editingId && <button className="announcement-text-button" type="button" onClick={resetForm}>Batal suntingan</button>}
          </div>
          <label><span>Tajuk pengumuman</span>
            <input value={form.title} maxLength={160} required placeholder="Contoh: Perubahan masa latihan petang" onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} />
          </label>
          <label><span>Kandungan</span>
            <textarea value={form.message} maxLength={4000} required rows={6} placeholder="Tulis maklumat yang perlu diketahui peserta…" onChange={(event) => setForm((current) => ({ ...current, message: event.target.value }))} />
            <small className="announcement-character-count">{form.message.length}/4,000 aksara</small>
          </label>
          <div className="announcement-form-grid">
            <label><span>Kategori</span>
              <select value={form.category} onChange={(event) => setForm((current) => ({ ...current, category: event.target.value as AnnouncementCategory }))}>
                {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label><span>Tarikh & masa terbit</span>
              <input type="datetime-local" value={form.publish_at} required onChange={(event) => setForm((current) => ({ ...current, publish_at: event.target.value }))} />
            </label>
            <label className="announcement-expiry-field"><span>Tarikh tamat (pilihan)</span>
              <input type="datetime-local" value={form.expires_at} onChange={(event) => setForm((current) => ({ ...current, expires_at: event.target.value }))} />
            </label>
          </div>
          <label className="announcement-publish-check">
            <input type="checkbox" checked={form.is_published} onChange={(event) => setForm((current) => ({ ...current, is_published: event.target.checked }))} />
            <span>Terbitkan mengikut tarikh dan masa yang ditetapkan</span>
          </label>
          <div className="announcement-form-actions">
            <button className="primary-button" type="submit" disabled={saving}>{saving ? "Menyimpan…" : editingId ? "Simpan perubahan" : "Simpan pengumuman"}</button>
            {!editingId && <button className="secondary-button" type="button" onClick={resetForm}>Kosongkan</button>}
          </div>
          <p className="announcement-form-note">Draf tidak kelihatan kepada peserta. Pengumuman terjadual muncul secara automatik apabila tiba waktu penerbitan.</p>
        </form>
        <div className="announcement-list-card">
          <div className="announcement-card-heading">
            <div><span className="eyebrow">PUSAT MAKLUMAN</span><h3>Senarai pengumuman</h3></div>
            <span className="announcement-total">{items.length}</span>
          </div>
          <div className="announcement-filter-tabs" aria-label="Tapis pengumuman">
            <button type="button" className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>Semua</button>
            <button type="button" className={filter === "published" ? "active" : ""} onClick={() => setFilter("published")}>Diterbitkan</button>
            <button type="button" className={filter === "draft" ? "active" : ""} onClick={() => setFilter("draft")}>Draf</button>
          </div>
          {loading ? <div className="announcement-empty">Memuatkan pengumuman…</div> : visibleItems.length === 0 ? (
            <div className="announcement-empty"><strong>Belum ada pengumuman</strong><p>Cipta hebahan pertama untuk kem ini.</p></div>
          ) : (
            <div className="announcement-list">
              {visibleItems.map((item) => {
                const status = announcementStatus(item);
                const statusClass = status === "Draf" ? "draft" : status === "Dijadualkan" ? "scheduled" : status === "Tamat tempoh" ? "expired" : "published";
                return <article className={"announcement-item announcement-item-" + item.category} key={item.id}>
                  <div className="announcement-item-top">
                    <span className={"announcement-status announcement-status-" + statusClass}>{status}</span>
                    <span className="announcement-category">{categoryLabels[item.category]}</span>
                  </div>
                  <h4>{item.title}</h4>
                  <p className="announcement-message">{item.message}</p>
                  <div className="announcement-meta"><span>Terbit: {formatDateTime(item.publish_at)}</span>{item.expires_at && <span>Tamat: {formatDateTime(item.expires_at)}</span>}</div>
                  <div className="announcement-item-actions">
                    <button type="button" className="secondary-button" onClick={() => editAnnouncement(item)}>Sunting</button>
                    <button type="button" className={item.is_published ? "subtle-button" : "primary-button"} disabled={busyId === item.id} onClick={() => void togglePublished(item)}>
                      {busyId === item.id ? "Mengemas kini…" : item.is_published ? "Jadikan draf" : "Terbitkan"}
                    </button>
                  </div>
                </article>;
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
