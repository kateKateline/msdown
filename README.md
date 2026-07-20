# WA-SpotDL-Bot

Bot WhatsApp sederhana yang menggunakan Baileys dan nomor WhatsApp pribadi untuk mengunduh lagu dari YouTube atau Spotify, kemudian mengirimkannya kembali sebagai file MP3.

## Fitur utama

- Merespon command `/download <url>` dari chat pribadi maupun grup
- Mendeteksi URL YouTube dan Spotify
- Mengunduh audio menggunakan `yt-dlp` untuk YouTube dan `spotdl` untuk Spotify
- Mengirim file MP3 ke WhatsApp
- Menghapus file sementara setelah dikirim
- Tidak menggunakan database dan tidak menggunakan WhatsApp Business API

## Persyaratan

- Node.js
- `yt-dlp`
- `spotdl`
- `ffprobe` (bagian dari FFmpeg)

## Instalasi

1. Pasang dependency Node.js:

```bash
npm install
```

2. Pastikan `yt-dlp`, `spotdl`, dan `ffprobe` tersedia di PATH.

## Menjalankan bot

```bash
npm start
```

1. Scan QR code yang muncul di terminal.
2. Kirim pesan `/download <url>` di WhatsApp.

## Struktur

- `src/index.js` - entrypoint aplikasi
- `src/bot.js` - logika WhatsApp Baileys
- `src/downloader.js` - implementasi downloader YouTube/Spotify
- `src/utils.js` - utilitas pendukung
- `src/config.js` - konfigurasi temp folder dan batas ukuran file
- `auth/` - penyimpanan credential Baileys
- `temp/` - folder penyimpanan sementara file hasil unduhan
