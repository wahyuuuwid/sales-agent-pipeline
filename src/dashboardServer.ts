import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import QRCode from 'qrcode';
import pc from 'picocolors';
import {
  ROOT_DIR,
  DATA_DIR,
  CONFIG,
  VECTRA_SITES_FILE,
  cleanPhone,
  cleanSlug,
} from './config.js';
import {
  getPipelineStats,
  getTodayLog,
  getAllQueue,
  updateQueueItem,
  getQueueItem,
  deleteQueueItem,
  getAllLeads,
  saveLead,
  bulkSaveLeads,
  getAllConversations,
  getConversationByPhone,
  saveConversation,
  recordSentLog,
  clearAllLeads,
  clearAllQueue,
  resetEntireDatabase,
} from './storage.js';
import {
  runSessionBatch,
  processQueueItem,
  isBatchProcessing,
  isSchedulerRunning,
  startCronScheduler,
  stopCronScheduler,
  subscribeSchedulerLogs,
  getRecentLogs,
  broadcastLog,
  PipelineLogEvent,
} from './scheduler.js';
import {
  initWhatsAppClient,
  disconnectWhatsApp,
  getWhatsAppStatus,
  subscribeWhatsAppStatus,
  sendWhatsAppMessageWithHumanSimulation,
} from './waClient.js';
import { importLeadsFromCsv } from './csvImporter.js';
import { handleIncomingCustomerMessage } from './marketingAgent.js';
import type { LeadRecord, QueueItem, SessionType, ConversationStage } from './types.js';

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 4000;

// Setup upload directory
const uploadDir = path.join(DATA_DIR, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
const upload = multer({ dest: uploadDir });

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Serve static frontend dashboard assets
const dashboardStaticDir = path.join(ROOT_DIR, 'src', 'dashboard');
if (!fs.existsSync(dashboardStaticDir)) {
  fs.mkdirSync(dashboardStaticDir, { recursive: true });
}
app.use(express.static(dashboardStaticDir));

/* ─────────────────────────────────────────────────────────────
   SSE (Server-Sent Events) Stream for Real-time Dashboard Updates
────────────────────────────────────────────────────────────── */
const sseClients = new Set<express.Response>();

app.get('/api/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  res.write('\n');
  sseClients.add(res);

  // Send initial state
  const initialPayload = {
    stats: getPipelineStats(),
    today: getTodayLog(),
    wa: getWhatsAppStatus(),
    schedulerActive: isSchedulerRunning(),
    isProcessing: isBatchProcessing(),
    recentLogs: getRecentLogs(),
  };
  res.write(`event: init\ndata: ${JSON.stringify(initialPayload)}\n\n`);

  req.on('close', () => {
    sseClients.delete(res);
  });
});

function broadcastSse(eventType: string, data: any) {
  const message = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
  sseClients.forEach((client) => {
    try {
      client.write(message);
    } catch {}
  });
}

// Subscribe to scheduler logs and pipe to SSE
subscribeSchedulerLogs((log) => {
  broadcastSse('log', log);
  broadcastSse('stats', {
    stats: getPipelineStats(),
    today: getTodayLog(),
    isProcessing: isBatchProcessing(),
  });
});

// Subscribe to WhatsApp status and pipe to SSE
subscribeWhatsAppStatus(async (status) => {
  let qrDataUrl = null;
  if (status.qr) {
    try {
      qrDataUrl = await QRCode.toDataURL(status.qr, { margin: 2, scale: 6 });
    } catch {}
  }
  broadcastSse('wa_status', {
    ...status,
    qrDataUrl,
  });
});

// Keepalive interval
setInterval(() => {
  sseClients.forEach((client) => {
    try {
      client.write(': keepalive\n\n');
    } catch {}
  });
}, 15000);

/* ─────────────────────────────────────────────────────────────
   API Endpoints
────────────────────────────────────────────────────────────── */

