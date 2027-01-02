// @ts-check
// The desktop app ships this helper outside app.asar, in Resources/helpers.
import { spawnSync } from 'node:child_process'
import console from 'node:console'
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'

function build() {
  const arch = process.arch === 'x64' ? 'x86_64' : process.arch
  const name = 'kettu-dictation'
  const source = fileURLToPath(new URL('Sources/main.swift', import.meta.url))
  const destination = fileURLToPath(new URL('../../out/helpers', import.meta.url))
  if (process.argv.includes('--dev')) {
    const compiler = spawnSync('xcrun', ['--sdk', 'macosx', '--find', 'swiftc'])
    if (compiler.status !== 0) {
      console.warn('Install the Xcode Command Line Tools to build local dictation.')
      return
    }
  }

  mkdirSync(destination, { recursive: true })
  const stage = mkdtempSync(join(destination, '.dictation-'))
  try {
    const output = join(stage, name)
    const result = spawnSync(
      'xcrun',
      [
        '--sdk',
        'macosx',
        'swiftc',
        '-O',
        '-swift-version',
        '5',
        '-target',
        `${arch}-apple-macos13.0`,
        '-o',
        output,
        source,
      ],
      { stdio: 'inherit' },
    )
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error(`${name}: swiftc failed`)
    renameSync(output, join(destination, name))
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

if (process.platform === 'darwin') build()
