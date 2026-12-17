import { EventEmitter } from 'node:events';

import WebSocket from 'ws';

import {
  MAX_ENVELOPE_BYTES,
  buildRequest,
  isValidRequestId,
  utcNowIso,
  validateServerEnvelope,
  type Envelope,
  type RequestMethod,
} from './protocol';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface ConnectionStatus {
  state: ConnectionState;
  reason?: string;
}

export interface RequestError {
  code: string;
  message: string;
}

export interface RequestOutcome {
  ok: boolean;
  id: string;
  ts: string;
  result?: Record<string, unknown>;
  error?: RequestError;
}

const RECONNECT_BASE_MS = 300;
const RECONNECT_MAX_MS = 4000;
const MAX_RECONNECT_ATTEMPTS = 15;
const REQUEST_TIMEOUT_MS = 8000;
const HANDSHAKE_TIMEOUT_MS = 4000;

interface PendingRequest {
  method: RequestMethod;
  resolve: (outcome: RequestOutcome) => void;
  timer: NodeJS.Timeout;
}

/**
 * One persistent WebSocket connection to the Python backend.
 * It sends request envelopes, matches responses by id, and reconnects with backoff.
 * It uses only Node built-ins and `ws`, so it can also run in a plain Node test.
 */
export class BackendConnection extends EventEmitter {
  private socket: WebSocket | null = null;
  private status: ConnectionStatus = { state: 'disconnected', reason: 'Not connected' };
  private port = 0;
  private token = '';
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private stopping = true;
  private lastError = '';
  private readonly pending = new Map<string, PendingRequest>();

  getStatus(): ConnectionStatus {
    return { ...this.status };
  }

  get isConnected(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  /** Open a connection to 127.0.0.1:<port> with the auth token. Replaces any old socket. */
  connect(port: number, token: string): void {
    this.port = port;
    this.token = token;
    this.stopping = false;
    this.reconnectAttempts = 0;
    this.clearReconnectTimer();
    this.detachSocket();
    this.openSocket();
  }

  /** Stop reconnecting and close the socket. Pending requests fail. */
  disconnect(reason = 'Not connected'): void {
    this.stopping = true;
    this.clearReconnectTimer();
    this.detachSocket();
    this.failPending({ code: 'CONNECTION_CLOSED', message: reason });
    this.setStatus({ state: 'disconnected', reason });
  }

  /** Send one request and wait for the response or error with the same id. */
  request(
    method: RequestMethod,
    params: Record<string, unknown>,
    id: string,
  ): Promise<RequestOutcome> {
    if (!isValidRequestId(id)) {
      return Promise.resolve({
        ok: false,
        id: typeof id === 'string' ? id : '',
        ts: utcNowIso(),
        error: { code: 'INVALID_REQUEST_ID', message: 'Request id is missing or invalid' },
      });
    }
    if (!this.isConnected || !this.socket) {
      return Promise.resolve({
        ok: false,
        id,
        ts: utcNowIso(),
        error: { code: 'NOT_CONNECTED', message: 'Backend is not connected' },
      });
    }

    const envelope = buildRequest(method, params, id);
    const text = JSON.stringify(envelope);
    if (Buffer.byteLength(text, 'utf8') > MAX_ENVELOPE_BYTES) {
      return Promise.resolve({
        ok: false,
        id,
        ts: envelope.ts,
        error: { code: 'MESSAGE_TOO_LARGE', message: 'Message is too large' },
      });
    }

    const socket = this.socket;
    return new Promise<RequestOutcome>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({
          ok: false,
          id,
          ts: utcNowIso(),
          error: { code: 'TIMEOUT', message: 'Backend did not answer in time' },
        });
      }, REQUEST_TIMEOUT_MS);

      this.pending.set(id, { method, resolve, timer });

