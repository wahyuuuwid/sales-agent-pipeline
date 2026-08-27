import path from 'path';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';

// Load .env
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const AUTH_DIR = path.resolve(ROOT_DIR, 'auth_info_baileys');

export const VECTRA_ROOT = path.resolve(ROOT_DIR, '..', 'vectra');
export const VECTRA_DATA_DIR = path.resolve(VECTRA_ROOT, 'data');
export const VECTRA_SITES_FILE = path.resolve(VECTRA_DATA_DIR, 'published_sites.json');
export const VECTRA_TEMPLATES_FILE = path.resolve(VECTRA_DATA_DIR, 'user_templates.json');

export const CONFIG = {
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.6-flash',
  vectraBaseUrl: (process.env.VECTRA_BASE_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  defaultUserId: process.env.VECTRA_USER_ID || 'usr_admin_vectra',
  adminEmail: process.env.VECTRA_ADMIN_EMAIL || 'admin@gmail.com',
  adminPassword: process.env.VECTRA_ADMIN_PASSWORD || '123456',
  adminName: process.env.VECTRA_ADMIN_NAME || 'Admin Vectra',

  supabaseUrl:
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    '',
  supabaseKey:
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '',

  maxDailyMessages: parseInt(process.env.MAX_DAILY_MESSAGES || '10', 10),

  pagiCron: process.env.SCHEDULE_PAGI_CRON || '0 9 * * *',
  siangCron: process.env.SCHEDULE_SIANG_CRON || '30 13 * * *',
  malamCron: process.env.SCHEDULE_MALAM_CRON || '0 19 * * *',

  pagiTargetCount: parseInt(process.env.PAGI_TARGET_COUNT || '3', 10),
  siangTargetCount: parseInt(process.env.SIANG_TARGET_COUNT || '4', 10),
  malamTargetCount: parseInt(process.env.MALAM_TARGET_COUNT || '3', 10),

  minDelaySeconds: parseInt(process.env.MIN_DELAY_SECONDS || '180', 10),
  maxDelaySeconds: parseInt(process.env.MAX_DELAY_SECONDS || '480', 10),

  dryRun: process.env.DRY_RUN === 'true',
  senderName: process.env.SENDER_NAME || 'Wahyu',
};

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function cleanPhone(raw: any): string | null {
  if (!raw) return null;
  let p = String(raw).trim().replace(/\D/g, '');
  if (p.startsWith('08')) p = '62' + p.slice(1);
  else if (p.startsWith('8') && p.length >= 9) p = '62' + p;
  if (!/^62\d{8,13}$/.test(p)) return null;
  return p;
}

export function cleanSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

export function cleanShortAddress(raw: string): string {
  if (!raw) return 'Indonesia';

  // 1. Hilangkan plus code seperti "M67F+GX8, " atau "8Q7X+99, "
  let cleaned = raw.replace(/^[A-Z0-9]{4,8}\+[A-Z0-9]{2,4},?\s*/i, '').trim();

  // 2. Hilangkan kode pos 5 digit di mana saja
  cleaned = cleaned.replace(/\s*\b\d{5}\b\s*/g, ' ').trim();

  // 3. Hilangkan "Indonesia" di akhir
  cleaned = cleaned.replace(/,?\s*Indonesia$/i, '').trim();

  // 4. Standarisasi singkatan
  cleaned = cleaned
    .replace(/Kecamatan\s+/gi, 'Kec. ')
    .replace(/Kabupaten\s+/gi, 'Kab. ')
    .replace(/Kelurahan\s+/gi, 'Kel. ');

  // 5. Pecah berdasarkan koma
  let parts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  // Buang segmen RT / RW
  parts = parts.filter((p) => !/^(RT|RW)[\.\s]*\d+/i.test(p));

  // Jika terlalu panjang (> 3 bagian), ambil bagian utama (nama jalan/dusun) + kecamatan & kabupaten
  if (parts.length > 3) {
    const first = parts[0];
    const kec = parts.find((p) => p.includes('Kec.'));
    const kab = parts.find((p) => p.includes('Kab.'));
    if (kec && kab) {
      parts = [first, kec, kab];
    } else {
      parts = [first, parts[parts.length - 2], parts[parts.length - 1]];
    }
  }

  // Buang duplikat atau bagian yang sama
  const uniqueParts = Array.from(new Set(parts.map((p) => p.replace(/^Kab\.\s*/i, '').trim())));
  cleaned = uniqueParts.join(', ');

  // Jika masih terlalu panjang (> 45 karakter), sederhanakan lagi
  if (cleaned.length > 45 && uniqueParts.length >= 2) {
    cleaned = uniqueParts.slice(-2).join(', ');
  }

  return cleaned.replace(/^,\s*/, '').replace(/,\s*$/, '').trim() || 'Indonesia';
}

export function cleanShortCity(rawAddress: string): string {
  if (!rawAddress) return 'Indonesia';
  const parts = rawAddress.split(',').map((p) => p.trim()).filter(Boolean);
  const kabSegment = parts.find((p) => /kabupaten|kab\.|kota/i.test(p));
  if (kabSegment) {
    return kabSegment.replace(/Kabupaten\s+/i, '').replace(/Kab\.\s*/i, '').replace(/\d{5}/g, '').trim();
  }
  if (parts.length >= 2) {
    return parts[parts.length - 2].replace(/\d{5}/g, '').trim();
  }
  return parts[0] || 'Indonesia';
}


