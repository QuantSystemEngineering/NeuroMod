import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import fs from 'fs'

function readNeuroModBuildVersion(): string {
  try {
    const cmakePath = path.resolve(__dirname, '../../Source/TracktionV3/CMakeLists.txt')
    const txt = fs.readFileSync(cmakePath, 'utf8')
    const blockMatch = txt.match(/juce_add_gui_app\s*\(\s*NeuroModV3_Tracktion[\s\S]*?\)/)
    const verMatch = (blockMatch ? blockMatch[0] : txt).match(/\bVERSION\s+([0-9]+\.[0-9]+(?:\.[0-9]+)?)/)
    if (verMatch && verMatch[1]) return verMatch[1]
  } catch {
    // fallback if CMakeLists.txt is unavailable
  }
  return '3.0.0'
}

const NEUROMOD_BUILD_VERSION = readNeuroModBuildVersion()

export default defineConfig(({ mode }) => ({
  base: './',
  define: {
    __NEUROMOD_VERSION__: JSON.stringify(NEUROMOD_BUILD_VERSION),
  },
  plugins: [
    react(),
    {
      name: 'neuromod-inject-version-html',
      transformIndexHtml(html) {
        return html.replace(/%NEUROMOD_VERSION%/g, NEUROMOD_BUILD_VERSION)
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'ws://localhost:8080',
        changeOrigin: true,
        ws: true
      },
      '/midi': {
        target: 'ws://localhost:8081',
        changeOrigin: true,
        ws: true
      }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: mode !== 'production',
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-tone': ['tone'],
          'vendor-icons': ['lucide-react']
        }
      }
    }
  }
}))
