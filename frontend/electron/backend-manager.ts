import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import net from 'node:net';

export type BackendState = 'starting' | 'connected' | 'disconnected';

export interface BackendStatus {
  state: BackendState;
  reason?: string;
}

export interface PingResult {
  ok: boolean;
  app?: string;
  version?: string;
  latencyMs?: number;
  error?: string;
}

export interface SendResult {
  ok: boolean;
  reply?: string;
  error?: string;
}

export interface BackendManagerOptions {
  backendDir: string;
  pythonPath: string;
  dataDir: string;
}

const HEALTH_STARTUP_TIMEOUT_MS = 15000;
const HEALTH_POLL_MS = 250;
const HEALTH_INTERVAL_MS = 5000;
const HEALTH_FAILURES_BEFORE_RESTART = 2;
const REQUEST_TIMEOUT_MS = 8000;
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
 * Starts the Python backend as a child process, waits for /health,
 * watches it, restarts it on a crash, and stops it cleanly.
 */
export class BackendManager extends EventEmitter {
  private child: ChildProcess | null = null;
  private port = 0;
  private token = '';
  private status: BackendStatus = { state: 'disconnected', reason: 'Not started' };
  private stopping = false;
  private restartAttempts = 0;
  private healthTimer: NodeJS.Timeout | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  private failedHealthChecks = 0;

  constructor(private readonly options: BackendManagerOptions) {
    super();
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

  async restart(): Promise<void> {
    await this.terminateChild();
    this.stopping = false;
    this.restartAttempts = 0;
    await this.launch();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.clearTimers();
    await this.terminateChild();
    this.setStatus({ state: 'disconnected', reason: 'Backend stopped' });
  }

  async ping(): Promise<PingResult> {
    if (this.status.state !== 'connected' || !this.port) {
      return { ok: false, error: 'Backend is not connected' };
    }
    const started = Date.now();
    try {
      const response = await this.request('GET', '/health');
      if (!response.ok) {
        return { ok: false, error: `Health check failed (status ${response.status})` };
      }
      const data = (response.data ?? {}) as { app?: string; version?: string };
      return {
        ok: true,
        app: data.app,
        version: data.version,
        latencyMs: Date.now() - started,
      };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  }

  async sendMessage(text: string): Promise<SendResult> {
    if (this.status.state !== 'connected' || !this.port) {
      return { ok: false, error: 'Backend is not connected' };
    }
    try {
      const response = await this.request('POST', '/api/chat/message', { message: text });
      const data = (response.data ?? {}) as { reply?: string; detail?: string };
      if (!response.ok) {
        return { ok: false, error: data.detail ?? `Backend error (status ${response.status})` };
      }
      if (typeof data.reply !== 'string') {
        return { ok: false, error: 'Backend returned an invalid reply' };
      }
      return { ok: true, reply: data.reply };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  }

  private setStatus(next: BackendStatus): void {
    this.status = next;
    this.emit('status', this.getStatus());
  }

  private async launch(): Promise<void> {
    this.clearRestartTimer();
    this.setStatus({
      state: 'starting',
      reason: this.restartAttempts > 0 ? 'Reconnecting to backend...' : 'Starting backend...',
    });
    try {
      this.port = await findFreePort();
      this.token = crypto.randomBytes(32).toString('hex');
      await this.spawnAndWait();
    } catch (error) {
      if (this.stopping) return;
      if (this.child) {
        const child = this.child;
        this.child = null;
        try {
          child.kill();
        } catch {
          // Child already gone.
        }
      }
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
        this.stopHealthMonitor();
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
          this.restartAttempts = 0;
          this.setStatus({ state: 'connected' });
          this.startHealthMonitor();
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
        const response = await this.request('GET', '/health', undefined, 1500);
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
      this.setStatus({ state: 'disconnected', reason: `${reason}. Restarting...` });
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null;
        void this.launch();
      }, RESTART_DELAY_MS);
    } else {
      this.setStatus({ state: 'disconnected', reason: `${reason}. Restart limit reached.` });
    }
  }

  private startHealthMonitor(): void {
    this.stopHealthMonitor();
    this.failedHealthChecks = 0;
    this.healthTimer = setInterval(() => {
      void this.monitorHealth();
    }, HEALTH_INTERVAL_MS);
  }

  private async monitorHealth(): Promise<void> {
    if (this.stopping || !this.child) return;
    try {
      const response = await this.request('GET', '/health', undefined, 2500);
      if (response.ok) {
        this.failedHealthChecks = 0;
        return;
      }
    } catch {
      // Counted as a failed check below.
    }
    this.failedHealthChecks += 1;
    if (this.failedHealthChecks < HEALTH_FAILURES_BEFORE_RESTART) return;
    const child = this.child;
    this.child = null;
    this.stopHealthMonitor();
    try {
      child?.kill();
    } catch {
      // Child already gone.
    }
    this.scheduleRestart('Backend is not responding');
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

  private async request(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<{ ok: boolean; status: number; data: unknown }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`http://127.0.0.1:${this.port}${path}`, {
        method,
        headers: {
          'X-Aira-Token': this.token,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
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

  private stopHealthMonitor(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
  }

  private clearTimers(): void {
    this.stopHealthMonitor();
    this.clearRestartTimer();
  }
}