// 1. STATS & STATUS
app.get('/api/stats', (req, res) => {
  const stats = getPipelineStats();
  const today = getTodayLog();
  const wa = getWhatsAppStatus();
  res.json({
    success: true,
    data: {
      ...stats,
      today,
      waConnected: wa.isConnected,
      waConnecting: wa.isConnecting,
      hasQr: !!wa.qr,
      schedulerActive: isSchedulerRunning(),
      isProcessing: isBatchProcessing(),
      dryRun: CONFIG.dryRun,
      maxDailyMessages: CONFIG.maxDailyMessages,
      pagiTargetCount: CONFIG.pagiTargetCount,
      siangTargetCount: CONFIG.siangTargetCount,
      malamTargetCount: CONFIG.malamTargetCount,
      senderName: CONFIG.senderName,
      vectraBaseUrl: CONFIG.vectraBaseUrl,
      geminiModel: CONFIG.geminiModel,
      hasGeminiKey: !!CONFIG.geminiApiKey,
    },
  });
});

// 2. QUEUE MANAGEMENT
app.get('/api/queue', (req, res) => {
  let queue = getAllQueue();
  const statusFilter = req.query.status as string;
  const search = (req.query.search as string || '').toLowerCase().trim();

  if (statusFilter && statusFilter !== 'ALL') {
    queue = queue.filter((item) => item.status === statusFilter);
  }

  if (search) {
    queue = queue.filter((item) =>
      item.lead.name.toLowerCase().includes(search) ||
      item.lead.cleanPhone.includes(search) ||
      (item.siteSlug && item.siteSlug.toLowerCase().includes(search))
    );
  }

  res.json({
    success: true,
    total: queue.length,
    data: queue.reverse(), // newest first
  });
});

app.post('/api/queue/process-batch', async (req, res) => {
  const { session, limit } = req.body;
  const sessionType = (session || 'pagi') as SessionType;

  if (isBatchProcessing()) {
    return res.status(400).json({
      success: false,
      message: 'Sesi pengiriman lain sedang berjalan. Harap tunggu hingga selesai.',
    });
  }

  // Trigger batch asynchronously so API responds quickly
  runSessionBatch(sessionType, limit ? parseInt(limit, 10) : undefined).catch((err) => {
    console.error('Error running batch from API:', err);
  });

  res.json({
    success: true,
    message: `Batch sesi ${sessionType.toUpperCase()} berhasil dipicu!`,
  });
});

app.post('/api/queue/:id/process-single', async (req, res) => {
  const item = getQueueItem(req.params.id);
  if (!item) {
    return res.status(404).json({ success: false, message: 'Item antrian tidak ditemukan' });
  }

  // Process asynchronously
  processQueueItem(item, item.scheduledSession || 'pagi')
    .then((success) => {
      broadcastSse('stats', {
        stats: getPipelineStats(),
        today: getTodayLog(),
        isProcessing: isBatchProcessing(),
      });
    })
    .catch((err) => {
      console.error('Error processing single queue item:', err);
    });

  res.json({
    success: true,
    message: `Pemrosesan prospek ${item.lead.name} dimulai!`,
  });
});

app.post('/api/queue/:id/dry-run', async (req, res) => {
  const item = getQueueItem(req.params.id);
  if (!item) {
    return res.status(404).json({ success: false, message: 'Item antrian tidak ditemukan' });
  }

  const prevDryRun = CONFIG.dryRun;
  CONFIG.dryRun = true;

  try {
    const success = await processQueueItem(item, item.scheduledSession || 'pagi');
    CONFIG.dryRun = prevDryRun;
    res.json({
      success,
      message: `Simulasi Dry Run untuk ${item.lead.name} berhasil!`,
      data: getQueueItem(item.id),
    });
  } catch (err: any) {
    CONFIG.dryRun = prevDryRun;
    res.status(500).json({
      success: false,
      message: `Gagal simulasi: ${err.message}`,
    });
  }
});

