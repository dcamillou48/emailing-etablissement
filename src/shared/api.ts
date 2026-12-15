// Liste de toutes les actions que l'interface peut demander au moteur.
// Chaque clé est un canal IPC ; le moteur les implémente dans src/main/ipc.ts.

import type {
  Campaign,
  CampaignSummary,
  Contact,
  ContactQuery,
  Dashboard,
  DomainCheck,
  Entity,
  ImportMapping,
  ImportPreview,
  ImportResult,
  InboxResult,
  JournalCheck,
  JournalEntry,
  OutlookStatus,
  SendRow,
  Settings
} from './types'

export interface Handlers {
  /** Dernier état connu d'Outlook (sans le réveiller). */
  'outlook:status': () => OutlookStatus
  /** Vérifie Outlook maintenant (l'ouvre s'il est fermé). */
  'outlook:check': () => OutlookStatus

  'settings:get': () => Settings
  'settings:save': (s: Partial<Settings>) => Settings
  'settings:recoveryKey': () => string | null

  'entities:list': () => Entity[]
  'entities:save': (e: Omit<Entity, 'id'> & { id?: number }) => Entity
  'entities:remove': (id: number) => void
  'entities:checkDomain': (id: number) => DomainCheck

  'contacts:list': (q: ContactQuery) => { rows: Contact[]; total: number }
  'contacts:classes': () => string[]
  'contacts:remove': (id: number) => void
  'contacts:reactivate': (id: number) => void

  'import:pick': () => ImportPreview | null
  'import:run': (token: string, mapping: ImportMapping) => ImportResult
  'import:cancel': (token: string) => void

  'campaigns:list': () => CampaignSummary[]
  'campaigns:get': (id: number) => CampaignSummary
  'campaigns:save': (c: Partial<Campaign> & { id?: number }) => Campaign
  'campaigns:remove': (id: number) => void
  'campaigns:duplicate': (id: number) => Campaign
  'campaigns:preview': (c: Partial<Campaign>) => { html: string; text: string; recipients: number }
  'campaigns:sends': (id: number) => SendRow[]
  'campaigns:sendTest': (id: number, address: string) => void
  'campaigns:start': (id: number) => CampaignSummary
  'campaigns:pause': (id: number) => CampaignSummary
  'campaigns:resume': (id: number) => CampaignSummary

  'inbox:check': () => InboxResult

  'dashboard:get': () => Dashboard

  'journal:list': () => JournalEntry[]
  'journal:verify': () => JournalCheck
}

export type Channel = keyof Handlers

/** Version « asynchrone » de l'API, telle que l'interface la voit. */
export type Api = {
  [K in Channel]: (...args: Parameters<Handlers[K]>) => Promise<Awaited<ReturnType<Handlers[K]>>>
}
