import { bundle } from '@remotion/bundler'
import { resolve } from 'node:path'

// Build only the trusted composition. A project supplies data and can never supply an entry point.
await bundle({
  entryPoint: resolve('src/renderer/src/features/artifacts/video/render-root.tsx'),
  outDir: resolve('out/video'),
  publicDir: null,
  gitSource: null,
  enableCaching: false,
  webpackOverride: (config) => ({
    ...config,
    resolve: {
      ...config.resolve,
      alias: { ...config.resolve?.alias, '@shared': resolve('src/shared') },
    },
  }),
})
