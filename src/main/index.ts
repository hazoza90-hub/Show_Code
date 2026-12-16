import { app, BrowserWindow, shell } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { IPC_CHANNELS } from '../shared/types/ipc';
import { conPtyManager } from './agents/conptyManager';
import { cliChatRunner } from './agents/cliChatRunner';
import { cliInstaller } from './agents/cliInstaller';
import { orchestrator } from './agents/orchestrator';
import { windowDocker } from './agents/windowDocker';
import { eventBus } from './bus/eventBus';
import { registerIpcHandlers } from './ipc/registerIpc';
import { settingsStore } from './store/settingsStore';

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  const iconPath = join(__dirname, '../../build/icon.ico');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 560,
    minHeight: 540,
    show: false,
    frame: false,
    backgroundColor: '#0b0e14',
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, false);
  });

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url);
    return { action: 'deny' };
  });

  eventBus.setForwarder((event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.EVENT_STREAM, event);
    }
  });

  const unsubStatus = orchestrator.onStatusChange((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.ADAPTERS_STATUS_CHANGED, status);
    }
  });

  const unsubSessions = orchestrator.onSessionsChange((sessions) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.SESSIONS_UPDATED, sessions);
    }
  });

  const unsubHistoryLoaded = orchestrator.onHistoryLoaded((result) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.SESSIONS_HISTORY_LOADED, result);
    }
  });

  const unsubPtyData = conPtyManager.onData((sessionId, data) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.AGENT_PTY_DATA, { sessionId, data });
    }
  });

  const unsubPtyExit = conPtyManager.onExit((sessionId, exitCode) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.AGENT_PTY_EXIT, { sessionId, exitCode });
    }
  });

  const unsubCliChat = cliChatRunner.onEvent((evt) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.CLI_CHAT_EVENT, evt);
    }
  });

  const unsubCliInstall = cliInstaller.onEvent((evt) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.CLI_INSTALL_EVENT, evt);
    }
  });

  mainWindow.on('minimize', () => {
    void windowDocker.handleMainWindowMinimized();
  });

  mainWindow.on('restore', () => {
    void windowDocker.handleMainWindowRestored(mainWindow);
  });

  mainWindow.on('resize', () => {
    windowDocker.handleMainWindowResized(mainWindow);
  });

  mainWindow.on('move', () => {
    windowDocker.handleMainWindowResized(mainWindow);
  });

  const devUrl = !app.isPackaged ? process.env['ELECTRON_RENDERER_URL'] : undefined;
  if (devUrl) {
    mainWindow.webContents.once('did-fail-load', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
      }
    });
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    unsubStatus();
    unsubSessions();
    unsubHistoryLoaded();
    unsubPtyData();
    unsubPtyExit();
    unsubCliChat();
    unsubCliInstall();
    conPtyManager.killAll();
    cliChatRunner.cancelAll();
    cliInstaller.cancelAll();
    void windowDocker.detach(null);
    eventBus.setForwarder(null);
    eventBus.clearDemoTimers();
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  const initialSettings = settingsStore.load();
  registerIpcHandlers(() => mainWindow);
  createWindow();
  void orchestrator.start(initialSettings);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  orchestrator.stopAll();
  conPtyManager.killAll();
  cliChatRunner.cancelAll();
  windowDocker.dispose();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
