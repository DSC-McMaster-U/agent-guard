import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ command, isPreview }) => ({
  plugins: [react()],
  // Dev server only: forward /api to the local FastAPI backend. Docker Compose
  // sets AGENTGUARD_API_PROXY_TARGET to http://backend:8000. `vite preview`
  // and production hosting need their own API routing.
  server:
    command === 'serve' && !isPreview
      ? {
          proxy: {
            '/api': process.env.AGENTGUARD_API_PROXY_TARGET || 'http://127.0.0.1:8000',
          },
        }
      : undefined,
}))
