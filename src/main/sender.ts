// Moteur d'envoi : un e-mail par destinataire, au rythme réglé (25/min par défaut),
// avec reprise après coupure sans doublon.
//
// Pour chaque destinataire :
//   1. un brouillon personnalisé est créé dans la boîte partagée de l'entité
//      (avec une référence unique cachée dans l'en-tête X-Envoi-Ref) ;
//   2. le brouillon est envoyé ; Microsoft le range dans « Éléments envoyés » ;
//   3. la ligne passe à « envoyé ».
// Au redémarrage, une ligne restée « en cours » est recherchée dans « Éléments
// envoyés » : si elle y est, elle est marquée envoyée ; sinon son brouillon est renvoyé.

import type { CampaignSummary } from '../shared/types'
import { NotSignedInError, getAccessToken } from './auth'
import { db, emit } from './context'
import { log } from './db'
import { delayBetweenSends, renderEmail, type MergeContact } from './content'
import { GraphError, enc, graph } from './graph'
import {
  countRecipients,
  getCampaign,
  getEntity,
  readSettings,
  recipientsQuery,
  writeSettings
} from './store'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

interface QueueRow {
  id: number
  campaign_id: number
  contact_id: number | null
  email: string
  mailbox: string
  ref: string
  graph_id: string | null
}

interface ContactRow {
  email: string
  first_name: string
  last_name: string
  classe: string
  unsub_code: string
}

// ---------------------------------------------------------------------------
// Construction du message Graph

interface BuiltMessage {
  subject: string
  body: { contentType: 'HTML'; content: string }
  toRecipients: { emailAddress: { address: string; name?: string } }[]
  from: { emailAddress: { address: string; name: string } }
  internetMessageHeaders?: { name: string; value: string }[]
  singleValueExtendedProperties?: { id: string; value: string }[]
}

function buildMessage(campaignId: number, contact: MergeContact, ref: string | null, subjectPrefix = ''): BuiltMessage {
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
  const name = [contact.firstName, contact.lastName].filter(Boolean).join(' ')
  const msg: BuiltMessage = {
    subject: subjectPrefix + r.subject,
    body: { contentType: 'HTML', content: r.html },
    toRecipients: [{ emailAddress: { address: contact.email, ...(name ? { name } : {}) } }],
    from: { emailAddress: { address: entity.mailbox, name: entity.senderName || entity.name } }
  }
  if (ref) msg.internetMessageHeaders = [{ name: 'X-Envoi-Ref', value: ref }]
  if (r.unsubscribeMailto && settings.listUnsubscribeHeader) {
    // PidTagListUnsubscribe (0x1045) : produit l'en-tête List-Unsubscribe. À valider pendant le prototype.
    msg.singleValueExtendedProperties = [{ id: 'String 0x1045', value: `<${r.unsubscribeMailto}>` }]
  }
  return msg
}

