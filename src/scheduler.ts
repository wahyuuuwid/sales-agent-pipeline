import cron from 'node-cron';
import pc from 'picocolors';
import { CONFIG } from './config.js';
import type { SessionType, QueueItem } from './types.js';
import {
  getNextPendingQueue,
  getRemainingDailyQuota,
  recordSentLog,
  updateQueueItem,
  getPipelineStats,
} from './storage.js';
import { generateSitePackageWithAI } from './aiGenerator.js';
import { publishToVectra } from './vectraPublisher.js';
import {
  sendWhatsAppMessageWithHumanSimulation,
  isWhatsAppConnected,
  initWhatsAppClient,
} from './waClient.js';

export interface PipelineLogEvent {
  id: string;
  timestamp: string;
  type: 'info' | 'success' | 'warn' | 'error' | 'batch';
  message: string;
  session?: SessionType;
  leadName?: string;
  siteUrl?: string;
}

const logListeners = new Set<(log: PipelineLogEvent) => void>();
const recentLogs: PipelineLogEvent[] = [];

export function subscribeSchedulerLogs(fn: (log: PipelineLogEvent) => void): () => void {
  logListeners.add(fn);
  return () => logListeners.delete(fn);
}

export function getRecentLogs(): PipelineLogEvent[] {
  return recentLogs.slice(-100);
}

