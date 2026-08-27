import pc from 'picocolors';
import { CONFIG } from './config.js';
import { startCronScheduler } from './scheduler.js';
import { initWhatsAppClient } from './waClient.js';
import { getPipelineStats } from './storage.js';

async function bootstrap() {
  console.log(pc.bold(pc.cyan(`\n======================================================`)));
  console.log(pc.bold(pc.cyan(`🤖 NEUVICODE AUTONOMOUS AI AGENT PIPELINE`)));
  console.log(pc.bold(pc.cyan(`   Nexora (Outreach) + Vectra (Auto-Builder)`)));
  console.log(pc.bold(pc.cyan(`======================================================`)));

  const stats = getPipelineStats();
  console.log(pc.white(`📁 Prospek Terdaftar : ${pc.bold(stats.totalLeads)}`));
  console.log(pc.yellow(`⏳ Antrian Pending   : ${pc.bold(stats.pendingCount)}`));
  console.log(pc.green(`✅ Terkirim Hari Ini : ${pc.bold(stats.todaySent)} / ${CONFIG.maxDailyMessages}`));
  console.log(pc.magenta(`🛡️ Batas Maksimal    : 10 Pesan / Hari (Pagi, Siang, Malam)`));
  console.log(pc.gray(`⏱️ Jeda Human-like   : ${CONFIG.minDelaySeconds}s - ${CONFIG.maxDelaySeconds}s per pesan`));

  if (!CONFIG.dryRun) {
    console.log(pc.blue(`\n📱 Menginisialisasi WhatsApp Gateway...`));
    await initWhatsAppClient();
  } else {
    console.log(pc.yellow(`\n🧪 Berjalan dalam mode DRY RUN (Simulasi tanpa kirim WA asli).`));
  }

  startCronScheduler();

  console.log(pc.green(`\n✨ Daemon aktif dan siap bekerja di background!`));
}

bootstrap().catch((err) => {
  console.error(pc.red('Gagal memulai bootstrap daemon:'), err);
});