app.post('/api/queue/:id/retry', (req, res) => {
  const item = getQueueItem(req.params.id);
  if (!item) {
    return res.status(404).json({ success: false, message: 'Item antrian tidak ditemukan' });
  }

  item.status = 'PENDING';
  item.errorMessage = undefined;
  updateQueueItem(item);

  broadcastLog('info', `Reset status antrian ${item.lead.name} menjadi PENDING`);
  res.json({ success: true, message: 'Antrian berhasil direset ke PENDING', data: item });
});

app.delete('/api/queue/:id', (req, res) => {
  const ok = deleteQueueItem(req.params.id);
  if (!ok) {
    return res.status(404).json({ success: false, message: 'Item antrian tidak ditemukan' });
  }
  broadcastLog('info', `Menghapus item antrian id: ${req.params.id}`);
  res.json({ success: true, message: 'Item antrian berhasil dihapus' });
});

app.post('/api/queue/clear-all', (req, res) => {
  clearAllQueue();
  broadcastLog('warn', 'Semua antrian prospek telah dikosongkan.');
  res.json({ success: true, message: 'Semua antrian prospek berhasil dikosongkan!' });
});

app.delete('/api/queue/all', (req, res) => {
  clearAllQueue();
  broadcastLog('warn', 'Semua antrian prospek telah dikosongkan.');
  res.json({ success: true, message: 'Semua antrian prospek berhasil dikosongkan!' });
});

app.post('/api/leads/clear-all', (req, res) => {
  clearAllLeads();
  broadcastLog('warn', 'Semua database prospek & antrian telah dihapus.');
  res.json({ success: true, message: 'Semua prospek & antrian berhasil dihapus!' });
});

app.delete('/api/leads/all', (req, res) => {
  clearAllLeads();
  broadcastLog('warn', 'Semua database prospek & antrian telah dihapus.');
  res.json({ success: true, message: 'Semua prospek & antrian berhasil dihapus!' });
});

app.post('/api/database/reset', (req, res) => {
  resetEntireDatabase();
  broadcastLog('warn', 'Seluruh database (prospek, antrian, percakapan, log harian) telah direset bersih.');
  res.json({ success: true, message: 'Seluruh database berhasil direset bersih!' });
});

// 3. LEADS DATABASE & CSV IMPORT
app.get('/api/leads', (req, res) => {
  const allLeads = Object.values(getAllLeads());
  const search = (req.query.search as string || '').toLowerCase().trim();

  let filtered = allLeads;
  if (search) {
    filtered = allLeads.filter(
      (l) =>
        l.name.toLowerCase().includes(search) ||
        l.cleanPhone.includes(search) ||
        (l.address && l.address.toLowerCase().includes(search)) ||
        (l.mainCategory && l.mainCategory.toLowerCase().includes(search))
    );
  }

  res.json({
    success: true,
    total: filtered.length,
    data: filtered.reverse(),
  });
});

