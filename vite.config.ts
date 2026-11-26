import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createApiMiddleware } from './server/api.mjs'

// Mounts the server-side /api routes (AI, audit, places) on the dev server.
// Keys come from .env and stay on the server — only VITE_* vars reach the browser.
function apiPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'server-api',
    configureServer(server) {
      server.middlewares.use(createApiMiddleware(() => env))
    },
    configurePreviewServer(server) {
      server.middlewares.use(createApiMiddleware(() => env))
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react(), tailwindcss(), apiPlugin(env)],
    server: { port: 8080 },
    preview: { port: 8080 },
  }
})
