import { GoogleGenerativeAI } from '@google/generative-ai';
import { CONFIG } from './config.js';
import type {
  LeadRecord,
  ConversationRecord,
  ConversationStage,
  ChatMessage,
} from './types.js';
import {
  getConversationByPhone,
  saveConversation,
  getAllLeads,
} from './storage.js';
import { sendWhatsAppMessageWithHumanSimulation } from './waClient.js';

const genAI = new GoogleGenerativeAI(CONFIG.geminiApiKey);

/**
 * Tahap 1: Cold Message
 * Tujuan: Dapatkan izin/respons. Bukan closing, jangan kirim link dulu.
 */
export function generateStage1ColdMessage(lead: LeadRecord): string {
  const sender = CONFIG.senderName || 'Wahyu';
  const ratingStr = lead.rating ? `${lead.rating}⭐` : 'sangat baik';
  const reviewsStr = lead.reviews > 0 ? ` (${lead.reviews}+ ulasan)` : '';

  return `Halo Kak, salam kenal dari ${sender} 🙏

Saya sempat lihat profil *${lead.name}* di Google Maps, ratingnya bagus banget *${ratingStr}*${reviewsStr}! 👏

Karena saya perhatikan belum ada link website resmi untuk katalog menu & info lokasinya, iseng saya mau buatkan contoh gambaran website khusus untuk *${lead.name}*.

Kira-kira boleh saya kirimkan contoh preview-nya ke sini ya Kak? 😊`;
}

/**
 * Tahap 2 & 3: Fast Response / Preview Dikirim
 * Tujuan: Jual hasil (bukan jual desain). Tidak defensif, tidak tawarkan revisi gratis.
 */
export function generateStage2PreviewMessage(lead: LeadRecord, siteUrl: string): string {
  return `Siap Kak 🙏 Ini saya buatkan gambaran homepage khusus untuk *${lead.name}*:

🔗 *Link Preview:*
${siteUrl}

Saya buat konsepnya supaya pelanggan bisa lebih mudah melihat menu, informasi usaha, jam buka, lokasi Maps, dan langsung menghubungi WhatsApp dari satu halaman.

Coba Kakak lihat dulu ya. Kalau konsep seperti ini cocok untuk *${lead.name}*, saya bisa jelaskan juga seperti apa versi resmi yang siap dipakai 😊`;
}

/**
 * Tahap 4: Mengukur Kebutuhan (Follow-up)
 * Tujuan: Mengukur kebutuhan bisnis, bukan minta review desain / tanya "Gimana Kak?".
 */
export function generateStage4NeedQuestion(lead: LeadRecord): string {
  return `Menurut Kakak, kalau pelanggan bisa lihat katalog menu, jam buka, dan langsung order dari satu link website seperti ini, kira-kira bakal kepakai untuk *${lead.name}*? 😊`;
}

/**
 * Tahap 5: Closing & Penawaran Versi Resmi
 * Tujuan: Penawaran paket website resmi (Domain + Hosting + WhatsApp Order).
 */
export function generateStage5ClosingPitch(lead: LeadRecord): string {
  return `Nah, kalau memang cocok, saya bisa bantu siapkan versi resminya yang langsung siap dipakai Kak.

Untuk *${lead.name}*, nanti sudah sekalian:
✅ Domain resmi (misal: ${lead.name.toLowerCase().replace(/[^a-z0-9]/g, '')}.com / .my.id)
✅ Cloud Hosting cepat & aman
✅ Tombol WhatsApp langsung terhubung ke nomor pemesanan
✅ Tampilan responsif cepat di semua HP pelanggan

Biaya penyiapan lengkapnya sangat terjangkau (sekali bayar tanpa biaya bulanan yang memberatkan).

Kira-kira mau kami bantu aktifkan untuk *${lead.name}* hari ini Kak? 😊`;
}

/**
 * Helper deteksi izin cepat (Regex & Keyword Matcher)
 */
function isPermissionGranted(text: string): boolean {
  const t = text.toLowerCase().trim();
  const patterns = [
    /\b(boleh|silakan|silahkan|kirim|coba|monggo|boleh mas|boleh kak|boleh silahkan|boleh dong|send|gas|mau|lihat|liat)\b/i,
    /^(ya|iya|oke|ok|yes|boleh|kirim aja|coba liat|coba lihat|gimana tuh|boleh kirim)$/i,
  ];
  return patterns.some((p) => p.test(t));
}

