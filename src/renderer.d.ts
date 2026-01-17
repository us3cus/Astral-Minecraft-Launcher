export {};

declare global {
  interface Window {
    electronAPI: {
      launchServer: (serverId: string, username: string) => Promise<void>;
      getServers: () => Promise<any[]>;
      onLog: (callback: (event: any, message: string) => void) => void;
    };
  }
}
