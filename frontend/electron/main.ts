import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { app, BrowserWindow, ipcMain } from 'electron';

import { BackendManager, type BackendStatus } from './backend-manager';
import { loadAppConfig } from './config';
import { IPC_CHANNELS, registerIpc } from './ipc';

const config = loadAppConfig();
app.setName(config.name);

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const BACKEND_DIR = path.join(REPO_ROOT, 'backend');
const DATA_DIR = resolveDataDir();

let mainWindow: BrowserWindow | null = null;
let backendManager: BackendManager | null = null;
let quitting = false;

function resolvePythonPath(): string {
  const fromEnv = process.env.AIRA_PYTHON;
  if (fromEnv) return fromEnv;
  const venvPython =
    process.platform === 'win32'
      ? path.join(BACKEND_DIR, '.venv', 'Scripts', 'python.exe')
      : path.join(BACKEND_DIR, '.venv', 'bin', 'python');
  if (fs.existsSync(venvPython)) return venvPython;
  return process.platform === 'win32' ? 'python' : 'python3';
}

function resolveDataDir(): string {
  const fromEnv = process.env.AIRA_DATA_DIR;
  if (fromEnv) return fromEnv;
  const base = process.env.APPDATA || path.join(os.homedir(), '.config');
  return path.join(base, config.dataFolder);
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 480,
    minHeight: 520,
    title: config.name,
    backgroundColor: '#070b12',
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#070b12',
      symbolColor: '#c7d2e3',
      height: 40,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  win.removeMenu();
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  const devUrl = process.env.AIRA_DEV_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
  return win;
}

function sendStatus(status: BackendStatus): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.statusEvent, status);
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  void app.whenReady().then(async () => {
    backendManager = new BackendManager({
      backendDir: BACKEND_DIR,
      pythonPath: resolvePythonPath(),
      dataDir: DATA_DIR,
    });
    registerIpc({
      ipcMain,
      manager: backendManager,
      appInfo: { name: config.name, version: config.version, dataDir: DATA_DIR },
    });
    backendManager.on('status', sendStatus);

    mainWindow = createWindow();
    await backendManager.start();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', (event) => {
    if (quitting || !backendManager) return;
    event.preventDefault();
    quitting = true;
    void backendManager.stop().finally(() => {
      backendManager = null;
      app.quit();
    });
  });
}
