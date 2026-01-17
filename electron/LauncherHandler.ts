import fs from 'fs-extra';
import path from 'path';
import axios from 'axios';
import AdmZip from 'adm-zip';
import { Client, Authenticator } from 'minecraft-launcher-core';
import { spawn, ChildProcess } from 'child_process';

// Интерфейс для манифеста обновления
// Structure for update manifest
export interface UpdateManifest {
    version: string;
    zipUrl: string;
    zipHash?: string; // Опционально: можно добавить проверку хеша
}

// Конфигурация запуска
// Launch configuration options
export interface LaunchOptions {
    version: string;
    minMemory: string;
    maxMemory: string;
    executablePath?: string;
    jvmOptions?: string[];
    // Авто-подключение
    serverAddress?: string; 
    serverPort?: number;
}

/**
 * Класс-менеджер для управления обновлением и запуском игры.
 * Class manager for handling game updates and launching.
 */
export class LauncherHandler {

    /**
     * Проверяет наличие Java.
     * Если путь не указан, проверяет системную 'java'.
     * Если не найдена, пытается найти локальную в 'runtime/java/bin/java.exe'.
     * Если ничего не найдено, пытается скачать Portable Java.
     */
    static async ensureJava(explicitPath?: string, installRoot: string = "./"): Promise<string> {
        let javaPath = explicitPath || 'java';

        // 1. Проверяем то, что передали (или системную)
        if (await this.checkJava(javaPath)) {
            console.log(`[Java] Found working Java at: ${javaPath}`);
            return javaPath;
        }

        // 2. Если системной нет, ищем локальную (portable)
        // Используем 'java21' чтобы отличать от старых версий
        const localJavaDir = path.resolve(installRoot, 'runtime', 'java21'); 
        const localJavaExe = process.platform === 'win32' 
             ? path.join(localJavaDir, 'bin', 'java.exe') 
             : path.join(localJavaDir, 'bin', 'java');

        if (await fs.pathExists(localJavaExe)) {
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
             const zipPath = path.join(installRoot, 'java_temp.zip');
             
             await fs.ensureDir(path.dirname(zipPath));
             await this.downloadFile(javaUrl, zipPath);

             console.log("[Java] Extracting Java...");
             const zip = new AdmZip(zipPath);
             zip.extractAllTo(path.join(installRoot, 'runtime'), true); // Extract to runtime/
             
             // Обычно в архиве папка типа 'jdk-17.x.x-jre', переименуем в 'java' для простоты или найдем её
             const extractedEntries = await fs.readdir(path.join(installRoot, 'runtime'));
             const jdkFolder = extractedEntries.find(name => name.includes('jdk') || name.includes('jre'));
             
             if (jdkFolder) {
                 const fullJdkPath = path.join(installRoot, 'runtime', jdkFolder);
                 // Если папка 'java' уже была, удалим
                 if (await fs.pathExists(localJavaDir)) await fs.remove(localJavaDir);
                 // Переименуем
                 await fs.move(fullJdkPath, localJavaDir);
             }

             await fs.remove(zipPath);
             console.log("[Java] Java installed successfully.");
             return localJavaExe;
        }

        throw new Error("Java not found on system and auto-download failed. Please install Java 17 manually.");
    }

    private static checkJava(path: string): Promise<boolean> {
        return new Promise(resolve => {
            const child = spawn(path, ['-version']);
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
    static async checkAndInstallUpdate(remoteManifestUrl: string, installPath: string): Promise<void> {
        console.log(`[Updater] Checking for updates from: ${remoteManifestUrl}`);

        try {
            // 1. Получаем удаленный манифест
            // Fetch remote manifest
            const { data: remoteManifest } = await axios.get<UpdateManifest>(remoteManifestUrl);
            const localManifestPath = path.join(installPath, 'version.json');
            
            let shouldUpdate = true;

            // 2. Проверяем локальную версию
            // Check local version
            if (await fs.pathExists(localManifestPath)) {
                const localManifest: UpdateManifest = await fs.readJson(localManifestPath);
                if (localManifest.version === remoteManifest.version) {
                    console.log(`[Updater] Version is up to date: ${localManifest.version}`);
                    shouldUpdate = false;
                } else {
                    console.log(`[Updater] Update found: ${localManifest.version} -> ${remoteManifest.version}`);
                }
            } else {
                console.log(`[Updater] No local version found. Doing fresh install.`);
            }

            // 3. Если версии отличаются, начинаем обновление
            // If versions differ, start update
            if (shouldUpdate) {
                // Создаем папку установки, если нет
                await fs.ensureDir(installPath);

                // Путь временного архива
                const tempZipPath = path.join(installPath, 'update_temp.zip');

                // Скачиваем ZIP
                console.log(`[Updater] Downloading update from: ${remoteManifest.zipUrl}`);
                await this.downloadFile(remoteManifest.zipUrl, tempZipPath);

                // Удаляем старые файлы (Очистка перед распаковкой)
                // Delete specific folders before extracting
                console.log('[Updater] Cleaning old mod files...');
                const foldersToDelete = ['mods', 'config', 'scripts', 'libraries', 'versions'];
                for (const folder of foldersToDelete) {
                    const target = path.join(installPath, folder);
                    if (await fs.pathExists(target)) {
                        await fs.remove(target);
                        console.log(`[Updater] Deleted: ${folder}`);
                    }
                }

                // Распаковка архива
                // Extract ZIP
                console.log('[Updater] Extracting archive...');
                const zip = new AdmZip(tempZipPath);
                zip.extractAllTo(installPath, true); // true = overwrite
                console.log('[Updater] Extraction complete.');

                // Удаляем временный архив
                await fs.remove(tempZipPath);

                // Сохраняем новую версию локально
                // Update local version.json
                await fs.writeJson(localManifestPath, remoteManifest, { spaces: 2 });
                console.log('[Updater] Update finished successfully!');
            }

        } catch (error) {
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
    static launchGame(auth: any, installPath: string, options: LaunchOptions): { client: Client, launchPromise: Promise<ChildProcess | null> } {
        const launcher = new Client();

        const launchOpts: any = {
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
    private static async downloadFile(url: string, destPath: string): Promise<void> {
        const writer = fs.createWriteStream(destPath);
        
        const response = await axios({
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
