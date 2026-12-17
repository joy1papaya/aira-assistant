export type BackendState = 'starting' | 'connected' | 'disconnected';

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
  app?: string;
  version?: string;
  latencyMs?: number;
  error?: string;
}

export interface SendMessageResult {
  ok: boolean;
  reply?: string;
  error?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  time: string;
}

export interface AiraBridge {
  getAppInfo(): Promise<AppInfo>;
  getBackendStatus(): Promise<BackendStatus>;
  pingBackend(): Promise<PingResult>;
  sendMessage(text: string): Promise<SendMessageResult>;
  restartBackend(): Promise<BackendStatus>;
  onBackendStatus(callback: (status: BackendStatus) => void): () => void;
}

declare global {
  interface Window {
    aira?: AiraBridge;
  }
}
