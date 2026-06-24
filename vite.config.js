import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port:8085,
    strictPort: true,
    allowedHosts: [
      'allow',
      'wisdom-maturity-crumpet.ngrok-free.dev',
      'wisdom-maturity-crumpet.ngrok-free.dev'
    ]
  }
})