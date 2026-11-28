import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // /mnt/* is Windows drvfs: inotify never fires -> poll for file changes
    watch: { usePolling: true },
  },
})
