import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import pc from 'picocolors';
import { CONFIG, VECTRA_SITES_FILE, VECTRA_TEMPLATES_FILE } from './config.js';
import { ensureAdminUser } from './vectraPublisher.js';

async function syncAllToSupabase() {
  console.log(pc.cyan('\n🚀 MEMULAI SINKRONISASI DATABASE KE SUPABASE...\n'));

  if (!CONFIG.supabaseUrl || !CONFIG.supabaseKey || !CONFIG.supabaseUrl.startsWith('https://')) {
    console.log(pc.yellow('⚠️ Konfigurasi SUPABASE_URL atau SUPABASE_KEY belum diisi di file .env.'));
    console.log(pc.gray('   Silakan isi SUPABASE_URL dan SUPABASE_KEY terlebih dahulu.\n'));
    return;
  }

  const supabase = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Pastikan User Admin terdaftar
  console.log(pc.bold('1. Memeriksa Akun Admin...'));
  const adminUserId = await ensureAdminUser();
  console.log(pc.green(`   ✅ Akun Admin OK (ID: ${adminUserId}, Email: ${CONFIG.adminEmail})\n`));

  // 2. Sinkronisasi Published Sites
  console.log(pc.bold('2. Menyinkronkan Published Sites (Live Links)...'));
  if (fs.existsSync(VECTRA_SITES_FILE)) {
    const sites = JSON.parse(fs.readFileSync(VECTRA_SITES_FILE, 'utf-8') || '{}');
    let countSites = 0;
    for (const [slug, item] of Object.entries<any>(sites)) {
      const { error } = await supabase.from('published_sites').upsert({
        slug,
        template_id: item.templateId,
        data: item.data,
        published_at: item.publishedAt || new Date().toISOString(),
        updated_at: item.updatedAt || new Date().toISOString(),
        is_active: item.isActive ?? true,
      });
      if (error) {
        console.warn(pc.yellow(`   ⚠️ Gagal upload site ${slug}: ${error.message}`));
      } else {
        countSites++;
        console.log(pc.green(`   🌐 Site terupload: /design/${slug}`));
      }
    }
    console.log(pc.cyan(`   ✨ Total ${countSites} published sites berhasil disinkronkan ke Supabase.\n`));
  }

  // 3. Sinkronisasi User Templates (Daftar Template Admin)
  console.log(pc.bold('3. Menyinkronkan User Templates (Menu "Template Saya")...'));
  if (fs.existsSync(VECTRA_TEMPLATES_FILE)) {
    const templates = JSON.parse(fs.readFileSync(VECTRA_TEMPLATES_FILE, 'utf-8') || '{}');
    let countTpl = 0;
    for (const [id, item] of Object.entries<any>(templates)) {
      const { error } = await supabase.from('user_templates').upsert({
        id,
        user_id: adminUserId,
        name: item.name,
        template_id: item.templateId,
        slug: item.slug || '',
        data: item.data,
        created_at: item.createdAt || new Date().toISOString(),
        updated_at: item.updatedAt || new Date().toISOString(),
      });
      if (error) {
        console.warn(pc.yellow(`   ⚠️ Gagal upload template ${id}: ${error.message}`));
      } else {
        countTpl++;
        console.log(pc.green(`   📁 Template terupload: ${item.name} (${item.templateId})`));
      }
    }
    console.log(pc.cyan(`   ✨ Total ${countTpl} templates berhasil disinkronkan ke menu "Template Saya" akun admin.\n`));
  }

  console.log(pc.bold(pc.green('🎉 SINKRONISASI SUPABASE SELESAI!\n')));
}

syncAllToSupabase().catch(console.error);

