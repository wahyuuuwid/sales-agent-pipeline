import pc from 'picocolors';
import path from 'path';
import { ROOT_DIR, CONFIG } from './config.js';
import { importLeadsFromCsv } from './csvImporter.js';
import { getPipelineStats, getTodayLog, getAllQueue } from './storage.js';
import { runSessionBatch, startCronScheduler, processQueueItem } from './scheduler.js';
import { initWhatsAppClient } from './waClient.js';
import type { SessionType } from './types.js';

const args = process.argv.slice(2);
const command = args[0] || 'help';

async function main() {
  switch (command) {
    case 'import': {
      const csvArg = args[1];
      const defaultCsv = path.resolve(
        ROOT_DIR,
        '..',
        'restaurant-in-wangon-central-java-indonesia-overview.csv'
      );
      const targetPath = csvArg ? path.resolve(process.cwd(), csvArg) : defaultCsv;

      console.log(pc.bold(pc.cyan(`📥 Mengimport data prospek dari: ${targetPath}`)));
      try {
        await importLeadsFromCsv(targetPath);
      } catch (err: any) {
        console.error(pc.red(`❌ Gagal import: ${err.message}`));
      }
      break;
    }

    case 'status': {
      const stats = getPipelineStats();
      const today = getTodayLog();
      const queue = getAllQueue();

      console.log(pc.bold(pc.cyan(`\n======================================================`)));
      console.log(pc.bold(pc.cyan(`📊 STATUS PIPELINE AUTONOMOUS AI AGENT`)));
      console.log(pc.bold(pc.cyan(`======================================================`)));

      console.log(pc.white(`📁 Total Prospek di Database : ${pc.bold(stats.totalLeads)}`));
      console.log(pc.yellow(`⏳ Antrian Menunggu (Pending): ${pc.bold(stats.pendingCount)}`));
      console.log(pc.blue(`🌐 Website Siap (Ready)      : ${pc.bold(stats.readyCount)}`));
      console.log(pc.green(`✅ Pesan Terkirim Total     : ${pc.bold(stats.sentCount)}`));
      console.log(pc.red(`❌ Gagal Terkirim           : ${pc.bold(stats.failedCount)}`));

      console.log(pc.bold(pc.magenta(`\n📅 KUOTA PENGIRIMAN HARI INI (${today.date}):`)));
      console.log(
        pc.magenta(
          `   Total Terkirim : ${today.totalSent}/${CONFIG.maxDailyMessages} (Sisa Kuota: ${stats.todayRemaining})`
        )
      );
      console.log(pc.gray(`   - 🌅 Sesi Pagi  : ${today.pagiCount}/${CONFIG.pagiTargetCount}`));
      console.log(pc.gray(`   - ☀️ Sesi Siang : ${today.siangCount}/${CONFIG.siangTargetCount}`));
      console.log(pc.gray(`   - 🌙 Sesi Malam : ${today.malamCount}/${CONFIG.malamTargetCount}`));

      const recentSent = queue.filter((q) => q.status === 'SENT').slice(-5).reverse();
      if (recentSent.length > 0) {
        console.log(pc.bold(pc.green(`\n🔗 5 Website & Pesan Terakhir yang Terkirim:`)));
        recentSent.forEach((item, idx) => {
          console.log(
            pc.gray(
              `   ${idx + 1}. [${item.lead.name}] -> ${pc.underline(pc.cyan(item.siteUrl || '-'))}`
            )
          );
        });
      }
      console.log(pc.bold(pc.cyan(`======================================================\n`)));
      break;
    }

    case 'dry-run': {
      console.log(pc.bold(pc.yellow(`🧪 MENJALANKAN MODE SIMULASI (DRY RUN)...`)));
      CONFIG.dryRun = true;
      const count = parseInt(args[1] || '1', 10);
      await runSessionBatch('pagi', count);
      break;
    }

    case 'process-now': {
      const session = (args[1] || 'pagi') as SessionType;
      const count = args[2] ? parseInt(args[2], 10) : undefined;
      console.log(pc.bold(pc.cyan(`⚡ Memicu eksekusi manual untuk sesi '${session}'...`)));
      await runSessionBatch(session, count);
      break;
    }

    case 'auth-wa': {
      console.log(pc.bold(pc.cyan(`📱 Menghubungkan ke WhatsApp Web Socket...`)));
      await initWhatsAppClient();
      break;
    }

    case 'start':
    case 'daemon': {
      console.log(pc.bold(pc.green(`🚀 Menjalankan Autonomous AI Agent Bot Daemon...`)));
      if (!CONFIG.dryRun) {
        await initWhatsAppClient();
      }
      startCronScheduler();
      break;
    }

    case 'simulate-chat': {
      const phoneArg = args[1];
      const messageArg = args.slice(2).join(' ');

      if (!phoneArg || !messageArg) {
        console.log(pc.yellow(`ℹ️ Penggunaan: npm run simulate-chat [nomor_hp] [pesan]`));
        console.log(pc.gray(`   Contoh: npm run simulate-chat 62882007053803 "Boleh silahkan mas"`));
        break;
      }

      console.log(pc.bold(pc.cyan(`\n🧪 SIMULASI PESAN MASUK DARI OWNER (+${phoneArg}):`)));
      console.log(pc.gray(`   Pesan: "${messageArg}"`));

      const { handleIncomingCustomerMessage } = await import('./marketingAgent.js');
      CONFIG.dryRun = true;
      const res = await handleIncomingCustomerMessage(phoneArg, messageArg);
      if (res.replied) {
        console.log(pc.green(`\n✅ Respon AI Marketing Agent berhasil dihasilkan!`));
      } else {
        console.log(pc.yellow(`\nℹ️ Tidak ada respon yang dihasilkan.`));
      }
      break;
    }

    case 'list-chats':
    case 'chats': {
      const { getAllConversations } = await import('./storage.js');
      const convos = Object.values(getAllConversations());

      console.log(pc.bold(pc.cyan(`\n======================================================`)));
      console.log(pc.bold(pc.cyan(`💬 DAFTAR PERCAKAPAN MARKETING AGENT (${convos.length})`)));
      console.log(pc.bold(pc.cyan(`======================================================`)));

      if (convos.length === 0) {
        console.log(pc.gray(`   Belum ada percakapan aktif.`));
      } else {
        convos.forEach((c, idx) => {
          console.log(
            pc.white(`\n${idx + 1}. [${c.leadName}] (+${c.cleanPhone}) - Stage: ${pc.bold(pc.yellow(c.stage))}`)
          );
          console.log(pc.gray(`   🔗 Site: ${c.siteUrl}`));
          console.log(pc.gray(`   💬 Total Pesan: ${c.messages.length}`));
          const lastMsg = c.messages[c.messages.length - 1];
          if (lastMsg) {
            console.log(
              pc.gray(`   🕒 Terakhir (${lastMsg.fromMe ? 'Bot' : 'Owner'}): "${lastMsg.text.slice(0, 60)}..."`)
            );
          }
        });
      }
      console.log(pc.bold(pc.cyan(`\n======================================================\n`)));
      break;
    }

    default: {
      console.log(pc.bold(`\n🤖 Autonomous AI Agent CLI - Command List:`));
      console.log(`   ${pc.cyan('npm run import [file.csv]')}            : Import prospek baru dari CSV Google Maps`);
      console.log(`   ${pc.cyan('npm run status')}                       : Cek statistik, antrian & kuota harian`);
      console.log(`   ${pc.cyan('npm run dry-run [count]')}              : Test generate website & pesan cold outreach`);
      console.log(`   ${pc.cyan('npm run simulate-chat [no] [pesan]')}   : Simulasi interaksi chat owner ke AI Marketing`);
      console.log(`   ${pc.cyan('npm run chats')}                        : Lihat daftar percakapan aktif`);
      console.log(`   ${pc.cyan('npm run process-now [sesi]')}           : Eksekusi batch manual (pagi/siang/malam)`);
      console.log(`   ${pc.cyan('npm run auth-wa')}                      : Scan QR code WhatsApp`);
      console.log(`   ${pc.cyan('npm run start')}                        : Jalankan bot scheduler di background\n`);
      break;
    }
  }
}

main().catch((err) => {
  console.error(pc.red('Fatal error:'), err);
});

