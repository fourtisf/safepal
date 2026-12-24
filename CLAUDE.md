# Portofolio: panduan deploy untuk Claude Code

Website pelacak portofolio pribadi (crypto, wallet, emas, kas, obligasi, saham). Tugas utama: pasang di VPS Hostinger yang sudah memakai PM2 dan Nginx, lalu pastikan data asli terbaca.

Pemilik proyek (ALFA) tidak punya latar belakang coding. Jelaskan hasil dengan bahasa Indonesia yang sederhana, tanpa istilah teknis yang tidak perlu.

## Isi proyek

| File | Fungsi |
|---|---|
| `public/index.html` | Seluruh website dalam satu file (v25). HTML, CSS, JS, dan logo koin ada di dalamnya |
| `server.js` | Server Node.js tanpa dependensi |
| `ecosystem.config.cjs` | Konfigurasi PM2, satu proses |
| `deploy/nginx.conf` | Contoh konfigurasi Nginx |
| `.env.example` | Contoh pengaturan |
| `test/smoke.js` | Tes setelah deploy |

Rute server:

- `GET /`: selalu halaman kosong (404). Semua alamat lain juga kosong kalau belum masuk
- `GET|POST /SECRET_LINK`: halaman PIN, lalu website. Tanda masuk berlaku 7 hari. `SECRET_LINK` dan `SITE_PIN` hanya ada di `.env` server, jangan ditulis di Git atau log
- `GET /api/health`: `{"app":"portofolio"}`. Website memakai ini untuk tahu bahwa server tersedia
- `GET /SECRET_LINK/app.webmanifest` dan `/SECRET_LINK/ikon-*.png`: untuk dipasang sebagai aplikasi
- `POST /api/keluar`: tombol Kunci sekarang
- `GET|POST /api/akun`: kode sinkron pemilik untuk sinkron otomatis, disimpan di `DATA_DIR/akun/akun.json`. Karena kodenya ada di server, server bisa membuka data sinkron. POST tidak menimpa kode yang sudah ada
- `GET /api/cg/...`: penerus CoinGecko dengan cache, hanya `coins/markets`, `market_chart`, dan `search`
- `GET /api/saham?k=IDX:BBCA,US:AAPL` dan `/api/saham/IDX:BBCA/365`: harga dan riwayat saham dari Yahoo Finance, sumber tidak resmi, cache 3 dan 30 menit
- `GET|POST /api/notif`: notifikasi harga lewat Telegram. Token di `.env` (`TELEGRAM_BOT_TOKEN`), daftar di `DATA_DIR/notif/notif.json`, dicek setiap 5 menit
- `GET|PUT /api/vault/:id`: data sinkron terenkripsi. `id` 64 karakter hex. PUT membawa versi lama, 409 kalau sudah berubah
- `POST /api/solana`: penerus ke Helius. Hanya `getBalance` dan `getTokenAccountsByOwner`
- `GET /api/gold/galeri24` dan `/api/gold/hartadinataabadi`: harga emas, cache 15 menit

## Aturan

1. Jangan pernah menulis API key ke `public/index.html`, `server.js`, Git, atau log. Key hanya di `.env` di server.
2. Jangan meminta ALFA mengirim key lewat chat. Siapkan `.env`, lalu minta dia mengisinya sendiri di server.
3. Key Helius dan Jupiter yang lama sudah pernah muncul di chat. Minta ALFA membuat key Helius baru dan menghapus yang lama. Key Jupiter tidak dipakai.
4. VPS ini menjalankan proyek lain. Jangan mengubah, menghentikan, atau menghapus proses PM2, konfigurasi Nginx, database, atau folder milik proyek lain. Jangan memakai `pm2 delete all`, `pm2 kill`, atau `pm2 restart all`.
5. Cek port sebelum dipakai. Kalau 3920 sudah terpakai, pilih port lain dan samakan di `.env` dan Nginx.
6. Jalankan satu proses saja, jangan mode cluster.
7. Jangan menghapus isi `DATA_DIR`. Itu data sinkron pengguna.
8. Jangan mengganti ke Next.js atau menambah framework. Website ini memang sengaja satu file.

## Yang perlu ditanyakan sekali di awal

- Domain atau subdomain yang dipakai, misalnya `portofolio.namadomain.com`
- Cara masuk ke VPS kalau belum tersambung (alamat dan user SSH)

Sisanya putuskan sendiri dan lanjutkan.

## Langkah deploy

Ganti `DOMAIN` dan `USER_APP` (user yang menjalankan PM2 di VPS).

1. Tes di komputer lokal dulu:
   ```bash
   PORT=3920 DATA_DIR=./data node server.js &
   node test/smoke.js http://127.0.0.1:3920
   ```
   Peringatan `CEK` untuk HTTPS dan Helius wajar pada tahap ini. Hentikan proses itu setelah selesai.
