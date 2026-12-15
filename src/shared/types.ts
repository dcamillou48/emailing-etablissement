// Types partagés entre le moteur (processus principal) et l'interface.

export interface OutlookStatus {
  /** Outlook classique répond sur ce poste. */
  available: boolean
  /** Compte principal d'Outlook (celui de la personne connectée). */
  account: { username: string; name: string } | null
  /** Adresses des comptes configurés dans Outlook (en minuscules). */
  accounts: string[]
  /** Explication si Outlook n'est pas utilisable. */
  problem: string | null
}

export interface Settings {
  /** E-mails envoyés par minute et par boîte (Microsoft autorise 30). */
  ratePerMinute: number
  /** Plafond de destinataires par boîte sur 24 heures glissantes (Microsoft autorise 10 000). */
  dailyCap: number
  /** Ajouter l'en-tête List-Unsubscribe (à valider pendant le prototype). */
  listUnsubscribeHeader: boolean
  /** La clé de secours a été montrée et notée. */
  recoveryKeyAcknowledged: boolean
}

export interface Entity {
  id: number
  name: string
  /** Adresse d'envoi : votre compte Outlook ou une boîte partagée, ex. vie-scolaire@etablissement.fr */
  mailbox: string
  senderName: string
  /** Texte du pied de page (adresse, mentions). */
  footer: string
}

export interface DomainCheck {
  domain: string
  spf: { ok: boolean; detail: string }
  dkim: { ok: boolean; detail: string }
  dmarc: { ok: boolean; detail: string }
}

export type ContactStatus = 'actif' | 'rebond'

export interface Contact {
  id: number
  email: string
  firstName: string
  lastName: string
  classe: string
  status: ContactStatus
  softBounces: number
  /** Entités pour lesquelles le contact s'est désinscrit. */
  unsubscribedFrom: string[]
  createdAt: string
}

export interface ContactQuery {
  search?: string
  classe?: string
}

export interface ImportPreview {
  token: string
  fileName: string
  headers: string[]
  sample: string[][]
  rowCount: number
  /** Colonnes qui ressemblent à des données sensibles : elles ne seront jamais importées. */
  sensitive: string[]
  guess: ImportMapping
}

export interface ImportMapping {
  email: string | null
  firstName: string | null
  lastName: string | null
  classe: string | null
}

export interface ImportResult {
  added: number
  updated: number
  invalid: number
  duplicatesInFile: number
}

export type CampaignKind = 'essentiel' | 'non_essentiel'
export type CampaignStatus = 'brouillon' | 'en_cours' | 'en_pause' | 'terminee'
export type BodyFormat = 'texte' | 'html'

export interface Campaign {
  id: number
  entityId: number | null
  name: string
  subject: string
  body: string
  bodyFormat: BodyFormat
  kind: CampaignKind
  /** Classe ciblée ; vide = tous les contacts. */
  targetClasse: string
  status: CampaignStatus
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

export interface CampaignProgress {
  total: number
  aEnvoyer: number
  enCours: number
  envoye: number
  echec: number
  rebond: number
}

export interface CampaignSummary extends Campaign {
  entityName: string | null
  progress: CampaignProgress
}

export interface SendRow {
  email: string
  status: string
  error: string | null
  sentAt: string | null
}

export interface InboxResult {
  unsubscribes: number
  hardBounces: number
  softBounces: number
  replies: number
  errors: string[]
}

export interface Dashboard {
  contacts: number
  activeContacts: number
  bouncedContacts: number
  unsubscribes: number
  entities: number
  campaigns: number
  sentLast30Days: number
  repliesToRead: number
  quotas: { mailbox: string; used24h: number; cap: number }[]
  running: CampaignSummary[]
  recent: CampaignSummary[]
}

export interface JournalEntry {
  id: number
  at: string
  action: string
  detail: string
}

export interface JournalCheck {
  ok: boolean
  entries: number
  brokenAt: number | null
}

/** Événements poussés par le moteur vers l'interface. */
export type EngineEvent =
  | { type: 'progress'; campaignId: number }
  | { type: 'engine'; message: string; level: 'info' | 'warning' | 'error' }
  | { type: 'outlook'; status: OutlookStatus }
