// The standalone relay has its own source checkout, license and Go module.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const command = process.argv[2]
const relay = resolve(process.env.KETTU_RELAY_SOURCE || '../kettu-relay')
const upstream = 'https://github.com/KettuAI/relay.git'
const revision = '95b796523afe5ce1fbd9c5c73e9744fef05158f9'
const output = resolve('out/relay')
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

function build() {
  if (!existsSync(relay)) {
    execFileSync('git', ['clone', upstream, relay], { stdio: 'inherit' })
    execFileSync('git', ['-C', relay, 'switch', '-c', 'local', revision], { stdio: 'inherit' })
  }
  const git = (...args) => execFileSync('git', args, { cwd: relay, encoding: 'utf8' }).trim()
  const commit = git('rev-parse', 'HEAD')
  const version = git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*').slice(1)
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable relay version tag')
  mkdirSync(output, { recursive: true })
  const dir = mkdtempSync(join(output, 'build-'))
  const src = join(dir, 'src')
  const app = join(dir, 'app')
  mkdirSync(src)
  mkdirSync(app)
  try {
    // Capture tracked files and new Go files. Leave local data and unrelated files out of the build.
    const files = [
      git('ls-files', '-z'),
      git('ls-files', '-z', '--others', '--exclude-standard', '--', '*.go'),
    ]
      .join('\0')
      .split('\0')
      .filter((file) => file && existsSync(join(relay, file)))
    const snapshot = join(dir, 'source.tar')
    const tar = (args, options = {}) =>
      execFileSync('tar', ['--no-xattrs', ...args], {
        env: { ...process.env, COPYFILE_DISABLE: '1' },
        ...options,
      })
    tar(['-cf', snapshot, '--null', '-T', '-'], { cwd: relay, input: files.join('\0') + '\0' })
    tar(['-xf', snapshot, '-C', src])
    const label = version + '+g' + commit.slice(0, 12) + '.' + digest(snapshot).slice(0, 8)
    const toolchain = /^toolchain (go[\d.]+)$/m.exec(readFileSync(join(src, 'go.mod'), 'utf8'))?.[1]
    const cached = join(homedir(), '.cache', 'kettu', toolchain ?? 'go', 'bin', 'go')
    const go = process.env.KETTU_RELAY_GO || (existsSync(cached) ? cached : 'go')
    const run = (args, env = {}) =>
      execFileSync(go, args, {
        cwd: src,
        stdio: 'inherit',
        env: { ...process.env, GOWORK: 'off', ...env },
      })
    run(['test', '-mod=readonly', './...'])
    run(
      [
        'build',
        '-mod=readonly',
        '-trimpath',
        '-ldflags',
        '-s -w -X main.version=' + label,
        '-o',
        join(app, 'kettu-relay'),
        './cmd/kettu-relay',
      ],
      { CGO_ENABLED: '0', GOOS: 'linux', GOARCH: 'amd64' },
    )
    for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.txt'])
      copyFileSync(join(src, name), join(app, name))
    copyFileSync('tools/relay/compose.yaml', join(dir, 'compose.yaml'))
    writeFileSync(join(dir, 'REVISION'), commit + '\n' + label + '\n')
    const paths = [
      'source.tar',
      'app/kettu-relay',
      'app/LICENSE',
      'app/THIRD_PARTY_NOTICES.txt',
      'REVISION',
      'compose.yaml',
    ]
    writeFileSync(
      join(dir, 'SHA256SUMS'),
      paths.map((file) => digest(join(dir, file)) + '  ' + file + '\n').join(''),
    )
    const archive = join(output, 'kettu-relay-' + label + '.tar.gz')
    tar(['-czf', archive, '-C', dir, ...paths, 'SHA256SUMS'])
    console.log('Built', label, 'from', relay, archive)
    return archive
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function activate(archive) {
  const script = readFileSync('tools/relay/activate.sh', 'utf8')
  const input = archive ? readFileSync(archive) : undefined
  const remote = "sh -c '" + script.replaceAll("'", "'\\''") + "' sh " + command
  execFileSync('ssh', ['-p', '701', 'root@192.168.1.19', remote], {
    input,
    stdio: ['pipe', 'inherit', 'inherit'],
  })
}

if (command === 'rollback') activate()
else if (command === 'build' || command === 'deploy') {
  const archive = build()
  if (command === 'deploy') activate(archive)
} else throw new Error('Expected build, deploy or rollback')
