"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld('electronAPI', {
    launchServer: (serverId, username) => electron_1.ipcRenderer.invoke('launch-server', serverId, username),
    getServers: () => electron_1.ipcRenderer.invoke('get-servers'),
    onLog: (callback) => electron_1.ipcRenderer.on('log-message', callback)
});
