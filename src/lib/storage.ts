import type { CallQualityInsert, CallQualityRecord, CoachingSession, CoachingSessionInsert } from '@/types/callQuality';

const STORAGE_KEY = 'clarity-quality-control-records-v1';
const COACHING_STORAGE_KEY = 'clarity-quality-control-coaching-v1';

export function readLocalRecords(): CallQualityRecord[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed as CallQualityRecord[] : [];
  } catch {
    return [];
  }
}

export function writeLocalRecords(records: CallQualityRecord[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

export function readLocalCoachingSessions(): CoachingSession[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(COACHING_STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.map(session => ({ ...session, evidence: Array.isArray(session.evidence) ? session.evidence : [] })) as CoachingSession[] : [];
  } catch {
    return [];
  }
}

export function writeLocalCoachingSessions(sessions: CoachingSession[]): void {
  localStorage.setItem(COACHING_STORAGE_KEY, JSON.stringify(sessions));
}

export function materializeCoachingSession(session: CoachingSessionInsert): CoachingSession {
  return {
    ...session,
    evidence: session.evidence ?? [],
    id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    created_at: new Date().toISOString(),
  };
}

export function materializeRecords(records: CallQualityInsert[]): CallQualityRecord[] {
  const now = new Date().toISOString();
  return records.map(record => ({
    ...record,
    id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    created_at: now,
    greeting_score: record.greeting_score ?? 0,
    verification_score: record.verification_score ?? 0,
    communication_score: record.communication_score ?? 0,
    resolution_score: record.resolution_score ?? 0,
    closing_score: record.closing_score ?? 0,
    compliance_score: record.compliance_score ?? 0,
  } as CallQualityRecord));
}
