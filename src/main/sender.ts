// Moteur d'envoi : un e-mail par destinataire, au rythme réglé (25/min par défaut),
// avec reprise après coupure sans doublon.
//
// Chaque e-mail personnalisé est remis à Outlook classique, qui l'envoie avec le compte
// de l'établissement déjà configuré sur le poste. Une référence unique est cachée dans
// l'e-mail : au redémarrage, une ligne restée « en cours » est recherchée dans la boîte
// d'envoi et les éléments envoyés d'Outlook ; si elle y est, elle est marquée envoyée,
// sinon elle est renvoyée.

import type { CampaignSummary } from '../shared/types'
import { db, emit } from './context'
import { log } from './db'
import { delayBetweenSends, renderEmail, type MergeContact } from './content'
import { OutlookError, checkOutlook, findSent, outboxCount, sendMail, type OutlookMessage } from './outlook'
import { countRecipients, getCampaign, getEntity, readSettings, recipientsQuery } from './store'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Au-delà, on attend qu'Outlook vide sa boîte d'envoi avant de lui en confier d'autres. */
const OUTBOX_LIMIT = 30

interface QueueRow {
  id: number
  campaign_id: number
  contact_id: number | null
  email: string
  mailbox: string
  ref: string
}

interface ContactRow {
  email: string
  first_name: string
  last_name: string
  classe: string
  unsub_code: string
}

// ---------------------------------------------------------------------------
// Construction du message

function buildMessage(campaignId: number, contact: MergeContact, ref: string | null, subjectPrefix = ''): OutlookMessage {
  const c = getCampaign(db(), campaignId)
  const entity = c.entityId ? getEntity(db(), c.entityId) : null
  if (!entity) throw new Error("La campagne n'a pas d'entité expéditrice.")
  const r = renderEmail({
    subject: c.subject,
    body: c.body,
    bodyFormat: c.bodyFormat,
    kind: c.kind,
    entity,
    contact
  })
  const settings = readSettings(db())
  const headers: OutlookMessage['headers'] = []
  if (ref) headers.push({ name: 'X-Envoi-Ref', value: ref })
  if (r.unsubscribeMailto && settings.listUnsubscribeHeader) {
    headers.push({ name: 'List-Unsubscribe', value: `<${r.unsubscribeMailto}>` })
  }
  return {
    to: contact.email,
    toName: [contact.firstName, contact.lastName].filter(Boolean).join(' '),
    subject: subjectPrefix + r.subject,
    html: r.html,
    mailbox: entity.mailbox,
    ref,
    headers
  }
}

function mergeContactFor(row: QueueRow): MergeContact | null {
  if (!row.contact_id) return null
  const c = db()
    .prepare('SELECT email, first_name, last_name, classe, unsub_code FROM contacts WHERE id = ?')
    .get(row.contact_id) as ContactRow | undefined
  return c
    ? { email: c.email, firstName: c.first_name, lastName: c.last_name, classe: c.classe, unsubCode: c.unsub_code }
    : null
}

// ---------------------------------------------------------------------------
// Envoi d'un destinataire

async function sendOne(row: QueueRow): Promise<void> {
  const d = db()
  const contact = mergeContactFor(row)
  if (!contact) {
    d.prepare(`UPDATE sends SET status='echec', error='Contact effacé avant l''envoi' WHERE id=?`).run(row.id)
    return
  }
  const msg = buildMessage(row.campaign_id, contact, row.ref)
  d.prepare(`UPDATE sends SET status='en_cours' WHERE id=?`).run(row.id)
  await sendMail(msg)
  d.prepare(`UPDATE sends SET status='envoye', sent_at=datetime('now'), error=NULL WHERE id=?`).run(row.id)
}

// ---------------------------------------------------------------------------
// Boucle d'envoi

let running = false

function used24h(mailbox: string): number {
  return (
    db()
      .prepare(`SELECT count(*) n FROM sends WHERE mailbox = ? AND sent_at > datetime('now','-1 day')`)
      .get(mailbox) as { n: number }
  ).n
}

export function quotaUsed(mailbox: string): number {
  return used24h(mailbox)
}

