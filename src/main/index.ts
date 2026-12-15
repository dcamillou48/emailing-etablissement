// Point d'entrée du logiciel (processus principal Electron).

import { app, BrowserWindow, dialog, shell } from 'electron'
import { join } from 'node:path'
import { emit, setDb, setEmitter } from './context'
import { log, openDatabase } from './db'
import { startInboxPolling } from './inbox'
import { registerIpc } from './ipc'
import { loadOrCreateDbKey } from './keys'
import { checkOutlook, setBridgeDir, shutdownOutlookBridge } from './outlook'
import { resumeOnStartup } from './sender'

let win: BrowserWindow | null = null

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1000,
    minHeight: 640,
    title: 'E-mailing établissement',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.once('ready-to-show', () => win?.show())

  // Les liens s'ouvrent dans le navigateur, jamais dans le logiciel.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:|^mailto:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win?.webContents.getURL()) e.preventDefault()
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    try {
      const { key } = loadOrCreateDbKey()
      const db = openDatabase(join(app.getPath('userData'), 'emailing.db'), key)
      setDb(db)
      log(db, 'Démarrage du logiciel', `version ${app.getVersion()}`)
      setBridgeDir(app.getPath('userData'))
      setEmitter((e) => win?.webContents.send('engine:event', e))
      registerIpc(key)
    } catch (e) {
      dialog.showErrorBox(
        'Impossible d’ouvrir la base de données',
        `${(e as Error).message}\n\nLe logiciel va se fermer. Aucune donnée n'a été modifiée.`
      )
      app.quit()
      return
    }

    createWindow()

    // Vérification d'Outlook, reprise des envois interrompus et relève automatique des boîtes.
    setTimeout(() => {
      void checkOutlook().then((s) => {
        emit({ type: 'outlook', status: s })
        return resumeOnStartup()
      }).catch((e) =>
        emit({ type: 'engine', level: 'warning', message: `Reprise des envois : ${(e as Error).message}` })
      )
    }, 2000)
    startInboxPolling()
  })

  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => shutdownOutlookBridge())
}
