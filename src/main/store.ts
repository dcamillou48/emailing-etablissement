// Lecture et écriture des entités, contacts et campagnes dans la base.

import type {
  Campaign,
  CampaignProgress,
  CampaignSummary,
  Contact,
  ContactQuery,
  Entity,
  SendRow,
  Settings
} from '../shared/types'
import { type DB, getSetting, log, setSetting } from './db'
import { newUnsubCode, normalizeEmail } from './content'

// ---------------------------------------------------------------------------
// Réglages

export const DEFAULT_SETTINGS: Settings = {
  ratePerMinute: 25,
  dailyCap: 9000,
  listUnsubscribeHeader: true,
  recoveryKeyAcknowledged: false
}

export function readSettings(db: DB): Settings {
  const raw = getSetting(db, 'settings')
  const s = { ...DEFAULT_SETTINGS, ...(raw ? (JSON.parse(raw) as Partial<Settings>) : {}) }
  // Anciens réglages de la connexion Microsoft Graph (version 0.1), devenus inutiles avec Outlook.
  for (const k of ['tenantId', 'clientId']) delete (s as Record<string, unknown>)[k]
  return s
}

export function writeSettings(db: DB, patch: Partial<Settings>): Settings {
  const next = { ...readSettings(db), ...patch }
  next.ratePerMinute = Math.min(Math.max(Math.round(next.ratePerMinute), 1), 30)
  next.dailyCap = Math.min(Math.max(Math.round(next.dailyCap), 1), 10000)
  setSetting(db, 'settings', JSON.stringify(next))
  return next
}

// ---------------------------------------------------------------------------
// Entités expéditrices

interface EntityRow {
  id: number
  name: string
  mailbox: string
  sender_name: string
  footer: string
}

const toEntity = (r: EntityRow): Entity => ({
  id: r.id,
  name: r.name,
  mailbox: r.mailbox,
  senderName: r.sender_name,
  footer: r.footer
})

export function listEntities(db: DB): Entity[] {
  return (db.prepare('SELECT * FROM entities ORDER BY name').all() as EntityRow[]).map(toEntity)
}

export function getEntity(db: DB, id: number): Entity | null {
  const r = db.prepare('SELECT * FROM entities WHERE id = ?').get(id) as EntityRow | undefined
  return r ? toEntity(r) : null
}

export function saveEntity(db: DB, e: Omit<Entity, 'id'> & { id?: number }): Entity {
  const mailbox = normalizeEmail(e.mailbox)
  if (!mailbox) throw new Error("L'adresse de la boîte d'envoi n'est pas une adresse e-mail valide.")
  if (!e.name.trim()) throw new Error("Donnez un nom à l'entité.")
  if (e.id) {
    db.prepare('UPDATE entities SET name=?, mailbox=?, sender_name=?, footer=? WHERE id=?').run(
      e.name.trim(),
      mailbox,
      e.senderName.trim(),
      e.footer,
      e.id
    )
    log(db, 'Entité modifiée', `${e.name} <${mailbox}>`)
    return getEntity(db, e.id)!
  }
  const r = db
    .prepare('INSERT INTO entities(name, mailbox, sender_name, footer) VALUES (?,?,?,?)')
    .run(e.name.trim(), mailbox, e.senderName.trim(), e.footer)
  log(db, 'Entité créée', `${e.name} <${mailbox}>`)
  return getEntity(db, Number(r.lastInsertRowid))!
}

export function removeEntity(db: DB, id: number): void {
  const e = getEntity(db, id)
  const running = db
    .prepare(`SELECT count(*) n FROM campaigns WHERE entity_id = ? AND status IN ('en_cours','en_pause')`)
    .get(id) as { n: number }
  if (running.n > 0) throw new Error('Cette entité a une campagne en cours : terminez-la avant de la supprimer.')
  db.prepare('DELETE FROM entities WHERE id = ?').run(id)
  if (e) log(db, 'Entité supprimée', e.name)
}

// ---------------------------------------------------------------------------
// Contacts

interface ContactRow {
  id: number
  email: string
  first_name: string
  last_name: string
  classe: string
  status: 'actif' | 'rebond'
  soft_bounces: number
  unsub_code: string
  created_at: string
  unsubs: string | null
}