function finishCompletedCampaigns(): void {
  const d = db()
  const done = d
    .prepare(
      `SELECT id, name FROM campaigns c WHERE status = 'en_cours'
       AND NOT EXISTS (SELECT 1 FROM sends s WHERE s.campaign_id = c.id AND s.status IN ('a_envoyer','en_cours'))`
    )
    .all() as { id: number; name: string }[]
  for (const c of done) {
    d.prepare(`UPDATE campaigns SET status='terminee', finished_at=datetime('now') WHERE id=?`).run(c.id)
    log(d, 'Campagne terminée', c.name)
    emit({ type: 'progress', campaignId: c.id })
    emit({ type: 'engine', level: 'info', message: `Campagne « ${c.name} » terminée.` })
  }
}

function pauseCampaign(id: number, reason: string, level: 'warning' | 'error' = 'warning'): void {
  const d = db()
  d.prepare(`UPDATE campaigns SET status='en_pause' WHERE id=? AND status='en_cours'`).run(id)
  log(d, 'Campagne mise en pause', reason)
  emit({ type: 'progress', campaignId: id })
  emit({ type: 'engine', level, message: reason })
}

export function kick(): void {
  if (running) return
  running = true
  void loop().finally(() => {
    running = false
  })
}

/**
 * Si Outlook n'arrive pas à vider sa boîte d'envoi (hors connexion, réseau coupé), on attend
 * au lieu de lui confier des centaines d'e-mails. Renvoie false si la campagne a été mise en pause.
 */
async function waitForOutbox(campaignId: number): Promise<boolean> {
  let warned = false
  for (let waited = 0; ; waited += 30) {
    let n: number
    try {
      n = await outboxCount()
    } catch {
      return true // l'envoi lui-même signalera le problème
    }
    if (n < OUTBOX_LIMIT) return true
    const status = (db().prepare('SELECT status FROM campaigns WHERE id=?').get(campaignId) as { status: string }).status
    if (status !== 'en_cours') return false
    if (waited >= 15 * 60) {
      pauseCampaign(
        campaignId,
        `La boîte d'envoi d'Outlook contient ${n} e-mails qui ne partent pas. Vérifiez qu'Outlook est connecté (pas « Travailler hors connexion »), puis cliquez sur « Reprendre ».`
      )
      return false
    }
    if (!warned) {
      emit({
        type: 'engine',
        level: 'warning',
        message: `Outlook a ${n} e-mails en attente dans sa boîte d'envoi : le logiciel attend qu'ils partent avant de continuer.`
      })
      warned = true
    }
    await sleep(30_000)
  }
}

async function loop(): Promise<void> {
  const d = db()
  for (;;) {
    const row = d
      .prepare(
        `SELECT s.id, s.campaign_id, s.contact_id, s.email, s.mailbox, s.ref
         FROM sends s JOIN campaigns c ON c.id = s.campaign_id
         WHERE c.status = 'en_cours' AND s.status = 'a_envoyer'
         ORDER BY c.started_at, s.id LIMIT 1`
      )
      .get() as QueueRow | undefined
    if (!row) {
      finishCompletedCampaigns()
      return
    }

    const settings = readSettings(d)
    if (used24h(row.mailbox) >= settings.dailyCap) {
      pauseCampaign(
        row.campaign_id,
        `Plafond de ${settings.dailyCap} e-mails sur 24 heures atteint pour ${row.mailbox}. Relancez la campagne demain (bouton « Reprendre »).`
      )
      continue
    }

    if (!(await waitForOutbox(row.campaign_id))) continue

    try {
      await sendOne(row)
    } catch (e) {
      if (e instanceof OutlookError && e.blocking) {
        // Problème général (Outlook absent ou bloqué, boîte inaccessible) : inutile d'essayer les suivants.
        // Si Outlook n'a pas répondu, l'e-mail est peut-être parti : la ligne reste « en cours »
        // et sera vérifiée à la reprise. Sinon, elle repart dans la file.
        if (e.code !== 'DELAI') d.prepare(`UPDATE sends SET status='a_envoyer' WHERE id=? AND status='en_cours'`).run(row.id)
        pauseCampaign(row.campaign_id, `Envoi interrompu : ${e.message}`, 'error')
        continue
      }
      d.prepare(`UPDATE sends SET status='echec', error=? WHERE id=?`).run(String((e as Error).message ?? e), row.id)
    }
    emit({ type: 'progress', campaignId: row.campaign_id })
    await sleep(delayBetweenSends(settings.ratePerMinute))
  }
}

// ---------------------------------------------------------------------------
// Reprise après coupure

