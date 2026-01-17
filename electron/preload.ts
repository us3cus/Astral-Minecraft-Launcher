import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  launchServer: (serverId: string, username: string) => ipcRenderer.invoke('launch-server', serverId, username),
  getServers: () => ipcRenderer.invoke('get-servers'),
  onLog: (callback: (event: any, message: string) => void) => ipcRenderer.on('log-message', callback)
})
