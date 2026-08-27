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

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRandomDelayMs(): number {
  const min = CONFIG.minDelaySeconds * 1000;
  const max = CONFIG.maxDelaySeconds * 1000;
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

let isProcessing = false;

export async function processQueueItem(item: QueueItem, session: SessionType): Promise<boolean> {
  const lead = item.lead;
  console.log(pc.cyan(`\n⚡ [${session.toUpperCase()}] Memproses: ${lead.name} (${lead.cleanPhone})`));

  // 1. Generate Site & Copywriting
  item.status = 'GENERATING';
  updateQueueItem(item);

  console.log(pc.gray(`   🧠 Mengenerate konten website & menyiapkan preview...`));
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
    return false;
  }
}

export async function runSessionBatch(session: SessionType, manualLimit?: number): Promise<void> {
  if (isProcessing) {
    console.log(pc.yellow(`⚠️ Sesi lain sedang berjalan. Menunggu giliran...`));
    return;
  }

  isProcessing = true;

  try {
    const quotaRemaining = getRemainingDailyQuota();
    console.log(pc.bold(pc.magenta(`\n======================================================`)));
    console.log(pc.bold(pc.magenta(`🎯 MEMULAI SESI ${session.toUpperCase()}`)));
    console.log(pc.bold(pc.magenta(`   Sisa Kuota Hari Ini: ${quotaRemaining}/${CONFIG.maxDailyMessages}`)));
    console.log(pc.bold(pc.magenta(`======================================================`)));

    if (quotaRemaining <= 0) {
      console.log(
        pc.yellow(`🛑 Kuota harian maksimal (${CONFIG.maxDailyMessages} pesan) sudah tercapai untuk hari ini.`)
      );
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
      isProcessing = false;
      return;
    }

    console.log(pc.blue(`📦 Mengambil ${items.length} prospek untuk diproses pada sesi ini.`));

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
        await sleep(delayMs);
      }
    }

    const stats = getPipelineStats();
    console.log(pc.bold(pc.green(`\n🎉 Sesi ${session.toUpperCase()} Selesai!`)));
    console.log(
      pc.cyan(`📊 Total Terkirim Hari Ini: ${stats.todaySent}/${CONFIG.maxDailyMessages} pesan`)
    );
  } catch (err) {
    console.error(`Error pada sesi ${session}:`, err);
  } finally {
    isProcessing = false;
  }
}

export function startCronScheduler(): void {
  console.log(pc.bold(pc.cyan(`\n⏰ Memulai Background Scheduler (Batas: 10 Pesan/Hari):`)));
  console.log(pc.gray(`   - 🌅 Sesi Pagi  [${CONFIG.pagiCron}] -> Target ${CONFIG.pagiTargetCount} pesan`));
  console.log(pc.gray(`   - ☀️ Sesi Siang [${CONFIG.siangCron}] -> Target ${CONFIG.siangTargetCount} pesan`));
  console.log(pc.gray(`   - 🌙 Sesi Malam [${CONFIG.malamCron}] -> Target ${CONFIG.malamTargetCount} pesan`));
  console.log(pc.gray(`   - 🛡️ Jeda Acak : ${CONFIG.minDelaySeconds}s - ${CONFIG.maxDelaySeconds}s antar pesan`));
  console.log(pc.gray(`   - 🧪 Mode      : ${CONFIG.dryRun ? 'DRY RUN (Simulasi)' : 'LIVE WHATSAPP'}\n`));

  // 1. Cron Sesi Pagi
  cron.schedule(CONFIG.pagiCron, () => {
    runSessionBatch('pagi');
  });

  // 2. Cron Sesi Siang
  cron.schedule(CONFIG.siangCron, () => {
    runSessionBatch('siang');
  });

  // 3. Cron Sesi Malam
  cron.schedule(CONFIG.malamCron, () => {
    runSessionBatch('malam');
  });
}

