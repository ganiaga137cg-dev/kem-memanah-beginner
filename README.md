# Kem Memanah Beginner

Aplikasi pengurusan kem memanah untuk peserta baharu. Antara muka utama menggunakan Bahasa Melayu.

## Status pembangunan

**Fasa 1 sedang dibangunkan.** Fungsi yang telah disediakan dalam aplikasi:

- Log masuk staf (emel dan kata laluan)
- Dashboard ringkasan
- Pendaftaran dan senarai kem
- Pangkalan data peserta dengan ID peserta automatik
- Pendaftaran peserta ke dalam kem
- Jadual sesi latihan
- Rekod kehadiran peserta mengikut sesi (simpan automatik)

Modul skor kelayakan, liga ER, ranking dan laporan akan dibina dalam fasa seterusnya.

## Teknologi

- React + Vite + TypeScript
- Supabase PostgreSQL dan Supabase Auth
- GitHub untuk kawalan versi

## Projek berkaitan

- Supabase project: [kem-memanah-beginner](https://supabase.com/dashboard/project/uohrazejfbmmbrzrqwbo)
- API URL: `https://uohrazejfbmmbrzrqwbo.supabase.co`
- Repository: https://github.com/ganiaga137cg-dev/kem-memanah-beginner

## Keperluan

- Node.js 22 atau lebih baharu
- npm

## Jalankan secara tempatan

1. Muat turun repository ini.
2. Pasang dependencies:

   ```bash
   npm install
   ```

3. Salin `.env.example` kepada `.env.local`.
4. Masukkan publishable key projek Supabase pada `VITE_SUPABASE_PUBLISHABLE_KEY`.
5. Jalankan:

   ```bash
   npm run dev
   ```

Untuk semakan sebelum deploy:

```bash
npm run typecheck
npm run build
```

## Pemboleh ubah persekitaran

```bash
VITE_SUPABASE_URL=https://uohrazejfbmmbrzrqwbo.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Gunakan **publishable key** sahaja dalam aplikasi browser. Jangan masukkan `service_role` atau secret key dalam kod frontend atau GitHub.

## Program pada halaman hadapan

- Kem Recurve Siri 1: 8–12 Disember 2026 (rekod program disimpan dalam pangkalan data).
- Kem Recurve Siri 2: Akan datang (paparan placeholder sementara tarikh belum ditetapkan).

## Database — Fasa 1

Jadual berikut telah diwujudkan dalam Supabase:

- `profiles`
- `camps`
- `participants`
- `camp_participants`
- `training_sessions`
- `attendance`

Row Level Security (RLS) diaktifkan untuk semua jadual. Akses data diberikan kepada pengguna yang telah log masuk; tiada akses anonim kepada jadual ini.

ID peserta dijana secara automatik dalam format `KMB-YYYY-00001`.

## Pengurusan akaun

Buat akaun staf melalui Supabase Authentication dan jemput pengguna yang dibenarkan sahaja. Aplikasi ini tidak menyediakan borang pendaftaran awam. Setiap profil baharu bermula dengan akses ditutup (`access_enabled = false`). Selepas akaun dijemput, pentadbir perlu mengaktifkan profil melalui SQL Editor:

```sql
update public.profiles
set access_enabled = true
where id = (
  select id from auth.users where email = 'alamat-emel-staf@contoh.com'
);
```

Semua staf yang telah diaktifkan berkongsi ruang kerja pengurusan yang sama buat masa ini.

## Perancangan modul

1. Dashboard
2. Pengurusan kem dan kumpulan peserta
3. Pangkalan data peserta dan profil
4. Pemarkahan kelayakan (6 anak panah setiap end, 6 end setiap set, 2 set setiap jarak)
5. Kehadiran
6. Liga latihan Elimination Round (Round Robin)
7. Ranking, rekod peribadi, laporan dan analitik

## Keselamatan

- Jangan gunakan secret/service-role key di frontend.
- Jangan aktifkan pendaftaran awam tanpa mengubah polisi akses terlebih dahulu.
- Semak polisi RLS dan Supabase Advisors sebelum pelancaran.
