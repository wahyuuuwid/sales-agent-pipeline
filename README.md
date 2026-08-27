# 🤖 Sales Agent Pipeline: Autonomous WhatsApp Outreach & Vectra Auto-Builder

Pipeline AI cerdas dan mandiri untuk otomatisasi *lead prospecting* Google Maps, pembuatan website preview instan di **Vectra**, dan pengiriman pesan WhatsApp personal dengan penjadwalan ketat.

---

## 🎯 Aturan & Fitur Utama

1. **Batasan Maksimal 10 Pesan / Hari**:
   - Menjaga nomor WhatsApp tetap aman dari risiko pemblokiran.
2. **Jadwal 3 Sesi Harian (WIB)**:
   - 🌅 **Sesi Pagi** (09:00 WIB) : 3 pesan
   - ☀️ **Sesi Siang** (13:30 WIB) : 4 pesan
   - 🌙 **Sesi Malam** (19:00 WIB) : 3 pesan
3. **Human-like Typing & Random Delay**:
   - Jeda acak 3 s.d. 8 menit antar pesan dengan status *typing/composing*.
4. **AI Niche Classifier & Content Generator**:
   - Mendeteksi template Vectra yang cocok (`cafe`, `streetFood`, `steak`, `pizza`, `darkLux`, `elegant`).
   - Membuat copywriting lengkap (Hero, About, Menu rekomendasi, Testimoni).
5. **Vectra Instant Publish**:
   - Mempublikasikan website ke `/design/[slug]` secara otomatis.

---

## 📚 Panduan Deployment VPS
* 🐳 **[DOCKER_DEPLOY_GUIDE.md](file:///d:/Work/neuvicode/sales-agent-pipeline/DOCKER_DEPLOY_GUIDE.md)** *(Rekomendasi Utama: Deploy via Docker & Docker Compose)*
* 🚀 **[VPS_DEPLOY_GUIDE.md](file:///d:/Work/neuvicode/sales-agent-pipeline/VPS_DEPLOY_GUIDE.md)** *(Deploy Manual Native via PM2)*

---

## 🚀 Cara Menjalankan (Lokal / Development)

Masuk ke folder `sales-agent-pipeline`:
```bash
cd sales-agent-pipeline
```

### 1. Import Data Prospek dari CSV
```bash
npm run import
# atau dengan file CSV custom:
# npm run import -- "path/ke/file-prospek.csv"
```

### 2. Hubungkan WhatsApp (Scan QR Sekali di Awal)
```bash
npm run auth-wa
```
> Buka WhatsApp di HP Anda $\rightarrow$ *Perangkat Tertaut* $\rightarrow$ *Tautkan Perangkat* $\rightarrow$ Scan QR code yang muncul di terminal.

### 3. Cek Status & Kuota Harian
```bash
npm run status
```

### 4. Mode Simulasi (Dry Run - Tanpa Kirim WA Beneran)
```bash
npm run dry-run 1
```

### 5. Eksekusi Manual 1 Sesi
```bash
# Menjalankan 1 batch sesi pagi (3 prospek) sekarang juga:
npm run process-now pagi
```

### 6. Jalankan Daemon / Scheduler Otomatis (Background)
```bash
npm run bot
# atau
npm start
```

---

## ⚙️ Konfigurasi (`.env`)

File `.env` di folder `sales-agent-pipeline`:

```env
# Google Gemini API Key (Opsional - otomatis pakai heuristic jika kosong)
GEMINI_API_KEY=
GEMINI_MODEL=gemini-1.5-flash

# Base URL Vectra
VECTRA_BASE_URL=http://localhost:3000

# Batas harian & sesi
MAX_DAILY_MESSAGES=10
PAGI_TARGET_COUNT=3
SIANG_TARGET_COUNT=4
MALAM_TARGET_COUNT=3

# Jadwal Cron (WIB)
SCHEDULE_PAGI_CRON=0 9 * * *
SCHEDULE_SIANG_CRON=30 13 * * *
SCHEDULE_MALAM_CRON=0 19 * * *

# Jeda acak antar pesan (detik)
MIN_DELAY_SECONDS=180
MAX_DELAY_SECONDS=480

# Mode simulasi (true/false)
DRY_RUN=false

# Nama Pengirim di Chat WA
SENDER_NAME=Wahyu
```