export function listContacts(db: DB, q: ContactQuery): { rows: Contact[]; total: number } {
  const where: string[] = []
  const args: unknown[] = []
  if (q.search?.trim()) {
    where.push('(c.email LIKE ? OR c.first_name LIKE ? OR c.last_name LIKE ?)')
    const s = `%${q.search.trim()}%`
    args.push(s, s, s)
  }
  if (q.classe) {
    where.push('c.classe = ?')
    args.push(q.classe)
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = (db.prepare(`SELECT count(*) n FROM contacts c ${w}`).get(...args) as { n: number }).n
  const rows = db
    .prepare(
      `SELECT c.*, (SELECT group_concat(e.name, ', ') FROM unsubscribes u JOIN entities e ON e.id = u.entity_id
                    WHERE u.contact_id = c.id) AS unsubs
       FROM contacts c ${w} ORDER BY c.last_name, c.first_name LIMIT 500`
    )
    .all(...args) as ContactRow[]
  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      email: r.email,
      firstName: r.first_name,
      lastName: r.last_name,
      classe: r.classe,
      status: r.status,
      softBounces: r.soft_bounces,
      unsubscribedFrom: r.unsubs ? r.unsubs.split(', ') : [],
      createdAt: r.created_at
    }))
  }
}

export function listClasses(db: DB): string[] {
  return (
    db.prepare(`SELECT DISTINCT classe FROM contacts WHERE classe <> '' ORDER BY classe`).all() as {
      classe: string
    }[]
  ).map((r) => r.classe)
}

/** Effacement définitif (droit à l'effacement) : la trace garde seulement le fait, pas l'adresse. */
export function removeContact(db: DB, id: number): void {
  db.transaction(() => {
    db.prepare(`UPDATE sends SET email = '(effacé)' WHERE contact_id = ?`).run(id)
    db.prepare('DELETE FROM contacts WHERE id = ?').run(id)
    log(db, 'Contact effacé', `contact n°${id}`)
  })()
}

export function reactivateContact(db: DB, id: number): void {
  db.prepare(`UPDATE contacts SET status='actif', soft_bounces=0, updated_at=datetime('now') WHERE id=?`).run(id)
  log(db, 'Contact réactivé', `contact n°${id}`)
}

export interface UpsertContact {
  email: string
  firstName: string
  lastName: string
  classe: string
}

/** Ajoute ou met à jour un contact (par adresse e-mail). Retourne 'added' ou 'updated'. */
export function upsertContact(db: DB, c: UpsertContact): 'added' | 'updated' {
  const existing = db.prepare('SELECT id FROM contacts WHERE email = ?').get(c.email) as
    | { id: number }
    | undefined
  if (existing) {
    db.prepare(
      `UPDATE contacts SET first_name = coalesce(nullif(?, ''), first_name),
                           last_name  = coalesce(nullif(?, ''), last_name),
                           classe     = coalesce(nullif(?, ''), classe),
                           updated_at = datetime('now')
       WHERE id = ?`
    ).run(c.firstName, c.lastName, c.classe, existing.id)
    return 'updated'
  }
  for (;;) {
    try {
      db.prepare(
        'INSERT INTO contacts(email, first_name, last_name, classe, unsub_code) VALUES (?,?,?,?,?)'
      ).run(c.email, c.firstName, c.lastName, c.classe, newUnsubCode())
      return 'added'
    } catch (e) {
      // Collision (extrêmement improbable) sur le code de désinscription : on retire un code.
      if (!String(e).includes('unsub_code')) throw e
    }
  }
}

// ---------------------------------------------------------------------------
// Campagnes

interface CampaignRow {
  id: number
  entity_id: number | null
  name: string
  subject: string
  body: string
  body_format: 'texte' | 'html'
  kind: 'essentiel' | 'non_essentiel'
  target_classe: string
  status: Campaign['status']
  created_at: string
  started_at: string | null
  finished_at: string | null
  entity_name: string | null
}

const toCampaign = (r: CampaignRow): Campaign => ({
  id: r.id,
  entityId: r.entity_id,
  name: r.name,
  subject: r.subject,
  body: r.body,
  bodyFormat: r.body_format,
  kind: r.kind,
  targetClasse: r.target_classe,
  status: r.status,
  createdAt: r.created_at,
  startedAt: r.started_at,
  finishedAt: r.finished_at
})

export function campaignProgress(db: DB, id: number): CampaignProgress {
  const rows = db.prepare('SELECT status, count(*) n FROM sends WHERE campaign_id = ? GROUP BY status').all(id) as {
    status: string
    n: number
  }[]
  const p: CampaignProgress = { total: 0, aEnvoyer: 0, enCours: 0, envoye: 0, echec: 0, rebond: 0 }
  for (const r of rows) {
    p.total += r.n
    if (r.status === 'a_envoyer') p.aEnvoyer = r.n
    if (r.status === 'en_cours') p.enCours = r.n
    if (r.status === 'envoye') p.envoye = r.n
    if (r.status === 'echec') p.echec = r.n
    if (r.status === 'rebond') p.rebond = r.n
  }
  return p
}

