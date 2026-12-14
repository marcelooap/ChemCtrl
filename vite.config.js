import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import path from 'path'
import { readFileSync, existsSync } from 'fs'

function getAppVersion(mode) {
  const env = loadEnv(mode, process.cwd(), '')
  if (env.VITE_APP_VERSION) return env.VITE_APP_VERSION

  const envBuildPath = path.resolve(__dirname, '.env.build')
  if (existsSync(envBuildPath)) {
    const match = readFileSync(envBuildPath, 'utf8').match(/VITE_APP_VERSION=(.+)/)
    if (match) return match[1].trim()
  }

  const versionJsonPath = path.resolve(__dirname, 'public/version.json')
  if (existsSync(versionJsonPath)) {
    try {
      return JSON.parse(readFileSync(versionJsonPath, 'utf8')).version
    } catch { /* fall through */ }
  }

  return '1.0.0'
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@industrializacao': path.resolve(__dirname, './src/modules/industrializacao'),
      '@transbordo': path.resolve(__dirname, './src/modules/transbordo'),
      '@filtracao': path.resolve(__dirname, './src/modules/filtracao'),
      '@painel': path.resolve(__dirname, './src/modules/painel'),
      '@shared': path.resolve(__dirname, './src/shared'),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(getAppVersion(mode)),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Helpers virtuais do Vite/Rollup (preload e interop CJS) são usados pelo
          // entry E por chunks pesados (jspdf/recharts). Sem isolá-los, o Rollup os
          // aloja dentro de `pdf`/`charts` e o entry passa a importar ~835 KB
          // (jspdf + recharts) já na tela de login.
          // `clsx` idem: usado por `cn()` no entry e por recharts.
          if (
            id.includes('vite/preload-helper') ||
            id.includes('commonjsHelpers') ||
            id.includes('vite/modulepreload-polyfill') ||
            id.includes('/node_modules/clsx/')
          ) {
            return 'rt-helpers';
          }
          if (!id.includes('node_modules')) return undefined
          if (id.includes('recharts') || id.includes('d3-')) return 'charts'
          if (id.includes('jspdf')) return 'pdf'
          if (id.includes('exceljs')) return 'excel'
          if (id.includes('@supabase')) return 'supabase'
          if (id.includes('framer-motion')) return 'motion'
          if (id.includes('date-fns') || id.includes('moment')) return 'dates'
          if (id.includes('@radix-ui') || id.includes('lucide-react')) return 'ui'
          return undefined
        },
      },
    },
    chunkSizeWarningLimit: 900,
  },
  optimizeDeps: {
    // force:true removido — rebundle a cada start era custo permanente
  },
}));
