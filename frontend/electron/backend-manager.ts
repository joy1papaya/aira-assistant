import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import net from 'node:net';

import { BackendConnection, type ConnectionStatus } from './backend-connection';
import { newRequestId } from './protocol';

export type BackendState = 'starting' | 'connected' | 'reconnecting' | 'disconnected';

export interface BackendStatus {
  state: BackendState;
  reason?: string;
}

export interface PingResult {
  ok: boolean;
  requestId?: string;
  app?: string;
  version?: string;
  latencyMs?: number;
  error?: string;
  errorCode?: string;
}

export interface SendResult {
  ok: boolean;
  requestId: string;
  ts: string;
  reply?: string;
  app?: string;
  time?: string;
  error?: string;
  errorCode?: string;
}

export interface ClearResult {
  ok: boolean;
  requestId: string;
  ts: string;
  cleared?: number;
  error?: string;
  errorCode?: string;
}

export interface BackendManagerOptions {
  backendDir: string;
  pythonPath: string;
  dataDir: string;
}

const HEALTH_STARTUP_TIMEOUT_MS = 15000;
const HEALTH_POLL_MS = 250;
const HTTP_TIMEOUT_MS = 4000;
const RESTART_DELAY_MS = 1500;
const MAX_RESTART_ATTEMPTS = 3;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Starts the Python backend as a child process and keeps one WebSocket connection open.
 * The WebSocket is the source of truth for the Connected / Reconnecting / Disconnected status.
 * HTTP /health is used only once per launch to wait until Python is ready.
 */
export class BackendManager extends EventEmitter {
  private child: ChildProcess | null = null;
  private port = 0;
  private token = '';
  private status: BackendStatus = { state: 'disconnected', reason: 'Not started' };
  private stopping = false;
  private restartAttempts = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  private readonly connection = new BackendConnection();

  constructor(private readonly options: BackendManagerOptions) {
    super();
    this.connection.on('status', (status: ConnectionStatus) => this.onConnectionStatus(status));
  }

  getStatus(): BackendStatus {
    return { ...this.status };
  }

  /** Initial start, also used by the renderer's "Restart backend" button. */
  async start(): Promise<void> {
    if (this.child) return;
    this.stopping = false;
    this.restartAttempts = 0;
    await this.launch();
  }

  /** Manual restart: stop the process, use a fresh port and token, start again. */
  async restart(): Promise<void> {
    this.connection.disconnect('Restarting backend...');
    await this.terminateChild();
    this.port = 0;
    this.token = '';
    this.stopping = false;
    this.restartAttempts = 0;
    await this.launch();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.clearRestartTimer();
    this.connection.disconnect('Backend stopped');
    await this.terminateChild();
    this.setStatus({ state: 'disconnected', reason: 'Backend stopped' });
  }

  async ping(): Promise<PingResult> {
    if (!this.connection.isConnected) {
      return { ok: false, error: 'Backend is not connected', errorCode: 'NOT_CONNECTED' };
    }
    const requestId = newRequestId();
    const started = Date.now();
    const outcome = await this.connection.request('system.ping', {}, requestId);
    if (!outcome.ok) {
      return {
        ok: false,
        requestId,
        error: outcome.error?.message ?? 'Ping failed',
        errorCode: outcome.error?.code ?? 'UNKNOWN_ERROR',
      };
    }
    const result = outcome.result ?? {};
    return {
      ok: true,
      requestId,
      app: typeof result.app === 'string' ? result.app : undefined,
      version: typeof result.version === 'string' ? result.version : undefined,
      latencyMs: Date.now() - started,
    };
  }

  async sendMessage(text: string, requestId: string): Promise<SendResult> {
    const outcome = await this.connection.request('chat.send', { message: text }, requestId);
    if (!outcome.ok) {
      return {
        ok: false,
        requestId: outcome.id,
        ts: outcome.ts,
        error: outcome.error?.message ?? 'Request failed',
        errorCode: outcome.error?.code ?? 'UNKNOWN_ERROR',
      };
    }
    const result = outcome.result ?? {};
    if (typeof result.reply !== 'string') {
      return {
        ok: false,
        requestId: outcome.id,
        ts: outcome.ts,
        error: 'Backend returned an invalid reply',
        errorCode: 'INVALID_RESPONSE',
      };
    }
    return {
      ok: true,
      requestId: outcome.id,
      ts: outcome.ts,
      reply: result.reply,
      app: typeof result.app === 'string' ? result.app : undefined,
      time: typeof result.time === 'string' ? result.time : undefined,
    };
  }

  /** Ask the backend to empty its own chat session list. */
  async clearChat(requestId: string): Promise<ClearResult> {
    const outcome = await this.connection.request('chat.clear', {}, requestId);
    if (!outcome.ok) {
      return {
        ok: false,
        requestId: outcome.id,
        ts: outcome.ts,
        error: outcome.error?.message ?? 'Clear failed',
        errorCode: outcome.error?.code ?? 'UNKNOWN_ERROR',
      };
    }
    const result = outcome.result ?? {};
    const cleared = typeof result.cleared === 'number' && result.cleared >= 0 ? result.cleared : 0;
    return { ok: true, requestId: outcome.id, ts: outcome.ts, cleared };
  }

  private onConnectionStatus(status: ConnectionStatus): void {
    if (this.stopping) return;
    if (status.state === 'connected') {
      this.restartAttempts = 0;
      this.setStatus({ state: 'connected' });
      return;
    }
    if (status.state === 'reconnecting') {
      // While the Python process is being restarted, keep the process reason.
      if (this.restartTimer) return;
      this.setStatus({ state: 'reconnecting', reason: status.reason ?? 'Reconnecting to backend...' });
      return;
    }
    if (status.state === 'disconnected') {
      this.setStatus({ state: 'disconnected', reason: status.reason ?? 'Backend connection closed' });
    }
  }