app.post('/api/leads', (req, res) => {
  const { name, phone, rating, reviews, address, mainCategory, website, gmapLink } = req.body;

  if (!name || !phone) {
    return res.status(400).json({ success: false, message: 'Nama dan Nomor Telepon wajib diisi' });
  }

  const clean = cleanPhone(phone);
  if (!clean) {
    return res.status(400).json({ success: false, message: 'Format nomor telepon tidak valid (contoh: 08123456789)' });
  }

  const now = new Date().toISOString();
  const newLead: LeadRecord = {
    id: `lead_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim(),
    rawPhone: phone.trim(),
    cleanPhone: clean,
    rating: parseFloat(rating) || 4.8,
    reviews: parseInt(reviews, 10) || 50,
    address: address?.trim(),
    mainCategory: mainCategory?.trim() || 'Restoran',
    website: website?.trim(),
    gmapLink: gmapLink?.trim(),
    createdAt: now,
  };

  const result = bulkSaveLeads([newLead]);
  broadcastLog('success', `Menambahkan prospek baru: ${newLead.name} (${newLead.cleanPhone})`);

  res.json({
    success: true,
    message: result.added > 0 ? 'Prospek berhasil ditambahkan ke antrian' : 'Nomor telepon sudah ada di database',
    data: newLead,
  });
});

app.post('/api/leads/import-csv', upload.single('file'), async (req, res) => {
  let filePath = '';

  if (req.file) {
    filePath = req.file.path;
  } else if (req.body.csvText) {
    filePath = path.join(uploadDir, `csv_upload_${Date.now()}.csv`);
    fs.writeFileSync(filePath, req.body.csvText, 'utf-8');
  } else {
    // Default CSV Wangon
    filePath = path.resolve(ROOT_DIR, 'data', 'restaurant-in-wangon-central-java-indonesia-overview.csv');
    if (!fs.existsSync(filePath)) {
      filePath = path.resolve(ROOT_DIR, '..', 'restaurant-in-wangon-central-java-indonesia-overview.csv');
    }
  }

  if (!fs.existsSync(filePath)) {
    return res.status(400).json({ success: false, message: 'File CSV tidak ditemukan' });
  }

  try {
    broadcastLog('info', `Memulai import CSV dari ${path.basename(filePath)}...`);
    const count = await importLeadsFromCsv(filePath);
    broadcastLog('success', `Berhasil mengimport data prospek dari CSV!`);

    res.json({
      success: true,
      message: `Berhasil mengimpor data prospek!`,
      count,
    });
  } catch (err: any) {
    broadcastLog('error', `Gagal import CSV: ${err.message}`);
    res.status(500).json({
      success: false,
      message: `Gagal import CSV: ${err.message}`,
    });
  }
});

// 4. AI CRM & CONVERSATIONS
app.get('/api/conversations', (req, res) => {
  const convos = Object.values(getAllConversations());
  res.json({
    success: true,
    total: convos.length,
    data: convos.sort(
      (a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
    ),
  });
});

app.get('/api/conversations/:phone', (req, res) => {
  const clean = req.params.phone.replace(/\D/g, '');
  const convo = getConversationByPhone(clean);
  if (!convo) {
    return res.status(404).json({ success: false, message: 'Percakapan tidak ditemukan' });
  }
  res.json({ success: true, data: convo });
});

app.post('/api/conversations/:phone/send', async (req, res) => {
  const clean = req.params.phone.replace(/\D/g, '');
  const { text } = req.body;

  if (!text || !text.trim()) {
    return res.status(400).json({ success: false, message: 'Pesan tidak boleh kosong' });
  }

  let convo = getConversationByPhone(clean);
  if (!convo) {
    return res.status(404).json({ success: false, message: 'Percakapan tidak ditemukan' });
  }

  // Record outgoing message
  const now = new Date().toISOString();
  convo.messages.push({
    id: `msg_out_${Date.now()}`,
    fromMe: true,
    sender: 'bot',
    text: text.trim(),
    timestamp: now,
  });
  convo.lastMessageAt = now;
  saveConversation(convo);

  broadcastLog('info', `Mengirim pesan manual ke ${convo.leadName} (+${clean}): "${text.slice(0, 40)}..."`);

  if (!CONFIG.dryRun) {
    const sendResult = await sendWhatsAppMessageWithHumanSimulation(clean, text.trim());
    if (!sendResult.success) {
      return res.status(500).json({
        success: false,
        message: sendResult.error || 'Gagal mengirim pesan via WhatsApp',
      });
    }
  }

  res.json({ success: true, message: 'Pesan terkirim!', data: convo });
});

app.post('/api/conversations/:phone/simulate', async (req, res) => {
  const clean = req.params.phone.replace(/\D/g, '');
  const { message } = req.body;

  if (!message || !message.trim()) {
    return res.status(400).json({ success: false, message: 'Pesan simulasi tidak boleh kosong' });
  }

  broadcastLog('info', `Simulasi pesan masuk dari +${clean}: "${message.slice(0, 40)}..."`);
  const result = await handleIncomingCustomerMessage(clean, message.trim());
  const updatedConvo = getConversationByPhone(clean);

  res.json({
    success: true,
    message: result.replied ? 'Respon AI berhasil dihasilkan!' : 'Pesan diterima.',
    replyText: result.replyText,
    data: updatedConvo,
  });
});

app.post('/api/conversations/:phone/stage', (req, res) => {
  const clean = req.params.phone.replace(/\D/g, '');
  const { stage } = req.body;

  const convo = getConversationByPhone(clean);
  if (!convo) {
    return res.status(404).json({ success: false, message: 'Percakapan tidak ditemukan' });
  }

  convo.stage = stage as ConversationStage;
  saveConversation(convo);

  broadcastLog('info', `Update stage ${convo.leadName} -> ${stage}`);
  res.json({ success: true, message: 'Stage percakapan berhasil diperbarui', data: convo });
});

// 5. WHATSAPP GATEWAY & QR
app.get('/api/wa/status', async (req, res) => {
  const status = getWhatsAppStatus();
  let qrDataUrl = null;
  if (status.qr) {
    try {
      qrDataUrl = await QRCode.toDataURL(status.qr, { margin: 2, scale: 6 });
    } catch {}
  }
  res.json({
    success: true,
    data: {
      ...status,
      qrDataUrl,
    },
  });
});

app.post('/api/wa/connect', async (req, res) => {
  broadcastLog('info', 'Memicu inisialisasi koneksi WhatsApp Web Socket...');
  initWhatsAppClient().catch((err) => {
    console.error('Error init WhatsApp:', err);
  });
  res.json({ success: true, message: 'Inisialisasi WhatsApp dimulai. Silakan cek QR Code jika diminta.' });
});

app.post('/api/wa/disconnect', async (req, res) => {
  broadcastLog('warn', 'Memutus koneksi WhatsApp Bot...');
  await disconnectWhatsApp();
  res.json({ success: true, message: 'Koneksi WhatsApp diputus.' });
});

// 6. VECTRA PUBLISHED SITES
app.get('/api/sites', (req, res) => {
  try {
    if (fs.existsSync(VECTRA_SITES_FILE)) {
      const content = fs.readFileSync(VECTRA_SITES_FILE, 'utf-8');
      const sitesObj = JSON.parse(content || '{}');
      const sites = Object.entries(sitesObj).map(([slug, siteData]: [string, any]) => ({
        slug,
        name: siteData?.name || siteData?.restaurantName || slug,
        templateId: siteData?.templateId || 'elegant',
        url: `${CONFIG.vectraBaseUrl}/design/${slug}`,
        publishedAt: siteData?.updatedAt || siteData?.createdAt || new Date().toISOString(),
        data: siteData,
      }));
      return res.json({ success: true, total: sites.length, data: sites.reverse() });
    }
  } catch (err) {
    console.error('Error reading published sites:', err);
  }

  // Fallback to queue items with siteUrl
  const queue = getAllQueue().filter((q) => q.siteUrl);
  const fallbackSites = queue.map((q) => ({
    slug: q.siteSlug || cleanSlug(q.lead.name),
    name: q.lead.name,
    templateId: q.templateId || 'elegant',
    url: q.siteUrl,
    publishedAt: q.updatedAt,
    lead: q.lead,
  }));

  res.json({ success: true, total: fallbackSites.length, data: fallbackSites.reverse() });
});

// 7. CONFIG & SCHEDULER CONTROLS
app.get('/api/config', (req, res) => {
  res.json({
    success: true,
    data: {
      maxDailyMessages: CONFIG.maxDailyMessages,
      pagiTargetCount: CONFIG.pagiTargetCount,
      siangTargetCount: CONFIG.siangTargetCount,
      malamTargetCount: CONFIG.malamTargetCount,
      pagiCron: CONFIG.pagiCron,
      siangCron: CONFIG.siangCron,
      malamCron: CONFIG.malamCron,
      minDelaySeconds: CONFIG.minDelaySeconds,
      maxDelaySeconds: CONFIG.maxDelaySeconds,
      dryRun: CONFIG.dryRun,
      senderName: CONFIG.senderName,
      vectraBaseUrl: CONFIG.vectraBaseUrl,
      geminiModel: CONFIG.geminiModel,
      hasGeminiKey: !!CONFIG.geminiApiKey,
      isSchedulerRunning: isSchedulerRunning(),
      isBatchProcessing: isBatchProcessing(),
    },
  });
});

app.post('/api/config', (req, res) => {
  const {
    maxDailyMessages,
    pagiTargetCount,
    siangTargetCount,
    malamTargetCount,
    minDelaySeconds,
    maxDelaySeconds,
    dryRun,
    senderName,
    vectraBaseUrl,
  } = req.body;

  if (maxDailyMessages !== undefined) CONFIG.maxDailyMessages = parseInt(maxDailyMessages, 10);
  if (pagiTargetCount !== undefined) CONFIG.pagiTargetCount = parseInt(pagiTargetCount, 10);
  if (siangTargetCount !== undefined) CONFIG.siangTargetCount = parseInt(siangTargetCount, 10);
  if (malamTargetCount !== undefined) CONFIG.malamTargetCount = parseInt(malamTargetCount, 10);
  if (minDelaySeconds !== undefined) CONFIG.minDelaySeconds = parseInt(minDelaySeconds, 10);
  if (maxDelaySeconds !== undefined) CONFIG.maxDelaySeconds = parseInt(maxDelaySeconds, 10);
  if (dryRun !== undefined) CONFIG.dryRun = dryRun === true || dryRun === 'true';
  if (senderName !== undefined) CONFIG.senderName = senderName.trim();
  if (vectraBaseUrl !== undefined) CONFIG.vectraBaseUrl = vectraBaseUrl.trim().replace(/\/+$/, '');

  broadcastLog('info', 'Konfigurasi runtime berhasil diperbarui');
  res.json({ success: true, message: 'Konfigurasi berhasil disimpan!', data: CONFIG });
});

app.post('/api/scheduler/toggle', (req, res) => {
  const { active } = req.body;
  if (active) {
    startCronScheduler();
  } else {
    stopCronScheduler();
  }
  res.json({
    success: true,
    message: active ? 'Scheduler berhasil diaktifkan' : 'Scheduler berhasil dihentikan (Paused)',
    active: isSchedulerRunning(),
  });
});

app.get('/api/logs', (req, res) => {
  res.json({
    success: true,
    data: getRecentLogs(),
  });
});

// Single Page Application Fallback
app.use((req, res) => {
  const indexPath = path.join(dashboardStaticDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.send('Dashboard UI file is being generated...');
  }
});

/* ─────────────────────────────────────────────────────────────
   Start Server & Optional Bot Daemon
────────────────────────────────────────────────────────────── */
app.listen(PORT, () => {
  console.log(pc.bold(pc.cyan(`\n======================================================`)));
  console.log(pc.bold(pc.green(`🚀 SALES AGENT PIPELINE DASHBOARD READY!`)));
  console.log(pc.bold(pc.white(`   URL: ${pc.underline(pc.cyan(`http://localhost:${PORT}`))}`)));
  console.log(pc.bold(pc.cyan(`======================================================\n`)));

  // If started with --with-bot flag
  if (process.argv.includes('--with-bot')) {
    console.log(pc.blue(`🤖 Menjalankan bot daemon & WhatsApp gateway...`));
    if (!CONFIG.dryRun) {
      initWhatsAppClient().catch(console.error);
    }
    startCronScheduler();
  }
});
