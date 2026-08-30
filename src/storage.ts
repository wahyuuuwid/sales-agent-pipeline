import fs from 'fs';
import path from 'path';
import { DATA_DIR, CONFIG, getTodayDateString } from './config.js';
import type { LeadRecord, QueueItem, DailyLog, DailyLogEntry, PipelineStats, SessionType } from './types.js';

const LEADS_FILE = path.join(DATA_DIR, 'leads.json');
const QUEUE_FILE = path.join(DATA_DIR, 'queue.json');
const DAILY_LOGS_FILE = path.join(DATA_DIR, 'daily_logs.json');
const CONVERSATIONS_FILE = path.join(DATA_DIR, 'conversations.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    ensureDataDir();
    if (!fs.existsSync(filePath)) {
      return fallback;
    }
    const content = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(content || '{}') as T;
  } catch (err) {
    console.error(`Error reading ${filePath}:`, err);
    return fallback;
  }
}

function writeJsonFile<T>(filePath: string, data: T): void {
  try {
    ensureDataDir();
    const tempPath = `${filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tempPath, filePath);
  } catch (err) {
    console.error(`Error writing ${filePath}:`, err);
  }
}

/* ──────────────── LEADS STORAGE ──────────────── */

export function getAllLeads(): Record<string, LeadRecord> {
  return readJsonFile<Record<string, LeadRecord>>(LEADS_FILE, {});
}

export function saveLead(lead: LeadRecord): void {
  const leads = getAllLeads();
  leads[lead.id] = lead;
  writeJsonFile(LEADS_FILE, leads);
}

export function bulkSaveLeads(newLeads: LeadRecord[]): { added: number; skipped: number } {
  const leads = getAllLeads();
  const queue = getAllQueue();
  const existingPhones = new Set(Object.values(leads).map((l) => l.cleanPhone));

  let added = 0;
  let skipped = 0;

  for (const lead of newLeads) {
    if (existingPhones.has(lead.cleanPhone)) {
      skipped++;
      continue;
    }

    leads[lead.id] = lead;
    existingPhones.add(lead.cleanPhone);
    added++;

    // Otomatis masukkan ke antrian jika belum ada
    if (!queue.some((q) => q.lead.cleanPhone === lead.cleanPhone)) {
      const now = new Date().toISOString();
      queue.push({
        id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        leadId: lead.id,
        lead,
        status: 'PENDING',
        retryCount: 0,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  writeJsonFile(LEADS_FILE, leads);
  writeJsonFile(QUEUE_FILE, queue);

  return { added, skipped };
}

/* ──────────────── QUEUE STORAGE ──────────────── */

export function getAllQueue(): QueueItem[] {
  return readJsonFile<QueueItem[]>(QUEUE_FILE, []);
}

export function saveQueue(queue: QueueItem[]): void {
  writeJsonFile(QUEUE_FILE, queue);
}

export function updateQueueItem(updated: QueueItem): void {
  const queue = getAllQueue();
  const idx = queue.findIndex((q) => q.id === updated.id);
  updated.updatedAt = new Date().toISOString();

  if (idx !== -1) {
    queue[idx] = updated;
  } else {
    queue.push(updated);
  }
  saveQueue(queue);
}

export function getNextPendingQueue(limit: number, session?: SessionType): QueueItem[] {
  const queue = getAllQueue();
  const pending = queue.filter((q) => q.status === 'PENDING' || q.status === 'SITE_READY');
  const selected = pending.slice(0, limit);

  if (session && selected.length > 0) {
    selected.forEach((item) => {
      item.scheduledSession = session;
    });
  }

  return selected;
}

export function getQueueItem(id: string): QueueItem | undefined {
  const queue = getAllQueue();
  return queue.find((q) => q.id === id);
}

export function deleteQueueItem(id: string): boolean {
  const queue = getAllQueue();
  const next = queue.filter((q) => q.id !== id);
  if (next.length !== queue.length) {
    saveQueue(next);
    return true;
  }
  return false;
}



/* ──────────────── DAILY LOGS & QUOTA ──────────────── */

export function getAllDailyLogs(): Record<string, DailyLog> {
  return readJsonFile<Record<string, DailyLog>>(DAILY_LOGS_FILE, {});
}

export function getTodayLog(): DailyLog {
  const dateStr = getTodayDateString();
  const logs = getAllDailyLogs();
  if (!logs[dateStr]) {
    logs[dateStr] = {
      date: dateStr,
      totalSent: 0,
      pagiCount: 0,
      siangCount: 0,
      malamCount: 0,
      logs: [],
    };
    writeJsonFile(DAILY_LOGS_FILE, logs);
  }
  return logs[dateStr];
}

export function getRemainingDailyQuota(): number {
  const today = getTodayLog();
  const remaining = CONFIG.maxDailyMessages - today.totalSent;
  return Math.max(0, remaining);
}

export function recordSentLog(entry: DailyLogEntry): void {
  const dateStr = getTodayDateString();
  const logs = getAllDailyLogs();
  const today = logs[dateStr] || {
    date: dateStr,
    totalSent: 0,
    pagiCount: 0,
    siangCount: 0,
    malamCount: 0,
    logs: [],
  };

  if (entry.status === 'SENT') {
    today.totalSent++;
    if (entry.session === 'pagi') today.pagiCount++;
    else if (entry.session === 'siang') today.siangCount++;
    else if (entry.session === 'malam') today.malamCount++;
  }

  today.logs.push(entry);
  logs[dateStr] = today;
  writeJsonFile(DAILY_LOGS_FILE, logs);
}

/* ──────────────── CONVERSATIONS STORAGE ──────────────── */

export function getAllConversations(): Record<string, import('./types.js').ConversationRecord> {
  return readJsonFile<Record<string, import('./types.js').ConversationRecord>>(CONVERSATIONS_FILE, {});
}

export function getConversationByPhone(phone: string): import('./types.js').ConversationRecord | undefined {
  const clean = phone.replace(/\D/g, '');
  const convos = getAllConversations();
  return Object.values(convos).find((c) => c.cleanPhone === clean);
}

export function saveConversation(convo: import('./types.js').ConversationRecord): void {
  const convos = getAllConversations();
  convo.updatedAt = new Date().toISOString();
  convos[convo.cleanPhone] = convo;
  writeJsonFile(CONVERSATIONS_FILE, convos);
}

/* ──────────────── STATS ──────────────── */

export function getPipelineStats(): PipelineStats {
  const leads = Object.values(getAllLeads());
  const queue = getAllQueue();
  const today = getTodayLog();
  const convos = Object.values(getAllConversations());

  return {
    totalLeads: leads.length,
    pendingCount: queue.filter((q) => q.status === 'PENDING').length,
    readyCount: queue.filter((q) => q.status === 'SITE_READY').length,
    sentCount: queue.filter((q) => q.status === 'SENT').length,
    failedCount: queue.filter((q) => q.status === 'FAILED').length,
    todaySent: today.totalSent,
    todayRemaining: getRemainingDailyQuota(),
    activeConversations: convos.length,
  };
}

/* ──────────────── BULK DELETE & RESET ──────────────── */

export function clearAllLeads(): void {
  writeJsonFile(LEADS_FILE, {});
  writeJsonFile(QUEUE_FILE, []);
}

export function clearAllQueue(): void {
  writeJsonFile(QUEUE_FILE, []);
}

export function resetEntireDatabase(): void {
  writeJsonFile(LEADS_FILE, {});
  writeJsonFile(QUEUE_FILE, []);
  writeJsonFile(CONVERSATIONS_FILE, {});
  writeJsonFile(DAILY_LOGS_FILE, {});
}


