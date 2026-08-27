import { GoogleGenerativeAI } from '@google/generative-ai';
import pc from 'picocolors';
import { CONFIG, cleanSlug, cleanShortAddress, cleanShortCity } from './config.js';
import type { LeadRecord } from './types.js';
import { scrapeGmapsPhotos } from './gmapsScraper.js';

export interface GeneratedSitePackage {
  templateId: string;
  slug: string;
  restaurantData: Record<string, any>;
  messageText: string;
}

/* ──────────────── TEMPLATE PALETTES & PRESETS ──────────────── */

const TEMPLATE_PRESETS: Record<string, any> = {
  cafe: {
    templateId: 'cafe',
    colors: {
      ink: '#1e1815',
      cream: '#f9f6f0',
      accent: '#c58f69',
      accent2: '#52796f',
      gold: '#d4a373',
      paper: '#fffdf9',
    },
    heroImg:
      'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?q=80&w=1600&auto=format&fit=crop',
    aboutImg:
      'https://images.unsplash.com/photo-1442512595331-e89e73853f31?q=80&w=800&auto=format&fit=crop',
    gallery: [
      'https://images.unsplash.com/photo-1554118811-1e0d58224f24?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1509785307050-d4066910ec1e?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?q=80&w=500&auto=format&fit=crop',
    ],
  },
  streetFood: {
    templateId: 'streetFood',
    colors: {
      ink: '#18181b',
      cream: '#fff1f2',
      accent: '#ff4d6d',
      accent2: '#e11d48',
      gold: '#f59e0b',
      paper: '#ffffff',
    },
    heroImg:
      'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?q=80&w=1600&auto=format&fit=crop',
    aboutImg:
      'https://images.unsplash.com/photo-1504674900247-0877df9cc836?q=80&w=800&auto=format&fit=crop',
    gallery: [
      'https://images.unsplash.com/photo-1563245372-f21724e3856d?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1565299585323-38d6b0865b47?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1512058564366-18510be2db19?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1540420773420-3366772f4999?q=80&w=500&auto=format&fit=crop',
    ],
  },
  steak: {
    templateId: 'steak',
    colors: {
      ink: '#120f0e',
      cream: '#fdfaf6',
      accent: '#e74c3c',
      accent2: '#8b0000',
      gold: '#d4af37',
      paper: '#1a1615',
    },
    heroImg:
      'https://images.unsplash.com/photo-1544025162-d76694265947?q=80&w=1600&auto=format&fit=crop',
    aboutImg:
      'https://images.unsplash.com/photo-1558030006-450675393462?q=80&w=800&auto=format&fit=crop',
    gallery: [
      'https://images.unsplash.com/photo-1558030006-450675393462?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1544025162-d76694265947?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1504674900247-0877df9cc836?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1529193591184-b1d58069ecdd?q=80&w=500&auto=format&fit=crop',
    ],
  },
  pizza: {
    templateId: 'pizza',
    colors: {
      ink: '#18120c',
      cream: '#fffdfa',
      accent: '#d94f26',
      accent2: '#2d6a4f',
      gold: '#f39c12',
      paper: '#fffaf2',
    },
    heroImg:
      'https://images.unsplash.com/photo-1513104890138-7c749659a591?q=80&w=1600&auto=format&fit=crop',
    aboutImg:
      'https://images.unsplash.com/photo-1579684947550-22e945225d9a?q=80&w=800&auto=format&fit=crop',
    gallery: [
      'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1590947132387-155cc02f3212?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1513104890138-7c749659a591?q=80&w=500&auto=format&fit=crop',
    ],
  },
  darkLux: {
    templateId: 'darkLux',
    colors: {
      ink: '#0a0a0c',
      cream: '#e4e4e7',
      accent: '#c79a3d',
      accent2: '#71717a',
      gold: '#eab308',
      paper: '#121216',
    },
    heroImg:
      'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?q=80&w=1600&auto=format&fit=crop',
    aboutImg:
      'https://images.unsplash.com/photo-1550966871-3ed3cdb5ed0c?q=80&w=800&auto=format&fit=crop',
    gallery: [
      'https://images.unsplash.com/photo-1514933651103-005eec06c04b?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1543007630-9710e4a00a20?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1559339352-11d035aa65de?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1600891964599-f61ba0e24092?q=80&w=500&auto=format&fit=crop',
    ],
  },
  elegant: {
    templateId: 'elegant',
    colors: {
      ink: '#201a14',
      cream: '#f4eedf',
      accent: '#a8432b',
      accent2: '#5b6a44',
      gold: '#c79a3d',
      paper: '#fbf7ee',
    },
    heroImg:
      'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?q=80&w=1600&auto=format&fit=crop',
    aboutImg:
      'https://images.unsplash.com/photo-1552566626-52f8b828add9?q=80&w=800&auto=format&fit=crop',
    gallery: [
      'https://images.unsplash.com/photo-1414235077428-338989a2e8c0?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1600891964599-f61ba0e24092?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1559339352-11d035aa65de?q=80&w=500&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1504674900247-0877df9cc836?q=80&w=500&auto=format&fit=crop',
    ],
  },
};