      try {
        socket.send(text, (error?: Error) => {
          if (!error) return;
          this.resolvePending(id, {
            ok: false,
            id,
            ts: utcNowIso(),
            error: { code: 'SEND_FAILED', message: 'Could not send the message to the backend' },
          });
        });
      } catch {
        this.resolvePending(id, {
          ok: false,
          id,
          ts: utcNowIso(),
          error: { code: 'SEND_FAILED', message: 'Could not send the message to the backend' },
        });
      }
    });
  }

  private openSocket(): void {
    if (this.stopping) return;
    if (this.reconnectAttempts === 0) {
      this.setStatus({ state: 'connecting', reason: 'Connecting to backend...' });
    } else {
      this.setStatus({
        state: 'reconnecting',
        reason: `Reconnecting to backend (attempt ${this.reconnectAttempts})...`,
      });
    }

    this.lastError = '';
    let socket: WebSocket;
    try {
      socket = new WebSocket(`ws://127.0.0.1:${this.port}/ws`, {
        headers: { 'X-Aira-Token': this.token },
        handshakeTimeout: HANDSHAKE_TIMEOUT_MS,
        maxPayload: 256 * 1024,
      });
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.handleSocketClosed(this.lastError);
      return;
    }
    this.socket = socket;

    socket.on('open', () => {
      if (this.socket !== socket) return;
      this.reconnectAttempts = 0;
      this.setStatus({ state: 'connected' });
    });

    socket.on('message', (data, isBinary) => {
      if (this.socket !== socket) return;
      if (isBinary) {
        console.warn('[backend] Ignored a binary WebSocket message');
        return;
      }
      this.handleMessage(data.toString());
    });

    socket.on('error', (error) => {
      this.lastError = error.message;
    });

    socket.on('close', (code, reasonBuffer) => {
      if (this.socket !== socket) return;
      this.socket = null;
      const reasonText =
        this.lastError || reasonBuffer?.toString() || `Connection closed (code ${code})`;
      this.handleSocketClosed(reasonText);
    });
  }

  private handleSocketClosed(reason: string): void {
    this.failPending({ code: 'CONNECTION_LOST', message: 'Connection to backend was lost' });
    if (this.stopping) return;

    if (/Unexpected server response: (401|403)/.test(this.lastError)) {
      this.stopping = true;
      this.setStatus({
        state: 'disconnected',
        reason: 'Backend rejected the connection (auth failed)',
      });
      return;
    }

    this.scheduleReconnect(reason);
  }

  private scheduleReconnect(reason: string): void {
    if (this.stopping) return;
    this.clearReconnectTimer();
    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      this.stopping = true;
      this.setStatus({
        state: 'disconnected',
        reason: `Could not reconnect to backend (${reason})`,
      });
      return;
    }
    this.reconnectAttempts += 1;
    const delayMs = Math.min(
      RECONNECT_BASE_MS * 2 ** (this.reconnectAttempts - 1),
      RECONNECT_MAX_MS,
    );
    this.setStatus({
      state: 'reconnecting',
      reason: `Connection lost (${reason}). Retrying in ${(delayMs / 1000).toFixed(1)} s...`,
    });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delayMs);
  }

  private handleMessage(text: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      console.warn('[backend] Ignored an invalid WebSocket message: not valid JSON');
      return;
    }

    const checked = validateServerEnvelope(raw);
    if (!checked.ok) {
      console.warn(`[backend] Ignored an invalid WebSocket message: ${checked.reason}`);
      const maybeId =
        raw && typeof raw === 'object' ? (raw as Record<string, unknown>).id : undefined;
      if (typeof maybeId === 'string' && this.pending.has(maybeId)) {
        this.resolvePending(maybeId, {
          ok: false,
          id: maybeId,
          ts: utcNowIso(),
          error: { code: 'INVALID_RESPONSE', message: 'Backend sent an invalid message' },
        });
      }
      return;
    }

    const envelope: Envelope = checked.envelope;
    if (envelope.type === 'event') {
      this.emit('event', envelope.payload);
      return;
    }

    const pending = this.pending.get(envelope.id);
    if (!pending) return; // Late answer after a timeout: ignore it.

    if (envelope.type === 'response') {
      if (envelope.payload.method !== pending.method) {
        this.resolvePending(envelope.id, {
          ok: false,
          id: envelope.id,
          ts: envelope.ts,
          error: { code: 'INVALID_RESPONSE', message: 'Backend answered with the wrong method' },
        });
        return;
      }
      this.resolvePending(envelope.id, {
        ok: true,
        id: envelope.id,
        ts: envelope.ts,
        result: envelope.payload.result as Record<string, unknown>,
      });
      return;
    }

    this.resolvePending(envelope.id, {
      ok: false,
      id: envelope.id,
      ts: envelope.ts,
      error: {
        code: String(envelope.payload.code),
        message: String(envelope.payload.message),
      },
    });
  }

  private resolvePending(id: string, outcome: RequestOutcome): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(id);
    pending.resolve(outcome);
  }

  private failPending(error: RequestError): void {
    for (const id of [...this.pending.keys()]) {
      this.resolvePending(id, { ok: false, id, ts: utcNowIso(), error });
    }
  }

  private detachSocket(): void {
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    try {
      socket.removeAllListeners();
      socket.on('error', () => {
        // Ignored: the socket is being closed on purpose.
      });
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.terminate();
      }
    } catch {
      // Socket already closed.
    }
  }

  private setStatus(next: ConnectionStatus): void {
    if (this.status.state === next.state && this.status.reason === next.reason) return;
    this.status = next;
    this.emit('status', this.getStatus());
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
