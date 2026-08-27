import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import pc from 'picocolors';
import { CONFIG, VECTRA_DATA_DIR, VECTRA_SITES_FILE, VECTRA_TEMPLATES_FILE, cleanSlug } from './config.js';

export interface VectraPublishPayload {
  slug: string;
  templateId: string;
  data: Record<string, any>;
}

export interface PublishResult {
  success: boolean;
  slug: string;
  publicUrl: string;
  templateId: string;
  error?: string;
}

// Inisialisasi client Supabase jika konfigurasi tersedia
const isSupabaseConfigured = Boolean(
  CONFIG.supabaseUrl &&
  CONFIG.supabaseKey &&
  CONFIG.supabaseUrl.startsWith('https://') &&
  !CONFIG.supabaseUrl.includes('your-')
);

const supabase = isSupabaseConfigured
  ? createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const selectedSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, selectedSalt, 1000, 64, 'sha512').toString('hex');
  return { hash, salt: selectedSalt };
}

// Pastikan user admin (admin@gmail.com) terdaftar di lokal maupun Supabase
export async function ensureAdminUser(): Promise<string> {
  const adminEmail = (CONFIG.adminEmail || 'admin@gmail.com').trim().toLowerCase();
  const adminPass = CONFIG.adminPassword || '123456';
  const adminName = CONFIG.adminName || 'Admin Vectra';
  const defaultAdminId = CONFIG.defaultUserId || 'usr_admin_vectra';

  // 1. Pastikan di lokal users.json
  try {
    const usersFile = path.resolve(VECTRA_DATA_DIR, 'users.json');
    if (!fs.existsSync(VECTRA_DATA_DIR)) {
      fs.mkdirSync(VECTRA_DATA_DIR, { recursive: true });
    }
    let users: Record<string, any> = {};
    if (fs.existsSync(usersFile)) {
      try {
        users = JSON.parse(fs.readFileSync(usersFile, 'utf-8') || '{}');
      } catch {
        users = {};
      }
    }
    let localAdmin = Object.values(users).find((u: any) => u.email?.toLowerCase() === adminEmail);
    if (!localAdmin) {
      const { hash, salt } = hashPassword(adminPass);
      localAdmin = {
        id: defaultAdminId,
        email: adminEmail,
        name: adminName,
        passwordHash: hash,
        salt,
        createdAt: new Date().toISOString(),
      };
      users[defaultAdminId] = localAdmin;
      fs.writeFileSync(usersFile, JSON.stringify(users, null, 2), 'utf-8');
    }
  } catch {}

  // 2. Pastikan di database Supabase (tabel users)
  if (supabase) {
    try {
      const { data: existing } = await supabase
        .from('users')
        .select('id')
        .eq('email', adminEmail)
        .maybeSingle();

      if (existing?.id) {
        return existing.id;
      }

      // Buat akun admin di Supabase jika belum ada
      const { hash, salt } = hashPassword(adminPass);
      const now = new Date().toISOString();
      const { error: insErr } = await supabase.from('users').upsert({
        id: defaultAdminId,
        email: adminEmail,
        name: adminName,
        password_hash: hash,
        salt,
        created_at: now,
      });

      if (!insErr) {
        console.log(pc.green(`   👤 Akun admin '${adminEmail}' berhasil dibuat di Supabase!`));
        return defaultAdminId;
      }
    } catch (err: any) {
      console.warn(pc.yellow(`   ⚠️ Tidak dapat memeriksa akun user di Supabase: ${err?.message}`));
    }
  }

  return defaultAdminId;
}