/* ──────────────── HEURISTIC CLASSIFIER ──────────────── */

export function detectNicheTemplate(lead: LeadRecord): string {
  const text = `${lead.name} ${lead.mainCategory || ''} ${(lead.categories || []).join(' ')} ${
    lead.description || ''
  } ${(lead.reviewKeywords || []).join(' ')}`.toLowerCase();

  if (text.includes('kopi') || text.includes('coffee') || text.includes('cafe') || text.includes('kafe')) {
    return 'cafe';
  }
  if (text.includes('steak') || text.includes('grill') || text.includes('bbq') || text.includes('iga bakar')) {
    return 'steak';
  }
  if (text.includes('pizza') || text.includes('pasta') || text.includes('italian')) {
    return 'pizza';
  }
  if (
    text.includes('warung') ||
    text.includes('sate') ||
    text.includes('bakso') ||
    text.includes('mie ayam') ||
    text.includes('geprek') ||
    text.includes('pecel') ||
    text.includes('angkringan') ||
    text.includes('street')
  ) {
    return 'streetFood';
  }
  if (lead.rating >= 4.7 && lead.reviews >= 200) {
    return 'darkLux';
  }
  return 'elegant';
}

/* ──────────────── FALLBACK GENERATOR (HEURISTIC ENGINE) ──────────────── */

function buildExact4Gallery(gmapsPhotos: string[], presetGallery: string[]): string[] {
  const combined = [...gmapsPhotos, ...presetGallery];
  const unique = Array.from(new Set(combined.filter(Boolean)));
  return unique.slice(0, 4);
}

