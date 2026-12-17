import { contextBridge, ipcRenderer } from 'electron';

// A sandboxed preload cannot require local files, so the channel names are
// repeated here. They must match electron/ipc.ts (IPC_CHANNELS).
const CHANNELS = {
  appInfo: 'app:info',
  getStatus: 'backend:get-status',
  ping: 'backend:ping',
  restart: 'backend:restart',
  sendMessage: 'chat:send',
  clearChat: 'chat:clear',
  statusEvent: 'backend:status',
} as const;

/** Fixed small API. The renderer has no direct Node access. */
const api = {
  getAppInfo: () => ipcRenderer.invoke(CHANNELS.appInfo),
  getBackendStatus: () => ipcRenderer.invoke(CHANNELS.getStatus),
  pingBackend: () => ipcRenderer.invoke(CHANNELS.ping),
  sendMessage: (text: string, requestId: string) =>
    ipcRenderer.invoke(CHANNELS.sendMessage, text, requestId),
  clearChat: (requestId: string) => ipcRenderer.invoke(CHANNELS.clearChat, requestId),
  restartBackend: () => ipcRenderer.invoke(CHANNELS.restart),
  onBackendStatus: (callback: (status: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: unknown): void => {
      callback(status);
    };
    ipcRenderer.on(CHANNELS.statusEvent, listener);
    return () => {
      ipcRenderer.removeListener(CHANNELS.statusEvent, listener);
    };
  },
};

contextBridge.exposeInMainWorld('aira', api);
