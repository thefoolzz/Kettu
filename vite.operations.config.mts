import { resolve } from 'node:path'
import { cp } from 'node:fs/promises'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cn } from 'cn/vite'

export default defineConfig(({ mode }) => {
  const server = mode === 'service'
  return {
    root: server ? process.cwd() : resolve('src/renderer/operations'),
    publicDir: false,
    // The Operations container mounts the bundle and Bun without node_modules.
    ssr: { noExternal: true },
    plugins: server
      ? [
          {
            name: 'operations-video-audio',
            async writeBundle() {
              await cp('resources/video-audio', 'out/operations/video-audio', { recursive: true })
            },
          },
        ]
      : [
          react(),
          tailwindcss(),
          cn({ full: true, out: 'src/lib/cn-tables.ts', cwd: resolve('src/renderer') }),
        ],
    resolve: {
      alias: { '@renderer': resolve('src/renderer/src'), '@shared': resolve('src/shared') },
    },
    build: server
      ? {
          ssr: resolve('src/operations/start.ts'),
          target: 'node22',
          outDir: resolve('out/operations'),
          emptyOutDir: false,
          rollupOptions: { output: { entryFileNames: 'service.mjs' } },
        }
      : {
          outDir: resolve('out/operations/site'),
          emptyOutDir: true,
        },
  }
})
