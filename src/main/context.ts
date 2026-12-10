// État partagé du moteur : la base ouverte et l'envoi d'événements vers l'interface.

import type { EngineEvent } from '../shared/types'
import type { DB } from './db'

let database: DB | null = null
let emitter: (e: EngineEvent) => void = () => {}

export function setDb(db: DB): void {
  database = db
}

export function db(): DB {
  if (!database) throw new Error('Base de données non ouverte')
  return database
}

export function setEmitter(fn: (e: EngineEvent) => void): void {
  emitter = fn
}

export function emit(e: EngineEvent): void {
  emitter(e)
}
