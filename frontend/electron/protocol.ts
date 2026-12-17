import crypto from 'node:crypto';

/**
 * Wire protocol shared by the Electron main process and the Python backend.
 * The renderer never sees this directly: main validates every message in both directions.
 * The full description is in docs/COMMUNICATION.md.
 */

export const PROTOCOL_VERSION = 1;
export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_ENVELOPE_BYTES = 16 * 1024;

export const REQUEST_METHODS = ['system.ping', 'chat.send', 'chat.clear'] as const;
export type RequestMethod = (typeof REQUEST_METHODS)[number];

export interface Envelope {
  type: string;
  id: string;
  ts: string;
  payload: Record<string, unknown>;
}

const ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const UTC_SUFFIX = /(Z|[+-]00:00)$/;

export function utcNowIso(): string {
  return new Date().toISOString();
}

export function newRequestId(): string {
  return crypto.randomUUID();
}

export function isValidRequestId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

export function isValidTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  if (!UTC_SUFFIX.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function buildRequest(
  method: RequestMethod,
  params: Record<string, unknown>,
  id: string,
): Envelope {
  return {
    type: 'request',
    id,
    ts: utcNowIso(),
    payload: { method, params },
  };
}

export type ValidationResult =
  | { ok: true; envelope: Envelope }
  | { ok: false; reason: string };

/** Validate one message that came from the backend. */
export function validateServerEnvelope(raw: unknown): ValidationResult {
  if (!isRecord(raw)) return { ok: false, reason: 'Message must be a JSON object' };
  const { type, id, ts, payload } = raw;

  if (type !== 'response' && type !== 'error' && type !== 'event') {
    return { ok: false, reason: 'Unexpected message type' };
  }
  if (!isValidRequestId(id)) return { ok: false, reason: 'Invalid message id' };
  if (!isValidTimestamp(ts)) return { ok: false, reason: 'Invalid timestamp' };
  if (!isRecord(payload)) return { ok: false, reason: 'Invalid payload' };

  if (type === 'response') {
    if (typeof payload.method !== 'string' || !isRecord(payload.result)) {
      return { ok: false, reason: 'Invalid response payload' };
    }
  } else if (type === 'error') {
    if (typeof payload.code !== 'string' || !payload.code || typeof payload.message !== 'string') {
      return { ok: false, reason: 'Invalid error payload' };
    }
  } else if (typeof payload.name !== 'string' || !isRecord(payload.data)) {
    return { ok: false, reason: 'Invalid event payload' };
  }

  return { ok: true, envelope: { type, id, ts, payload } };
}
