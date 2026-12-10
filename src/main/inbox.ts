// Lecture des boîtes partagées : désinscriptions, rebonds (adresses en erreur) et réponses.
// Les messages traités sont marqués lus et rangés dans le dossier « Traité par le logiciel ».
// Les réponses des élèves ou des parents restent dans la boîte de réception, non lues.

import type { InboxResult } from '../shared/types'
import { db, emit } from './context'
import { log } from './db'
import { classifyInboxMessage } from './content'
import { enc, graph } from './graph'
import { listEntities } from './store'

const DONE_FOLDER = 'Traité par le logiciel'

interface GraphMessage {
  id: string
  subject: string | null
  receivedDateTime: string
  from?: { emailAddress?: { address?: string } }
  body?: { content?: string }
}

const folderCache = new Map<string, string>()

async function doneFolderId(mailbox: string): Promise<string> {
  const cached = folderCache.get(mailbox)
  if (cached) return cached
  const found = await graph<{ value: { id: string }[] }>(
    'GET',
    `/users/${enc(mailbox)}/mailFolders?$filter=${enc(`displayName eq '${DONE_FOLDER}'`)}&$select=id`
  )
  const id =
    found.value[0]?.id ??
    (await graph<{ id: string }>('POST', `/users/${enc(mailbox)}/mailFolders`, { displayName: DONE_FOLDER })).id
  folderCache.set(mailbox, id)
  return id
}

async function markDone(mailbox: string, messageId: string): Promise<void> {
  await graph('PATCH', `/users/${enc(mailbox)}/messages/${enc(messageId)}`, { isRead: true })
  await graph('POST', `/users/${enc(mailbox)}/messages/${enc(messageId)}/move`, {
    destinationId: await doneFolderId(mailbox)
  })
}

export async function checkInboxes(): Promise<InboxResult> {
  const d = db()
  const result: InboxResult = { unsubscribes: 0, hardBounces: 0, softBounces: 0, replies: 0, errors: [] }

  for (const entity of listEntities(d)) {
    try {
      const page = await graph<{ value: GraphMessage[] }>(
        'GET',
        `/users/${enc(entity.mailbox)}/mailFolders/inbox/messages?$filter=${enc(
          'isRead eq false'
        )}&$select=id,subject,from,receivedDateTime,body&$top=50`
      )
      for (const m of page.value) {
        const subject = m.subject ?? ''
        const from = m.from?.emailAddress?.address ?? ''
        const bodyText = (m.body?.content ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
        const k = classifyInboxMessage({ subject, from, bodyText })

        if (k.kind === 'unsubscribe') {
          const contact = d.prepare('SELECT id, email FROM contacts WHERE unsub_code = ?').get(k.code) as
            | { id: number; email: string }
            | undefined
          if (contact) {
            const r = d
              .prepare(
                `INSERT OR IGNORE INTO unsubscribes(contact_id, entity_id, source) VALUES (?, ?, 'e-mail')`
              )
              .run(contact.id, entity.id)
            if (r.changes > 0) {
              result.unsubscribes++
              log(d, 'Désinscription reçue', `contact n°${contact.id} ← ${entity.name}`)
            }
          }
          await markDone(entity.mailbox, m.id)
          continue
        }

        if (k.kind === 'bounce') {
          // On ne retient que les adresses qui sont des contacts.
          for (const addr of k.addresses) {
            const contact = d.prepare('SELECT id, soft_bounces FROM contacts WHERE email = ?').get(addr) as
              | { id: number; soft_bounces: number }
              | undefined
            if (!contact) continue
            if (k.hard || contact.soft_bounces + 1 >= 3) {
              d.prepare(`UPDATE contacts SET status='rebond', updated_at=datetime('now') WHERE id=?`).run(contact.id)
              result.hardBounces++
              log(d, 'Adresse bloquée (rebond)', `contact n°${contact.id}`)
            } else {
              d.prepare(`UPDATE contacts SET soft_bounces = soft_bounces + 1 WHERE id=?`).run(contact.id)
              result.softBounces++
            }
            d.prepare(
              `UPDATE sends SET status='rebond' WHERE id = (
                 SELECT id FROM sends WHERE contact_id = ? AND mailbox = ? AND status = 'envoye'
                 ORDER BY sent_at DESC LIMIT 1)`
            ).run(contact.id, entity.mailbox)
          }
          await markDone(entity.mailbox, m.id)
          continue
        }

        // Réponse humaine : on la signale sans y toucher.
        const r = d
          .prepare('INSERT OR IGNORE INTO inbox_replies(entity_id, graph_id, received) VALUES (?,?,?)')
          .run(entity.id, m.id, m.receivedDateTime)
        if (r.changes > 0) result.replies++
      }
    } catch (e) {
      result.errors.push(`${entity.name} : ${(e as Error).message}`)
    }
  }

  if (result.unsubscribes || result.hardBounces || result.softBounces) {
    emit({
      type: 'engine',
      level: 'info',
      message: `Boîtes relevées : ${result.unsubscribes} désinscription(s), ${result.hardBounces} adresse(s) bloquée(s).`
    })
  }
  return result
}

/** Relève automatiquement les boîtes toutes les 5 minutes. */
export function startInboxPolling(isReady: () => Promise<boolean>): void {
  setInterval(
    async () => {
      if (await isReady()) await checkInboxes().catch(() => undefined)
    },
    5 * 60 * 1000
  )
}
