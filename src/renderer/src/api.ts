// Accès au moteur depuis l'interface. Chaque appel renvoie une promesse ;
// en cas d'erreur, le message (en français) est levé comme exception.

import type { Api, Channel } from '@shared/api'
import type { EngineEvent } from '@shared/types'

interface Bridge {
  invoke: (channel: string, ...args: unknown[]) => Promise<{ ok: true; value: unknown } | { ok: false; error: string }>
  onEvent: (cb: (e: EngineEvent) => void) => () => void
}

declare global {
  interface Window {
    bridge: Bridge
  }
}

export const api = new Proxy({} as Api, {
  get:
    (_t, channel: string) =>
    async (...args: unknown[]) => {
      const r = await window.bridge.invoke(channel as Channel, ...args)
      if (!r.ok) throw new Error(r.error)
      return r.value
    }
})

export const onEngineEvent = (cb: (e: EngineEvent) => void) => window.bridge.onEvent(cb)
