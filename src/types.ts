export interface LeadRecord {
  id: string;
  name: string;
  rawPhone: string;
  cleanPhone: string;
  rating: number;
  reviews: number;
  website?: string;
  address?: string;
  description?: string;
  mainCategory?: string;
  categories?: string[];
  reviewKeywords?: string[];
  photoUrl?: string;
  workdayTiming?: string;
  gmapLink?: string;
  createdAt: string;
}

export type QueueStatus =
  | 'PENDING'
  | 'GENERATING'
  | 'SITE_READY'
  | 'SCHEDULED'
  | 'SENT'
  | 'FAILED'
  | 'SKIPPED';

export type SessionType = 'pagi' | 'siang' | 'malam';

export interface QueueItem {
  id: string;
  leadId: string;
  lead: LeadRecord;
  status: QueueStatus;
  templateId?: string;
  siteSlug?: string;
  siteUrl?: string;
  messageText?: string;
  scheduledSession?: SessionType;
  scheduledAt?: string;
  sentAt?: string;
  errorMessage?: string;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DailyLogEntry {
  queueId: string;
  leadName: string;
  phone: string;
  time: string;
  session: SessionType;
  siteUrl: string;
  status: 'SENT' | 'FAILED';
}

export interface DailyLog {
  date: string; // YYYY-MM-DD
  totalSent: number;
  pagiCount: number;
  siangCount: number;
  malamCount: number;
  logs: DailyLogEntry[];
}

export type ConversationStage =
  | 'STAGE_1_COLD_OUTREACH'   // Tahap 1: Tanya izin contoh website
  | 'STAGE_2_PREVIEW_SENT'     // Tahap 2 & 3: Link preview & value dikirim
  | 'STAGE_4_NEED_MEASURED'    // Tahap 4: Mengukur kebutuhan ("kira-kira bakal kepakai?")
  | 'STAGE_5_CLOSING_PITCHED'  // Tahap 5: Penawaran versi resmi siap pakai
  | 'STAGE_CLOSED_WON'         // Deal / Mau dibuatkan versi resmi
  | 'STAGE_CLOSED_LOST';       // Menolak / Tidak berminat

export interface ChatMessage {
  id: string;
  fromMe: boolean;
  sender: string; // phone
  text: string;
  timestamp: string;
  stage?: ConversationStage;
}

export interface ConversationRecord {
  id: string;
  leadId: string;
  leadName: string;
  phone: string;
  cleanPhone: string;
  siteUrl: string;
  siteSlug: string;
  stage: ConversationStage;
  lastMessageAt: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface PipelineStats {
  totalLeads: number;
  pendingCount: number;
  readyCount: number;
  sentCount: number;
  failedCount: number;
  todaySent: number;
  todayRemaining: number;
  activeConversations?: number;
}