const CAMPAIGN_SELECT = `SELECT c.*, e.name AS entity_name FROM campaigns c LEFT JOIN entities e ON e.id = c.entity_id`

export function listCampaigns(db: DB): CampaignSummary[] {
  return (db.prepare(`${CAMPAIGN_SELECT} ORDER BY c.id DESC`).all() as CampaignRow[]).map((r) => ({
    ...toCampaign(r),
    entityName: r.entity_name,
    progress: campaignProgress(db, r.id)
  }))
}

export function getCampaign(db: DB, id: number): CampaignSummary {
  const r = db.prepare(`${CAMPAIGN_SELECT} WHERE c.id = ?`).get(id) as CampaignRow | undefined
  if (!r) throw new Error('Campagne introuvable')
  return { ...toCampaign(r), entityName: r.entity_name, progress: campaignProgress(db, id) }
}

export function saveCampaign(db: DB, c: Partial<Campaign> & { id?: number }): Campaign {
  if (c.id) {
    const cur = getCampaign(db, c.id)
    if (cur.status !== 'brouillon') throw new Error('Une campagne déjà lancée ne peut plus être modifiée.')
    const n = { ...cur, ...c }
    db.prepare(
      `UPDATE campaigns SET entity_id=?, name=?, subject=?, body=?, body_format=?, kind=?, target_classe=? WHERE id=?`
    ).run(n.entityId, n.name, n.subject, n.body, n.bodyFormat, n.kind, n.targetClasse, c.id)
    return getCampaign(db, c.id)
  }
  const r = db
    .prepare(
      `INSERT INTO campaigns(entity_id, name, subject, body, body_format, kind, target_classe) VALUES (?,?,?,?,?,?,?)`
    )
    .run(
      c.entityId ?? null,
      c.name?.trim() || 'Nouvelle campagne',
      c.subject ?? '',
      c.body ?? '',
      c.bodyFormat ?? 'texte',
      c.kind ?? 'non_essentiel',
      c.targetClasse ?? ''
    )
  return getCampaign(db, Number(r.lastInsertRowid))
}

export function duplicateCampaign(db: DB, id: number): Campaign {
  const c = getCampaign(db, id)
  return saveCampaign(db, {
    entityId: c.entityId,
    name: `${c.name} (copie)`,
    subject: c.subject,
    body: c.body,
    bodyFormat: c.bodyFormat,
    kind: c.kind,
    targetClasse: c.targetClasse
  })
}

export function removeCampaign(db: DB, id: number): void {
  const c = getCampaign(db, id)
  if (c.status === 'en_cours') throw new Error("Mettez d'abord la campagne en pause.")
  db.prepare('DELETE FROM campaigns WHERE id = ?').run(id)
  log(db, 'Campagne supprimée', c.name)
}

/** Contacts qui recevront la campagne : actifs, de la classe visée, et non désinscrits si l'envoi est « non essentiel ». */
export function recipientsQuery(c: Pick<Campaign, 'entityId' | 'kind' | 'targetClasse'>): {
  sql: string
  args: unknown[]
} {
  const where = [`c.status = 'actif'`]
  const args: unknown[] = []
  if (c.targetClasse) {
    where.push('c.classe = ?')
    args.push(c.targetClasse)
  }
  if (c.kind === 'non_essentiel') {
    where.push('NOT EXISTS (SELECT 1 FROM unsubscribes u WHERE u.contact_id = c.id AND u.entity_id = ?)')
    args.push(c.entityId ?? -1)
  }
  return { sql: `FROM contacts c WHERE ${where.join(' AND ')}`, args }
}

export function countRecipients(db: DB, c: Pick<Campaign, 'entityId' | 'kind' | 'targetClasse'>): number {
  const q = recipientsQuery(c)
  return (db.prepare(`SELECT count(*) n ${q.sql}`).get(...q.args) as { n: number }).n
}

export function listSends(db: DB, campaignId: number): SendRow[] {
  return (
    db
      .prepare(
        `SELECT email, status, error, sent_at FROM sends WHERE campaign_id = ?
         ORDER BY CASE status WHEN 'echec' THEN 0 WHEN 'rebond' THEN 1 ELSE 2 END, id LIMIT 2000`
      )
      .all(campaignId) as { email: string; status: string; error: string | null; sent_at: string | null }[]
  ).map((r) => ({ email: r.email, status: r.status, error: r.error, sentAt: r.sent_at }))
}
