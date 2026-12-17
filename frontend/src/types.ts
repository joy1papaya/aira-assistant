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

export interface ClearChatResult {
  ok: boolean;
  requestId: string;
  ts: string;
  cleared?: number;
  error?: string;
  errorCode?: string;
}

export type TurnStatus = 'pending' | 'replied' | 'error';

export interface ChatReply {
  text: string;
  requestId: string;
  time: string;
}

export interface ChatFailure {
  message: string;
  requestId: string;
  time: string;
}

/** One user message with its assistant reply area (thinking, reply or error). */
export interface ChatTurn {
  key: string;
  text: string;
  userTime: string;
  requestId: string;
  status: TurnStatus;
  reply?: ChatReply;
  error?: ChatFailure;
}

export interface AiraBridge {
  getAppInfo(): Promise<AppInfo>;
  getBackendStatus(): Promise<BackendStatus>;
  pingBackend(): Promise<PingResult>;
  sendMessage(text: string, requestId: string): Promise<SendMessageResult>;
  clearChat(requestId: string): Promise<ClearChatResult>;
  restartBackend(): Promise<BackendStatus>;
  onBackendStatus(callback: (status: BackendStatus) => void): () => void;
}

declare global {
  interface Window {
    aira?: AiraBridge;
  }
}
