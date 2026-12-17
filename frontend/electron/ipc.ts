import type { IpcMain } from 'electron';

import type { BackendManager } from './backend-manager';
import { MAX_MESSAGE_LENGTH, isValidRequestId, newRequestId, utcNowIso } from './protocol';

export interface AppInfo {
  name: string;
  version: string;
  dataDir: string;
}

interface IpcDeps {
  ipcMain: IpcMain;
  manager: BackendManager;
  appInfo: AppInfo;
}

export const IPC_CHANNELS = {
  appInfo: 'app:info',
  getStatus: 'backend:get-status',
  ping: 'backend:ping',
  restart: 'backend:restart',
  sendMessage: 'chat:send',
  clearChat: 'chat:clear',
  statusEvent: 'backend:status',
} as const;

function invalid(requestId: string, code: string, message: string) {
  return { ok: false, requestId, ts: utcNowIso(), error: message, errorCode: code };
}

/** Register the fixed list of calls that the preload bridge exposes. */
export function registerIpc({ ipcMain, manager, appInfo }: IpcDeps): void {
  ipcMain.handle(IPC_CHANNELS.appInfo, () => appInfo);

  ipcMain.handle(IPC_CHANNELS.getStatus, () => manager.getStatus());

  ipcMain.handle(IPC_CHANNELS.ping, () => manager.ping());

  ipcMain.handle(IPC_CHANNELS.restart, async () => {
    await manager.restart();
    return manager.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.sendMessage, async (_event, rawText: unknown, rawId: unknown) => {
    if (!isValidRequestId(rawId)) {
      return invalid(newRequestId(), 'INVALID_REQUEST_ID', 'Request id is missing or invalid');
    }
    const requestId = rawId;
    if (typeof rawText !== 'string') {
      return invalid(requestId, 'INVALID_MESSAGE', 'Invalid message');
    }
    const text = rawText.trim();
    if (!text) {
      return invalid(requestId, 'INVALID_MESSAGE', 'Message is empty');
    }
    if (text.length > MAX_MESSAGE_LENGTH) {
      return invalid(requestId, 'INVALID_MESSAGE', `Message is too long (max ${MAX_MESSAGE_LENGTH} characters)`);
    }
    return manager.sendMessage(text, requestId);
  });

  ipcMain.handle(IPC_CHANNELS.clearChat, async (_event, rawId: unknown) => {
    if (!isValidRequestId(rawId)) {
      return {
        ok: false,
        requestId: newRequestId(),
        ts: utcNowIso(),
        error: 'Request id is missing or invalid',
        errorCode: 'INVALID_REQUEST_ID',
      };
    }
    return manager.clearChat(rawId);
  });
}
