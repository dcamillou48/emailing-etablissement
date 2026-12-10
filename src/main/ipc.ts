// Branche chaque action de l'interface (src/shared/api.ts) sur le moteur.

import { BrowserWindow, dialog, ipcMain } from 'electron'
import type { Channel, Handlers } from '../shared/api'
import type { Dashboard, JournalEntry } from '../shared/types'
import { authStatus, configureAuth, login, logout } from './auth'
import { db } from './context'
import { log, verifyJournal } from './db'
import { checkDomain } from './dnscheck'
import { domainOf, renderEmail } from './content'
import { cancelImport, previewImport, runImport } from './importer'
import { checkInboxes } from './inbox'
import { formatRecoveryKey } from './keys'
import { pause, quotaUsed, resume, resumeOnStartup, sendTest, startCampaign } from './sender'
import * as store from './store'

type Impl = { [K in Channel]: (...args: Parameters<Handlers[K]>) => ReturnType<Handlers[K]> | Promise<ReturnType<Handlers[K]>> }

export function registerIpc(recoveryKey: string): void {
  const impl: Impl = {
    'auth:status': () => authStatus(),
    'auth:login': async () => {
      const s = await login()
      log(db(), 'Connexion Microsoft 365', s.account?.username ?? '')
      void resumeOnStartup()
      return s
    },
    'auth:logout': () => logout(),

    'settings:get': () => store.readSettings(db()),
    'settings:save': (patch) => {
      const s = store.writeSettings(db(), patch)
      configureAuth(s.tenantId, s.clientId)
      if (patch.tenantId !== undefined || patch.clientId !== undefined) log(db(), 'Réglages Microsoft 365 modifiés')
      return s
    },
    'settings:recoveryKey': () =>
      store.readSettings(db()).recoveryKeyAcknowledged ? null : formatRecoveryKey(recoveryKey),

    'entities:list': () => store.listEntities(db()),
    'entities:save': (e) => store.saveEntity(db(), e),
    'entities:remove': (id) => store.removeEntity(db(), id),
    'entities:checkDomain': async (id) => {
      const e = store.getEntity(db(), id)
      if (!e) throw new Error('Entité introuvable')
      return checkDomain(domainOf(e.mailbox))
    },

    'contacts:list': (q) => store.listContacts(db(), q),
    'contacts:classes': () => store.listClasses(db()),
    'contacts:remove': (id) => store.removeContact(db(), id),
    'contacts:reactivate': (id) => store.reactivateContact(db(), id),

    'import:pick': async () => {
      const win = BrowserWindow.getFocusedWindow()
      const opts: Electron.OpenDialogOptions = {
        title: 'Choisir le fichier des contacts',
        properties: ['openFile'],
        filters: [{ name: 'Fichiers Excel ou CSV', extensions: ['xlsx', 'csv'] }]
      }
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (r.canceled || !r.filePaths[0]) return null
      return previewImport(r.filePaths[0])
    },
    'import:run': (token, mapping) => runImport(db(), token, mapping),
    'import:cancel': (token) => cancelImport(token),

    'campaigns:list': () => store.listCampaigns(db()),
    'campaigns:get': (id) => store.getCampaign(db(), id),
    'campaigns:save': (c) => store.saveCampaign(db(), c),
    'campaigns:remove': (id) => store.removeCampaign(db(), id),
    'campaigns:duplicate': (id) => store.duplicateCampaign(db(), id),
    'campaigns:preview': (c) => {
      const d = db()
      const entity = c.entityId ? store.getEntity(d, c.entityId) : null
      const recipients = store.countRecipients(d, {
        entityId: c.entityId ?? null,
        kind: c.kind ?? 'non_essentiel',
        targetClasse: c.targetClasse ?? ''
      })
      const sample = d
        .prepare(
          `SELECT email, first_name, last_name, classe FROM contacts WHERE status='actif' ${
            c.targetClasse ? 'AND classe = ?' : ''
          } LIMIT 1`
        )
        .get(...(c.targetClasse ? [c.targetClasse] : [])) as
        | { email: string; first_name: string; last_name: string; classe: string }
        | undefined
      const r = renderEmail({
        subject: c.subject ?? '',
        body: c.body ?? '',
        bodyFormat: c.bodyFormat ?? 'texte',
        kind: c.kind ?? 'non_essentiel',
        entity: entity ?? { name: '(entité à choisir)', mailbox: 'boite@exemple.fr', footer: '' },
        contact: {
          email: sample?.email ?? 'camille.exemple@exemple.fr',
          firstName: sample?.first_name ?? 'Camille',
          lastName: sample?.last_name ?? 'Exemple',
          classe: sample?.classe ?? '2nde A',
          unsubCode: 'APERCUAPERCUAPER'
        }
      })
      return { html: r.html, text: r.text, recipients }
    },
    'campaigns:sends': (id) => store.listSends(db(), id),
    'campaigns:sendTest': (id, address) => sendTest(id, address),
    'campaigns:start': (id) => startCampaign(id),
    'campaigns:pause': (id) => pause(id),
    'campaigns:resume': (id) => resume(id),

    'inbox:check': () => checkInboxes(),

    'dashboard:get': () => dashboard(),

    'journal:list': () =>
      db().prepare('SELECT id, at, action, detail FROM journal ORDER BY id DESC LIMIT 300').all() as JournalEntry[],
    'journal:verify': () => verifyJournal(db())
  }

  for (const [channel, fn] of Object.entries(impl)) {
    ipcMain.handle(channel, async (_event, ...args: unknown[]) => {
      try {
        return { ok: true, value: await (fn as (...a: unknown[]) => unknown)(...args) }
      } catch (e) {
        return { ok: false, error: (e as Error).message ?? String(e) }
      }
    })
  }
}

function dashboard(): Dashboard {
  const d = db()
  const n = (sql: string, ...args: unknown[]) => (d.prepare(sql).get(...args) as { n: number }).n
  const settings = store.readSettings(d)
  const campaigns = store.listCampaigns(d)
  return {
    contacts: n('SELECT count(*) n FROM contacts'),
    activeContacts: n(`SELECT count(*) n FROM contacts WHERE status='actif'`),
    bouncedContacts: n(`SELECT count(*) n FROM contacts WHERE status='rebond'`),
    unsubscribes: n('SELECT count(*) n FROM unsubscribes'),
    entities: n('SELECT count(*) n FROM entities'),
    campaigns: campaigns.length,
    sentLast30Days: n(`SELECT count(*) n FROM sends WHERE status IN ('envoye','rebond') AND sent_at > datetime('now','-30 days')`),
    repliesToRead: n(`SELECT count(*) n FROM inbox_replies WHERE received > datetime('now','-14 days')`),
    quotas: store.listEntities(d).map((e) => ({ mailbox: e.mailbox, used24h: quotaUsed(e.mailbox), cap: settings.dailyCap })),
    running: campaigns.filter((c) => c.status === 'en_cours' || c.status === 'en_pause'),
    recent: campaigns.slice(0, 5)
  }
}
