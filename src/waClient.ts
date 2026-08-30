import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  WASocket,
  fetchLatestBaileysVersion,
  Browsers,
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import pino from 'pino';
import fs from 'fs';
import { AUTH_DIR } from './config.js';

let sock: WASocket | null = null;
let isConnected = false;
let isConnecting = false;
let latestQrCode: string | null = null;
const statusListeners = new Set<(status: { isConnected: boolean; isConnecting: boolean; qr: string | null }) => void>();

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function notifyListeners() {
  const status = {
    isConnected,
    isConnecting,
    qr: latestQrCode,
  };
  statusListeners.forEach((fn) => {
    try {
      fn(status);
    } catch {}
  });
}

export function subscribeWhatsAppStatus(fn: (status: { isConnected: boolean; isConnecting: boolean; qr: string | null }) => void): () => void {
  statusListeners.add(fn);
  fn({ isConnected, isConnecting, qr: latestQrCode });
  return () => statusListeners.delete(fn);
}

export function getWhatsAppStatus(): { isConnected: boolean; isConnecting: boolean; qr: string | null } {
  return {
    isConnected,
    isConnecting,
    qr: latestQrCode,
  };
}

export function isWhatsAppConnected(): boolean {
  return isConnected && sock !== null;
}

export async function disconnectWhatsApp(): Promise<void> {
  if (sock) {
    try {
      await sock.logout();
    } catch {}
    try {
      sock.end(undefined);
    } catch {}
    sock = null;
  }
  isConnected = false;
  isConnecting = false;
  latestQrCode = null;
  notifyListeners();
}

export async function initWhatsAppClient(onQrReady?: (qr: string) => void): Promise<WASocket> {
  if (sock && isConnected) {
    return sock;
  }

  if (!fs.existsSync(AUTH_DIR)) {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
  }

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const logger = pino({ level: 'silent' });

  isConnecting = true;
  notifyListeners();

  sock = makeWASocket({
    version,
    auth: state,
    logger,
    browser: Browsers.macOS('Desktop'),
    syncFullHistory: false,
    printQRInTerminal: false,
    generateHighQualityLinkPreview: true,
    markOnlineOnConnect: false,
    connectTimeoutMs: 60000,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      // 1. Abaikan pesan dari diri sendiri
      if (msg.key.fromMe) continue;

      const remoteJid = msg.key.remoteJid || '';
      // 2. Abaikan status broadcast & grup
      if (remoteJid === 'status@broadcast' || remoteJid.endsWith('@g.us')) continue;

      const phone = remoteJid.replace('@s.whatsapp.net', '');
      if (!phone) continue;

      // 3. Ekstrak isi teks pesan
      const text =
        msg.message?.conversation ||
        msg.message?.extendedTextMessage?.text ||
        msg.message?.imageMessage?.caption ||
        '';

      if (!text || text.trim() === '') continue;

      console.log(`\n📩 [INCOMING WA] Pesan masuk dari +${phone}: "${text}"`);

      // 4. Proses langsung melalui Autonomous Marketing Agent
      try {
        const { handleIncomingCustomerMessage } = await import('./marketingAgent.js');
        await handleIncomingCustomerMessage(phone, text);
      } catch (err) {
        console.error('Error handling incoming message with marketing agent:', err);
      }
    }
  });

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      latestQrCode = qr;
      console.log('\n======================================================');
      console.log('📱 SCAN QR CODE DENGAN WHATSAPP UNTUK LOGIN BOT:');
      console.log('======================================================\n');
      qrcode.generate(qr, { small: true });
      if (onQrReady) {
        onQrReady(qr);
      }
      notifyListeners();
    }

    if (connection === 'close') {
      const shouldReconnect =
        (lastDisconnect?.error as any)?.output?.statusCode !== DisconnectReason.loggedOut;
      isConnected = false;
      isConnecting = false;
      console.log('⚠️ Koneksi WhatsApp terputus. Reconnect:', shouldReconnect);
      notifyListeners();
      if (shouldReconnect) {
        setTimeout(() => initWhatsAppClient(onQrReady), 5000);
      }
    } else if (connection === 'open') {
      isConnected = true;
      isConnecting = false;
      latestQrCode = null;
      console.log('✅ WhatsApp Bot Berhasil Terhubung & Siap Mengirim Pesan!');
      notifyListeners();
    }
  });

  return sock;
}

export async function sendWhatsAppMessageWithHumanSimulation(
  phone: string,
  text: string
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  if (!sock || !isConnected) {
    return {
      success: false,
      error: 'WhatsApp Bot belum terhubung. Silakan jalankan auth terlebih dahulu.',
    };
  }

  try {
    const cleanNumber = phone.replace(/\D/g, '');
    const jid = `${cleanNumber}@s.whatsapp.net`;

    // 1. Set presence status 'available'
    await sock.sendPresenceUpdate('available');
    await sleep(1000);

    // 2. Simulasi 'mengetik' (composing) selama 4-7 detik agar natural
    await sock.sendPresenceUpdate('composing', jid);
    const typingTime = Math.min(8000, Math.max(3500, text.length * 20));
    await sleep(typingTime);

    // 3. Pause sejenak sebelum send
    await sock.sendPresenceUpdate('paused', jid);
    await sleep(500);

    // 4. Kirim pesan
    const sentMsg = await sock.sendMessage(jid, {
      text,
    });

    return {
      success: true,
      messageId: sentMsg?.key?.id || undefined,
    };
  } catch (err: any) {
    console.error(`Gagal mengirim WA ke ${phone}:`, err);
    return {
      success: false,
      error: err?.message || 'Gagal mengirim pesan WhatsApp',
    };
  }
}