function generateFallbackContent(
  lead: LeadRecord,
  templateId: string,
  gmapsPhotos: string[] = []
): GeneratedSitePackage {
  const slug = cleanSlug(lead.name);
  const preset = TEMPLATE_PRESETS[templateId] || TEMPLATE_PRESETS.elegant;
  const ratingStr = lead.rating ? lead.rating.toFixed(1) : '4.8';
  const reviewsCount = lead.reviews || 50;
  const shortAddress = cleanShortAddress(lead.address || '');
  const shortCity = cleanShortCity(lead.address || '');

  const heroImage = gmapsPhotos[0] || lead.photoUrl || preset.heroImg;
  const aboutImage = gmapsPhotos[1] || gmapsPhotos[0] || preset.aboutImg;
  const gallery = buildExact4Gallery(gmapsPhotos, preset.gallery);

  const restaurantData = {
    name: lead.name,
    logoUrl: '',
    since: '2020',
    city: shortCity,
    colors: preset.colors,
    stripItems: ['Dine-in Nyaman', 'Take Away', 'Menu Favorit', 'Pemesanan Cepat', 'Buka Setiap Hari'],
    hero: {
      eyebrow: `Rating ${ratingStr}⭐ dari ${reviewsCount}+ Pelanggan`,
      imageUrl: heroImage,
      title: `Cita Rasa Khas ${lead.name}`,
      description:
        `Sajian menu lezat pilihan dengan resep autentik dan bahan segar untuk Anda sekeluarga.`,
      cta1: 'Lihat Menu',
      cta2: 'Pesan via WhatsApp',
    },
    about: {
      imageUrl: aboutImage,
      eyebrow: 'Tentang Kami',
      title: 'Kelezatan Asli & Bahan Segar',
      paragraphs: [
        `${lead.name} hadir untuk menyuguhkan pengalaman kuliner terbaik bagi para pecinta rasa autentik.`,
        'Setiap porsi diolah dari bahan segar pilihan dengan resep khas yang selalu dijaga konsistensinya.',
      ],
      stats: [
        { value: `${ratingStr}⭐`, label: 'Rating Google' },
        { value: `${reviewsCount}+`, label: 'Review Positif' },
        { value: '100%', label: 'Bahan Segar' },
      ],
    },
    menu: [
      {
        name: 'Menu Favorit & Rekomendasi',
        items: [
          {
            name: `Spesial ${lead.name}`,
            desc: 'Menu andalan racikan bumbu khas paling disukai pelanggan',
            price: '35K',
          },
          {
            name: 'Paket Komplit Mantap',
            desc: 'Lengkap dengan lauk pendamping dan sambal istimewa',
            price: '45K',
          },
          {
            name: 'Hidangan Selera Nusantara',
            desc: 'Dimasak fresh saat dipesan dengan cita rasa gurih nagih',
            price: '28K',
          },
        ],
      },
      {
        name: 'Minuman Segar',
        items: [
          { name: 'Es Teh Manis Segar', desc: 'Racikan daun teh pilihan wangi', price: '6K' },
          { name: 'Kopi Susu Gula Aren', desc: 'Espresso mantap dipadu susu creamy', price: '18K' },
          { name: 'Jus Buah Segar', desc: 'Buah asli tanpa pemanis buatan', price: '15K' },
        ],
      },
    ],
    gallery,
    testimonial: {
      quote:
        'Makanannya enak banget, pelayanannya cepat dan tempatnya nyaman. Rekomendasi wajib dicoba!',
      author: 'Pelanggan Google Maps',
    },
    contact: {
      eyebrow: 'Kunjungi & Hubungi Kami',
      title: 'Lokasi & Jam Operasional',
      description: `Silakan berkunjung langsung atau hubungi kami untuk pemesanan dan reservasi meja.`,
      address: shortAddress,
      hours: lead.workdayTiming || 'Buka Setiap Hari: 09.00 - 22.00 WIB',
      phone: lead.rawPhone || lead.cleanPhone,
      email: `kontak@${slug}.com`,
    },
    footer: {
      address: shortAddress,
      hours: lead.workdayTiming || '09.00 - 22.00 WIB',
      links: [
        { label: 'Tentang', href: '#tentang' },
        { label: 'Menu', href: '#menu' },
        { label: 'Kontak', href: '#kontak' },
      ],
      socials: [
        { label: 'WhatsApp', href: `https://wa.me/${lead.cleanPhone}` },
        { label: 'Google Maps', href: lead.gmapLink || '#' },
      ],
      copyright: `© ${new Date().getFullYear()} ${lead.name}`,
      madeBy: 'Desain oleh Vectra',
    },
  };

  const previewUrl = `${CONFIG.vectraBaseUrl}/design/${slug}`;

  const messageText = `Halo Kak, salam kenal dari ${CONFIG.senderName} 🙏

Saya sempat lihat profil *${lead.name}* di Google Maps, ratingnya bagus banget *${ratingStr}⭐* dari *${reviewsCount} review*! 👏

Karena saya perhatikan belum ada link website resminya, iseng saya buatkan contoh draft website khusus untuk *${lead.name}* agar calon pelanggan bisa langsung lihat katalog menu & lokasi:

👉 *Link Preview:* ${previewUrl}

Website ini gratis bisa dicek dulu ya Kak. Kalau Kakak suka atau mau ada yang diubah/dihubungkan ke nomor WA pemesanan, silakan kabari saya ya Kak. Terima kasih banyak! 😊`;

  return {
    templateId,
    slug,
    restaurantData,
    messageText,
  };
}

