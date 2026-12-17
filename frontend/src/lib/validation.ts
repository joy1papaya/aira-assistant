import type { BackendState, BackendStatus, ClearChatResult, SendMessageResult } from '../types';

const STATES: BackendState[] = ['starting', 'connected', 'reconnecting', 'disconnected'];

/** Check a status object that came from the preload bridge before the UI uses it. */
export function parseBackendStatus(raw: unknown): BackendStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.state !== 'string' || !STATES.includes(record.state as BackendState)) return null;
  if (record.reason !== undefined && typeof record.reason !== 'string') return null;
  return {
    state: record.state as BackendState,
    ...(typeof record.reason === 'string' ? { reason: record.reason } : {}),
  };
}

/** Check a chat result that came from the preload bridge before the UI shows it. */
export function parseSendResult(raw: unknown): SendMessageResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.ok !== 'boolean') return null;
  if (typeof record.requestId !== 'string' || !record.requestId) return null;
  if (typeof record.ts !== 'string' || !record.ts) return null;
  const optionalStrings = ['reply', 'app', 'time', 'error', 'errorCode'] as const;
  for (const key of optionalStrings) {
    if (record[key] !== undefined && typeof record[key] !== 'string') return null;
  }
  if (record.ok && typeof record.reply !== 'string') return null;
  if (!record.ok && typeof record.error !== 'string') return null;
  return {
    ok: record.ok,
    requestId: record.requestId,
    ts: record.ts,
    reply: record.reply as string | undefined,
    app: record.app as string | undefined,
    time: record.time as string | undefined,
    error: record.error as string | undefined,
    errorCode: record.errorCode as string | undefined,
  };
}

/** Check a clear-chat result that came from the preload bridge before the UI shows it. */
export function parseClearResult(raw: unknown): ClearChatResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.ok !== 'boolean') return null;
  if (typeof record.requestId !== 'string' || !record.requestId) return null;
  if (typeof record.ts !== 'string' || !record.ts) return null;
  if (record.cleared !== undefined && typeof record.cleared !== 'number') return null;
  for (const key of ['error', 'errorCode'] as const) {
    if (record[key] !== undefined && typeof record[key] !== 'string') return null;
  }
  if (!record.ok && typeof record.error !== 'string') return null;
  return {
    ok: record.ok,
    requestId: record.requestId,
    ts: record.ts,
    cleared: record.cleared as number | undefined,
    error: record.error as string | undefined,
    errorCode: record.errorCode as string | undefined,
  };
}
