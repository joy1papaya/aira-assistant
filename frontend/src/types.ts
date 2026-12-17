export type BackendState = 'starting' | 'connected' | 'reconnecting' | 'disconnected';

export interface BackendStatus {
  state: BackendState;
  reason?: string;
}

export interface AppInfo {
  name: string;
  version: string;
  dataDir: string;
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

export interface SendMessageResult {
  ok: boolean;
  requestId: string;
  ts: string;
  reply?: string;
  app?: string;
  time?: string;
  error?: string;
  errorCode?: string;
}

export interface ChatMessage {
  key: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  requestId: string;
  time: string;
}

export interface AiraBridge {
  getAppInfo(): Promise<AppInfo>;
  getBackendStatus(): Promise<BackendStatus>;
  pingBackend(): Promise<PingResult>;
  sendMessage(text: string, requestId: string): Promise<SendMessageResult>;
  restartBackend(): Promise<BackendStatus>;
  onBackendStatus(callback: (status: BackendStatus) => void): () => void;
}

declare global {
  interface Window {
    aira?: AiraBridge;
  }
}
