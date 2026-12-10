// Pont sécurisé entre l'interface et le moteur : l'interface n'a accès qu'à ces deux fonctions.

import { contextBridge, ipcRenderer } from 'electron'
import type { EngineEvent } from '../shared/types'

contextBridge.exposeInMainWorld('bridge', {
  invoke: (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args),
  onEvent: (cb: (e: EngineEvent) => void) => {
    const listener = (_: unknown, e: EngineEvent) => cb(e)
    ipcRenderer.on('engine:event', listener)
    return () => ipcRenderer.removeListener('engine:event', listener)
  }
})
