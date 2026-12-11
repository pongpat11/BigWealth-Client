import { defineConfig, loadEnv, type Plugin, type Rollup } from 'vite'
import { configDefaults } from 'vitest/config'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Content-Security-Policy for the production build, as a <meta> tag (GitHub
// Pages can't send headers). The access token lives in localStorage, so this
// limits what injected script could do: scripts only from this origin, and
// network calls only to this origin and the API. Dev keeps no CSP (Vite's HMR
// needs inline scripts and a websocket).
function contentSecurityPolicy(apiUrl: string): Plugin {
  const api = new URL(apiUrl).origin
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    // React and Recharts set inline style attributes.
    "style-src 'self' 'unsafe-inline'",
    // Holding logos (components/portfolio/AssetLogo.tsx).
    "img-src 'self' data: blob: https://financialmodelingprep.com",
    "font-src 'self' data:",
    `connect-src 'self' ${api}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  return {
    name: 'bigwealth-csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
        injectTo: 'head-prepend',
      },
    ],
  }
}

// Screens are lazy chunks (src/pages/lazy.ts), so without help the home
// screen's code is only requested after index.js has downloaded and run.
// Most visits open the home screen: preload its chunk and the chunks it
// imports (Recharts) alongside the entry bundle.
const HOME_SCREEN = '/src/pages/Dashboard.tsx'

function preloadHomeScreen(): Plugin {
  let base = '/'
  return {
    name: 'bigwealth-preload-home',
    apply: 'build',
    configResolved(config) {
      base = config.base
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle
        if (!bundle) return
        const chunks = Object.values(bundle).filter(
          (c): c is Rollup.OutputChunk => c.type === 'chunk',
        )
        const home = chunks.find((c) =>
          c.facadeModuleId?.replaceAll(path.sep, '/').endsWith(HOME_SCREEN),
        )
        if (!home) throw new Error(`preloadHomeScreen: no chunk for ${HOME_SCREEN}`)
        const files = new Set<string>()
        const visit = (chunk: Rollup.OutputChunk) => {
          if (chunk.isEntry || files.has(chunk.fileName)) return
          files.add(chunk.fileName)
          for (const name of chunk.imports) {
            const dep = bundle[name]
            if (dep?.type === 'chunk') visit(dep)
          }
        }
        visit(home)
        // Skip what Vite already preloads for the entry.
        return [...files]
          .filter((file) => !html.includes(`"${base + file}"`))
          .map((file) => ({
            tag: 'link',
            attrs: { rel: 'modulepreload', crossorigin: true, href: base + file },
            injectTo: 'head' as const,
          }))
      },
    },
  }
}

// https://vite.dev/config/
// On GitHub Pages the app is served from /BigWealth-Client/ (project site),
// so the production build needs that base path. Dev/preview/test stay at '/'.
export default defineConfig(({ command, mode }) => ({
  base: command === 'build' ? '/BigWealth-Client/' : '/',
  // Honor an externally assigned port (e.g. the Claude preview harness).
  server: { port: Number(process.env.PORT) || 5173 },
  plugins: [
    react(),
    tailwindcss(),
    // Same default as src/lib/api.ts.
    preloadHomeScreen(),
    contentSecurityPolicy(
      process.env.VITE_API_URL ??
        loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL ??
        'http://localhost:4000',
    ),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    css: true,
    // Playwright specs run with `npm run e2e`, not Vitest.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
}))