export function broadcastLog(type: PipelineLogEvent['type'], message: string, extra?: { session?: SessionType; leadName?: string; siteUrl?: string }) {
  const event: PipelineLogEvent = {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    type,
    message,
    ...extra,
  };
  recentLogs.push(event);
  if (recentLogs.length > 200) recentLogs.shift();
  logListeners.forEach((fn) => {
    try {
      fn(event);
    } catch {}
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRandomDelayMs(): number {
  const min = CONFIG.minDelaySeconds * 1000;
  const max = CONFIG.maxDelaySeconds * 1000;
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

let isProcessing = false;
let isSchedulerActive = false;

export function isBatchProcessing(): boolean {
  return isProcessing;
}

export function isSchedulerRunning(): boolean {
  return isSchedulerActive;
}

export async function processQueueItem(item: QueueItem, session: SessionType): Promise<boolean> {
  const lead = item.lead;
  console.log(pc.cyan(`\n⚡ [${session.toUpperCase()}] Memproses: ${lead.name} (${lead.cleanPhone})`));
  broadcastLog('info', `Memulai proses: ${lead.name} (${lead.cleanPhone})`, { session, leadName: lead.name });

  // 1. Generate Site & Copywriting
  item.status = 'GENERATING';
  updateQueueItem(item);

  console.log(pc.gray(`   🧠 Mengenerate konten website & menyiapkan preview...`));
  broadcastLog('info', `Mengenerate konten AI & template Vectra untuk ${lead.name}...`, { session, leadName: lead.name });
  const pkg = await generateSitePackageWithAI(lead);

  // 2. Publish ke Vectra
  console.log(pc.gray(`   🚀 Mempublikasikan ke Vectra (/design/${pkg.slug})...`));
  const pubResult = await publishToVectra({
    slug: pkg.slug,
    templateId: pkg.templateId,
    data: pkg.restaurantData,
  });

  // 3. Format Pesan Tahap 1: Cold Outreach (Minta Izin)
  const { generateStage1ColdMessage } = await import('./marketingAgent.js');
  const { saveConversation } = await import('./storage.js');
  const coldMessage = generateStage1ColdMessage(lead);

  item.templateId = pkg.templateId;
  item.siteSlug = pkg.slug;
  item.siteUrl = pubResult.publicUrl;
  item.messageText = coldMessage;
  item.status = 'SITE_READY';
  updateQueueItem(item);

  // Inisialisasi percakapan di storage
  saveConversation({
    id: `conv_${Date.now()}_${lead.cleanPhone}`,
    leadId: lead.id,
    leadName: lead.name,
    phone: lead.rawPhone,
    cleanPhone: lead.cleanPhone,
    siteUrl: pubResult.publicUrl,
    siteSlug: pkg.slug,
    stage: 'STAGE_1_COLD_OUTREACH',
    lastMessageAt: new Date().toISOString(),
    messages: [
      {
        id: `msg_out_${Date.now()}`,
        fromMe: true,
        sender: 'bot',
        text: coldMessage,
        timestamp: new Date().toISOString(),
        stage: 'STAGE_1_COLD_OUTREACH',
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  console.log(pc.green(`   ✨ Website Live: ${pubResult.publicUrl}`));
  broadcastLog('success', `Website siap di Vectra: ${pubResult.publicUrl}`, { session, leadName: lead.name, siteUrl: pubResult.publicUrl });

  // 4. Kirim Pesan WhatsApp (Stage 1)
  if (CONFIG.dryRun) {
    console.log(pc.yellow(`   🔍 [DRY RUN SIMULATION] Pesan Stage 1 (Cold Outreach) yang disiapkan:`));
    console.log(pc.gray('   --------------------------------------------------'));
    console.log(pc.white(coldMessage));
    console.log(pc.gray('   --------------------------------------------------'));

    item.status = 'SENT';
    item.sentAt = new Date().toISOString();
    updateQueueItem(item);

    recordSentLog({
      queueId: item.id,
      leadName: lead.name,
      phone: lead.cleanPhone,
      time: new Date().toLocaleTimeString('id-ID'),
      session,
      siteUrl: pubResult.publicUrl,
      status: 'SENT',
    });
    broadcastLog('success', `[DRY RUN] Pesan Cold Outreach tersimulasi untuk ${lead.name}`, { session, leadName: lead.name, siteUrl: pubResult.publicUrl });
    return true;
  }

  // Live WhatsApp Mode
  if (!isWhatsAppConnected()) {
    console.log(pc.yellow(`   ⏳ WhatsApp belum siap. Mencoba menghubungkan kembali...`));
    await initWhatsAppClient();
    await sleep(4000);
  }

  if (!isWhatsAppConnected()) {
    console.log(pc.red(`   ❌ Gagal: WhatsApp belum terotentikasi. Silakan scan QR code.`));
    item.status = 'FAILED';
    item.errorMessage = 'WhatsApp belum terhubung';
    item.retryCount++;
    updateQueueItem(item);
    broadcastLog('error', `Gagal kirim ke ${lead.name}: WhatsApp belum terhubung`, { session, leadName: lead.name });
    return false;
  }

  console.log(pc.gray(`   💬 Mengetik dan mengirim pesan ke +${lead.cleanPhone}...`));
  const sendRes = await sendWhatsAppMessageWithHumanSimulation(lead.cleanPhone, pkg.messageText);

  if (sendRes.success) {
    console.log(pc.green(`   ✅ Pesan berhasil terkirim ke ${lead.name} (+${lead.cleanPhone})`));
    item.status = 'SENT';
    item.sentAt = new Date().toISOString();
    updateQueueItem(item);

    recordSentLog({
      queueId: item.id,
      leadName: lead.name,
      phone: lead.cleanPhone,
      time: new Date().toLocaleTimeString('id-ID'),
      session,
      siteUrl: pubResult.publicUrl,
      status: 'SENT',
    });
    broadcastLog('success', `Pesan berhasil dikirim via WA ke ${lead.name} (+${lead.cleanPhone})`, { session, leadName: lead.name, siteUrl: pubResult.publicUrl });
    return true;
  } else {
    console.log(pc.red(`   ❌ Gagal kirim pesan: ${sendRes.error}`));
    item.status = 'FAILED';
    item.errorMessage = sendRes.error;
    item.retryCount++;
    updateQueueItem(item);

    recordSentLog({
      queueId: item.id,
      leadName: lead.name,
      phone: lead.cleanPhone,
      time: new Date().toLocaleTimeString('id-ID'),
      session,
      siteUrl: pubResult.publicUrl,
      status: 'FAILED',
    });
    broadcastLog('error', `Gagal kirim pesan WA ke ${lead.name}: ${sendRes.error}`, { session, leadName: lead.name });
    return false;
  }
}

export async function runSessionBatch(session: SessionType, manualLimit?: number): Promise<void> {
  if (isProcessing) {
    console.log(pc.yellow(`⚠️ Sesi lain sedang berjalan. Menunggu giliran...`));
    broadcastLog('warn', `Sesi lain sedang berjalan, permintaan batch diabaikan sementara.`);
    return;
  }

  isProcessing = true;

  try {
    const quotaRemaining = getRemainingDailyQuota();
    console.log(pc.bold(pc.magenta(`\n======================================================`)));
    console.log(pc.bold(pc.magenta(`🎯 MEMULAI SESI ${session.toUpperCase()}`)));
    console.log(pc.bold(pc.magenta(`   Sisa Kuota Hari Ini: ${quotaRemaining}/${CONFIG.maxDailyMessages}`)));
    console.log(pc.bold(pc.magenta(`======================================================`)));
    broadcastLog('batch', `Memulai sesi batch: ${session.toUpperCase()} (Sisa kuota: ${quotaRemaining}/${CONFIG.maxDailyMessages})`, { session });

    if (quotaRemaining <= 0) {
      console.log(
        pc.yellow(`🛑 Kuota harian maksimal (${CONFIG.maxDailyMessages} pesan) sudah tercapai untuk hari ini.`)
      );
      broadcastLog('warn', `Kuota harian maksimal (${CONFIG.maxDailyMessages} pesan) sudah tercapai.`, { session });
      isProcessing = false;
      return;
    }

    let targetCount =
      session === 'pagi'
        ? CONFIG.pagiTargetCount
        : session === 'siang'
        ? CONFIG.siangTargetCount
        : CONFIG.malamTargetCount;

    if (manualLimit) {
      targetCount = manualLimit;
    }

    const batchCount = Math.min(targetCount, quotaRemaining);
    const items = getNextPendingQueue(batchCount, session);

    if (items.length === 0) {
      console.log(pc.yellow(`ℹ️ Tidak ada prospek 'PENDING' dalam antrian.`));
      broadcastLog('info', `Tidak ada prospek PENDING dalam antrian untuk sesi ${session}.`, { session });
      isProcessing = false;
      return;
    }

    console.log(pc.blue(`📦 Mengambil ${items.length} prospek untuk diproses pada sesi ini.`));
    broadcastLog('info', `Memproses ${items.length} prospek dalam sesi ${session}...`, { session });

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      await processQueueItem(item, session);

      // Jeda natural antar pesan jika masih ada antrian berikutnya dalam sesi ini
      if (i < items.length - 1) {
        const delayMs = getRandomDelayMs();
        const delayMinutes = (delayMs / 60000).toFixed(1);
        console.log(
          pc.yellow(
            `\n⏳ Menunggu jeda aman ${delayMinutes} menit (${Math.round(
              delayMs / 1000
            )} detik) sebelum pesan berikutnya...`
          )
        );
        broadcastLog('info', `Menunggu jeda natural ${delayMinutes} m (${Math.round(delayMs / 1000)}s) sebelum pesan berikutnya...`, { session });
        await sleep(delayMs);
      }
    }

    const stats = getPipelineStats();
    console.log(pc.bold(pc.green(`\n🎉 Sesi ${session.toUpperCase()} Selesai!`)));
    console.log(
      pc.cyan(`📊 Total Terkirim Hari Ini: ${stats.todaySent}/${CONFIG.maxDailyMessages} pesan`)
    );
    broadcastLog('success', `Sesi ${session.toUpperCase()} selesai! Total terkirim hari ini: ${stats.todaySent}/${CONFIG.maxDailyMessages}`, { session });
  } catch (err: any) {
    console.error(`Error pada sesi ${session}:`, err);
    broadcastLog('error', `Error pada sesi ${session}: ${err?.message || err}`, { session });
  } finally {
    isProcessing = false;
  }
}

let scheduledTasks: cron.ScheduledTask[] = [];

export function stopCronScheduler(): void {
  scheduledTasks.forEach((t) => t.stop());
  scheduledTasks = [];
  isSchedulerActive = false;
  broadcastLog('info', 'Background scheduler dihentikan (Paused).');
}

export function startCronScheduler(): void {
  if (isSchedulerActive) return;

  console.log(pc.bold(pc.cyan(`\n⏰ Memulai Background Scheduler (Batas: 10 Pesan/Hari):`)));
  console.log(pc.gray(`   - 🌅 Sesi Pagi  [${CONFIG.pagiCron}] -> Target ${CONFIG.pagiTargetCount} pesan`));
  console.log(pc.gray(`   - ☀️ Sesi Siang [${CONFIG.siangCron}] -> Target ${CONFIG.siangTargetCount} pesan`));
  console.log(pc.gray(`   - 🌙 Sesi Malam [${CONFIG.malamCron}] -> Target ${CONFIG.malamTargetCount} pesan`));
  console.log(pc.gray(`   - 🛡️ Jeda Acak : ${CONFIG.minDelaySeconds}s - ${CONFIG.maxDelaySeconds}s antar pesan`));
  console.log(pc.gray(`   - 🧪 Mode      : ${CONFIG.dryRun ? 'DRY RUN (Simulasi)' : 'LIVE WHATSAPP'}\n`));

  scheduledTasks = [];

  // 1. Cron Sesi Pagi
  const taskPagi = cron.schedule(CONFIG.pagiCron, () => {
    runSessionBatch('pagi');
  });
  scheduledTasks.push(taskPagi);

  // 2. Cron Sesi Siang
  const taskSiang = cron.schedule(CONFIG.siangCron, () => {
    runSessionBatch('siang');
  });
  scheduledTasks.push(taskSiang);

  // 3. Cron Sesi Malam
  const taskMalam = cron.schedule(CONFIG.malamCron, () => {
    runSessionBatch('malam');
  });
  scheduledTasks.push(taskMalam);

  isSchedulerActive = true;
  broadcastLog('info', 'Background Cron Scheduler aktif (Pagi 09:00, Siang 13:30, Malam 19:00 WIB).');
}


