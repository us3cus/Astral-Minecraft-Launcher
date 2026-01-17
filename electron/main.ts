import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'path';
import fs from 'fs';
import axios from 'axios';
import { Client, Authenticator } from 'minecraft-launcher-core';
import { LauncherHandler, LaunchOptions } from './LauncherHandler'; // Import Handler

// Типы для конфигурации сервера
interface ServerConfig {
  id: string;
  name: string;
  description?: string;
  version: {
    number: string;
    type: string;
  };
  serverAddress: string;
  serverPort: number;
  filesUrl?: string; // Теперь опционально
  javaPath?: string; 
  files?: Record<string, string>;
}

// Загрузка серверов из JSON
function loadServers(): Record<string, ServerConfig> {
  try {
    // В dev режиме ищем в корне, в prod - в ресурсах resources/app/
    const configPath = app.isPackaged 
      ? path.join(process.resourcesPath, 'servers.json')
      : path.join(__dirname, '../servers.json');

    console.log(`Loading config from: ${configPath}`);
    if (fs.existsSync(configPath)) {
        const data = fs.readFileSync(configPath, 'utf-8');
        const serversArray: ServerConfig[] = JSON.parse(data);
        // Преобразуем массив в объект для быстрого поиска по ID
        return serversArray.reduce((acc, server) => {
            acc[server.id] = server;
            return acc;
        }, {} as Record<string, ServerConfig>);
    }
  } catch (e) {
    console.error("Failed to load servers.json", e);
  }
  return {}; // Возвращаем пусто, если ошибка
}

const SERVERS = loadServers();

function createWindow() {
  const win = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// IPC для получения списка серверов
ipcMain.handle('get-servers', () => {
  return Object.values(SERVERS);
});

// Логика лаунчера
ipcMain.handle('launch-server', async (event, serverId: string, username: string) => {
  const win = BrowserWindow.getAllWindows()[0];
  const log = (msg: string) => win.webContents.send('log-message', msg);

  log(`Запуск инициализации сервера: ${serverId} для игрока ${username}`);

  const serverConfig = SERVERS[serverId];
  if (!serverConfig) {
    log(`Ошибка: Конфигурация для сервера ${serverId} не найдена.`);
    return;
  }

  // 1. Изоляция папок (Instance)
  const appData = app.getPath('userData');
  const instancePath = path.join(appData, 'instances', serverConfig.id);
  
  log(`Рабочая папка: ${instancePath}`);

  try {
    // 2. Обновление файлов (Только если указан URL)
    if (serverConfig.filesUrl && serverConfig.filesUrl.startsWith('http')) {
        try {
           log('Проверка обновлений сборки...');
           // await LauncherHandler.checkAndInstallUpdate(serverConfig.filesUrl, instancePath);
           // Примечание: Раскомментировать когда будет реальный URL с manifest.json
           log('Обновление завершено (или пропущено в демо-режиме).');
        } catch (updateErr) {
            log(`Ошибка обновления: ${updateErr}. Продолжаем запуск...`);
        }
    } else {
        log('Обновление пропущено: URL файлов не указан.');
    }

    // 3. Launch
    // Используем никнейм, введенный пользователем
    const auth = Authenticator.getAuth(username || "Player"); 
    
    // Проверяем/скачиваем Java ПЕРЕД созданием конфига запуска
    log("Проверка Java Environment...");
    const appData = app.getPath('userData'); // Корень для скачивания java
    
    // Определяем какую java искать
    const requestedJava = (serverConfig.javaPath && serverConfig.javaPath !== 'auto') 
           ? serverConfig.javaPath 
           : undefined;

    // ensureJava найдет системную, указанную или скачает portable
    const finalJavaPath = await LauncherHandler.ensureJava(requestedJava, appData);
    log(`Используется Java: ${finalJavaPath}`);

    const launchOpts: LaunchOptions = {
        version: serverConfig.version.number,
        minMemory: "2G",
        maxMemory: "4G",
        serverAddress: serverConfig.serverAddress,
        serverPort: serverConfig.serverPort,
        executablePath: finalJavaPath
    };

    const { client, launchPromise } = LauncherHandler.launchGame(auth, instancePath, launchOpts);
    
    // Подписываемся на события клиента
    client.on('data', (data: any) => {
        const msg = data.toString();
        log(msg);

        // --- ЭКСПЕРИМЕНТАЛЬНО: Закрытие при дисконнекте ---
        // Ищем паттерны отключения
        // Note: Тексты могут меняться в зависимости от версии и языка
        if (msg.match(/\[CHAT\].*Connection Lost/i) || 
            msg.match(/\[CHAT\].*Disconnected/i) ||
            msg.match(/Network connection was closed/i) ||
            msg.match(/Disconnected from server/i)
           ) {
             log("[Launcher] Обнаружен разрыв соединения. Закрытие игры...");
             // Получаем процесс и убиваем его
             launchPromise.then(proc => {
                 if (proc) proc.kill();
             });
        }
    });

    client.on('debug', (data: any) => log(`[DEBUG] ${data.toString()}`));
    client.on('close', (code: any) => log(`Игра закрылась с кодом ${code}`));
    client.on('download', (e: any) => log(`[DOWNLOAD] ${e}`));
    client.on('progress', (e: any) => log(`[PROGRESS] ${e.type} - ${e.task} / ${e.total}`));

    // Дождемся процесса, чтобы убедиться что запуск прошел
    const child = await launchPromise;
    if (!child) {
        log("Ошибка: Процесс игры не был создан.");
    }

  } catch (e: any) {
    log(`Критическая ошибка: ${e.message}`);
  }
});