/** Crée le brouillon ; si Microsoft refuse la propriété List-Unsubscribe, réessaie sans et désactive l'option. */
async function createDraft(mailbox: string, msg: BuiltMessage): Promise<{ id: string; internetMessageId: string }> {
  try {
    return await graph('POST', `/users/${enc(mailbox)}/messages`, msg)
  } catch (e) {
    if (e instanceof GraphError && e.status === 400 && msg.singleValueExtendedProperties) {
      writeSettings(db(), { listUnsubscribeHeader: false })
      log(db(), "En-tête List-Unsubscribe refusé par Microsoft : option désactivée", e.message)
      emit({
        type: 'engine',
        level: 'warning',
        message:
          "Microsoft 365 refuse l'en-tête de désinscription automatique : il est désactivé. Le lien « Se désinscrire » du pied de page reste actif."
      })
      const { singleValueExtendedProperties: _, ...rest } = msg
      return graph('POST', `/users/${enc(mailbox)}/messages`, rest)
    }
    throw e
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
  const onThrottle = (s: number) =>
    emit({ type: 'engine', level: 'info', message: `Microsoft demande de ralentir : pause de ${s} secondes.` })

  let graphId = row.graph_id
  if (!graphId) {
    d.prepare(`UPDATE sends SET status='en_cours' WHERE id=?`).run(row.id)
    const created = await createDraft(row.mailbox, buildMessage(row.campaign_id, contact, row.ref))
    graphId = created.id
    d.prepare(`UPDATE sends SET graph_id=?, internet_message_id=? WHERE id=?`).run(
      created.id,
      created.internetMessageId,
      row.id
    )
  } else {
    d.prepare(`UPDATE sends SET status='en_cours' WHERE id=?`).run(row.id)
  }
  await graph('POST', `/users/${enc(row.mailbox)}/messages/${enc(graphId)}/send`, undefined, { onThrottle })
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

async function loop(): Promise<void> {
  const d = db()
  for (;;) {
    const row = d
      .prepare(
        `SELECT s.id, s.campaign_id, s.contact_id, s.email, s.mailbox, s.ref, s.graph_id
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

    try {
      await sendOne(row)
    } catch (e) {
      if (e instanceof NotSignedInError) {
        d.prepare(`UPDATE sends SET status='a_envoyer' WHERE id=? AND status='en_cours' AND graph_id IS NULL`).run(row.id)
        pauseCampaign(row.campaign_id, `${e.message} La campagne est en pause.`, 'error')
        continue
      }
      if (e instanceof GraphError && [401, 403, 404].includes(e.status)) {
        // Problème général (droits, boîte) : inutile d'essayer les destinataires suivants.
        d.prepare(`UPDATE sends SET status='a_envoyer' WHERE id=? AND status='en_cours' AND graph_id IS NULL`).run(row.id)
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
  const rows = d
    .prepare(`SELECT id, mailbox, graph_id, internet_message_id FROM sends WHERE status = 'en_cours'`)
    .all() as { id: number; mailbox: string; graph_id: string | null; internet_message_id: string | null }[]
  if (rows.length === 0) return
  try {
    await getAccessToken()
  } catch {
    // Pas connecté : la reprise se fera après la connexion.
    return
  }
  for (const r of rows) {
    if (!r.graph_id || !r.internet_message_id) {
      // Le brouillon n'a pas pu être créé ou enregistré : il n'est jamais parti.
      d.prepare(`UPDATE sends SET status='a_envoyer', graph_id=NULL WHERE id=?`).run(r.id)
      continue
    }
    try {
      const found = await graph<{ value: { id: string }[] }>(
        'GET',
        `/users/${enc(r.mailbox)}/mailFolders/sentitems/messages?$select=id&$filter=${enc(
          `internetMessageId eq '${r.internet_message_id.replace(/'/g, "''")}'`
        )}`
      )
      if (found.value.length > 0) {
        d.prepare(`UPDATE sends SET status='envoye', sent_at=coalesce(sent_at, datetime('now')) WHERE id=?`).run(r.id)
        continue
      }
      try {
        const draft = await graph<{ isDraft: boolean }>(
          'GET',
          `/users/${enc(r.mailbox)}/messages/${enc(r.graph_id)}?$select=isDraft`
        )
        if (draft.isDraft) {
          d.prepare(`UPDATE sends SET status='a_envoyer' WHERE id=?`).run(r.id) // le brouillon sera envoyé
        } else {
          d.prepare(`UPDATE sends SET status='envoye', sent_at=coalesce(sent_at, datetime('now')) WHERE id=?`).run(r.id)
        }
      } catch (e) {
        if (e instanceof GraphError && e.status === 404) {
          d.prepare(`UPDATE sends SET status='a_envoyer', graph_id=NULL, internet_message_id=NULL WHERE id=?`).run(r.id)
        } else throw e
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
  await getAccessToken() // vérifie la connexion avant de lancer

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
  await getAccessToken()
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
  const msg = buildMessage(campaignId, contact, null, '[TEST] ')
  try {
    await graph('POST', `/users/${enc(entity.mailbox)}/sendMail`, { message: msg, saveToSentItems: true })
  } catch (e) {
    if (e instanceof GraphError && e.status === 400 && msg.singleValueExtendedProperties) {
      writeSettings(d, { listUnsubscribeHeader: false })
      log(d, "En-tête List-Unsubscribe refusé par Microsoft : option désactivée", e.message)
      const { singleValueExtendedProperties: _, ...rest } = msg
      await graph('POST', `/users/${enc(entity.mailbox)}/sendMail`, { message: rest, saveToSentItems: true })
    } else throw e
  }
  log(d, 'E-mail de test envoyé', `${c.name} → ${address}`)
}
