"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LauncherHandler = void 0;
const fs_extra_1 = __importDefault(require("fs-extra"));
const path_1 = __importDefault(require("path"));
const axios_1 = __importDefault(require("axios"));
const adm_zip_1 = __importDefault(require("adm-zip"));
const minecraft_launcher_core_1 = require("minecraft-launcher-core");
const child_process_1 = require("child_process");
/**
 * Класс-менеджер для управления обновлением и запуском игры.
 * Class manager for handling game updates and launching.
 */
class LauncherHandler {
    /**
     * Проверяет наличие Java.
     * Если путь не указан, проверяет системную 'java'.
     * Если не найдена, пытается найти локальную в 'runtime/java/bin/java.exe'.
     * Если ничего не найдено, пытается скачать Portable Java.
     */
    static async ensureJava(explicitPath, installRoot = "./") {
        let javaPath = explicitPath || 'java';
        // 1. Проверяем то, что передали (или системную)
        if (await this.checkJava(javaPath)) {
            console.log(`[Java] Found working Java at: ${javaPath}`);
            return javaPath;
        }
        // 2. Если системной нет, ищем локальную (portable)
        // Используем 'java21' чтобы отличать от старых версий
        const localJavaDir = path_1.default.resolve(installRoot, 'runtime', 'java21');
        const localJavaExe = process.platform === 'win32'
            ? path_1.default.join(localJavaDir, 'bin', 'java.exe')
            : path_1.default.join(localJavaDir, 'bin', 'java');
        if (await fs_extra_1.default.pathExists(localJavaExe)) {
            console.log(`[Java] Found local Portable Java at: ${localJavaExe}`);
            if (await this.checkJava(localJavaExe)) {
                return localJavaExe;
            }
        }
        // 3. Если ничего нет — скачиваем (пока только для Windows/x64/Java 21 для 1.21+)
        if (process.platform === 'win32') {
            console.log("[Java] Java not found. Downloading Portable Java 21...");
            // Прямая ссылка на Adoptium JRE 21 (Windows x64)
            const javaUrl = "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.1%2B12/OpenJDK21U-jre_x64_windows_hotspot_21.0.1_12.zip";
            const zipPath = path_1.default.join(installRoot, 'java_temp.zip');
            await fs_extra_1.default.ensureDir(path_1.default.dirname(zipPath));
            await this.downloadFile(javaUrl, zipPath);
            console.log("[Java] Extracting Java...");
            const zip = new adm_zip_1.default(zipPath);
            zip.extractAllTo(path_1.default.join(installRoot, 'runtime'), true); // Extract to runtime/
            // Обычно в архиве папка типа 'jdk-17.x.x-jre', переименуем в 'java' для простоты или найдем её
            const extractedEntries = await fs_extra_1.default.readdir(path_1.default.join(installRoot, 'runtime'));
            const jdkFolder = extractedEntries.find(name => name.includes('jdk') || name.includes('jre'));
            if (jdkFolder) {
                const fullJdkPath = path_1.default.join(installRoot, 'runtime', jdkFolder);
                // Если папка 'java' уже была, удалим
                if (await fs_extra_1.default.pathExists(localJavaDir))
                    await fs_extra_1.default.remove(localJavaDir);
                // Переименуем
                await fs_extra_1.default.move(fullJdkPath, localJavaDir);
            }
            await fs_extra_1.default.remove(zipPath);
            console.log("[Java] Java installed successfully.");
            return localJavaExe;
        }
        throw new Error("Java not found on system and auto-download failed. Please install Java 17 manually.");
    }
    static checkJava(path) {
        return new Promise(resolve => {
            const child = (0, child_process_1.spawn)(path, ['-version']);
            child.on('error', () => resolve(false));
            child.on('close', (code) => resolve(code === 0));
        });
    }
    /**
     * Проверяет наличие обновлений и устанавливает их при необходимости.
     * Checks for updates and installs them if necessary.

     *
     * @param remoteManifestUrl URL, где лежит JSON с информацией об обновлении.
     * @param installPath Путь к папке, где должен лежать клиент игры (Instance).
     * @returns Promise<void>
     */
    static async checkAndInstallUpdate(remoteManifestUrl, installPath) {
        console.log(`[Updater] Checking for updates from: ${remoteManifestUrl}`);
        try {
            // 1. Получаем удаленный манифест
            // Fetch remote manifest
            const { data: remoteManifest } = await axios_1.default.get(remoteManifestUrl);
            const localManifestPath = path_1.default.join(installPath, 'version.json');
            let shouldUpdate = true;
            // 2. Проверяем локальную версию
            // Check local version
            if (await fs_extra_1.default.pathExists(localManifestPath)) {
                const localManifest = await fs_extra_1.default.readJson(localManifestPath);
                if (localManifest.version === remoteManifest.version) {
                    console.log(`[Updater] Version is up to date: ${localManifest.version}`);
                    shouldUpdate = false;
                }
                else {
                    console.log(`[Updater] Update found: ${localManifest.version} -> ${remoteManifest.version}`);
                }
            }
            else {
                console.log(`[Updater] No local version found. Doing fresh install.`);
            }
            // 3. Если версии отличаются, начинаем обновление
            // If versions differ, start update
            if (shouldUpdate) {
                // Создаем папку установки, если нет
                await fs_extra_1.default.ensureDir(installPath);
                // Путь временного архива
                const tempZipPath = path_1.default.join(installPath, 'update_temp.zip');
                // Скачиваем ZIP
                console.log(`[Updater] Downloading update from: ${remoteManifest.zipUrl}`);
                await this.downloadFile(remoteManifest.zipUrl, tempZipPath);
                // Удаляем старые файлы (Очистка перед распаковкой)
                // Delete specific folders before extracting
                console.log('[Updater] Cleaning old mod files...');
                const foldersToDelete = ['mods', 'config', 'scripts', 'libraries', 'versions'];
                for (const folder of foldersToDelete) {
                    const target = path_1.default.join(installPath, folder);
                    if (await fs_extra_1.default.pathExists(target)) {
                        await fs_extra_1.default.remove(target);
                        console.log(`[Updater] Deleted: ${folder}`);
                    }
                }
                // Распаковка архива
                // Extract ZIP
                console.log('[Updater] Extracting archive...');
                const zip = new adm_zip_1.default(tempZipPath);
                zip.extractAllTo(installPath, true); // true = overwrite
                console.log('[Updater] Extraction complete.');
                // Удаляем временный архив
                await fs_extra_1.default.remove(tempZipPath);
                // Сохраняем новую версию локально
                // Update local version.json
                await fs_extra_1.default.writeJson(localManifestPath, remoteManifest, { spaces: 2 });
                console.log('[Updater] Update finished successfully!');
            }
        }
        catch (error) {
            console.error('[Updater] Error during update process:', error);
            throw error;
        }
    }
    /**
     * Запускает Minecraft.
     * Launches Minecraft.
     *
     * @param auth Объект авторизации (msmc или offline).
     * @param installPath Путь к папке игры.
     * @param options Настройки запуска (версия, память, сервер).
     * @returns Объект { client: Client, launchPromise: Promise<ChildProcess | null> }
     */
    static launchGame(auth, installPath, options) {
        const launcher = new minecraft_launcher_core_1.Client();
        const launchOpts = {
            clientPackage: null, // null = launcher-core скачает сам / null = let launcher-core download vanilla
            authorization: auth,
            root: installPath,
            version: {
                number: options.version,
                type: "release"
            },
            memory: {
                max: options.maxMemory,
                min: options.minMemory
            },
            // Specify custom Java path if provided, otherwise defaults to 'java' (system path)
            javaPath: options.executablePath || 'java',
            quickPlay: (options.serverAddress) ? {
                type: "multiplayer",
                identifier: `${options.serverAddress}:${options.serverPort || 25565}`
            } : undefined
        };
        /* Deprecated "server" object removed in favor of quickPlay */
        /*
        // В. Авто-подключение (Direct Connect)
        if (options.serverAddress) {
            launchOpts.server = {
                host: options.serverAddress,
                port: options.serverPort || 25565
            };
            console.log(`[Launcher] Configured auto-connect to: ${options.serverAddress}:${options.serverPort}`);
        }
        */
        console.log('[Launcher] Starting Minecraft Client...');
        // Запускаем и возвращаем промис процесса
        // Return launcher interface AND promise for process
        const launchPromise = launcher.launch(launchOpts);
        return { client: launcher, launchPromise };
    }
    /**
     * Вспомогательная функция для скачивания файла.
     * Helper function to download a file.
     */
    static async downloadFile(url, destPath) {
        const writer = fs_extra_1.default.createWriteStream(destPath);
        const response = await (0, axios_1.default)({
            url,
            method: 'GET',
            responseType: 'stream'
        });
        response.data.pipe(writer);
        return new Promise((resolve, reject) => {
            writer.on('finish', resolve);
            writer.on('error', reject);
        });
    }
}
exports.LauncherHandler = LauncherHandler;
/**
 * === Пример использования (Sample Usage) ===
 *
 * ```typescript
 * import { LauncherHandler } from './LauncherHandler';
 * import { Authenticator } from 'minecraft-launcher-core';
 *
 * async function run() {
 *     const installPath = "C:/Users/User/AppData/Roaming/.mylauncher/instances/server1";
 *     const updateUrl = "https://myserver.com/api/v1/update-manifest.json";
 *
 *     // 1. Обновление
 *     await LauncherHandler.checkAndInstallUpdate(updateUrl, installPath);
 *
 *     // 2. Авторизация (Оффлайн для примера)
 *     const auth = Authenticator.getAuth("PlayerNick");
 *
 *     // 3. Запуск
 *     const gameProcess = LauncherHandler.launchGame(auth, installPath, {
 *         version: "1.20.1",
 *         minMemory: "2G",
 *         maxMemory: "4G",
 *         serverAddress: "play.myserver.com",
 *         serverPort: 25565
 *     });
 *
 *     gameProcess.on('debug', (e) => console.log(e));
 *     gameProcess.on('data', (e) => console.log(e));
 * }
 * ```
 */
