# 🚀 Panduan Deploy VPS Manual (PM2 / Non-Docker)

Panduan langkah demi langkah deployment **Sales Agent Pipeline** secara langsung (*native*) di server VPS Ubuntu menggunakan **PM2**.

> 💡 **Ingin Deploy versi Docker?**
> Silakan gunakan panduan dedicated di **[DOCKER_DEPLOY_GUIDE.md](file:///d:/Work/neuvicode/sales-agent-pipeline/DOCKER_DEPLOY_GUIDE.md)**.

---

## 📋 Prasyarat
- Server VPS dengan OS **Ubuntu 20.04 / 22.04 LTS** (RAM minimal 1-2 GB).
- Akses SSH ke VPS (`ssh root@ip_vps_anda`).
- Nomor WhatsApp pengirim.

---

## 🛠️ Langkah 1: Persiapan Server VPS & Node.js

```bash
# 1. Update paket server
sudo apt update && sudo apt upgrade -y

# 2. Install Node.js v20 (LTS) via NVM
# 2. Install Node.js v22 (LTS) via NVM
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.bashrc
nvm install 20
nvm use 20
nvm install 22
nvm use 22

# 3. Install Git, TSX, & PM2 (Process Manager)
sudo apt install -y git
npm install -g pm2 tsx

# 4. Install dependency Chromium (Opsional, untuk Puppeteer scraper)
sudo apt install -y ca-certificates fonts-liberation libasound2 libatk-bridge2.0-0 libatk1.0-0 libc6 libcairo2 libcups2 libdbus-1-3 libexpat1 libfontconfig1 libgbm1 libglib2.0-0 libgtk-3-0 libnspr4 libnss3 libpango-1.0-0 libpangocairo-1.0-0 libstdc++6 libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 libxdamage1 libxext6 libxfixes3 libxi6 libxrandr2 libxrender1 libxss1 libxtst6 lsb-release wget xdg-utils
```

---

## 📥 Langkah 2: Clone Repository & Install Dependency

```bash
# 1. Clone repositori ke VPS
git clone <URL_REPOSITORY_GIT_ANDA> sales-agent-pipeline
cd sales-agent-pipeline

# 2. Install paket node
npm install
```

---

## ⚙️ Langkah 3: Setup File Environment (`.env`)

```bash
cp .env.example .env
nano .env
```

Isi variabel environment sesuai kebutuhan (`GEMINI_API_KEY`, `VECTRA_BASE_URL`, dll). Simpan dengan `Ctrl + O` lalu `Enter`, dan keluar `Ctrl + X`.

---

## 📲 Langkah 4: Hubungkan WhatsApp (Scan QR Code Pertama Kali)

```bash
npm run auth-wa
```

1. Terminal akan menampilkan **QR Code ASCII**.
2. Buka aplikasi **WhatsApp** di HP Anda $\rightarrow$ **Perangkat Tertaut (Linked Devices)** $\rightarrow$ **Tautkan Perangkat**.
3. Scan QR Code di layar terminal.
4. Setelah terhubung, session auth akan tersimpan di folder `auth_info_baileys/`. Tekan `Ctrl + C` untuk keluar.

---

## 📊 Langkah 5: Import Data Prospek

```bash
npm run import -- "data/prospek.csv"
npm run status
```

---

## 🤖 Langkah 6: Menjalankan Bot 24/7 dengan PM2

```bash
# 1. Jalankan bot via PM2
pm2 start npm --name "sales-agent" -- run bot

# 2. Konfigurasi Auto-Restart saat VPS reboot
pm2 save
pm2 startup
```

---

## 🔍 Cheat Sheet Monitoring PM2

```bash
# Melihat log aktivitas bot real-time
pm2 logs sales-agent

# Restart bot
pm2 restart sales-agent

# Stop bot
pm2 stop sales-agent

# Status kuota & prospek
npm run status
```