/**
 * Helper deteksi respon positif / apresiasi
 */
function isPositiveFeedback(text: string): boolean {
  const t = text.toLowerCase().trim();
  const patterns = [
    /\b(bagus|keren|mantap|cakep|oke juga|suka|menarik|rapi|apik|bagus kak|bagus mas|keren kak|top)\b/i,
  ];
  return patterns.some((p) => p.test(t));
}

/**
 * Helper deteksi konfirmasi kebutuhan / tanya harga / mau order
 */
function isNeedOrInquiry(text: string): boolean {
  const t = text.toLowerCase().trim();
  const patterns = [
    /\b(kepakai|cocok|berapa|harga|biaya|tarif|bayar|caranya|gimana|mau dong|bisa custom|order|paket|minat)\b/i,
    /\b(bisa banget|kepakai banget|boleh tuh|mau kak|mau mas)\b/i,
  ];
  return patterns.some((p) => p.test(t));
}

/**
 * Otak AI Closing & Marketing (Gemini) untuk menjawab pertanyaan / objection
 */
async function generateAiSalesResponse(
  lead: LeadRecord,
  conversation: ConversationRecord,
  incomingText: string
): Promise<string> {
  try {
    const model = genAI.getGenerativeModel({ model: CONFIG.geminiModel });

    const chatHistoryText = conversation.messages
      .map((m) => `${m.fromMe ? 'Marketing (Saya)' : 'Owner Resto'}: ${m.text}`)
      .join('\n');

    const prompt = `Anda adalah ${CONFIG.senderName || 'Wahyu'}, seorang Website & Digital Marketing Consultant yang ramah, profesional, sopan, dan persuasif dari Neuvicode.

TUGAS ANDA:
Balas pesan dari Owner/Admin bisnis kuliner bernama "${lead.name}".
Anda sedang menawarkan pembuatan website resmi (katalog menu + info lokasi + order via WhatsApp) berbasis preview yang sudah dibuatkan khusus untuk mereka: ${conversation.siteUrl}.

PANDUAN KOMUNIKASI (SANGAT PENTING):
1. Gaya bicara: Ramah, santun Indonesia modern (panggil "Kak", gunakan emotikon wajar 😊🙏).
2. Jawaban harus RINGKAS, PADAT (2-4 kalimat saja), tidak bertele-tele atau panjang seperti artikel.
3. JANGAN PERNAH defensif (jangan bilang "ini cuma contoh", "jangan dianggap serius", "gratis kok tanpa paksaan").
4. JANGAN PERNAH menawarkan revisi gratis ("kalau mau revisi bilang ya") agar tidak terjebak free work.
5. FOKUS PADA HASIL/NILAI BISNIS: Website membuat calon pelanggan resto lebih mudah lihat menu, resto terlihat bonafide di Google/Medsos, dan pesanan WhatsApp masuk lebih praktis.
6. JIKA DITANYA HARGA: Jelaskan penyiapan lengkap (Domain resmi + Hosting cepat + Tombol WhatsApp siap pakai) sangat terjangkau hanya mulai Rp 150rb - Rp 250rb sekali bayar (tanpa biaya bulanan mahal).
7. SELALU AKHIRI dengan 1 pertanyaan penutup yang mengajak mereka ke langkah closing/aktivasi (misal: "Kira-kira mau dibantu aktifkan untuk ${lead.name} Kak?").

Histori Percakapan Sebelumnya:
${chatHistoryText}

Pesan Baru dari Owner:
"${incomingText}"

Tuliskan HANYA pesan balasan WhatsApp langsung (tanpa penjelasan tambahan/tanda kutip):`;

    const result = await model.generateContent(prompt);
    const reply = result.response.text().trim();
    return reply;
  } catch (err) {
    console.error('Error generating AI sales response:', err);
    // Fallback response
    return `Siap Kak 🙏 Untuk ${lead.name}, website ini bisa langsung kami aktifkan menjadi website resmi lengkap dengan domain & WhatsApp order. Kira-kira mau kami bantu siapkan hari ini Kak? 😊`;
  }
}

/**
 * Main Handler: Memproses setiap pesan WhatsApp masuk dari Customer
 */
