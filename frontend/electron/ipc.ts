import type { IpcMain } from 'electron';

import type { BackendManager } from './backend-manager';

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

export const MAX_MESSAGE_LENGTH = 4000;

export const IPC_CHANNELS = {
  appInfo: 'app:info',
  getStatus: 'backend:get-status',
  ping: 'backend:ping',
  restart: 'backend:restart',
  sendMessage: 'chat:send',
  statusEvent: 'backend:status',
} as const;

/** Register the fixed list of calls that the preload bridge exposes. */
export function registerIpc({ ipcMain, manager, appInfo }: IpcDeps): void {
  ipcMain.handle(IPC_CHANNELS.appInfo, () => appInfo);

  ipcMain.handle(IPC_CHANNELS.getStatus, () => manager.getStatus());

  ipcMain.handle(IPC_CHANNELS.ping, () => manager.ping());

  ipcMain.handle(IPC_CHANNELS.restart, async () => {
    await manager.restart();
    return manager.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.sendMessage, async (_event, rawText: unknown) => {
    if (typeof rawText !== 'string') {
      return { ok: false, error: 'Invalid message' };
    }
    const text = rawText.trim();
    if (!text) {
      return { ok: false, error: 'Message is empty' };
    }
    if (text.length > MAX_MESSAGE_LENGTH) {
      return { ok: false, error: `Message is too long (max ${MAX_MESSAGE_LENGTH} characters)` };
    }
    return manager.sendMessage(text);
  });
}
