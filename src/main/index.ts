import { app, BrowserWindow, Menu, nativeImage, Notification, shell, Tray } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { IPC_CHANNELS, type BackgroundOpenProjectPayload } from '../shared/types/ipc';
import type { AppSettings } from '../shared/types/settings';
import {
  BackgroundNotificationGate,
  getTrayLabels,
  shouldHideToTray,
} from './agents/backgroundMonitor';
import { conPtyManager } from './agents/conptyManager';
import { analysisWorkerClient } from './agents/analysisWorkerClient';
import { sessionWorkerClient } from './agents/sessionWorkerClient';
import { cliChatRunner } from './agents/cliChatRunner';
import { cliInstaller } from './agents/cliInstaller';
import { orchestrator } from './agents/orchestrator';
import { windowDocker } from './agents/windowDocker';
import { eventBus } from './bus/eventBus';
import { registerIpcHandlers } from './ipc/registerIpc';
import { settingsStore } from './store/settingsStore';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
const notificationGate = new BackgroundNotificationGate();
const startedInBackground = process.argv.includes('--background');

function resolveIconPath(): string {
  return join(__dirname, '../../build/icon.ico');
}

function showAndFocusWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow(false);
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function applyLaunchAtStartup(enabled: boolean): void {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      args: enabled ? ['--background'] : [],
    });
  } catch {
    // Ignore OS policy restrictions gracefully
  }
}

function updateTrayMenu(): void {
  if (!tray) return;
  const settings = settingsStore.get();
  const labels = getTrayLabels(settings.language, notificationGate.isPaused());
  tray.setToolTip(labels.tooltip);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: labels.open,
        click: () => showAndFocusWindow(),
      },
      {
        label: labels.togglePause,
        click: () => {
          notificationGate.setPaused(!notificationGate.isPaused());
          updateTrayMenu();
        },
      },
      { type: 'separator' },
      {
        label: labels.quit,
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ])
  );
}

function ensureTray(): void {
  if (tray) {
    updateTrayMenu();
    return;
  }
  const iconPath = resolveIconPath();
  const icon = existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : nativeImage.createEmpty();
  try {
    tray = new Tray(icon);
    tray.on('click', () => showAndFocusWindow());
    tray.on('double-click', () => showAndFocusWindow());
    updateTrayMenu();
  } catch {
    tray = null;
  }
}

function destroyTray(): void {
  if (tray) {
    try {
      tray.destroy();
    } catch {
      // Ignore
    }
    tray = null;
  }
}

function handleSettingsUpdated(settings: AppSettings): void {
  applyLaunchAtStartup(Boolean(settings.backgroundMonitoring?.launchAtStartup));
  if (settings.backgroundMonitoring?.enabled) {
    ensureTray();
  } else if (mainWindow && mainWindow.isVisible()) {
    destroyTray();
  }
  updateTrayMenu();
}

function createWindow(showOnReady = true): void {
  const iconPath = resolveIconPath();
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
    if (showOnReady) {
      mainWindow?.show();
    }
  });

  mainWindow.on('close', (event) => {
    const current = settingsStore.get();
    if (shouldHideToTray(current, isQuitting)) {
      event.preventDefault();
      ensureTray();
      mainWindow?.hide();
    }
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

  eventBus.setBatchForwarder((events) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.EVENT_STREAM_BATCH, events);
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
    eventBus.setBatchForwarder(null);
    eventBus.clearDemoTimers();
    mainWindow = null;
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showAndFocusWindow();
  });

  if (process.platform === 'win32') {
    app.setAppUserModelId('com.showcode.app');
  }

  app.whenReady().then(() => {
    const initialSettings = settingsStore.load();
    applyLaunchAtStartup(Boolean(initialSettings.backgroundMonitoring?.launchAtStartup));
    registerIpcHandlers(() => mainWindow, handleSettingsUpdated);

    const openHidden =
      startedInBackground && Boolean(initialSettings.backgroundMonitoring?.enabled);
    if (initialSettings.backgroundMonitoring?.enabled) {
      ensureTray();
    }
    createWindow(!openHidden);
    void orchestrator.start(initialSettings);

    // Native OS notifications for live agent activity while hidden, minimized, or unfocused
    eventBus.on('event', (event) => {
      if (!Notification.isSupported()) return;
      const current = settingsStore.get();
      const notifyEnabled = Boolean(current.backgroundMonitoring?.notificationsEnabled);
      const isFocused = Boolean(
        mainWindow &&
          !mainWindow.isDestroyed() &&
          mainWindow.isVisible() &&
          !mainWindow.isMinimized() &&
          mainWindow.isFocused()
      );
      const decision = notificationGate.evaluate(event, {
        enabled: notifyEnabled,
        isWindowFocused: isFocused,
        language: current.language,
      });
      if (!decision) return;

      try {
        const iconPath = resolveIconPath();
        const notif = new Notification({
          title: decision.title,
          body: decision.body,
          ...(existsSync(iconPath) ? { icon: iconPath } : {}),
        });
        notif.on('click', () => {
          showAndFocusWindow();
          const payload: BackgroundOpenProjectPayload = {
            workspacePath: decision.workspacePath,
            agent: decision.agent,
          };
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send(IPC_CHANNELS.BACKGROUND_OPEN_PROJECT, payload);
          }
        });
        notif.on('failed', (_ev, error) => {
          console.warn('[ShowCode Notification failed]', error);
        });
        notif.show();
      } catch {
        // Ignore transient OS notification failures
      }
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow(true);
      } else {
        showAndFocusWindow();
      }
    });
  });
}

app.on('before-quit', () => {
  isQuitting = true;
  destroyTray();
  orchestrator.stopAll();
  analysisWorkerClient.dispose();
  sessionWorkerClient.dispose();
  conPtyManager.killAll();
  cliChatRunner.cancelAll();
  windowDocker.dispose();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !settingsStore.get().backgroundMonitoring?.enabled) {
    app.quit();
  }
});
