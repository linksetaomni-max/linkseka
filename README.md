# LINKSENKA Omnichat

Dashboard layanan WhatsApp dengan mode balasan manual atau Gemini AI, knowledge umum dan per akun, serta akses administrator/agen yang dibatasi per akun.

## Jalankan lokal

Prasyarat: Node.js 20+, PostgreSQL 14+, dan koneksi internet untuk Gemini serta WhatsApp.

1. Salin `.env.example` menjadi `.env`.
2. Isi `DATABASE_URL`, `SESSION_SECRET`, `NEXADESK_SETUP_TOKEN`, dan `GEMINI_API_KEY`. Buat secret acak terpisah untuk sesi dan setup; jangan membagikan `.env`.
3. Jalankan:

   ```powershell
   npm install
   npm run migrate
   npm run dev
   ```

4. Buka `http://localhost:5173`, buat administrator pertama dengan setup token, lalu hubungkan nomor melalui QR.

## Aplikasi Windows dan Android

EXE dan APK adalah klien online yang membuka workspace Railway; keduanya tidak membawa database, API key, atau sesi WhatsApp lokal. Koneksi internet dan akun LINKSENKA tetap diperlukan.

- Windows x64 installer EXE: `npm run package:windows` (hasil di `release/`). Jalankan installer satu kali; aplikasi akan tetap terpasang dan bisa dibuka lagi dari shortcut desktop atau menu Start.
- Android debug APK: dibangun oleh workflow **Package apps** di GitHub Actions. APK dapat diunduh dari artifacts pada workflow run.
- Push ke `main` atau jalankan workflow manual untuk membuat kedua paket.

## Deploy ke Railway

1. Tambahkan PostgreSQL dari dashboard Railway, lalu hubungkan service aplikasi.
2. Railway akan membaca `railway.json`, membangun frontend, menjalankan migrasi database, lalu menjalankan aplikasi.
3. Atur variabel service aplikasi:
   - `NODE_ENV=production`
   - `DATABASE_URL=${{Postgres.DATABASE_URL}}`
   - `SESSION_SECRET` dengan nilai acak minimal 32 karakter
   - `NEXADESK_SETUP_TOKEN` dengan nilai acak minimal 32 karakter
   - `TRUST_PROXY=true`
   - `GEMINI_API_KEY` jika fitur AI digunakan
   - `LINKSENKA_DATA_DIR=/app/data` beserta volume Railway jika sesi WhatsApp perlu persisten

Sesi WhatsApp dan lampiran tersimpan di `LINKSENKA_DATA_DIR` (default: folder data pengguna LINKSENKA). Arahkan variabel ini ke penyimpanan yang persisten sebelum deploy.

## Mode dan akses

- Setiap akun WhatsApp dapat memakai mode **Manual** atau **AI**. Chat dapat mewarisi mode akun atau memilih mode sendiri.
- Sinkronisasi Baileys menyimpan pesan masuk dan keluar dari ponsel tertaut secara realtime; impor riwayat awal dibatasi hingga 100 chat terbaru dan 25 pesan terbaru per chat pada setiap koneksi.
- AI membalas chat pribadi ketika mode AI aktif. Instruksi dan knowledge akun disertakan ke Gemini; knowledge umum dipakai jika akun belum memiliki knowledge khusus.
- Administrator mengelola akun dan memberi agen akses ke akun tertentu. API memeriksa izin akun pada setiap permintaan.
- API key hanya dibaca server dari `GEMINI_API_KEY`; key tidak dikirim ke browser. Isi percakapan dan knowledge yang dipakai AI dikirim ke Google Gemini.

## Hosting gratis: batas operasional

Frontend dan API dapat dibuat sebagai satu aplikasi Node.js, tetapi **QR WhatsApp saat ini memakai sesi Baileys yang memerlukan proses aktif dan penyimpanan persisten**. Contohnya, layanan web gratis Render tidur setelah 15 menit tanpa trafik dan filesystem-nya sementara; dokumentasi Render menyebut persistent disk hanya tersedia di paket berbayar. Ini membuat koneksi QR tidak dapat dijanjikan stabil pada hosting gratis tersebut. [Render free instances](https://render.com/docs/free), [Render FAQ](https://render.com/docs/faq), [Render persistent disks](https://render.com/docs/disks).

Hosting gratis cocok untuk demo dashboard dan uji Gemini. Untuk menerima WhatsApp terus-menerus, gunakan server yang selalu aktif dengan disk persisten, atau ganti konektor QR dengan WhatsApp Business Cloud API dan webhook (memerlukan konfigurasi Meta dan dapat menimbulkan biaya pesan). Konektor Cloud API belum tersedia di versi ini.

## Pemeriksaan

```powershell
npm test
npm run build
```

Koneksi API Gemini dapat diperiksa dari **Pengaturan AI → Uji koneksi**. Pengujian tersebut menghasilkan satu respons singkat dan memakai kuota API.

## Batas versi ini

- Konektor QR menggunakan Baileys, bukan WhatsApp Business Cloud API resmi; perubahan protokol WhatsApp dapat memutus sesi.
- Hapus chat ke WhatsApp didukung untuk chat pribadi. Grup hanya dapat diarsipkan di dashboard.
- Untuk produksi, siapkan backup PostgreSQL dan direktori sesi, HTTPS, kebijakan retensi data, serta pemantauan koneksi.
