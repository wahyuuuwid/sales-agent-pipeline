import fs from 'fs';
import Papa from 'papaparse';
import pc from 'picocolors';
import { cleanPhone } from './config.js';
import type { LeadRecord } from './types.js';
import { bulkSaveLeads } from './storage.js';

function hasValidWebsite(val: any): boolean {
  if (!val) return false;
  const str = String(val).trim().toLowerCase();
  const invalid = ['', '-', 'n/a', 'null', 'undefined', 'tidak ada', 'none', 'no'];
  return !invalid.includes(str);
}

function parseNumber(val: any, fallback = 0): number {
  if (!val) return fallback;
  const cleaned = String(val).replace(',', '.').replace(/[^\d.]/g, '');
  return parseFloat(cleaned) || fallback;
}

export async function importLeadsFromCsv(filePath: string): Promise<{
  totalRead: number;
  imported: number;
  skippedHasWebsite: number;
  skippedNoPhone: number;
  skippedDuplicate: number;
}> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File CSV tidak ditemukan di: ${filePath}`);
  }

  const csvContent = fs.readFileSync(filePath, 'utf-8');

  return new Promise((resolve, reject) => {
    Papa.parse(csvContent, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const rows = results.data as Record<string, any>[];
        const validLeads: LeadRecord[] = [];

        let skippedHasWebsite = 0;
        let skippedNoPhone = 0;

        rows.forEach((row, idx) => {
          const name = (
            row.name ||
            row.nama ||
            row['Nama Bisnis'] ||
            row['nama_bisnis'] ||
            row.title ||
            ''
          ).trim();

          if (!name) return;

          const website = row.website || row.Website || row.web || row.url || '';
          if (hasValidWebsite(website)) {
            skippedHasWebsite++;
            return;
          }

          const rawPhone =
            row.phone ||
            row.telepon ||
            row['No Telepon'] ||
            row['no telepon'] ||
            row.telp ||
            row['phone number'] ||
            '';

          const validPhone = cleanPhone(rawPhone);
          if (!validPhone) {
            skippedNoPhone++;
            return;
          }

          const rating = parseNumber(row.rating || row.score || 0);
          const reviews = Math.round(parseNumber(row.reviews || row.user_ratings_total || 0));

          // Kategori & review keywords
          const mainCategory = row.main_category || row.category || row.kategori || '';
          let categories: string[] = [];
          if (row.categories) {
            categories = String(row.categories)
              .split(/[,|;]/)
              .map((s) => s.trim())
              .filter(Boolean);
          }

          let reviewKeywords: string[] = [];
          if (row.review_keywords) {
            reviewKeywords = String(row.review_keywords)
              .split(/[,|;]/)
              .map((s) => s.trim())
              .filter(Boolean);
          }

          const photoUrl = row.featured_image || row.photo || row.image || row.imageUrl || '';
          const address = row.address || row.alamat || '';
          const workdayTiming = row.workday_timing || row.hours || row.jam_buka || '';
          const description = row.description || row.deskripsi || '';
          const gmapLink =
            row.link ||
            row.gmap_link ||
            `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}`;

          const lead: LeadRecord = {
            id: row.place_id || `lead_${Date.now()}_${idx}`,
            name,
            rawPhone,
            cleanPhone: validPhone,
            rating,
            reviews,
            website,
            address,
            description,
            mainCategory,
            categories,
            reviewKeywords,
            photoUrl,
            workdayTiming,
            gmapLink,
            createdAt: new Date().toISOString(),
          };

          validLeads.push(lead);
        });

        const { added, skipped } = bulkSaveLeads(validLeads);

        console.log(pc.bold(pc.green(`\n📊 HASIL IMPORT CSV:`)));
        console.log(pc.gray(`   Total Baris Terbaca    : ${rows.length}`));
        console.log(pc.cyan(`   ✅ Berhasil Ditambahkan : ${added} prospek`));
        console.log(pc.yellow(`   ⏭️ Sudah Ada (Duplikat) : ${skipped} prospek`));
        console.log(pc.gray(`   🚫 Sudah Punya Website : ${skippedHasWebsite} prospek`));
        console.log(pc.gray(`   ⚠️ Nomor WA Tidak Valid: ${skippedNoPhone} prospek\n`));

        resolve({
          totalRead: rows.length,
          imported: added,
          skippedHasWebsite,
          skippedNoPhone,
          skippedDuplicate: skipped,
        });
      },
      error: (err: any) => {
        reject(err);
      },
    });
  });
}