2. Periksa VPS tanpa mengubah apa pun: `node -v` (harus 18 ke atas), `pm2 ls`, `ss -ltnp`, `ls /etc/nginx/sites-enabled`.
3. Pastikan DNS `DOMAIN` mengarah ke IP VPS. Kalau belum, beri ALFA langkah membuat A record di panel domainnya.
4. Salin proyek ke `/var/www/portofolio` tanpa `.env`, `data/`, dan `.git`.
5. Siapkan folder data:
   ```bash
   sudo mkdir -p /var/lib/portofolio
   sudo chown USER_APP: /var/lib/portofolio
   sudo chmod 700 /var/lib/portofolio
   ```
6. Buat `.env`:
   ```bash
   cd /var/www/portofolio && cp .env.example .env && chmod 600 .env
   ```
   Minta ALFA mengisi `HELIUS_API_KEY` sendiri. Boleh kosong dulu: website tetap jalan memakai server Solana gratis.
7. Jalankan: `pm2 start ecosystem.config.cjs && pm2 save`. Cek `pm2 logs portofolio --lines 20 --nostream`.
8. Pasang Nginx: salin `deploy/nginx.conf` ke `/etc/nginx/sites-available/portofolio`, ganti `DOMAIN` dan port, buat symlink ke `sites-enabled`, jalankan `sudo nginx -t`, dan hanya kalau lolos `sudo systemctl reload nginx`.
9. Pasang HTTPS: `sudo certbot --nginx -d DOMAIN --redirect`. HTTPS wajib, karena enkripsi sinkron di browser tidak jalan tanpa itu.
10. Tes akhir:
    ```bash
    node test/smoke.js https://DOMAIN ALAMAT_WALLET_PUBLIK
    ```
11. Jadwalkan cadangan harian `/var/lib/portofolio` kalau VPS belum punya cadangan rutin.

## Wajib diuji dengan data asli

Website ini dibuat di lingkungan tanpa akses internet penuh. ALFA sudah melihat harga BTC live di Chrome, tetapi hal berikut baru diuji dengan data simulasi. Buka `https://DOMAIN` di browser dan periksa satu per satu:

- [ ] Tulisan "Harga realtime" muncul dengan titik hijau, dan harga BTC bergerak
- [ ] Halaman Pasar berisi sekitar 100 koin lengkap dengan logo
- [ ] Grafik 24 jam sampai 1 tahun muncul
- [ ] Wallet Solana: saldo SOL dan token cocok dengan Solscan
- [ ] Wallet EVM: ETH atau BNB, USDT, dan USDC cocok dengan explorer
- [ ] Pasar, tab Emas: Antam, UBS, dan Galeri 24 terisi dengan tanggal terbaru
- [ ] Sinkron: buat kode di satu browser, sambungkan di browser lain, tambah aset, dan perubahan muncul di keduanya
- [ ] Tidak ada error di konsol browser

Kalau ada yang gagal, cari penyebabnya di konsol dan tab Network, perbaiki, lalu uji ulang. Jangan mengisi dengan angka contoh supaya terlihat jalan.

### Titik yang paling mungkin bermasalah

| Gejala | Kemungkinan | Arah perbaikan |
|---|---|---|
| Harga tidak bergerak | Binance diblokir penyedia internet | Fungsi `stream()` otomatis pindah ke Coinbase. Kalau keduanya gagal, tambah penerus di server |
| "Batas harga gratis tercapai" | Batas CoinGecko per IP | Tambah rute server dengan cache 60 detik untuk `/coins/markets` dan `market_chart` |
| Saldo EVM gagal | PublicNode menolak atau penuh | Tambah URL cadangan di konstanta `EVM` |
| Harga emas kosong | Sumber komunitas mati | Rute `/api/gold` memakai cache terakhir. Pengguna bisa memilih "Isi harga sendiri" |
| Sinkron tidak tersedia | Bukan HTTPS, atau `/api/health` tidak terjangkau | Periksa Nginx dan sertifikat |

## Memperbarui website

Ganti `public/index.html`, naikkan nomor versi di dalamnya (`v25` ke `v26`), lalu muat ulang browser. Server hanya perlu `pm2 restart portofolio` kalau `server.js` atau `.env` berubah. Simpan salinan versi lama sebelum mengganti.

Data pengguna ada di `localStorage` dengan kunci `portofolio-tracker-v3`. Jangan ganti nama kunci atau bentuk datanya tanpa migrasi.
- Daftar `ut` (utang), `gl` (target), dan `inc` (pemasukan) juga disalin ke kunci `portofolio-keuangan`, karena tab versi lama membuangnya. Saham berkode (di memori menyatu dengan `S.a`) disimpan di daftar `sh` dan disalin ke `portofolio-saham` dengan alasan yang sama. Harga saham terakhir ada di `portofolio-harga`. Tema disimpan per perangkat di `portofolio-tema`.

## Selesai kalau

Smoke test tanpa `GAGAL`, daftar uji di atas sudah dicek dengan data asli, proyek lain di VPS tetap jalan, dan ALFA menerima alamat website beserta daftar singkat apa yang belum beres, kalau ada.
