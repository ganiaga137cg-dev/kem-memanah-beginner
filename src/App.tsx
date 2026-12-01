import { isSupabaseConfigured } from "./lib/supabase";

const modules = [
  { number: "01", title: "Pengurusan Kem", description: "Daftar dan urus setiap siri kem memanah.", status: "Asas modul" },
  { number: "02", title: "Peserta", description: "Profil, maklumat sekolah dan rekod peserta.", status: "Asas modul" },
  { number: "03", title: "Skor Kelayakan", description: "Rekod skor mengikut jarak, set dan end.", status: "Akan dibina" },
  { number: "04", title: "Kehadiran", description: "Pantau kehadiran peserta sepanjang kem.", status: "Akan dibina" },
  { number: "05", title: "Liga ER", description: "Urus perlawanan latihan format semua lawan semua.", status: "Akan dibina" },
  { number: "06", title: "Ranking & Laporan", description: "Kedudukan, rekod peribadi dan rumusan prestasi.", status: "Akan dibina" },
];

function App() {
  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">KB</div>
          <div>
            <strong>KEM MEMANAH</strong>
            <span>BEGINNER</span>
          </div>
        </div>

        <div className="nav-label">MENU UTAMA</div>
        <nav className="navigation" aria-label="Menu utama">
          <a className="nav-link active" href="#dashboard"><span>▦</span> Papan Pemuka</a>
          <a className="nav-link" href="#modul"><span>◎</span> Modul Sistem</a>
          <a className="nav-link" href="#status"><span>⚙</span> Tetapan Sistem</a>
        </nav>

        <div className="sidebar-footer">
          <span className="status-dot" />
          <span>Versi pembangunan 0.1</span>
        </div>
      </aside>

      <section className="main-panel" id="dashboard">
        <header className="topbar">
          <div>
            <div className="eyebrow">SISTEM PENGURUSAN LATIHAN</div>
            <h1>Papan Pemuka</h1>
          </div>
          <div className="topbar-right">
            <span className={isSupabaseConfigured ? "connection connected" : "connection pending"}>
              <span className="status-dot" />
              {isSupabaseConfigured ? "Supabase dikonfigurasi" : "Supabase belum disambungkan"}
            </span>
            <div className="user-avatar" aria-label="Pengguna">A</div>
          </div>
        </header>

        <section className="welcome-card">
          <div className="welcome-copy">
            <div className="welcome-tag">PLATFORM PENGURUSAN KEM</div>
            <h2>Asas yang kukuh untuk<br />melahirkan pemanah baharu.</h2>
            <p>Urus peserta, rekod latihan dan pantau perkembangan pemanah dalam satu sistem.</p>
            <a className="primary-link" href="#modul">Lihat modul sistem <span>→</span></a>
          </div>
          <div className="target-art" aria-hidden="true">
            <div className="target-ring ring-one"><div className="target-ring ring-two"><div className="target-ring ring-three"><div className="target-center" /></div></div></div>
            <div className="arrow-line" />
          </div>
          <div className="welcome-index">01 / 06</div>
        </section>

        <section className="section-heading" id="modul">
          <div>
            <div className="eyebrow">RUANG KERJA</div>
            <h2>Modul utama</h2>
          </div>
          <span className="module-count">06 MODUL DIRANCANG</span>
        </section>

        <section className="module-grid">
          {modules.map((module) => (
            <article className="module-card" key={module.number}>
              <div className="module-card-top">
                <span className="module-number">{module.number}</span>
                <span className="module-arrow">↗</span>
              </div>
              <h3>{module.title}</h3>
              <p>{module.description}</p>
              <div className="module-status"><span className="status-dot" />{module.status}</div>
            </article>
          ))}
        </section>

        <section className="system-note" id="status">
          <div className="note-icon">i</div>
          <div>
            <strong>Ruang kerja sedang dibangunkan</strong>
            <p>Ini ialah rangka awal aplikasi. Fungsi log masuk, pangkalan data dan modul pengurusan akan diaktifkan secara berperingkat.</p>
          </div>
        </section>

        <footer className="page-footer">
          <span>KEM MEMANAH BEGINNER</span>
          <span>DIBANGUNKAN UNTUK PENGURUSAN LATIHAN MEMANAH</span>
        </footer>
      </section>
    </main>
  );
}

export default App;