export async function handleIncomingCustomerMessage(
  phone: string,
  messageText: string
): Promise<{ replied: boolean; replyText?: string }> {
  const clean = phone.replace(/\D/g, '');
  const leads = getAllLeads();
  let lead = Object.values(leads).find((l) => l.cleanPhone === clean);

  // Ambil atau inisialisasi percakapan
  let convo = getConversationByPhone(clean);

  if (!convo && lead) {
    convo = {
      id: `conv_${Date.now()}_${clean}`,
      leadId: lead.id,
      leadName: lead.name,
      phone: lead.rawPhone,
      cleanPhone: clean,
      siteUrl: `${CONFIG.vectraBaseUrl}/design/${lead.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      siteSlug: lead.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      stage: 'STAGE_1_COLD_OUTREACH',
      lastMessageAt: new Date().toISOString(),
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  if (!convo) {
    console.log(`ℹ️ Pesan masuk dari nomor non-lead (+${clean}): "${messageText}"`);
    return { replied: false };
  }

  // Rekam pesan masuk customer
  const incomingMsg: ChatMessage = {
    id: `msg_in_${Date.now()}`,
    fromMe: false,
    sender: clean,
    text: messageText,
    timestamp: new Date().toISOString(),
  };
  convo.messages.push(incomingMsg);

  if (!lead) {
    lead = {
      id: convo.leadId,
      name: convo.leadName,
      rawPhone: convo.phone,
      cleanPhone: convo.cleanPhone,
      rating: 4.8,
      reviews: 50,
      createdAt: convo.createdAt,
    };
  }

  let replyText = '';
  let nextStage: ConversationStage = convo.stage;

  console.log(`\n💬 [MARKETING AGENT] Pesan dari ${convo.leadName} (+${clean}): "${messageText}"`);
  console.log(`   Status Stage Saat Ini: ${convo.stage}`);

  // ── 1. Cek jika pesan adalah Pemberian Izin (Stage 1 -> Stage 2) ──
  if (
    (convo.stage === 'STAGE_1_COLD_OUTREACH' || convo.messages.filter((m) => m.fromMe).length <= 1) &&
    isPermissionGranted(messageText)
  ) {
    console.log(`   🎯 Izin Diterima! Mengirimkan Preview Website (Stage 2) dengan cepat...`);
    replyText = generateStage2PreviewMessage(lead, convo.siteUrl);
    nextStage = 'STAGE_2_PREVIEW_SENT';
  }

  // ── 2. Cek jika respon positif setelah preview (Stage 2 -> Stage 4) ──
  else if (convo.stage === 'STAGE_2_PREVIEW_SENT' && isPositiveFeedback(messageText)) {
    console.log(`   🎯 Respon Positif Diterima! Mengukur kebutuhan (Stage 4)...`);
    replyText = generateStage4NeedQuestion(lead);
    nextStage = 'STAGE_4_NEED_MEASURED';
  }

  // ── 3. Cek jika konfirmasi kebutuhan / tanya harga (Stage 4 -> Stage 5 Closing) ──
  else if (
    (convo.stage === 'STAGE_4_NEED_MEASURED' || convo.stage === 'STAGE_2_PREVIEW_SENT') &&
    isNeedOrInquiry(messageText)
  ) {
    console.log(`   🎯 Minat Terkonfirmasi / Tanya Biaya! Melakukan Closing Pitch (Stage 5)...`);
    replyText = generateStage5ClosingPitch(lead);
    nextStage = 'STAGE_5_CLOSING_PITCHED';
  }

  // ── 4. Pertanyaan lain / Objection Handling via Gemini AI ──
  else {
    console.log(`   🧠 Memproses pertanyaan/objection dengan Gemini AI Marketing Agent...`);
    replyText = await generateAiSalesResponse(lead, convo, messageText);
  }

  // Rekam pesan balasan bot
  const botMsg: ChatMessage = {
    id: `msg_out_${Date.now()}`,
    fromMe: true,
    sender: 'bot',
    text: replyText,
    timestamp: new Date().toISOString(),
    stage: nextStage,
  };
  convo.messages.push(botMsg);
  convo.stage = nextStage;
  convo.lastMessageAt = new Date().toISOString();
  saveConversation(convo);

  // Kirim balasan via WhatsApp dengan simulasi mengetik manusia
  if (!CONFIG.dryRun) {
    await sendWhatsAppMessageWithHumanSimulation(clean, replyText);
  } else {
    console.log(`   🧪 [DRY RUN] Balasan Marketing Agent yang akan dikirim:`);
    console.log(`   --------------------------------------------------`);
    console.log(replyText);
    console.log(`   --------------------------------------------------`);
  }

  return { replied: true, replyText };
}

