import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwind()],
  server: { strictPort: true, proxy: { '/api/v1': 'http://127.0.0.1:3000' } },
})