export async function recoverAfterRestart(): Promise<void> {
  const d = db()
  const rows = d.prepare(`SELECT id, mailbox, ref FROM sends WHERE status = 'en_cours'`).all() as {
    id: number
    mailbox: string
    ref: string
  }[]
  if (rows.length === 0) return
  if (!(await checkOutlook()).available) return // la reprise se fera quand Outlook répondra
  for (const r of rows) {
    try {
      if (await findSent(r.ref, r.mailbox)) {
        d.prepare(`UPDATE sends SET status='envoye', sent_at=coalesce(sent_at, datetime('now')) WHERE id=?`).run(r.id)
      } else {
        d.prepare(`UPDATE sends SET status='a_envoyer' WHERE id=?`).run(r.id)
      }
    } catch (e) {
      log(d, 'Reprise impossible pour une ligne', String((e as Error).message ?? e))
    }
  }
  log(d, 'Reprise après coupure', `${rows.length} envoi(s) vérifié(s)`)
}

export async function resumeOnStartup(): Promise<void> {
  await recoverAfterRestart()
  const running = db().prepare(`SELECT count(*) n FROM campaigns WHERE status='en_cours'`).get() as { n: number }
  if (running.n > 0) kick()
}

// ---------------------------------------------------------------------------
// Actions sur les campagnes

async function requireOutlook(): Promise<void> {
  const s = await checkOutlook()
  if (!s.available) throw new Error(s.problem ?? "Outlook ne répond pas.")
}

export async function startCampaign(id: number): Promise<CampaignSummary> {
  const d = db()
  const c = getCampaign(d, id)
  if (c.status !== 'brouillon') throw new Error('Cette campagne a déjà été lancée.')
  const entity = c.entityId ? getEntity(d, c.entityId) : null
  if (!entity) throw new Error('Choisissez une entité expéditrice.')
  if (!c.subject.trim()) throw new Error("Donnez un objet à l'e-mail.")
  if (!c.body.trim()) throw new Error("Le message est vide.")
  const n = countRecipients(d, c)
  if (n === 0) throw new Error('Aucun destinataire ne correspond à cette campagne.')
  await requireOutlook()

  const q = recipientsQuery(c)
  d.transaction(() => {
    d.prepare(
      `INSERT INTO sends(campaign_id, contact_id, email, mailbox, ref)
       SELECT ?, c.id, c.email, ?, lower(hex(randomblob(12))) ${q.sql}`
    ).run(id, entity.mailbox, ...q.args)
    d.prepare(`UPDATE campaigns SET status='en_cours', started_at=datetime('now') WHERE id=?`).run(id)
    log(d, 'Campagne lancée', `${c.name} : ${n} destinataire(s) depuis ${entity.mailbox}`)
  })()
  kick()
  return getCampaign(d, id)
}

export function pause(id: number): CampaignSummary {
  const d = db()
  d.prepare(`UPDATE campaigns SET status='en_pause' WHERE id=? AND status='en_cours'`).run(id)
  log(d, 'Campagne mise en pause', getCampaign(d, id).name)
  return getCampaign(d, id)
}

export async function resume(id: number): Promise<CampaignSummary> {
  const d = db()
  await requireOutlook()
  await recoverAfterRestart()
  d.prepare(`UPDATE campaigns SET status='en_cours' WHERE id=? AND status='en_pause'`).run(id)
  log(d, 'Campagne reprise', getCampaign(d, id).name)
  kick()
  return getCampaign(d, id)
}

/** Envoi de test à une adresse, avec les données du premier destinataire (ou des données d'exemple). */
export async function sendTest(campaignId: number, address: string): Promise<void> {
  const d = db()
  const c = getCampaign(d, campaignId)
  const entity = c.entityId ? getEntity(d, c.entityId) : null
  if (!entity) throw new Error('Choisissez une entité expéditrice.')
  const q = recipientsQuery(c)
  const sample = d
    .prepare(`SELECT c.first_name, c.last_name, c.classe, c.unsub_code ${q.sql} LIMIT 1`)
    .get(...q.args) as Omit<ContactRow, 'email'> | undefined
  const contact: MergeContact = {
    email: address,
    firstName: sample?.first_name ?? 'Camille',
    lastName: sample?.last_name ?? 'Exemple',
    classe: sample?.classe ?? '2nde A',
    unsubCode: 'TESTTESTTESTTEST'
  }
  await requireOutlook()
  await sendMail(buildMessage(campaignId, contact, null, '[TEST] '))
  log(d, 'E-mail de test envoyé', `${c.name} → ${address}`)
}
