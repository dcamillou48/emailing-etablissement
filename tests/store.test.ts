import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type DB, log, openDatabase, verifyJournal } from '../src/main/db'
import * as store from '../src/main/store'

let dir: string
let db: DB

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'emailing-'))
  db = openDatabase(join(dir, 'test.db'), 'cle-de-test')
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('base chiffrée', () => {
  it('refuse une mauvaise clé', () => {
    db.close()
    expect(() => openDatabase(join(dir, 'test.db'), 'mauvaise-cle')).toThrow()
    db = openDatabase(join(dir, 'test.db'), 'cle-de-test')
  })
})

describe('contacts et destinataires', () => {
  it('ajoute puis met à jour sans doublon', () => {
    expect(store.upsertContact(db, { email: 'a@x.fr', firstName: 'A', lastName: 'Un', classe: '2A' })).toBe('added')
    expect(store.upsertContact(db, { email: 'A@X.FR', firstName: '', lastName: '', classe: '1B' })).toBe('updated')
    const { rows } = store.listContacts(db, {})
    expect(rows).toHaveLength(1)
    expect(rows[0].firstName).toBe('A')
    expect(rows[0].classe).toBe('1B')
  })

  it('exclut désinscrits et rebonds des envois d’information, pas des envois essentiels', () => {
    const e = store.saveEntity(db, { name: 'VS', mailbox: 'vs@x.fr', senderName: '', footer: '' })
    for (const m of ['a@x.fr', 'b@x.fr', 'c@x.fr']) store.upsertContact(db, { email: m, firstName: '', lastName: '', classe: '2A' })
    const id = (m: string) => (db.prepare('SELECT id FROM contacts WHERE email=?').get(m) as { id: number }).id
    db.prepare(`INSERT INTO unsubscribes(contact_id, entity_id, source) VALUES (?,?,'test')`).run(id('b@x.fr'), e.id)
    db.prepare(`UPDATE contacts SET status='rebond' WHERE id=?`).run(id('c@x.fr'))
    expect(store.countRecipients(db, { entityId: e.id, kind: 'non_essentiel', targetClasse: '' })).toBe(1)
    expect(store.countRecipients(db, { entityId: e.id, kind: 'essentiel', targetClasse: '' })).toBe(2)
    expect(store.countRecipients(db, { entityId: e.id, kind: 'essentiel', targetClasse: '1B' })).toBe(0)
  })

  it('efface un contact et son adresse dans l’historique', () => {
    store.upsertContact(db, { email: 'a@x.fr', firstName: '', lastName: '', classe: '' })
    const c = store.saveCampaign(db, { name: 'T' })
    const cid = (db.prepare('SELECT id FROM contacts').get() as { id: number }).id
    db.prepare(`INSERT INTO sends(campaign_id, contact_id, email, mailbox, ref) VALUES (?,?,?,?,?)`).run(c.id, cid, 'a@x.fr', 'vs@x.fr', 'r1')
    store.removeContact(db, cid)
    expect(store.listContacts(db, {}).total).toBe(0)
    expect((db.prepare('SELECT email FROM sends').get() as { email: string }).email).toBe('(effacé)')
  })
})

describe('campagnes', () => {
  it('interdit de modifier une campagne lancée', () => {
    const c = store.saveCampaign(db, { name: 'T' })
    db.prepare(`UPDATE campaigns SET status='en_cours' WHERE id=?`).run(c.id)
    expect(() => store.saveCampaign(db, { id: c.id, subject: 'x' })).toThrow()
  })
})

describe('réglages', () => {
  it('borne le rythme aux limites Microsoft', () => {
    const s = store.writeSettings(db, { ratePerMinute: 99, dailyCap: 50000 })
    expect(s.ratePerMinute).toBe(30)
    expect(s.dailyCap).toBe(10000)
  })
})

describe('journal', () => {
  it('détecte une modification après coup', () => {
    log(db, 'A', '1')
    log(db, 'B', '2')
    log(db, 'C', '3')
    expect(verifyJournal(db).ok).toBe(true)
    db.prepare(`UPDATE journal SET detail='falsifié' WHERE action='B'`).run()
    const r = verifyJournal(db)
    expect(r.ok).toBe(false)
  })
})
