# Kem Memanah Beginner

Sistem pengurusan kem memanah untuk peserta baharu. Antara muka utama menggunakan Bahasa Melayu.

## Teknologi

- React + Vite + TypeScript
- Supabase (PostgreSQL, Auth dan Row Level Security)
- Tailwind/CSS untuk antaramuka
- GitHub untuk kawalan versi

## Keperluan

- Node.js 20 atau lebih baharu
- npm

## Jalankan secara tempatan

```bash
npm install
cp .env.example .env
npm run dev
```

Kemudian isi `.env` dengan URL projek Supabase dan **publishable key** projek baharu. Jangan letakkan `service_role` atau secret key dalam aplikasi frontend.

## Modul dirancang

1. Papan pemuka
2. Pengurusan kem
3. Pangkalan data peserta dan profil
4. Skor kelayakan (jarak boleh ditetapkan; 6 anak panah setiap end, 6 end setiap set, 2 set setiap jarak)
5. Kehadiran
6. Liga latihan Elimination Round (format Round Robin)
7. Ranking, rekod peribadi dan laporan

## Status

Fasa 0: rangka aplikasi dan sambungan asas disediakan. Skema pangkalan data, autentikasi, polisi RLS dan modul operasi akan dibangunkan secara berperingkat.

## Projek Supabase

Project ref: `uohrazejfbmmbrzrqwbo`

Dashboard: https://supabase.com/dashboard/project/uohrazejfbmmbrzrqwbo
