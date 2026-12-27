// @ts-check
// Local smoke build only. Use the vendor's GitHub release, never a CLI from PATH.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { chmod, copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'
import { download } from '../install/download.mjs'

const require = createRequire(import.meta.url)
const { Arch, Platform, build } = /** @type {typeof import('electron-builder')} */ (
  require('electron-builder')
)
const source = JSON.parse(await readFile('resources/claude-code/source.json', 'utf8'))
if (process.platform + '-' + process.arch !== source.platform) {
  throw new Error('This local Claude Code test build requires macOS on Apple Silicon.')
}
const asset = `claude-${source.platform}.tar.gz`
const release = `${source.repository}/releases/download/v${source.version}/${asset}`
const cache = resolve('node_modules/.cache/claude-code', source.version)
const archive = join(cache, asset)

/** @param {string} file @param {string} expected */
async function verify(file, expected) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  if (hash.digest('hex') !== expected) throw new Error(`Claude Code checksum mismatch: ${file}`)
}

if (!(await stat(archive).catch(() => null))?.isFile()) {
  await mkdir(cache, { recursive: true })
  await writeFile(archive, await download(release, { sha256: source.archiveSha256 }))
}
await verify(archive, source.archiveSha256)
await build({
  targets: Platform.MAC.createTarget('dir', Arch.arm64),
  publish: 'never',
  config: {
    extends: './electron-builder.yml',
    appId: 'sh.kettu.claude-local',
    productName: 'Kettu Claude Test',
    extraMetadata: { productName: 'Kettu Claude Test' },
    directories: { output: 'dist/claude-local' },
    electronDist: resolve('node_modules/electron/dist'),
    mac: {
      icon: 'build/icon.png',
      // Keep the signed vendor binary intact when signing the outer app locally.
      signIgnore: ['Contents/Resources/claude-code/claude$'],
    },
    afterPack: async ({ appOutDir, packager }) => {
      const app = packager.appInfo.productFilename + '.app'
      const dir = join(appOutDir, app, 'Contents', 'Resources', 'claude-code')
      const plugins = join(dir, '..', 'native-plugins')
      await mkdir(plugins, { recursive: true })
      await copyFile(
        'out/native-plugins/kettu-protocol-bridge',
        join(plugins, 'kettu-protocol-bridge'),
      )
      await mkdir(dir, { recursive: true })
      for (const name of ['source.json', 'LICENSE.md']) {
        await copyFile(join('resources/claude-code', name), join(dir, name))
      }
      const target = join(dir, 'claude')
      await promisify(execFile)('tar', ['-xf', archive, '-C', dir, 'claude'])
      await verify(target, source.sha256)
      await chmod(target, 0o755)
    },
  },
})
