// The plugin uses Android's command-line tools. Kettu keeps the device leases and streams.
const binaries = {
  sdkmanager: 'cmdline-tools/latest/bin/sdkmanager',
  avdmanager: 'cmdline-tools/latest/bin/avdmanager',
  emulator: 'emulator/emulator',
  adb: 'platform-tools/adb',
}
const imageId = /^system-images;android-[\w.-]+;[\w.-]+;(arm64-v8a|x86_64|x86|armeabi-v7a)$/
const avdName = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/
const packageName = /^[A-Za-z]\w*(?:\.[A-Za-z]\w*)+$/
const translate =
  (locale = 'en') =>
  (en, zh) =>
    locale.startsWith('zh') ? zh : en
const lines = (text) =>
  text
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean)
const unique = (items) => [...new Set(items)]

async function environment(name, windows = false) {
  const key =
    name === 'Local AppData'
      ? 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders'
      : 'HKCU\\Environment'
  const query = windows
    ? { command: 'reg.exe', args: ['query', key, '/v', name] }
    : { command: '/usr/bin/printenv', args: [name] }
  const result = await kettu.call('process.run', { ...query, timeoutMs: 2000 }).catch(() => null)
  if (result?.exitCode !== 0) return ''
  if (!windows) return result.stdout.trim()
  return result.stdout.match(/REG_(?:EXPAND_)?SZ\s+([^\r\n]+)/)?.[1]?.trim() || ''
}

async function locations() {
  const [folder, java] = await Promise.all([
    kettu.call('settings.get', 'androidSdk'),
    kettu.call('settings.get', 'jdk'),
  ])
  const env = java ? { JAVA_HOME: java } : {}
  if (folder) return { roots: [folder], env }
  const home = await environment('HOME')
  const variables = ['ANDROID_HOME', 'ANDROID_SDK_ROOT']
  const roots = await Promise.all(variables.map((name) => environment(name, !home)))
  if (home.startsWith('/')) {
    roots.push(
      home + '/Library/Android/sdk',
      home + '/Android/Sdk',
      home + '/Android/sdk',
      '/opt/homebrew/share/android-commandlinetools',
      '/usr/local/share/android-commandlinetools',
    )
  } else if (!home) {
    const local = await environment('Local AppData', true)
    if (local) roots.push(local + '\\Android\\Sdk')
  }
  // Kettu's program launcher resolves Windows .exe and .bat suffixes using PATHEXT.
  const absolute = roots.filter((path) => /^(?:\/|[A-Za-z]:[\\/])/.test(path))
  return { roots: [...unique(absolute), ''], env }
}

function program(root, name, env) {
  if (!root) return { command: name, env }
  return {
    command: root + '/' + binaries[name],
    env: { ...env, ANDROID_HOME: root, ANDROID_SDK_ROOT: root },
  }
}

function failure(result, name, t) {
  if (result.timedOut) return name + t(' timed out.', ' 超时。')
  return (
    lines(result.stderr || result.stdout)
      .slice(-3)
      .join(' ')
      .slice(0, 280) || name + t(' failed.', ' 执行失败。')
  )
}

async function run(tool, args, t, options = {}) {
  if (!tool.command)
    throw new Error(
      tool.error || t('Install the Android SDK tools first.', '请先安装 Android SDK 工具。'),
    )
  const result = await kettu.call('process.run', {
    command: tool.command,
    env: tool.env,
    args,
    timeoutMs: 12000,
    ...options,
  })
  if (result.exitCode !== 0 || result.timedOut) throw new Error(failure(result, tool.command, t))
  return result.stdout
}

async function probe(paths, name, args, t) {
  // Newer SDK managers initialize Android CLI on the first package listing.
  const timeoutMs = name === 'sdkmanager' ? 18000 : 8000
  for (const root of paths.roots) {
    const tool = program(root, name, paths.env)
    const result = await kettu.call('process.run', { ...tool, args, timeoutMs }).catch(() => null)
    if (!result) continue
    if (result.exitCode !== 0 || result.timedOut)
      return { error: failure(result, name, t), output: '' }
    return { ...tool, root, output: result.stdout }
  }
  return { output: '' }
}

