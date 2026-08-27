# 🐳 Docker Deployment Guide - Sales Agent Pipeline

Panduan lengkap deployment **Sales Agent Pipeline** menggunakan **Docker** dan **Docker Compose** dari awal di server VPS.

---

## 📋 Prasyarat
- Server VPS (Ubuntu 20.04 / 22.04 LTS diproses rekomendasi RAM 1–2 GB).
- Akses SSH ke VPS (`ssh root@ip_vps_anda`).
- **Docker** & **Docker Compose** terinstall di server.

---

## 🛠️ Langkah 1: Persiapan VPS & Install Docker

Jika VPS belum memiliki Docker, jalankan perintah berikut di terminal VPS:

```bash
# 1. Update paket server
sudo apt update && sudo apt upgrade -y

# 2. Install Docker via script resmi
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh

# 3. Verifikasi instalasi
docker --version
docker compose version
```

---

## 📥 Langkah 2: Clone Repository & Konfigurasi `.env`

```bash
# 1. Clone repository ke VPS
git clone <URL_REPOSITORY_GIT_ANDA> sales-agent-pipeline
cd sales-agent-pipeline

# 2. Buat file .env dari template
cp .env.example .env
nano .env
```

Sesuaikan isi file `.env` (`GEMINI_API_KEY`, `VECTRA_BASE_URL`, `SENDER_NAME`, dll).
*Tekan `Ctrl + O` lalu `Enter` untuk menyimpan, dan `Ctrl + X` untuk keluar dari editor nano.*

---

## 📲 Langkah 3: Scan QR Code WhatsApp (Pertama Kali)

Gunakan perintah ini untuk memunculkan QR Code secara interaktif di terminal VPS:

```bash
docker compose run --rm sales-agent npm run auth-wa
```

1. Terminal VPS akan menampilkan **QR Code ASCII**.
2. Buka aplikasi **WhatsApp** di HP Anda.
3. Buka **Setelan / Settings** $\rightarrow$ **Perangkat Tertaut (Linked Devices)** $\rightarrow$ **Tautkan Perangkat**.
4. Scan QR Code di layar terminal VPS.
5. Setelah pesan **"WhatsApp Connected Successfully!"** muncul, session auth otomatis tersimpan di folder `./auth_info_baileys` di server VPS.
6. Tekan `Ctrl + C` untuk keluar dari container autentikasi.

---

## 📊 Langkah 4: Import Data Prospek & Cek Status

Upload file prospek (CSV) ke folder `data/` di VPS, lalu jalankan import dari container:

```bash
# Import prospek CSV
docker compose run --rm sales-agent npm run import -- "data/prospek.csv"

# Cek kuota harian & status antrean
docker compose run --rm sales-agent npm run status
```

---

## 🧪 Langkah 5: Uji Coba Simulasi (Dry Run - Opsional)

Uji coba alur tanpa langsung mengirim WA sungguhan:

```bash
docker compose run --rm sales-agent npm run dry-run 1
```

---

## 🚀 Langkah 6: Jalankan Bot 24/7 di Background

Jalankan container daemon di latar belakang (*detached mode*):

```bash
docker compose up -d
```

Bot akan secara otomatis:
* Berjalan sesuai jadwal Cron yang sudah ditentukan di `.env` (Sesi Pagi 09:00, Siang 13:30, Malam 19:00 WIB).
* **Otomatis menyala kembali** saat server VPS di-reboot (`restart: unless-stopped`).

---

## 🔍 Cheat Sheet Perintah Operations & Maintenance

```bash
# Melihat log aktivitas bot secara real-time
docker compose logs -f

# Cek status container yang berjalan
docker compose ps

# Restat bot
docker compose restart

# Hentikan bot sementara
docker compose down

# Update kode dari Git & rebuild container baru
git pull
docker compose up -d --build
```

