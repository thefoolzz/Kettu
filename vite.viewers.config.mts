// The artifact type viewers' build: one entry per viewer, each a script and a stylesheet named
// after it, into out/viewers/. Main and the remote host serve them on every typed artifact's
// origin, whose page loads them by relative paths, so the build's paths are relative too.

import { fileURLToPath } from 'node:url'
import { VIEWER_ENTRIES } from './src/shared/artifact-types.ts'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { mermaidCore } from './tools/build/mermaid-core.ts'
import { noCircularChunks } from './tools/build/no-circular-chunks.ts'
import { viewerParts } from './tools/build/viewer-parts.ts'

const source = (file: string): string => fileURLToPath(new URL(file, import.meta.url))

export default defineConfig({
  root: source('src/renderer/src/viewers'),
  base: './',
  resolve: {
    alias: [
      { find: '@shared', replacement: source('src/shared') },
      { find: '@renderer', replacement: source('src/renderer/src') },
      { find: /^cn$/, replacement: source('src/renderer/src/lib/utils.ts') },
    ],
  },
  plugins: [react(), tailwindcss(), mermaidCore(), noCircularChunks(), viewerParts()],
  build: {
    outDir: source('out/viewers'),
    // Sandboxed web viewers can load images from data and blob URLs only.
    assetsInlineLimit(file) {
      if (file.replaceAll('\\', '/').includes('/video/film-photos/')) return true
    },
    emptyOutDir: true,
    minify: true,
    cssCodeSplit: true,
    rolldownOptions: {
      input: Object.fromEntries(
        Object.values(VIEWER_ENTRIES).flatMap((formats) =>
          Object.values(formats).map((name) => [
            name,
            source(`src/renderer/src/viewers/${name}/main.tsx`),
          ]),
        ),
      ),
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith('.css'))
            ? '[name][extname]'
            : 'assets/[name]-[hash][extname]',
        codeSplitting: {
          groups: [
            // Shared with Mermaid's lazy MathML path; keep out of `document.js` so chunks never
            // import back into the entry file.
            {
              name: 'vendor-katex',
              test: /node_modules[\\/]katex[\\/].*\.(?:m?js|cjs)$/,
              includeDependenciesRecursively: false,
              priority: 30,
            },
          ],
        },
      },
    },
  },
})
