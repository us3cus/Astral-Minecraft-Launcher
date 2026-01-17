<script setup lang="ts">
import { ref, onMounted } from 'vue'

const currentLog = ref<string[]>([])
const servers = ref<any[]>([])
const selectedServer = ref('')
const username = ref('Player')

onMounted(async () => {
  if (window.electronAPI) {
    // 1. Listen for logs
    window.electronAPI.onLog((_event, message) => {
      currentLog.value.push(message)
    })

    // 2. Load servers from config
    try {
      const serverList = await window.electronAPI.getServers()
      servers.value = serverList
      if (serverList.length > 0) {
        selectedServer.value = serverList[0].id
      }
    } catch (e) {
      currentLog.value.push("Error loading servers: " + e)
    }
  }
})

function launch() {
  if (!selectedServer.value) return
  currentLog.value.push(`Requesting launch for ${selectedServer.value}...`)
  // Check if running in Electron
  if (window.electronAPI) {
    window.electronAPI.launchServer(selectedServer.value, username.value)
  } else {
    currentLog.value.push('Error: Not running in Electron environment.')
  }
}
</script>

<template>
  <div class="launcher-container">
    <h1>Nasral Launcher</h1>
    
    <div class="server-selector">
      <div class="input-group">
        <label>Никнейм:</label>
        <input v-model="username" type="text" placeholder="Введите никнейм" />
      </div>

      <div class="input-group">
        <label>Сервер:</label>
        <select v-model="selectedServer">
          <option v-for="server in servers" :key="server.id" :value="server.id">
            {{ server.name }}
          </option>
        </select>
      </div>
    </div>

    <div class="actions">
      <button @click="launch" class="launch-btn">ИГРАТЬ</button>
    </div>

    <div class="logs">
      <h3>Logs:</h3>
      <div class="log-window">
        <div v-for="(log, idx) in currentLog" :key="idx">{{ log }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.launcher-container {
  max-width: 600px;
  margin: 0 auto;
  padding: 2rem;
  text-align: center;
}

.server-selector {
  margin: 2rem 0;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  align-items: center;
}

.input-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

select, input {
  padding: 10px;
  font-size: 1.2rem;
  border-radius: 8px;
  border: 1px solid #444;
  background: #2a2a2a;
  color: white;
  min-width: 200px;
}

.launch-btn {
  background-color: #42b883;
  color: white;
  font-size: 1.5rem;
  padding: 1rem 3rem;
  border: none;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.3s;
}

.launch-btn:hover {
  background-color: #3aa876;
}

.logs {
  margin-top: 2rem;
  text-align: left;
}

.log-window {
  background: #1a1a1a;
  color: #0f0;
  font-family: monospace;
  padding: 1rem;
  height: 200px;
  overflow-y: auto;
  border-radius: 4px;
}
</style>
