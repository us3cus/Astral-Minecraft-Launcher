"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const minecraft_launcher_core_1 = require("minecraft-launcher-core");
const LauncherHandler_1 = require("./LauncherHandler"); // Import Handler
// Загрузка серверов из JSON
function loadServers() {
    try {
        // В dev режиме ищем в корне, в prod - в ресурсах resources/app/
        const configPath = electron_1.app.isPackaged
            ? path_1.default.join(process.resourcesPath, 'servers.json')
            : path_1.default.join(__dirname, '../servers.json');
        console.log(`Loading config from: ${configPath}`);
        if (fs_1.default.existsSync(configPath)) {
            const data = fs_1.default.readFileSync(configPath, 'utf-8');
            const serversArray = JSON.parse(data);
            // Преобразуем массив в объект для быстрого поиска по ID
            return serversArray.reduce((acc, server) => {
                acc[server.id] = server;
                return acc;
            }, {});
        }
    }
    catch (e) {
        console.error("Failed to load servers.json", e);
    }
    return {}; // Возвращаем пусто, если ошибка
}
const SERVERS = loadServers();
function createWindow() {
    const win = new electron_1.BrowserWindow({
        width: 800,
        height: 600,
        webPreferences: {
            preload: path_1.default.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
        },
    });
    if (process.env.VITE_DEV_SERVER_URL) {
        win.loadURL(process.env.VITE_DEV_SERVER_URL);
    }
    else {
        win.loadFile(path_1.default.join(__dirname, '../dist/index.html'));
    }
}
electron_1.app.whenReady().then(createWindow);
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        electron_1.app.quit();
    }
});
electron_1.app.on('activate', () => {
    if (electron_1.BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});
// IPC для получения списка серверов
electron_1.ipcMain.handle('get-servers', () => {
    return Object.values(SERVERS);
});
// Логика лаунчера
electron_1.ipcMain.handle('launch-server', async (event, serverId, username) => {
    const win = electron_1.BrowserWindow.getAllWindows()[0];
    const log = (msg) => win.webContents.send('log-message', msg);
    log(`Запуск инициализации сервера: ${serverId} для игрока ${username}`);
    const serverConfig = SERVERS[serverId];
    if (!serverConfig) {
        log(`Ошибка: Конфигурация для сервера ${serverId} не найдена.`);
        return;
    }
    // 1. Изоляция папок (Instance)
    const appData = electron_1.app.getPath('userData');
    const instancePath = path_1.default.join(appData, 'instances', serverConfig.id);
    log(`Рабочая папка: ${instancePath}`);
    try {
        // 2. Обновление файлов (Только если указан URL)
        if (serverConfig.filesUrl && serverConfig.filesUrl.startsWith('http')) {
            try {
                log('Проверка обновлений сборки...');
                // await LauncherHandler.checkAndInstallUpdate(serverConfig.filesUrl, instancePath);
                // Примечание: Раскомментировать когда будет реальный URL с manifest.json
                log('Обновление завершено (или пропущено в демо-режиме).');
            }
            catch (updateErr) {
                log(`Ошибка обновления: ${updateErr}. Продолжаем запуск...`);
            }
        }
        else {
            log('Обновление пропущено: URL файлов не указан.');
        }
        // 3. Launch
        // Используем никнейм, введенный пользователем
        const auth = minecraft_launcher_core_1.Authenticator.getAuth(username || "Player");
        // Проверяем/скачиваем Java ПЕРЕД созданием конфига запуска
        log("Проверка Java Environment...");
        const appData = electron_1.app.getPath('userData'); // Корень для скачивания java
        // Определяем какую java искать
        const requestedJava = (serverConfig.javaPath && serverConfig.javaPath !== 'auto')
            ? serverConfig.javaPath
            : undefined;
        // ensureJava найдет системную, указанную или скачает portable
        const finalJavaPath = await LauncherHandler_1.LauncherHandler.ensureJava(requestedJava, appData);
        log(`Используется Java: ${finalJavaPath}`);
        const launchOpts = {
            version: serverConfig.version.number,
            minMemory: "2G",
            maxMemory: "4G",
            serverAddress: serverConfig.serverAddress,
            serverPort: serverConfig.serverPort,
            executablePath: finalJavaPath
        };
        const { client, launchPromise } = LauncherHandler_1.LauncherHandler.launchGame(auth, instancePath, launchOpts);
        // Подписываемся на события клиента
        client.on('data', (data) => {
            const msg = data.toString();
            log(msg);
            // --- ЭКСПЕРИМЕНТАЛЬНО: Закрытие при дисконнекте ---
            // Ищем паттерны отключения
            // Note: Тексты могут меняться в зависимости от версии и языка
            if (msg.match(/\[CHAT\].*Connection Lost/i) ||
                msg.match(/\[CHAT\].*Disconnected/i) ||
                msg.match(/Network connection was closed/i) ||
                msg.match(/Disconnected from server/i)) {
                log("[Launcher] Обнаружен разрыв соединения. Закрытие игры...");
                // Получаем процесс и убиваем его
                launchPromise.then(proc => {
                    if (proc)
                        proc.kill();
                });
            }
        });
        client.on('debug', (data) => log(`[DEBUG] ${data.toString()}`));
        client.on('close', (code) => log(`Игра закрылась с кодом ${code}`));
        client.on('download', (e) => log(`[DOWNLOAD] ${e}`));
        client.on('progress', (e) => log(`[PROGRESS] ${e.type} - ${e.task} / ${e.total}`));
        // Дождемся процесса, чтобы убедиться что запуск прошел
        const child = await launchPromise;
        if (!child) {
            log("Ошибка: Процесс игры не был создан.");
        }
    }
    catch (e) {
        log(`Критическая ошибка: ${e.message}`);
    }
});