  private setStatus(next: BackendStatus): void {
    if (this.status.state === next.state && this.status.reason === next.reason) return;
    this.status = next;
    this.emit('status', this.getStatus());
  }

  private async ensureTarget(): Promise<void> {
    if (!this.port) this.port = await findFreePort();
    if (!this.token) this.token = crypto.randomBytes(32).toString('hex');
  }

  private async launch(): Promise<void> {
    this.clearRestartTimer();
    const retrying = this.restartAttempts > 0;
    this.setStatus({
      state: retrying ? 'reconnecting' : 'starting',
      reason: retrying ? 'Reconnecting to backend...' : 'Starting backend...',
    });
    try {
      await this.ensureTarget();
      await this.spawnAndWait();
      if (this.stopping) return;
      this.connection.connect(this.port, this.token);
    } catch (error) {
      if (this.stopping) return;
      this.killChildQuietly();
      this.scheduleRestart(errorMessage(error));
    }
  }

  private spawnAndWait(): Promise<void> {
    return new Promise((resolve, reject) => {
      const { backendDir, pythonPath, dataDir } = this.options;
      const args = [
        '-m',
        'app',
        '--host',
        '127.0.0.1',
        '--port',
        String(this.port),
        '--data-dir',
        dataDir,
      ];
      const child = spawn(pythonPath, args, {
        cwd: backendDir,
        env: {
          ...process.env,
          AIRA_AUTH_TOKEN: this.token,
          PYTHONUNBUFFERED: '1',
        },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.child = child;
      let settled = false;

      const fail = (error: Error): void => {
        if (settled) return;
        settled = true;
        reject(error);
      };

      child.stdout?.on('data', (chunk: Buffer) => this.logLine(chunk.toString()));
      child.stderr?.on('data', (chunk: Buffer) => this.logLine(chunk.toString()));

      child.on('error', (error) => {
        if (this.child === child) this.child = null;
        fail(new Error(`Could not start backend: ${error.message}`));
      });

      child.on('exit', (code, signal) => {
        const wasCurrent = this.child === child;
        if (wasCurrent) this.child = null;
        if (!wasCurrent) return;
        const detail = code !== null ? `exit code ${code}` : `signal ${signal ?? 'unknown'}`;
        if (!settled) {
          fail(new Error(`Backend stopped before it was ready (${detail})`));
          return;
        }
        if (this.stopping) {
          this.setStatus({ state: 'disconnected', reason: 'Backend stopped' });
          return;
        }
        this.scheduleRestart(`Backend stopped (${detail})`);
      });

      void this.waitForHealth(child)
        .then(() => {
          if (settled) return;
          settled = true;
          resolve();
        })
        .catch((error: unknown) => fail(error instanceof Error ? error : new Error(String(error))));
    });
  }

  private async waitForHealth(child: ChildProcess): Promise<void> {
    const deadline = Date.now() + HEALTH_STARTUP_TIMEOUT_MS;
    let lastProblem = 'no response';
    while (Date.now() < deadline) {
      if (this.child !== child) {
        throw new Error('Backend stopped before it was ready');
      }
      try {
        const response = await this.httpGet('/health', 1500);
        if (response.ok) return;
        lastProblem = `health check status ${response.status}`;
      } catch (error) {
        lastProblem = errorMessage(error);
      }
      await delay(HEALTH_POLL_MS);
    }
    throw new Error(`Backend did not become ready in time (${lastProblem})`);
  }

  private scheduleRestart(reason: string): void {
    if (this.stopping) return;
    this.clearRestartTimer();
    if (this.restartAttempts < MAX_RESTART_ATTEMPTS) {
      this.restartAttempts += 1;
      this.setStatus({ state: 'reconnecting', reason: `${reason}. Restarting...` });
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null;
        void this.launch();
      }, RESTART_DELAY_MS);
    } else {
      this.connection.disconnect('Backend restart limit reached');
      this.setStatus({ state: 'disconnected', reason: `${reason}. Restart limit reached.` });
    }
  }

  private killChildQuietly(): void {
    const child = this.child;
    this.child = null;
    if (!child) return;
    try {
      child.kill();
    } catch {
      // Child already gone.
    }
  }

  private async terminateChild(): Promise<void> {
    const child = this.child;
    this.child = null;
    if (!child || child.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      let finished = false;
      const finish = (): void => {
        if (finished) return;
        finished = true;
        resolve();
      };
      child.once('exit', finish);
      try {
        child.kill();
      } catch {
        finish();
      }
      setTimeout(() => {
        if (child.exitCode === null) {
          try {
            child.kill('SIGKILL');
          } catch {
            // Ignore.
          }
        }
        finish();
      }, 3000);
    });
  }

  /** One small HTTP GET. Used only to wait for Python to be ready after a launch. */
  private async httpGet(
    path: string,
    timeoutMs = HTTP_TIMEOUT_MS,
  ): Promise<{ ok: boolean; status: number; data: unknown }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`http://127.0.0.1:${this.port}${path}`, {
        method: 'GET',
        headers: { 'X-Aira-Token': this.token },
        signal: controller.signal,
      });
      let data: unknown = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      return { ok: response.ok, status: response.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  private logLine(text: string): void {
    const line = text.trim();
    if (line) console.log(`[backend] ${line}`);
  }

  private clearRestartTimer(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }
}