/* ──────────────── GEMINI AI GENERATOR ──────────────── */

export async function generateSitePackageWithAI(lead: LeadRecord): Promise<GeneratedSitePackage> {
  const templateId = detectNicheTemplate(lead);

  // 1. Scraping foto asli dari Google Maps menggunakan Chromium
  console.log(pc.gray(`   📸 Mengambil foto asli dari Google Maps via Chromium...`));
  const targetSearch = lead.gmapLink || `${lead.name} ${lead.address || ''}`;
  let gmapsPhotos: string[] = [];

  try {
    gmapsPhotos = await scrapeGmapsPhotos(targetSearch, 6);
    if (gmapsPhotos.length > 0) {
      console.log(pc.green(`   🖼️ Berhasil mengekstrak ${gmapsPhotos.length} foto asli dari Google Maps!`));
    }
  } catch (err) {
    console.warn(pc.yellow(`   ⚠️ Gagal scrape foto gmaps, menggunakan default.`));
  }

  if (!CONFIG.geminiApiKey) {
    // Gunakan smart heuristic jika API key belum diisi
    return generateFallbackContent(lead, templateId, gmapsPhotos);
  }

  try {
    const genAI = new GoogleGenerativeAI(CONFIG.geminiApiKey);
    const model = genAI.getGenerativeModel({ model: CONFIG.geminiModel });

    const slug = cleanSlug(lead.name);
    const previewUrl = `${CONFIG.vectraBaseUrl}/design/${slug}`;

    const prompt = `Anda adalah Web Designer & Copywriter Senior untuk restoran dan bisnis F&B lokal.
Tugas Anda adalah membuat data landing page website profesional dan pesan WhatsApp outreach untuk bisnis berikut:

Informasi Bisnis:
- Nama: ${lead.name}
- Kategori: ${lead.mainCategory || ''} ${(lead.categories || []).join(', ')}
- Deskripsi: ${lead.description || 'Tidak ada'}
- Rating: ${lead.rating} ⭐ (${lead.reviews} ulasan)
- Alamat: ${lead.address || ''}
- Jam Buka: ${lead.workdayTiming || 'Setiap Hari'}
- Kata Kunci Menu/Review: ${(lead.reviewKeywords || []).join(', ')}
- Rekomendasi Template: ${templateId}
- Nama Pengirim WA: ${CONFIG.senderName}
- URL Preview Website: ${previewUrl}

ATURAN PENULISAN TEKS (SANGAT PENTING):
1. "hero.title": WAJIB RINGKAS & PADAT (Maksimal 4-6 kata, misal: "Cita Rasa Khas ${lead.name}"). JANGAN gunakan kalimat panjang/bertele-tele!
2. "hero.description": WAJIB SINGKAT (Maksimal 1-2 kalimat pendek, maksimal 100-120 karakter).
3. "about.title": Ringkas & elegan (maksimal 5-7 kata).
4. "contact.address" dan "footer.address": WAJIB DITULIS SINGKAT & BERSIH (Maksimal 3-5 kata, contoh: "Karangtengah, Baturaden, Banyumas" atau "Jl. Raya Wangon No. 12, Banyumas"). JANGAN tulis alamat lengkap yang panjang dengan RT/RW/kode pos/plus code!
5. "city": WAJIB SINGKAT (Hanya nama kota/kabupaten saja, contoh: "Banyumas").

Outputkan HANYA format JSON valid tanpa format markdown \`\`\`json. Struktur JSON wajib memiliki 2 key utama:
1. "restaurantData": Objek JSON sesuai schema Vectra (name, since, city, colors {ink, cream, accent, accent2, gold, paper}, stripItems [5 string], hero {eyebrow, title, description, cta1, cta2}, about {eyebrow, title, paragraphs [2 string], stats [3 objek value+label]}, menu [2 kategori masing-masing 3-4 item {name, desc, price}], testimonial {quote, author}, contact {eyebrow, title, description, address, hours, phone, email}, footer {address, hours, copyright, madeBy})
2. "messageText": Teks pesan WhatsApp dalam bahasa Indonesia yang sangat sopan, ramah, tidak kaku/spam, memuji reputasi rating Google Maps mereka, menyertakan link ${previewUrl}, dan mengajak mereka melihat contoh preview gratis.`;

    const response = await model.generateContent(prompt);
    const text = response.response.text().trim();

    // Bersihkan dari formatting markdown jika ada
    const cleanedText = text
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    const parsed = JSON.parse(cleanedText);

    if (parsed.restaurantData && parsed.messageText) {
      const preset = TEMPLATE_PRESETS[templateId] || TEMPLATE_PRESETS.elegant;
      
      const heroImage = gmapsPhotos[0] || lead.photoUrl || preset.heroImg;
      const aboutImage = gmapsPhotos[1] || gmapsPhotos[0] || preset.aboutImg;
      const gallery = buildExact4Gallery(gmapsPhotos, preset.gallery);

      parsed.restaurantData.hero.imageUrl = heroImage;
      parsed.restaurantData.about.imageUrl = aboutImage;
      parsed.restaurantData.gallery = gallery;

      // Normalisasi Menu
      if (Array.isArray(parsed.restaurantData.menu)) {
        parsed.restaurantData.menu = parsed.restaurantData.menu.map((cat: any) => ({
          name: cat.name || cat.category || 'Menu Pilihan',
          items: Array.isArray(cat.items) ? cat.items : [],
        }));
      }

      // Normalisasi Footer
      if (!parsed.restaurantData.footer) {
        parsed.restaurantData.footer = {};
      }
      if (!parsed.restaurantData.footer.links || !Array.isArray(parsed.restaurantData.footer.links)) {
        parsed.restaurantData.footer.links = [
          { label: 'Tentang', href: '#tentang' },
          { label: 'Menu', href: '#menu' },
          { label: 'Kontak', href: '#kontak' },
        ];
      }
      if (!parsed.restaurantData.footer.socials || !Array.isArray(parsed.restaurantData.footer.socials)) {
        parsed.restaurantData.footer.socials = [
          { label: 'WhatsApp', href: `https://wa.me/${lead.cleanPhone}` },
          { label: 'Google Maps', href: lead.gmapLink || '#' },
        ];
      }

      // Bersihkan alamat dan kota agar selalu singkat
      if (parsed.restaurantData.contact) {
        parsed.restaurantData.contact.address = cleanShortAddress(
          parsed.restaurantData.contact.address || lead.address || ''
        );
      }
      if (parsed.restaurantData.footer) {
        parsed.restaurantData.footer.address = cleanShortAddress(
          parsed.restaurantData.footer.address || lead.address || ''
        );
      }
      parsed.restaurantData.city = cleanShortCity(
        parsed.restaurantData.city || lead.address || ''
      );

      if (!parsed.restaurantData.colors) {
        parsed.restaurantData.colors = preset.colors;
      }

      return {
        templateId,
        slug,
        restaurantData: parsed.restaurantData,
        messageText: parsed.messageText,
      };
    }

    return generateFallbackContent(lead, templateId, gmapsPhotos);
  } catch (err) {
    console.warn(
      `Gemini AI generation error for ${lead.name}, falling back to heuristic engine:`,
      err
    );
    return generateFallbackContent(lead, templateId, gmapsPhotos);
  }
}
