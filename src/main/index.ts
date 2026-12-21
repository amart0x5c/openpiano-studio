import { Updater } from './update/service'
import { prepareWorkspace, finishWorkspace } from './update/workspace'
import { startHelper } from './update/launch'
import { accept, cleanup } from './update/transaction'
import { updatesDir, safePath } from './update/files'
import { ModelStore } from './models'
import { Assistant } from './assistant'
import { ProviderKeyFiles } from './providerKeys'
import { Providers } from './providers'
import { app, BrowserWindow, ipcMain, dialog, shell, session, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library } from './storage'
import { Recognizer } from './recognition'
import type { StudioInfo } from '../shared/studio'

const here = dirname(fileURLToPath(import.meta.url))
const base = app.isPackaged ? dirname(process.execPath) : join(app.getAppPath(), '.studio')
const smoke = process.argv.includes('--studio-smoke')
// A repeatable test profile lets the credential test restart the entire process.
const smokeId = app.commandLine.getSwitchValue('studio-smoke-id')
const profileId = /^[a-f0-9-]{36}$/.test(smokeId) ? smokeId : process.pid
const root = smoke ? join(base, 'Temp', 'Smoke-' + profileId) : base
const folder = (name: string) => {
  const path = join(root, name)
  mkdirSync(path, { recursive: true })
  return path
}
// Configure Chromium before the first session, including subprocess temp files.
const temp = folder('Temp')
process.env.TEMP = process.env.TMP = process.env.TMPDIR = temp
app.setPath('temp', temp)
app.setPath('userData', folder('Runtime'))
app.setPath('sessionData', folder('Runtime/Session'))
app.setPath('crashDumps', folder('Logs/Crashes'))
app.setAppLogsPath(folder('Logs'))
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
const portable = app.isPackaged && !smoke
let library: Library
const engine = new Recognizer(base, !app.isPackaged)
const devURL = !app.isPackaged && process.env.ELECTRON_RENDERER_URL

function componentSize(component: string) {
  if (!app.isPackaged) return
  try {
    const files: { component: string; bytes: number }[] = JSON.parse(
      readFileSync(join(base, 'components.json'), 'utf8'),
    ).files
    return files
      .filter((f) => f.component === component)
      .reduce((total, file) => total + file.bytes, 0)
  } catch {
    return undefined
  }
}

function info(): StudioInfo {
  return {
    root,
    workspace: library.directory,
    engine: engine.available,
    enginePath: engine.directory,
    assistantPath: join(base, 'Components', 'Assistant'),
    assistantBytes: componentSize('assistant'),
    engineBytes: componentSize('recognition'),
    fingeringPath: engine.fingeringPath,
    fingeringBytes: componentSize('fingering'),
    locale: app.getLocale(),
    version: app.getVersion(),
  }
}