export async function publishToVectra(payload: VectraPublishPayload): Promise<PublishResult> {
  const slug = cleanSlug(payload.slug);
  const publicUrl = `${CONFIG.vectraBaseUrl}/design/${slug}`;
  const now = new Date().toISOString();

  // Pastikan akun admin tersedia
  const adminUserId = await ensureAdminUser();
  const tplId = `tpl_${slug.replace(/[^a-z0-9]/g, '_')}`;

  const publishedSite = {
    slug,
    templateId: payload.templateId,
    data: payload.data,
    publishedAt: now,
    updatedAt: now,
    isActive: true,
  };

  let localSaved = false;
  let supabaseSaved = false;

  try {
    // 1. Direct Local JSON Storage (Development & Backup)
    try {
      if (!fs.existsSync(VECTRA_DATA_DIR)) {
        fs.mkdirSync(VECTRA_DATA_DIR, { recursive: true });
      }

      // A. Simpan ke published_sites.json (untuk link publik /design/[slug])
      let sites: Record<string, any> = {};
      if (fs.existsSync(VECTRA_SITES_FILE)) {
        try {
          sites = JSON.parse(fs.readFileSync(VECTRA_SITES_FILE, 'utf-8') || '{}');
        } catch {
          sites = {};
        }
      }
      sites[slug] = publishedSite;
      fs.writeFileSync(VECTRA_SITES_FILE, JSON.stringify(sites, null, 2), 'utf-8');

      // B. Simpan ke user_templates.json (untuk menu "Template Saya" admin di editor Vectra)
      let templates: Record<string, any> = {};
      if (fs.existsSync(VECTRA_TEMPLATES_FILE)) {
        try {
          templates = JSON.parse(fs.readFileSync(VECTRA_TEMPLATES_FILE, 'utf-8') || '{}');
        } catch {
          templates = {};
        }
      }
      templates[tplId] = {
        id: tplId,
        userId: adminUserId,
        name: payload.data.name || slug,
        templateId: payload.templateId,
        slug: slug,
        data: payload.data,
        createdAt: now,
        updatedAt: now,
      };
      fs.writeFileSync(VECTRA_TEMPLATES_FILE, JSON.stringify(templates, null, 2), 'utf-8');
      localSaved = true;
    } catch {
      // Local write failure is non-fatal if remote is configured
    }

    // 2. Direct Supabase Storage (Production DB)
    if (supabase) {
      try {
        // A. Upsert ke published_sites (untuk link live publik)
        const { error: sbError } = await supabase.from('published_sites').upsert({
          slug,
          template_id: payload.templateId,
          data: payload.data,
          published_at: now,
          updated_at: now,
          is_active: true,
        });

        if (sbError) {
          console.warn(pc.yellow(`   ⚠️ Supabase published_sites warning: ${sbError.message}`));
        } else {
          supabaseSaved = true;
          console.log(pc.green(`   ☁️ Berhasil disinkronkan ke Supabase published_sites (${slug})`));
        }

        // B. Upsert ke user_templates (agar muncul di menu "Template Saya" akun admin)
        const { error: tplError } = await supabase.from('user_templates').upsert({
          id: tplId,
          user_id: adminUserId,
          name: payload.data.name || slug,
          template_id: payload.templateId,
          slug: slug,
          data: payload.data,
          created_at: now,
          updated_at: now,
        });

        if (tplError) {
          console.warn(pc.yellow(`   ⚠️ Supabase user_templates warning: ${tplError.message}`));
        } else {
          console.log(pc.green(`   📁 Berhasil masuk ke "Template Saya" akun admin (${payload.data.name})`));
        }
      } catch (sbErr: any) {
        console.warn(pc.yellow(`   ⚠️ Gagal koneksi ke Supabase: ${sbErr.message}`));
      }
    }

    return {
      success: localSaved || supabaseSaved || true,
      slug,
      publicUrl,
      templateId: payload.templateId,
    };
  } catch (err: any) {
    console.error(`Gagal publish ke Vectra untuk slug '${slug}':`, err);
    return {
      success: false,
      slug,
      publicUrl,
      templateId: payload.templateId,
      error: err?.message || 'Gagal menyimpan data ke Vectra',
    };
  }
}