function packages(output) {
  return unique(
    lines(output)
      // Android CLI uses slash paths and space-separated columns. avdmanager expects semicolons.
      .map((line) => line.split(/[\s|]/, 1)[0].replace(/\//g, ';'))
      .filter((id) => imageId.test(id) || id === 'emulator' || id === 'platform-tools'),
  )
}

async function phoneTools(paths, t) {
  const [adb, emulator] = await Promise.all([
    probe(paths, 'adb', ['version'], t),
    probe(paths, 'emulator', ['-list-avds'], t),
  ])
  const devices = unique(lines(emulator.output).filter((name) => avdName.test(name)))
  return { adb, emulator, devices }
}

async function sdkTools(paths, t) {
  const profileArgs = ['list', 'device', '-c']
  const [sdk, hardware] = await Promise.all([
    probe(paths, 'sdkmanager', ['--list_installed'], t),
    probe(paths, 'avdmanager', profileArgs, t),
  ])
  const avd =
    sdk.command && hardware.command && hardware.root !== sdk.root
      ? await probe({ roots: [sdk.root], env: paths.env }, 'avdmanager', profileArgs, t)
      : hardware
  const installed = packages(sdk.output)
  const images = installed.filter((id) => imageId.test(id)).sort(imageOrder)
  const profiles = unique(lines(avd.output).filter((id) => /^[\w][\w .-]{0,99}$/.test(id)))
  return { sdk, avd, installed, images, profiles }
}

// The two Java tools take seconds even on a warm SDK. Only views share their results.
// Never cache connected phones, lease checks, or the checks before a write.
let sdkScan = null
function scanForView(paths, t) {
  const key = JSON.stringify([paths, t('en', 'zh')])
  if (sdkScan?.key === key && Date.now() - sdkScan.since < 30000) return sdkScan
  const scan = { key, since: Date.now(), ready: null }
  sdkScan = scan
  scan.result = sdkTools(paths, t).then((info) => {
    scan.ready = info
    if (sdkScan === scan) refresh().catch(() => {})
    return info
  })
  return scan
}

async function inspect(t) {
  const paths = await locations()
  const [phones, sdk] = await Promise.all([phoneTools(paths, t), sdkTools(paths, t)])
  return { ...phones, ...sdk }
}

// Changes to the SDK and AVD registry share one writer across all windows and tools.
let writing = false
let download = null
let catalog = null

async function write(t, operation) {
  if (writing || download?.active)
    throw new Error(t('Another Android operation is in progress.', '另一个 Android 操作正在进行。'))
  writing = true
  try {
    return await operation()
  } finally {
    writing = false
  }
}

function checkNewName(name, devices, t) {
  if (typeof name !== 'string' || !avdName.test(name))
    throw new Error(
      t(
        'Start with a letter or digit. Use letters, digits, dots, hyphens or underscores.',
        '使用英文字母或数字开头，可包含点、连字符、下划线。',
      ),
    )
  if (devices.some((device) => device.toLowerCase() === name.toLowerCase()))
    throw new Error(t('This virtual phone already exists.', '该虚拟手机已存在。'))
}

let creating = null

function preparing(name, phase) {
  creating = { name, phase, since: creating?.since || Date.now() }
  refresh().catch(() => {})
}

async function create(values, t) {
  preparing(values.name, 'create')
  try {
    return await createPhone(values, t)
  } finally {
    creating = null
    refresh().catch(() => {})
  }
}

async function createPhone({ name, image, profile, chinese }, t) {
  const { images, profiles, devices, emulator, avd, adb } = await inspect(t)
  checkNewName(name, devices, t)
  if (!emulator.command || !images.includes(image))
    throw new Error(
      t(
        'Install the emulator and selected system image first.',
        '请先安装模拟器和所选的系统镜像。',
      ),
    )
  const args = ['create', 'avd', '--name', name, '--package', image]
  if (profile) {
    if (!profiles.includes(profile))
      throw new Error(t('Choose a listed hardware profile.', '请选择列表中的硬件配置。'))
    args.push('--device', profile)
  }
  if (chinese === true && !adb.command)
    throw new Error(
      t('Install ADB first to configure the language.', '请先安装 ADB 平台工具，再设置语言。'),
    )
  await run(avd, args, t, { input: 'no\n', timeoutMs: 10000 })
  const deviceId = 'avd:' + name
  if (chinese !== true) return { deviceId }
  // The profile already exists. A partial result must not invite a second creation attempt.
  try {
    if (await prepareChinese(adb, deviceId, t)) return { deviceId }
    return {
      deviceId,
      warning: t(
        'Quick Boot is still saving. Start the phone from Devices once it is shut down.',
        '快速启动快照仍在保存，请稍后在设备列表中启动这台虚拟手机。',
      ),
    }
  } catch (error) {
    const message = t(
      'Reconnect in Devices and check Simplified Chinese in Device settings. ',
      '请在设备面板重新连接，在「设备设置」中检查简体中文环境。',
    )
    return { deviceId, warning: (message + error.message).slice(0, 200) }
  }
}

exports.environment = async () => {
  const { sdk, avd, adb, emulator, images, profiles, devices, installed } = await inspect(
    translate('en'),
  )
  return {
    images,
    profiles,
    devices,
    installed,
    download: download?.active
      ? { component: download.component, licensePending: download.prompt }
      : null,
    unavailable: Object.entries({ sdkmanager: sdk, avdmanager: avd, adb, emulator })
      .filter(([, tool]) => !tool.command)
      .map(([name]) => name),
  }
}

exports.create_avd = async (args) => {
  const t = translate('en')
  return write(t, () => create(args, t))
}

// Only a confirmed view action may consume a request. Never accept an agent-supplied
// confirmation, a replacement target, or a shared session's status query.
const reviews = new Map()
const en = translate('en')

async function requestReview(session, action, row, params, details = {}) {
  if (!session) throw new Error('An active Kettu conversation is required.')
  const requestId = await kettu.call('random.bytes', 16)
  const now = Date.now()
  for (const [id, entry] of reviews) if (entry.expires <= now) reviews.delete(id)
  if (reviews.size >= 50) throw new Error('Too many recent requests. Try again later.')
  const entry = {
    session,
    action,
    row,
    params,
    ...details,
    status: 'pending',
    expires: now + 600000,
  }
  reviews.set(requestId, entry)
  try {
    await kettu.call('ui.openView', 'manage', { review: requestId })
    return { requestId, status: entry.status }
  } catch (error) {
    reviews.delete(requestId)
    throw error
  }
}

function review(id) {
  const entry = reviews.get(id)
  return entry && entry.expires > Date.now() ? entry : null
}

exports.review_status = ({ requestId }, { session }) => {
  const entry = review(requestId)
  if (!entry || entry.session !== session) throw new Error('Unknown or expired request.')
  return { status: entry.status }
}

exports.connect_phone = async () => {
  await kettu.call('ui.openView', 'connect')
  return { status: 'waiting_for_user' }
}

exports.request_app_action = async ({ deviceId, app, action }, { session }) => {
  if (
    !session ||
    !packageName.test(app) ||
    app.length > 128 ||
    helpers.has(app) ||
    !['clear-app', 'uninstall'].includes(action)
  )
    throw new Error('Select a user app in a Kettu conversation.')
  const device = (await devicesOnHost(en)).find((item) => item.id === deviceId)
  if (!device?.leaseId || !device.name) throw new Error('Open the Android phone first.')
  const params = { ...singleTarget(device), app }
  const selected = targets(params)
  if (selected.length !== 1) throw new Error('Select one Android phone.')
  const [{ command, user, transport }] = await checkedPhones(await adbTool(en), selected, en)
  await requireUserApp(command, user, app, en)
  return requestReview(session, action, app, params, { user, transport, phone: device.name })
}

exports.request_avd_action = async ({ name, action, newName }, { session }) => {
  const { devices, adb, avd } = await inspect(en)
  if (!avd.command || !devices.includes(name) || !['rename-avd', 'delete-avd'].includes(action))
    throw new Error('Check the virtual phone name and action.')
  if (action === 'rename-avd') checkNewName(newName, devices, en)
  else if (newName != null) throw new Error('Only a rename takes a new name.')
  await requireIdle(adb, en, name)
  return requestReview(session, action, name, { rename: name }, { newName, command: avd.command })
}

exports.list_images = () =>
  write(en, async () => {
    await sdkAction('catalog', null, en)
    return { images: catalog.images }
  })

exports.request_sdk_action = async ({ component: id, action }, { session }) => {
  const { sdk, installed } = await inspect(en)
  const remove = action === 'remove-component'
  if (
    !sdk.command ||
    (!remove && action !== 'install-component') ||
    (id !== 'emulator' && id !== 'platform-tools' && !imageId.test(id))
  )
    throw new Error('Check SDK Manager and the package id.')
  if (remove !== installed.includes(id) || (remove && id === 'platform-tools'))
    throw new Error('Check the installed components first.')
  if (
    !remove &&
    imageId.test(id) &&
    (catalog?.command !== sdk.command || !catalog.images.includes(id))
  )
    throw new Error('Run list_images first.')
  return requestReview(session, action, id, {}, { command: sdk.command })
}

function reviewPage(entry, t) {
  if (!entry) return { blocks: [{ type: 'empty', title: t('Request expired', '请求已过期') }] }
  const { action, row, phone, params, newName, status } = entry
  const messages = {
    declined: t('Cancelled', '已取消'),
    running: t('In progress…', '正在执行…'),
    completed: t('Completed', '已完成'),
    download_started: t(
      'Check the download in Manage Android.',
      '请在 Android 管理中查看下载进度。',
    ),
    failed: t('Check the current state before trying again.', '操作未确认，请检查当前状态后再试。'),
  }
  if (messages[status]) return { blocks: [{ type: 'notice', title: row, text: messages[status] }] }
  const label = {
    'delete-avd': t('Delete virtual phone', '删除虚拟手机'),
    'rename-avd': t('Rename virtual phone', '重命名虚拟手机'),
    'install-component': t('Install SDK component', '安装 SDK 组件'),
    'remove-component': t('Remove SDK component', '卸载 SDK 组件'),
  }[action]
  const target = phone
    ? phone + ' (' + params.deviceId + ' · ' + t('user ', '用户 ') + entry.user + ')'
    : row
  const button = phone
    ? appActions(row, target, t).find((item) => item.id === action)
    : action === 'delete-avd'
      ? removeButton(
          action,
          label,
          t('Delete ' + row + ' and all its data?', '永久删除 ' + row + ' 及其所有数据？'),
        )
      : action === 'remove-component'
        ? removeButton(
            action,
            label,
            t(
              'Remove ' + row + ' from the shared SDK? Dependent virtual phones will stop working.',
              '从共享 SDK 卸载 ' + row + '？依赖它的虚拟手机将无法运行。',
            ),
          )
        : { id: action, label, primary: true }
  return {
    blocks: [
      {
        type: 'notice',
        tone: 'warning',
        title: button.label,
        text: phone ? target + ' · ' + row : newName ? row + ' → ' + newName : row,
        actions: [button, { id: 'decline', label: t('Cancel', '取消') }],
      },
    ],
  }
}

async function devicesOnHost(t) {
  const result = await kettu.call('tools.call', 'device_list', {})
  if (result.failed || !Array.isArray(result.data?.devices)) {
    throw new Error(
      t('Could not check device ownership. Refresh Devices.', '无法确认设备归属，请刷新设备列表。'),
    )
  }
  return result.data.devices.filter((device) => device.platform === 'android')
}

async function requireIdle(adb, t, name) {
  const devices = await devicesOnHost(t)
  const relevant = devices.filter(
    (device) => device.kind === 'emulator' && (!name || device.id === 'avd:' + name),
  )
  if (relevant.some((device) => device.held || device.state !== 'shutdown')) {
    throw new Error(
      t(
        'Shut down and disconnect the emulator in Devices first.',
        '请先在设备面板关闭并断开模拟器。',
      ),
    )
  }
  if (name && !relevant.length)
    throw new Error(
      t(
        'Refresh the devices before changing this virtual phone.',
        '请刷新设备后再修改此虚拟手机。',
      ),
    )
  if (!adb.command && !name) return
  const rows = lines(await run(adb, ['devices'], t)).filter((row) => /^emulator-\d+\s/.test(row))
  for (const row of rows) {
    const serial = row.split(/\s+/)[0]
    if (name) {
      const running = lines(await run(adb, ['-s', serial, 'emu', 'avd', 'name'], t))[0]
      if (running && avdName.test(running) && running !== name) continue
    }
    throw new Error(t('Shut down the running emulator first.', '请先关闭正在运行的模拟器。'))
  }
}

const androidVersions = {
  24: '7',
  25: '7.1',
  26: '8',
  27: '8.1',
  28: '9',
  29: '10',
  30: '11',
  31: '12',
  32: '12L',
  33: '13',
  34: '14',
  35: '15',
  36: '16',
  37: '17',
}

function imageOrder(a, b) {
  const level = (id) => parseInt(id.split(';')[1].slice('android-'.length), 10) || 0
  return level(b) - level(a)
}

function imageLabel(id, t) {
  const [, api, variant, arch] = id.split(';')
  const level = api.slice('android-'.length)
  const version = androidVersions[level]
  const system = version ? 'Android ' + version + ' (API ' + level + ')' : 'API ' + level
  const labels = {
    default: t('Standard', '标准版'),
    google_apis: 'Google APIs',
    google_apis_playstore: 'Google Play',
    google_apis_ps16k: t('Google APIs (16 KB pages)', 'Google APIs（16 KB 分页）'),
  }
  return [system, labels[variant] || variant.replace(/_/g, ' '), arch].join(' · ')
}

function component(id, t) {
  if (id === 'platform-tools') return t('ADB · Platform Tools', 'ADB 平台工具')
  if (id === 'emulator') return t('Android Emulator', 'Android 模拟器')
  return imageLabel(id, t)
}

async function sdkAction(action, id, t, review) {
  const { sdk, adb, installed } = await inspect(t)
  if (!sdk.command || (review && review.command !== sdk.command))
    throw new Error(
      t('Check Android SDK Command-line Tools and Java.', '请检查 Android SDK 命令行工具与 Java。'),
    )
  if (action === 'catalog') {
    const output = await run(sdk, ['--list'], t, { timeoutMs: 60000 })
    const images = packages(output).filter((key) => imageId.test(key))
    if (!images.length)
      throw new Error(
        t(
          'No images found. Check SDK Manager’s network connection.',
          '未找到镜像，请检查 SDK 管理器的网络连接。',
        ),
      )
    catalog = {
      command: sdk.command,
      images: images.sort(imageOrder),
    }
    return
  }
  if (action === 'remove-component') {
    if (!installed.includes(id) || id === 'platform-tools')
      throw new Error(
        t('Select an installed emulator or system image.', '请选择已安装的模拟器或系统镜像。'),
      )
    await requireIdle(adb, t)
    sdkScan = null
    await run(sdk, ['--uninstall', id], t, { timeoutMs: 60000 })
    sdkScan = null
    const current = packages(await run(sdk, ['--list_installed'], t, { timeoutMs: 18000 }))
    if (current.includes(id))
      throw new Error(t('Still installed. Check the SDK folder.', '卸载未完成，请检查 SDK 目录。'))
    return { notice: t('Removed ', '已卸载 ') + component(id, t) }
  }
  if (installed.includes(id)) throw new Error(t('Already installed.', '已经安装。'))
  if (
    id !== 'emulator' &&
    id !== 'platform-tools' &&
    !(catalog?.command === sdk.command && catalog.images.includes(id))
  )
    throw new Error(t('Refresh the available images first.', '请先刷新可下载的镜像列表。'))
  // A short-lived program can emit its last event before process.start resolves.
  download = { id: null, component: id, active: true, output: '', prompt: false }
  try {
    const job = await kettu.call('process.start', {
      command: sdk.command,
      env: sdk.env,
      args: [id],
    })
    download.id = job.id
  } catch (error) {
    download = null
    throw error
  }
}

function refresh() {
  return kettu.call('views.refresh')
}

kettu.on('process.output', async ({ id, text }) => {
  if (!download?.active || (download.id && id !== download.id)) return
  download.id = id
  download.output = (download.output + text).slice(-100000)
  if (/Accept\?\s*\(y\/N\)\s*:?\s*$/i.test(download.output)) {
    download.prompt = true
    await refresh()
  }
})

kettu.on('process.exit', async ({ id, exitCode, signal }) => {
  if (!download?.active || (download.id && id !== download.id)) return
  download.active = false
  download.prompt = false
  download.success = !signal && exitCode === 0
  sdkScan = null
  await refresh()
})

async function downloadAction(action, t) {
  if (!download?.active) throw new Error(t('The download has ended.', '下载已结束。'))
  const job = download
  if (action === 'cancel') {
    await kettu.call('process.kill', { id: job.id })
    return
  }
  if (!job.prompt) throw new Error(t('No license is pending.', '没有待接受的许可协议。'))
  const license = job.output
  job.prompt = false
  job.output = ''
  try {
    await kettu.call('process.write', { id: job.id, text: 'y\n' })
  } catch (error) {
    if (job.active) {
      job.output = license
      job.prompt = true
    }
    throw error
  }
}

function targets(params) {
  const leases = (params.leases || '').split(',')
  const selected = []
  for (const [index, id] of [
    params.deviceId0,
    params.deviceId1,
    params.deviceId2,
    params.deviceId3,
  ].entries()) {
    if (params.deviceId && params.deviceId !== id) continue
    if (typeof id !== 'string' || !/^android:(?:\w|\[)[-\w.:\[\]%]*$/.test(id)) continue
    if (!selected.some((item) => item.id === id))
      selected.push({ id, serial: id.slice(8), leaseId: leases[index] })
  }
  return selected
}

async function adbTool(t) {
  return probe(await locations(), 'adb', ['version'], t)
}

async function connected(selected, t, devices) {
  devices ??= await devicesOnHost(t)
  return selected.map(({ id, leaseId }) => {
    const device = devices.find((item) => item.id === id)
    if (
      !leaseId ||
      !device?.held ||
      device.leaseId !== leaseId ||
      !['booted', 'connected'].includes(device.state)
    ) {
      throw new Error(
        t(
          'A device changed or disconnected. Reopen the device manager.',
          '设备已变更或断开，请重新打开设备管理。',
        ),
      )
    }
    return device
  })
}

async function adbDevices(adb, t) {
  return lines(await run(adb, ['devices', '-l'], t)).map((line) => line.split(/\s+/))
}

// A replacement phone can reuse a serial. Keep the same transport from lookup to write.
function onTransport(adb, rows, serial, t) {
  const matches = rows.filter(([id]) => id === serial)
  const tags = matches[0]?.filter((field) => field.startsWith('transport_id:')) ?? []
  const id = tags[0]?.match(/^transport_id:([1-9]\d*)$/)?.[1]
  if (
    matches.length !== 1 ||
    matches[0][1] !== 'device' ||
    tags.length !== 1 ||
    !id ||
    rows.some((row) => row !== matches[0] && row.includes(tags[0]))
  )
    throw new Error(t('Check the ADB connection.', '请检查 ADB 连接。'))
  const command = (args, options) => run(adb, ['-t', id, ...args], t, options)
  command.transport = id
  return command
}

async function emulatorName(adb, serial, device, command, t) {
  if (!/^emulator-\d+$/.test(serial))
    throw new Error(t('Select a running Android emulator.', '请先选择运行中的 Android 模拟器。'))
  // The emulator console uses the port. Check its answer against the pinned Android transport.
  const [consoleName, property] = await Promise.all([
    run(adb, ['-s', serial, 'emu', 'avd', 'name'], t),
    command(['shell', 'getprop', 'ro.boot.qemu.avd_name']),
  ])
  const name = lines(consoleName)[0]
  if (
    !name ||
    !avdName.test(name) ||
    name !== property.trim() ||
    name.replace(/_/g, ' ') !== device.name
  )
    throw new Error(
      t(
        'Cannot verify the running virtual phone. Reopen it in Devices.',
        '无法核实虚拟手机，请在设备面板重新打开。',
      ),
    )
  return name
}

async function currentUser(command, t) {
  const user = (await command(['shell', 'am', 'get-current-user'])).trim()
  if (!/^\d+$/.test(user))
    throw new Error(t('Cannot verify the current Android user.', '无法核实当前 Android 用户。'))
  return user
}

async function checkedPhones(adb, targets, t, withUser = true) {
  const [devices, rows] = await Promise.all([connected(targets, t), adbDevices(adb, t)])
  return Promise.all(
    targets.map(async ({ serial }, index) => {
      const device = devices[index]
      const command = onTransport(adb, rows, serial, t)
      const [avd, user] = await Promise.all([
        device.kind === 'emulator' ? emulatorName(adb, serial, device, command, t) : null,
        withUser ? currentUser(command, t) : null,
      ])
      return { device, command, avd, user, transport: command.transport }
    }),
  )
}

function refreshPhones() {
  kettu.call('views.refresh', { view: 'manage' }).catch(() => {})
}

const animationKeys = [
  'window_animation_scale',
  'transition_animation_scale',
  'animator_duration_scale',
]
const animationScales = ['1', '0.5', '0']

function virtualTargets(params) {
  return targets(params).filter(({ serial }) => /^emulator-\d+$/.test(serial))
}

async function readAnimations(command, t) {
  const values = []
  for (const key of animationKeys) {
    const value = (await command(['shell', 'settings', 'get', 'global', key])).trim()
    if (value !== 'null' && !/^\d{1,3}(?:\.\d{1,9})?$/.test(value))
      throw new Error(t('Cannot read Android animation settings.', '无法读取 Android 动画设置。'))
    values.push(value)
  }
  return values
}

function animationValue(value) {
  return value === 'null' ? '1' : String(Number(value))
}

async function animationForm(adb, selected, t) {
  if (!selected.length || !adb.command) return []
  const rows = await adbDevices(adb, t)
  const current = await Promise.all(
    selected.map(({ serial }) => readAnimations(onTransport(adb, rows, serial, t), t)),
  )
  const scales = unique(current.flat().map(animationValue))
  const preset = scales.length === 1 && animationScales.includes(scales[0])
  const options = [
    { value: '1', label: t('Standard', '标准') },
    { value: '0.5', label: t('Half duration', '缩短一半') },
    { value: '0', label: t('Off', '关闭') },
  ]
  if (!preset) options.unshift({ value: 'keep', label: t('Keep current', '保持当前设置') })
  return [
    {
      type: 'form',
      id: 'animations',
      fields: [
        {
          key: 'duration',
          type: 'choice',
          options,
          value: preset ? scales[0] : 'keep',
          label: t('System animations', '系统动画'),
          description:
            selected.length === 1
              ? t('Applies to the connected virtual phone.', '应用到已连接的虚拟手机。')
              : t(
                  'Applies to ' + selected.length + ' connected virtual phones.',
                  '应用到已连接的 ' + selected.length + ' 台虚拟手机。',
                ),
        },
      ],
      submit: { id: 'set-animations', label: t('Apply', '应用') },
    },
  ]
}

async function setAnimations(params, duration, t) {
  if (duration === 'keep') return
  const selected = virtualTargets(params)
  if (!selected.length || !animationScales.includes(duration))
    throw new Error(
      t('Check the animation setting and virtual phones.', '请检查动画设置和虚拟手机。'),
    )
  const phones = await checkedPhones(await adbTool(t), selected, t, false)
  if (phones.some(({ avd }) => !avd))
    throw new Error(t('Select virtual phones.', '请选择虚拟手机。'))
  const original = await Promise.all(phones.map(({ command }) => readAnimations(command, t)))
  const changed = []
  try {
    for (const [index, key] of animationKeys.entries()) {
      await connected(selected, t)
      for (const [i, { command }] of phones.entries()) {
        const value = original[i][index]
        if (animationValue(value) === duration) continue
        changed.push({ command, key, value })
        await command(['shell', 'settings', 'put', 'global', key, duration])
      }
    }
    const result = await Promise.all(phones.map(({ command }) => readAnimations(command, t)))
    if (result.flat().some((value) => animationValue(value) !== duration))
      throw new Error(t('Android could not save the settings.', 'Android 未能保存动画设置。'))
  } catch (error) {
    // Roll back on the same ADB transports, including a timed-out write that may have succeeded.
    for (const { command, key, value } of changed.reverse()) {
      const restore = value === 'null' ? ['delete', 'global', key] : ['put', 'global', key, value]
      await command(['shell', 'settings', ...restore]).catch(() => {})
    }
    throw error
  }
  return { notice: t('System animations updated.', '已更新系统动画。') }
}

const chineseSettings = [
  ['system', 'system_locales', 'zh-CN'],
  ['system', 'time_12_24', '24'],
  ['global', 'auto_time_zone', '0'],
]

async function chineseActive(adb, serial, t) {
  const command = onTransport(adb, await adbDevices(adb, t), serial, t)
  const shell = (...args) => command(['shell', ...args], { timeoutMs: 4000 })
  const [config, zone, clock, automatic] = await Promise.all([
    shell('cmd', 'activity', 'get-config'),
    shell('getprop', 'persist.sys.timezone'),
    shell('settings', '--user', 'current', 'get', 'system', 'time_12_24'),
    shell('settings', 'get', 'global', 'auto_time_zone'),
  ])
  return (
    /\b(?:zh-rCN|b\+zh\+Hans\+CN)\b/.test(config.split(',', 1)[0]) &&
    zone.trim() === 'Asia/Shanghai' &&
    automatic.trim() === '0' &&
    clock.trim() === '24'
  )
}

async function applyChinese(adb, target, t, expectedName) {
  const [{ command, avd, user }] = await checkedPhones(adb, [target], t)
  if (!avd)
    throw new Error(t('Select a running Android emulator.', '请先选择运行中的 Android 模拟器。'))
  if (expectedName && avd !== expectedName)
    throw new Error(t('The virtual phone changed.', '虚拟手机已变更。'))
  const update = async (...args) => {
    await connected([target], t)
    await command(args)
  }
  const settings = ['shell', 'settings', '--user', user]
  for (const setting of chineseSettings) await update(...settings, 'put', ...setting)
  await update('shell', 'cmd', 'alarm', 'set-timezone', 'Asia/Shanghai')
  await Promise.all(
    chineseSettings.map(async ([group, key, value]) => {
      if ((await command([...settings, 'get', group, key])).trim() !== value)
        throw new Error(t('Android could not save ', 'Android 未能保存设置 ') + key)
    }),
  )
  // Android batches settings writes in memory. An immediate sync can precede the XML update.
  await new Promise((resolve) => setTimeout(resolve, 850))
  await update('shell', 'sync')
  await update('reboot')
}

// Discovery can still be finishing a scan that began before creation or shutdown.
async function waitForIdle(deviceId, t, previousId) {
  const deadline = Date.now() + (previousId ? 15000 : 5000)
  do {
    const list = await devicesOnHost(t)
    const profile = list.find((device) => device.id === deviceId)
    // While saving, an offline serial and its apparently shut-down AVD can coexist.
    if (
      profile?.state === 'shutdown' &&
      !profile.held &&
      (!previousId || !list.some((device) => device.id === previousId))
    )
      return true
    await new Promise((resolve) => setTimeout(resolve, 500))
  } while (Date.now() < deadline)
  return false
}

async function prepareChinese(adb, deviceId, t) {
  // Kettu owns the temporary boot. Closing by its returned serial cannot close another session.
  const name = deviceId.slice(4)
  preparing(name, 'boot')
  if (!(await waitForIdle(deviceId, t)))
    throw new Error(t('The new phone is not available yet.', '新建的虚拟手机暂时无法启动。'))
  const opened = await kettu.call('tools.call', 'device_open', { deviceId })
  if (opened.failed || !opened.data?.deviceId)
    throw new Error(opened.text || t('Could not start the emulator.', '无法启动模拟器。'))
  const { deviceId: id, leaseId } = opened.data
  const serial = id.slice(8)
  const target = { id, serial, leaseId }
  try {
    preparing(name, 'restart')
    await applyChinese(adb, target, t, name)
    // Quick Boot saves the running framework. Wait for the new locale before saving that snapshot.
    const deadline = Date.now() + 90000
    for (;;) {
      if (Date.now() >= deadline)
        throw new Error(t('Timed out waiting for the language change.', '等待中文环境生效超时。'))
      await new Promise((resolve) => setTimeout(resolve, 1500))
      const current = (await devicesOnHost(t)).find((item) => item.id === id)
      if (!current) continue
      if (current.leaseId !== leaseId)
        throw new Error(t('The connection changed during restart.', '重启时设备连接已变更。'))
      if (current.state !== 'booted') continue
      const ready = await run(adb, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], t, {
        timeoutMs: 4000,
      }).catch(() => '')
      if (ready.trim() !== '1') continue
      if (!(await chineseActive(adb, serial, t).catch(() => false))) continue
      await connected([target], t)
      break
    }
  } finally {
    preparing(name, 'save')
    const closed = await kettu.call('tools.call', 'device_close', { deviceId: id })
    if (closed.failed) throw new Error(closed.text)
  }
  return waitForIdle(deviceId, t, id)
}

const helpers = new Set([
  'com.callstack.agentdevice.imehelper',
  'com.callstack.agentdevice.snapshothelper',
])

async function apps(adb, serial, t) {
  const command = onTransport(adb, await adbDevices(adb, t), serial, t)
  return userApps(command, await currentUser(command, t))
}

async function userApps(command, user) {
  const list = await command(['shell', 'pm', 'list', 'packages', '-3', '--user', user])
  return unique(
    lines(list)
      .filter((line) => line.startsWith('package:'))
      .map((line) => line.slice(8))
      .filter((name) => packageName.test(name) && name.length <= 128 && !helpers.has(name)),
  ).sort()
}

async function requireUserApp(command, user, app, t) {
  if (!(await userApps(command, user)).includes(app))
    throw new Error(
      t(
        'Select an installed app for the current Android user.',
        '请选择当前 Android 用户已安装的应用。',
      ),
    )
}

async function install(targets, values, t) {
  const path = values.apk?.trim()
  if (!/^(?:\/|[A-Za-z]:[\\/])[^\0\r\n]+\.apk$/i.test(path))
    throw new Error(
      t('Enter an absolute path to an APK on this computer.', '请输入本机 APK 文件的绝对路径。'),
    )
  const target = values.target ?? (targets.length === 1 ? targets[0].serial : null)
  const chosen = targets.filter(({ serial }) => target === '*' || target === serial)
  if (!chosen.length) throw new Error(t('Choose a connected device.', '请选择已连接的设备。'))
  const adb = await adbTool(t)
  const phones = await checkedPhones(adb, chosen, t)
  await connected(chosen, t)
  const results = await Promise.all(
    phones.map(async ({ device, command, user }, index) => {
      const name = device.name || chosen[index].serial
      try {
        const output = await command(['install', '-r', '--user', user, path], {
          timeoutMs: 90000,
        })
        if (!/^Success\s*$/m.test(output))
          throw new Error(output || t('Installation unverified', '无法验证安装结果'))
        return { name }
      } catch (error) {
        return { name, error: error.message }
      }
    }),
  )
  const failures = results.filter((result) => result.error)
  if (failures.length < results.length) refreshPhones()
  if (failures.length) {
    const count = results.length - failures.length
    const summary = t(
      count + ' of ' + results.length + ' installed.',
      '安装完成 ' + count + '/' + results.length + ' 台。',
    )
    return {
      error: [summary, ...failures.map((item) => item.name + ' · ' + item.error)]
        .join('\n')
        .slice(0, 300),
    }
  }
  return {
    notice: t('Installed on ', '已安装到 ') + results.map((item) => item.name).join(t(', ', '、')),
  }
}

async function connect(action, values, t) {
  const address = values.address?.trim()
  const match = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(address)
  if (
    !match ||
    match[1].split('.').some((part) => Number(part) > 255) ||
    Number(match[2]) < 1 ||
    Number(match[2]) > 65535
  )
    throw new Error(t('Enter the phone’s IPv4 address and port.', '请输入手机的 IPv4 地址和端口。'))
  if (action === 'pair' && !/^\d{6}$/.test(values.code))
    throw new Error(t('Enter the six-digit pairing code.', '请输入六位配对码。'))
  const adb = await adbTool(t)
  // ADB reads the pairing code from stdin, keeping it out of process listings and logs.
  const output = await run(
    adb,
    [action, address],
    t,
    action === 'pair' ? { input: values.code + '\n' } : {},
  )
  if (!/successfully paired|connected to/i.test(output))
    throw new Error(
      output || t('Check Wireless debugging on the phone.', '请检查手机的无线调试设置。'),
    )
  return {
    notice:
      action === 'pair'
        ? t(
            'Paired. Use the connection port on the Wireless debugging screen.',
            '配对成功，请使用无线调试页面的连接端口。',
          )
        : t('Connected. Select the phone in Devices.', '连接成功，请在设备面板选择手机。'),
  }
}

function removeButton(id, label, confirm) {
  return { id, label, destructive: true, icon: 'trash', confirm }
}

function downloadBlocks(t, installed = []) {
  if (!download) return []
  const { active, component: id, output, prompt } = download
  const title = component(id, t)
  if (!active) {
    const success = download.success && installed.includes(id)
    return [
      {
        type: 'notice',
        tone: success ? 'success' : 'warning',
        title,
        text: success
          ? t('Installed', '安装成功')
          : t('Installation incomplete. ', '安装未完成。') +
            lines(output).slice(-2).join(' ').slice(-500),
        actions: [{ id: 'dismiss', label: t('Dismiss', '关闭') }],
      },
    ]
  }
  const blocks = []
  if (prompt) {
    for (let index = 0; index < output.length; index += 50000)
      blocks.push({
        type: 'code',
        title: t('SDK license', 'SDK 许可协议'),
        code: output.slice(index, index + 50000),
      })
  }
  const actions = [{ id: 'cancel', label: t('Cancel installation', '取消安装') }]
  if (prompt)
    actions.unshift({
      id: 'accept',
      label: t('Accept license and install', '同意许可协议并安装'),
      primary: true,
    })
  blocks.push({
    type: 'notice',
    tone: 'info',
    title,
    text: prompt
      ? t('Review the license above.', '请阅读上方许可协议。')
      : lines(output).at(-1)?.slice(-180) || t('Installing…', '正在安装…'),
    actions,
  })
  return blocks
}

function setup(t, sdk) {
  return {
    type: 'notice',
    tone: 'warning',
    title: t('Android SDK tools required', '需要 Android SDK 工具'),
    text: sdk.error
      ? sdk.error +
        '\n' +
        t(
          'Check the Java home setting and SDK folder in the Android Devices plugin.',
          '请检查 Android 设备插件设置中的 Java 主目录和 SDK 目录。',
        )
      : t(
          'Install Android SDK Command-line Tools (latest) in Android Studio’s SDK Manager. Select the SDK folder in plugin settings if needed.',
          '请在 Android Studio 的 SDK 管理器中安装 Android SDK Command-line Tools (latest)。必要时在插件设置中选择 SDK 目录。',
        ),
    actions: [
      { id: 'setup', label: t('Get Android tools', '下载 Android 工具'), icon: 'link' },
      { id: 'refresh', label: t('Check again', '重新检测'), icon: 'reload' },
    ],
  }
}

function sdkBlocks(info, t) {
  const { sdk, adb, emulator, installed, images } = info
  const ready = t('Installed', '已安装')
  const rows = ['platform-tools', 'emulator', ...images].map((id) => {
    const present =
      installed.includes(id) ||
      (id === 'platform-tools' && !sdk.command && !!adb.command) ||
      (id === 'emulator' && !sdk.command && !!emulator.command)
    const title = component(id, t)
    const actions = []
    if (sdk.command && !present)
      actions.push({ id: 'install-component', label: t('Install', '安装') })
    if (sdk.command && present && id !== 'platform-tools')
      actions.push(
        removeButton(
          'remove-component',
          t('Uninstall', '卸载'),
          t(
            'Remove ' +
              title +
              ' from the shared SDK? Virtual phones using it will stop working until it is reinstalled.',
            '从共享 SDK 卸载 ' + title + '？依赖它的虚拟手机需要重新安装此组件才能运行。',
          ),
        ),
      )
    return {
      id,
      title,
      icon: id === 'platform-tools' ? 'tool' : id === 'emulator' ? 'phone' : 'database',
      end: actions[0]?.label || (present ? ready : t('Missing', '未安装')),
      actions,
    }
  })
  const blocks = [{ type: 'list', id: 'components', title: sdk.root || 'Android SDK', rows }]
  if (!sdk.command) return [setup(t, sdk), ...blocks]
  if (!info.avd.command) blocks.push(setup(t, info.avd))
  blocks.push({
    type: 'buttons',
    actions: [
      { id: 'catalog', label: t('Find system images', '查找系统镜像'), icon: 'search' },
      { id: 'refresh', label: t('Rescan SDK', '重新检测环境'), icon: 'reload' },
    ],
  })
  if (catalog?.command === sdk.command) {
    blocks.push({
      type: 'list',
      id: 'images',
      title: t('Available images', '可下载的镜像'),
      rows: catalog.images
        .filter((id) => !installed.includes(id))
        .map((id) => ({
          id,
          title: imageLabel(id, t),
          end: t('Download', '下载'),
          actions: [{ id: 'install-component', label: t('Download', '下载') }],
        })),
      empty: { title: t('No additional images', '没有其他镜像') },
    })
  }
  return blocks
}

function renamePage(name, t) {
  return {
    scope: [t('Rename virtual phone', '重命名虚拟手机')],
    blocks: [
      { type: 'fields', items: [{ label: t('Virtual phone', '虚拟手机'), value: name }] },
      {
        type: 'form',
        id: 'rename-form',
        fields: [
          {
            key: 'name',
            type: 'text',
            required: true,
            maxLength: 80,
            label: t('New name', '新名称'),
          },
        ],
        submit: { id: 'rename-avd', label: t('Rename', '重命名') },
      },
    ],
  }
}

function singleTarget(target) {
  return { deviceId: target.id, deviceId0: target.id, leases: target.leaseId }
}

function startPhone(id, t) {
  return { id: 'start', icon: 'play', label: t('Start', '启动'), openDevice: id }
}

function readyPhone(name, t, warning) {
  if (warning) {
    return {
      scope: [t('Virtual phone created', '虚拟手机已创建')],
      blocks: [{ type: 'notice', title: name.replace(/_/g, ' '), text: warning, tone: 'warning' }],
    }
  }
  return {
    scope: [t('Virtual phone ready', '虚拟手机已就绪')],
    blocks: [
      {
        type: 'notice',
        title: name.replace(/_/g, ' '),
        tone: 'success',
        actions: [
          {
            ...startPhone('avd:' + name, t),
            label: t('Start phone', '启动虚拟手机'),
            primary: true,
          },
        ],
      },
    ],
  }
}

function phoneRows(info, params, host, t) {
  const selected = targets(params)
  const emulators = host?.filter((device) => device.kind === 'emulator')
  return info.devices.map((name) => {
    const id = 'avd:' + name
    const title = name.replace(/_/g, ' ')
    const idle = emulators?.find((device) => device.id === id)
    // A running emulator has a serial instead of an AVD id. Its display name is only a label.
    const active = emulators?.find(
      (device) => device.id.startsWith('android:') && device.name === title,
    )
    const row = { id: name, title, icon: 'phone' }
    if (active) {
      row.subtitle = [active.osVersion && 'Android ' + active.osVersion, active.id.slice(8)]
        .filter(Boolean)
        .join(' · ')
      const target = selected.find(
        (item) => item.id === active.id && item.leaseId === active.leaseId,
      )
      row.end = target
        ? t('Manage apps', '管理应用')
        : active.held
          ? t('In use', '使用中')
          : t('Running', '运行中')
      if (target) {
        row.actions = [
          {
            id: 'manage-phone',
            label: row.end,
            open: { view: 'manage', params: { ...singleTarget(target), nested: '1' } },
          },
        ]
      }
    } else if (idle) {
      row.end = idle.held ? t('In use', '使用中') : t('Shut down', '已关机')
    }
    if (active || idle?.state !== 'shutdown' || idle.held) return row
    const actions = []
    if (params.devicePanel) {
      const start = startPhone(id, t)
      row.end = start.label
      actions.push(start)
    }
    // Keep Start in place during the background SDK scan. Both edits recheck avdmanager.
    if (!info.avd || info.avd.command) {
      actions.push(
        {
          id: 'rename',
          label: t('Rename', '重命名'),
          icon: 'tag',
          open: { view: 'manage', params: { rename: name, devicePanel: params.devicePanel || '' } },
        },
        removeButton(
          'delete-avd',
          t('Delete', '删除'),
          t(
            'Permanently delete ' + name + ' and all its apps and data?',
            '永久删除 ' + name + ' 及其应用和数据？',
          ),
        ),
      )
    }
    if (actions.length) row.actions = actions
    return row
  })
}

function phoneProfiles(profiles, t) {
  const preferred = {
    medium_phone: t('Medium phone', '中屏手机'),
    small_phone: t('Small phone', '小屏手机'),
    pixel_fold: t('Pixel Fold', 'Pixel 折叠屏'),
    resizable: t('Resizable', '可调整尺寸'),
  }
  const pixels = profiles.filter((id) => /^pixel(?:_\d+.*|_xl)?$/.test(id))
  const generation = (id) => parseInt(id.slice('pixel_'.length), 10) || 0
  pixels.sort((a, b) => generation(b) - generation(a))
  // Page choices have a limit of 50. Keep TV, car and wearable profiles behind phones.
  const first = Object.keys(preferred).filter((id) => profiles.includes(id))
  const phones = profiles.filter((id) => /nexus|phone|foldable/i.test(id))
  return unique([...pixels, ...first, ...phones, ...profiles])
    .slice(0, 50)
    .map((value) => ({
      value,
      label:
        preferred[value] ||
        value
          .replace(/^pixel/, 'Pixel')
          .replace(/_pro/g, ' Pro')
          .replace(/_xl/g, ' XL')
          .replace(/_fold/g, ' Fold')
          .replace(/_/g, ' '),
    }))
}

function createBlocks(info, t) {
  const { devices, images, profiles, avd, emulator } = info
  if (!avd.command || !emulator.command || !images.length) {
    return [
      {
        type: 'notice',
        text: t(
          'Install the emulator and a system image before creating a phone.',
          '请先安装模拟器和系统镜像。',
        ),
      },
      ...sdkBlocks(info, t),
    ]
  }
  const taken = new Set(devices.map((name) => name.toLowerCase()))
  let number = 1
  const nextName = () => 'Kettu_Pixel_' + String(number).padStart(2, '0')
  while (taken.has(nextName().toLowerCase())) number++
  const fields = [
    {
      key: 'name',
      type: 'text',
      label: t('Name', '名称'),
      placeholder: t(
        'Letters, digits, dots, hyphens and underscores',
        '英文字母、数字、点、连字符和下划线',
      ),
      required: true,
      maxLength: 80,
      value: nextName(),
    },
    {
      key: 'image',
      type: 'choice',
      label: t('System image', '系统镜像'),
      options: images.slice(0, 50).map((value) => ({ value, label: imageLabel(value, t) })),
    },
  ]
  if (profiles.length) {
    const options = phoneProfiles(profiles, t)
    fields.push({
      key: 'profile',
      type: 'choice',
      label: t('Model', '机型'),
      options,
      value: profiles.includes('pixel_8') ? 'pixel_8' : options[0].value,
    })
  }
  if (info.adb.command) {
    fields.push({
      key: 'chinese',
      type: 'switch',
      value: t(false, true),
      label: t('Simplified Chinese environment', '简体中文环境'),
      description: t(
        'Simplified Chinese (China), Beijing time and a 24-hour clock. First startup takes about a minute.',
        '启用简体中文、北京时间和 24 小时制。首次启动约需一分钟。',
      ),
    })
  }
  return [
    {
      type: 'form',
      id: 'create',
      fields,
      submit: { id: 'create-avd', label: t('Create phone', '创建虚拟手机'), icon: 'plus' },
    },
  ]
}

function createProgress(t) {
  const { name, phase, since } = creating
  const notes = {
    create: t('Checking the system image and creating the phone…', '正在检查系统镜像并创建手机…'),
    boot: t('Starting Android for the first time…', '正在首次启动 Android…'),
    restart: t('Applying Simplified Chinese and restarting…', '正在设置中文环境并重启…'),
    save: t('Saving the phone for fast startup…', '正在保存快速启动快照…'),
  }
  return {
    blocks: [{ type: 'progress', label: name, since, note: notes[phase] }],
    refreshSeconds: 5,
  }
}

function phoneBlocks(info, params, host, animations, t) {
  const rows = phoneRows(info, params, host, t)
  const blocks = []
  if (rows.length) blocks.push({ type: 'list', id: 'phones', rows })
  else blocks.push({ type: 'empty', title: t('No virtual phones', '还没有虚拟手机') })
  blocks.push(...animations)
  blocks.push({
    type: 'buttons',
    actions: [
      {
        id: 'new-phone',
        label: t('New virtual phone', '新建虚拟手机'),
        icon: 'plus',
        primary: true,
        open: { view: 'create', params: { devicePanel: params.devicePanel || '', nested: '1' } },
      },
    ],
  })
  return blocks
}

function connectBlocks(t) {
  const address = {
    key: 'address',
    type: 'text',
    label: t('IP address and port', 'IP 地址和端口'),
    required: true,
    placeholder: '192.168.1.10:37221',
  }
  return [
    {
      type: 'text',
      text: t(
        '**USB** · Enable USB debugging, connect your phone and allow debugging when prompted. Select the phone in Devices.',
        '**USB 连接** · 开启 USB 调试，用数据线连接手机并允许调试，然后在设备面板选择手机。',
      ),
    },
    {
      type: 'disclosure',
      icon: 'link',
      title: t('Pair a new phone over Wi-Fi', '首次无线连接，先配对手机'),
      blocks: [
        {
          type: 'form',
          id: 'pair',
          fields: [
            {
              ...address,
              label: t('Pairing IP address and port', '配对 IP 地址和端口'),
              description: t(
                'In Wireless debugging, tap “Pair device with pairing code”.',
                '在「无线调试」中轻点「使用配对码配对设备」。',
              ),
            },
            {
              key: 'code',
              type: 'secret',
              label: t('Pairing code', '配对码'),
              maxLength: 6,
              required: true,
            },
          ],
          submit: { id: 'pair', label: t('Pair', '配对') },
        },
      ],
    },
    {
      type: 'form',
      id: 'connect',
      title: t('Connect a paired phone', '连接已配对的手机'),
      fields: [
        {
          ...address,
          description: t(
            'Use the port on the main Wireless debugging screen.',
            '使用「无线调试」主页面上的端口。',
          ),
        },
      ],
      submit: { id: 'connect', label: t('Connect', '连接') },
    },
  ]
}

function installForm(selected, devices, params, t) {
  const fields = []
  if (selected.length > 1) {
    const options = selected.map(({ serial: value }, index) => {
      const name = devices[index].name
      const label = name && name !== value ? name + ' · ' + value : value
      return { value, label: label.length <= 120 ? label : value }
    })
    options.unshift({
      value: '*',
      label: t('All ' + selected.length + ' devices', '全部 ' + selected.length + ' 台设备'),
    })
    fields.push({
      key: 'target',
      type: 'choice',
      label: t('Install on', '安装到'),
      options,
      value: (selected.find((item) => item.id === params.selected) || selected[0]).serial,
    })
  }
  fields.push({
    key: 'apk',
    type: 'text',
    label: t('APK file', 'APK 文件'),
    pickFile: true,
    value: params.apkPath || '',
    placeholder: t('Choose an APK or paste its path', '选择安装包或粘贴文件路径'),
    required: true,
    maxLength: 2000,
  })
  const form = {
    type: 'form',
    id: 'apk',
    fields,
    submit: { id: 'install-apk', label: t('Install', '安装'), icon: 'download' },
  }
  if (!params.deviceId && devices.length === 1)
    form.title = t('Install on ', '安装到 ') + devices[0].name
  return form
}

function appActions(name, device, t) {
  return [
    removeButton(
      'clear-app',
      t('Clear data', '清除数据'),
      t(
        'Erase all data of ' + name + ' on ' + device + '?',
        '清除 ' + device + ' 上 ' + name + ' 的所有数据？',
      ),
    ),
    removeButton(
      'uninstall',
      t('Uninstall', '卸载'),
      t(
        'Uninstall ' + name + ' from ' + device + ' and delete its data?',
        '从 ' + device + ' 卸载 ' + name + ' 并删除其数据？',
      ),
    ),
  ]
}

async function installedApps(adb, target, device, t) {
  try {
    const names = await apps(adb, target.serial, t)
    return {
      type: 'list',
      id: 'apps',
      title: t('Installed apps', '已安装的应用'),
      rows: names.map((name) => ({
        id: name,
        title: name,
        icon: 'apps',
        actions: [
          {
            id: 'app-details',
            label: t('App details', '应用详情'),
            icon: 'info',
            open: { view: 'manage', params: { ...singleTarget(target), app: name } },
          },
          ...appActions(name, device.name, t),
        ],
      })),
      empty: { title: t('No apps installed yet', '尚未安装应用') },
    }
  } catch (error) {
    return { type: 'notice', tone: 'warning', text: error.message }
  }
}

async function settingsBlocks(adb, target, device, t) {
  const blocks = [
    {
      type: 'fields',
      items: [
        { label: t('Device', '设备'), value: device.name },
        {
          label: t('System', '系统'),
          value: 'Android' + (device.osVersion ? ' ' + device.osVersion : ''),
        },
        { label: t('Serial', '序列号'), value: target.serial, mono: true },
      ],
    },
  ]
  if (device.kind === 'emulator') {
    const active = await chineseActive(adb, target.serial, t).catch(() => false)
    blocks.push({
      type: 'notice',
      title: active
        ? t('Simplified Chinese enabled', '已启用简体中文环境')
        : t('Simplified Chinese environment', '简体中文环境'),
      tone: active ? 'success' : 'info',
      text: t(
        'Simplified Chinese (China) · Beijing time · 24-hour clock',
        '简体中文（中国大陆） · 北京时间 · 24 小时制',
      ),
      actions: active
        ? []
        : [
            {
              id: 'apply-chinese',
              label: t('Apply and restart', '应用并重启'),
              destructive: true,
              confirm: t(
                'Switch ' +
                  device.name +
                  ' to Simplified Chinese, fix the time zone to Beijing and use a 24-hour clock? Restarting will interrupt running tasks.',
                '将 ' +
                  device.name +
                  ' 切换为简体中文，固定为北京时间并使用 24 小时制？模拟器将重启，当前任务会中断。',
              ),
            },
          ],
    })
  }
  blocks.push({
    type: 'buttons',
    actions: [
      {
        id: 'restart',
        destructive: true,
        icon: 'reload',
        label: t('Restart device', '重新启动设备'),
        confirm: t(
          'Restart ' + device.name + ' and interrupt its current tasks?',
          '重新启动 ' + device.name + ' 并中断当前任务？',
        ),
      },
    ],
  })
  return blocks
}

function missingAdb(adb, t) {
  return {
    type: 'notice',
    tone: 'warning',
    text:
      adb.error ||
      t('Install Platform Tools in SDK to use ADB.', '请先在「运行环境」中安装 ADB 平台工具。'),
  }
}

async function appBlocks(params, t, adb, host, quick = false) {
  const selected = targets(params)
  if (!selected.length)
    return [
      {
        type: 'empty',
        icon: 'phone',
        title: t('No Android devices open', '尚未打开 Android 设备'),
        description: t(
          'Start a virtual phone or connect an Android device to manage apps.',
          '启动虚拟手机或连接 Android 真机后即可管理应用。',
        ),
      },
    ]
  if (!adb.command) return [missingAdb(adb, t)]
  let devices
  try {
    devices = await connected(selected, t, host)
  } catch (error) {
    return [{ type: 'notice', tone: 'warning', text: error.message }]
  }
  const form = installForm(selected, devices, params, t)
  if (quick) return [form]
  if (selected.length > 1)
    return [
      form,
      {
        type: 'list',
        id: 'app-phones',
        title: t('Installed apps by device', '按设备管理应用'),
        rows: devices.map((device, i) => ({
          id: selected[i].serial,
          title: device.name,
          icon: 'phone',
          end: t('Manage apps', '管理应用'),
          actions: [
            {
              id: 'phone',
              label: t('Manage apps', '管理应用'),
              open: { view: 'manage', params: { ...singleTarget(selected[i]), nested: '1' } },
            },
          ],
        })),
      },
    ]
  const [device] = devices
  const [target] = selected
  if (params.app) {
    if (!(await apps(adb, target.serial, t)).includes(params.app))
      return [{ type: 'empty', title: t('App removed', '应用已移除') }]
    return [
      {
        type: 'fields',
        items: [
          { label: t('Device', '设备'), value: device.name },
          { label: t('Package', '应用包名'), value: params.app, mono: true },
        ],
      },
      { type: 'buttons', actions: appActions(params.app, device.name, t) },
    ]
  }
  const [list, settings] = await Promise.all([
    installedApps(adb, target, device, t),
    params.deviceId ? settingsBlocks(adb, target, device, t) : null,
  ])
  if (!settings) return [form, list]
  return [
    {
      type: 'tabs',
      id: 'phone',
      tabs: [
        { id: 'apps', icon: 'apps', label: t('Apps', '应用'), blocks: [form, list] },
        {
          id: 'settings',
          icon: 'settings',
          label: t('Device settings', '设备设置'),
          blocks: settings,
        },
      ],
    },
  ]
}

kettu.on('view.data', async ({ view, params, locale }) => {
  const t = translate(locale)
  if (params.review) return reviewPage(review(params.review), t)
  if (params.deviceId?.startsWith('avd:')) {
    return {
      blocks: [
        {
          type: 'notice',
          title: params.deviceId.slice(4),
          text: t(
            'Start this phone to manage apps. Disconnect it before renaming or deleting it in Manage Android.',
            '启动虚拟手机后即可管理应用。若要重命名或删除，请先断开连接，再打开「Android 管理」。',
          ),
        },
      ],
    }
  }
  if (params.deviceId || view === 'install') {
    const [adb, host] = await Promise.all([adbTool(t), devicesOnHost(t)])
    const blocks = await appBlocks(params, t, adb, host, view === 'install')
    if (params.app) return { scope: [t('App details', '应用详情')], blocks }
    const device = params.nested && host.find((item) => item.id === params.deviceId)
    return device ? { scope: [device.name], blocks } : { blocks }
  }
  if (view === 'connect') {
    const adb = await adbTool(t)
    return { blocks: adb.command ? connectBlocks(t) : [missingAdb(adb, t)] }
  }
  if (params.devicePanel && params.ready && avdName.test(params.ready))
    return readyPhone(params.ready, t, params.warning)
  if (creating) return createProgress(t)
  if (download?.active) return { blocks: downloadBlocks(t), refreshSeconds: 5 }
  const paths = await locations()
  const scan = scanForView(paths, t)
  const [phones, host] = await Promise.all([
    phoneTools(paths, t),
    devicesOnHost(t).catch(() => null),
  ])
  if (view === 'create' || params.rename || download) await scan.result
  // App enumeration can finish after the scan. Render the SDK tab from the same snapshot.
  const sdk = scan.ready
  const info = { ...phones, ...sdk }
  if (view === 'create') {
    const blocks = [...downloadBlocks(t, info.installed), ...createBlocks(info, t)]
    return params.nested ? { scope: [t('New virtual phone', '新建虚拟手机')], blocks } : { blocks }
  }
  if (params.rename) {
    const phone = phoneRows(info, params, host, t).find((row) => row.id === params.rename)
    if (phone?.actions?.some((action) => action.id === 'rename')) return renamePage(phone.id, t)
    return {
      blocks: [
        {
          type: 'empty',
          title: t(
            'This phone is unavailable. Check the phone list.',
            '这台虚拟手机已变更，请返回列表查看。',
          ),
        },
      ],
    }
  }
  const animations = await animationForm(info.adb, virtualTargets(params), t).catch((error) => [
    { type: 'notice', tone: 'warning', text: error.message },
  ])
  const tabs = [
    {
      id: 'avds',
      label: t('Virtual phones', '虚拟手机'),
      icon: 'phone',
      blocks: phoneBlocks(info, params, host, animations, t),
    },
    {
      id: 'apps',
      label: t('Apps', '应用'),
      icon: 'apps',
      blocks: await appBlocks(params, t, info.adb, host),
    },
    {
      id: 'connect',
      label: t('Connect', '连接'),
      icon: 'link',
      blocks: info.adb.command ? connectBlocks(t) : [missingAdb(info.adb, t)],
    },
    {
      id: 'sdk',
      label: t('SDK', '运行环境'),
      icon: 'tool',
      blocks: sdk
        ? sdkBlocks(info, t)
        : [
            {
              type: 'progress',
              since: scan.since,
              label: t('Checking Android SDK…', '正在检测 Android 运行环境…'),
            },
          ],
    },
  ]
  if (!info.emulator.command && !info.devices.length) tabs.unshift(tabs.pop())
  else if (params.apkPath) tabs.unshift(tabs.splice(1, 1)[0])
  return { blocks: [...downloadBlocks(t, info.installed), { type: 'tabs', id: 'android', tabs }] }
})

kettu.on('view.action', async ({ params, action, row, values, locale }) => {
  const t = translate(locale)
  const pending = params.review ? review(params.review) : null
  if (params.review) {
    if (pending?.status !== 'pending' || (action !== 'decline' && action !== pending.action))
      return { error: t('Request no longer available.', '请求已失效。') }
    if (action === 'decline') {
      pending.status = 'declined'
      return
    }
    pending.status = 'running'
    params = pending.params
    row = pending.row
    values = { name: pending.newName }
  }
  try {
    if (action === 'setup') {
      await kettu.call('system.open', 'https://developer.android.com/studio#command-tools')
      return
    }
    if (action === 'refresh') {
      sdkScan = null
      return
    }
    if (action === 'cancel' || action === 'accept') return await downloadAction(action, t)
    const result = await write(t, async () => {
      switch (action) {
        case 'dismiss':
          download = null
          return
        case 'catalog':
        case 'install-component':
        case 'remove-component':
          return sdkAction(action, row, t, pending)
        case 'create-avd': {
          const { warning } = await create(values, t)
          if (params.devicePanel) {
            const result = { devicePanel: '1', ready: values.name }
            if (warning) result.warning = warning
            return { open: { view: 'create', params: result } }
          }
          return {
            notice: warning
              ? t('Virtual phone created. ', '虚拟手机已创建。') + warning
              : t(
                  'Created. Open the virtual phone in Devices.',
                  '创建成功，请在设备面板打开虚拟手机。',
                ),
          }
        }
        case 'rename-avd':
        case 'delete-avd': {
          const name = action === 'rename-avd' ? params.rename : row
          const { devices, adb, avd } = await inspect(t)
          if (
            !devices.includes(name) ||
            Object.values(params).includes('avd:' + name) ||
            (pending && pending.command !== avd.command)
          )
            throw new Error(t('Refresh the virtual phone list.', '请刷新虚拟手机列表。'))
          await requireIdle(adb, t, name)
          if (action === 'rename-avd') {
            checkNewName(values.name, devices, t)
            await run(avd, ['move', 'avd', '--name', name, '--rename', values.name], t)
            if (params.devicePanel)
              return { open: { view: 'manage', params: { devicePanel: '1', ready: values.name } } }
            return { notice: t('Renamed to ', '已重命名为 ') + values.name }
          }
          await run(avd, ['delete', 'avd', '--name', name], t)
          return { notice: t('Deleted ', '已删除 ') + name }
        }
        case 'pair':
        case 'connect':
          return connect(action, values, t)
        case 'install-apk':
          return install(targets(params), values, t)
        case 'set-animations':
          return setAnimations(params, values.duration, t)
        case 'apply-chinese':
        case 'restart':
        case 'clear-app':
        case 'uninstall': {
          const selected = targets(params)
          if (selected.length !== 1) throw new Error(t('Select one phone.', '请选择一台手机。'))
          const app = params.app ?? row
          if (row !== undefined && row !== app)
            throw new Error(t('Refresh the app list.', '请刷新应用列表。'))
          const adb = await adbTool(t)
          if (action === 'apply-chinese') {
            await applyChinese(adb, selected[0], t)
            refreshPhones()
            return {
              notice: t(
                'Restarting. Reconnect in Devices when the phone is ready.',
                '正在重启，开机后可在设备面板重新连接。',
              ),
            }
          }
          const [{ command, user }] = await checkedPhones(adb, selected, t, action !== 'restart')
          if (pending && (user !== pending.user || command.transport !== pending.transport))
            throw new Error(t('The phone or Android user changed.', '手机或 Android 用户已变更。'))
          if (action === 'restart') {
            await connected(selected, t)
            await command(['reboot'])
            refreshPhones()
            return { notice: t('Restarting ', '正在重启 ') + selected[0].serial }
          }
          await requireUserApp(command, user, app, t)
          const [activeUser] = await Promise.all([currentUser(command, t), connected(selected, t)])
          if (activeUser !== user) throw new Error(t('Refresh the app list.', '请刷新应用列表。'))
          const clear = action === 'clear-app'
          const args = ['shell', 'pm', clear ? 'clear' : 'uninstall', '--user', user, app]
          const output = await command(args, { timeoutMs: 60000 })
          if (!/^Success\s*$/m.test(output))
            throw new Error(output || t('App operation failed.', '应用操作失败。'))
          refreshPhones()
          return {
            notice:
              (clear ? t('Cleared data for ', '已清除应用数据 ') : t('Uninstalled ', '已卸载 ')) +
              app,
          }
        }
        default:
          throw new Error(t('Unknown action.', '未知操作。'))
      }
    })
    if (pending) {
      pending.status = action === 'install-component' ? 'download_started' : 'completed'
      if (action === 'install-component') return { open: { view: 'manage' } }
    }
    return result
  } catch (error) {
    if (pending) pending.status = 'failed'
    return { error: String(error.message || error).slice(0, 300) }
  }
})