app.whenReady().then(async () => {
  if (portable && !app.requestSingleInstanceLock()) {
    app.quit()
    return
  }
  let trial = false
  try {
    const pointer = join(root, 'workspace.json')
    const workspace = existsSync(pointer)
      ? resolve(root, JSON.parse(readFileSync(pointer, 'utf8')).path)
      : join(root, 'Data')
    if (portable && existsSync(join(root, 'Updates'))) {
      const dir = updatesDir(root, workspace)
      const pending = safePath(dir, 'pending.json')
      if (existsSync(pending)) {
        const record = JSON.parse(readFileSync(pending, 'utf8'))
        let owner = false
        try {
          process.kill(record.owner, 0)
          owner = true
        } catch {
          /* interrupted install */
        }
        trial =
          owner && process.argv.includes('--update-trial') && record.target === app.getVersion()
        if (!trial) {
          if (!owner) await startHelper(base, workspace, app.getVersion())
          app.quit()
          return
        }
      } else {
        if (existsSync(safePath(dir, 'accepted.json'))) finishWorkspace(workspace, true)
        await cleanup(base, workspace).catch(() => {})
        try {
          rmSync(safePath(dir, 'helper'), { recursive: true, force: true })
        } catch {
          /* A previous helper may still be exiting. */
        }
      }
    }
    prepareWorkspace(workspace, trial)
    library = new Library(root)
  } catch {
    if (!trial)
      dialog.showErrorBox(
        'OpenPiano Studio',
        app.getLocale().startsWith('uk')
          ? 'Не вдалося відкрити робочу папку. Перевірте доступ до неї та версію програми.'
          : 'Cannot open the workspace. Check folder access and make sure the app is up to date.',
      )
    app.quit()
    return
  }
  app.setAppUserModelId('OpenPiano.Studio')
  const win = new BrowserWindow({
    icon: join(app.getAppPath(), app.isPackaged ? 'studio.ico' : 'src/main/studio.ico'),
    title: 'OpenPiano Studio',
    width: 1360,
    height: 920,
    minWidth: 900,
    minHeight: 660,
    autoHideMenuBar: true,
    backgroundColor: '#f6f6f9',
    show: false,
    webPreferences: {
      backgroundThrottling: !smoke,
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.setMenu(null)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  // Chromium asks for the combined MIDI permission even for sysex:false.
  // Only the studio's own main frame requests access. No outputs are opened.
  const midiPermission = (name: string) => name === 'midi' || name === 'midiSysex'
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission, _origin, details) =>
      contents === win.webContents &&
      (midiPermission(permission) || (permission === 'media' && details.mediaType === 'audio')),
  )
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(
      contents === win.webContents &&
        details.isMainFrame &&
        (midiPermission(permission) ||
          (permission === 'media' &&
            'mediaTypes' in details &&
            details.mediaTypes?.length === 1 &&
            details.mediaTypes[0] === 'audio')),
    ),
  )
  if (!devURL)
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (_, cb) => cb({ cancel: true }),
    )
  const store = new ModelStore(
    root,
    join(base, 'Components', 'Assistant', 'llama-server.exe'),
    (state) => {
      if (!win.isDestroyed()) win.webContents.send('ai:status', state)
    },
    () => assistant.close(),
  )
  // Enable persistence on Windows only. Never use a plaintext fallback.
  const keys = new ProviderKeyFiles(
    join(app.getPath('userData'), 'ProviderKeys'),
    process.platform === 'win32' ? safeStorage : undefined,
  )
  const assistant: Assistant = new Assistant(store, new Providers(keys))
  ipcMain.handle('ai:preference', (_, key, value) => {
    store.preference(key, value)
    if (!store.status.enabled) assistant.providers.cancelProbes()
    if (!value && (key === 'chatEnabled' || key === 'reviewEnabled'))
      assistant.stopRole(key === 'chatEnabled')
  })
  ipcMain.handle('ai:status', () => store.snapshot())
  ipcMain.handle('ai:manage', async (_, action, id) => {
    if (action === 'folder') {
      await shell.openPath(store.folder)
      return
    }
    await store.manage(action, id)
  })
  ipcMain.handle('ai:provider', (_, action, route, key, remember) =>
    !store.status.enabled && (action === 'load' || action === 'list')
      ? { problem: 'noAccess' }
      : assistant.providers.manage(action, route, key, remember),
  )
  ipcMain.handle('ai:ask', (_, q) => assistant.ask(q))
  ipcMain.handle('ai:stop', (_, id) => assistant.stop(id))
  ipcMain.handle('library:review', (_, id, data) => library.reviewLog(id, data))
  win.on('closed', () => {
    store.cancel()
    assistant.close()
  })
  win.webContents.on('render-process-gone', () => assistant.close())
  const updater = new Updater(
    root,
    app.getVersion(),
    () => library.directory,
    (state) => {
      if (!win.isDestroyed()) win.webContents.send('update:status', state)
    },
    () => win.close(),
    portable,
  )
  ipcMain.handle('update', (_, action) => updater.action(action))
  ipcMain.once('studio:ready', () => {
    if (trial) accept(base, library.directory)
    if (portable && updater.state.automatic && updater.state.phase === 'idle')
      void updater.action('check')
  })
  ipcMain.handle('studio:info', info)
  ipcMain.handle('library:journal', () => library.journal())
  ipcMain.handle('library:favorite', (_, id, enabled) => library.favorite(id, enabled))
  ipcMain.handle('library:exercise', (_, item, remove) => library.exercise(item, remove))
  ipcMain.handle('library:record', (_, id, seconds, bar) => library.record(id, seconds, bar))
  ipcMain.handle('library:list', () => library.list())
  ipcMain.handle('library:rename', (_, id, title) => library.renamePiece(id, title))
  ipcMain.handle('library:remove', (_, id) => library.remove(id))
  ipcMain.handle('library:save', (_, piece, scanFingering) => library.save(piece, scanFingering))
  ipcMain.handle('library:load', (_, id) => library.load(id))
  ipcMain.handle('library:printed', (_, id, action) =>
    library.printedFingering(id, (pages) => engine.readDigits(pages), action),
  )
  ipcMain.handle('fingering', (_, keys) => engine.fingering(keys))
  ipcMain.handle('recognize', (_, image) => engine.recognize(image))
  ipcMain.handle('recognize:cancel', () => engine.cancel())
  const repository = 'https://github.com/amart0x5c/openpiano-studio'
  const links = new Map([
    ['repository', repository],
    ['releases', repository + '/releases'],
    ['issues', repository + '/issues'],
    ['amart0x5c', 'https://github.com/amart0x5c'],
    ['hex-wave-ai', 'https://github.com/hex-wave-ai'],
  ])
  ipcMain.handle('project-link', (_, key) => {
    const url = links.get(key)
    if (!url) throw new Error('Unknown project link')
    return shell.openExternal(url)
  })
  ipcMain.handle('open-folder', async (_, which) => {
    const error = await shell.openPath(
      which === 'workspace'
        ? library.directory
        : which === 'engine'
          ? engine.directory
          : which === 'assistant'
            ? join(base, 'Components', 'Assistant')
            : which === 'fingering'
              ? engine.fingeringPath
              : root,
    )
    if (error) throw new Error('Folder unavailable')
  })
  ipcMain.handle('choose-workspace', async () => {
    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
    })
    if (!result.canceled && result.filePaths[0]) await library.use(result.filePaths[0])
    return info()
  })
  win.once('ready-to-show', () => (smoke ? win.showInactive() : win.show()))
  win.webContents.on('render-process-gone', () => {
    engine.stopFingering()
    void engine.cancel()
  })
  if (devURL) await win.loadURL(devURL)
  else await win.loadFile(join(here, '../renderer/index.html'))
})
app.on('window-all-closed', () => {
  engine.stopFingering()
  void engine.cancel().finally(() => app.quit())
})
