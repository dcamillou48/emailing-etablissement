// Envoi et relève par Outlook classique installé sur le poste (automatisation COM).
//
// Aucun enregistrement d'application ni réglage Microsoft 365 n'est nécessaire :
// Outlook envoie avec le compte déjà configuré, au nom de la personne connectée à Windows.
// Le dialogue passe par un PowerShell caché, lancé une seule fois (voir outlook-bridge.ps1).

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OutlookStatus } from '../shared/types'
import BRIDGE_SCRIPT from './outlook-bridge.ps1?raw'

/** Erreur renvoyée par Outlook, avec un code quand elle est connue (ex. OUTLOOK_ABSENT). */
export class OutlookError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(message)
  }
  /** Problème général (Outlook absent, bloqué, boîte inaccessible) : inutile d'essayer les destinataires suivants. */
  get blocking(): boolean {
    return ['OUTLOOK_ABSENT', 'OUTLOOK_DROITS', 'DELAI', 'PONT', 'BOITE_INCONNUE', 'BOITE_DROITS', 'NON_WINDOWS'].includes(
      this.code
    )
  }
}

/** Découpe « [CODE] message » renvoyé par le script. */
export function parseBridgeError(raw: string): OutlookError {
  const m = /^\[([A-Z_]+)\]\s*([\s\S]*)$/.exec(raw.trim())
  if (m) return new OutlookError(m[1], m[2])
  return new OutlookError('OUTLOOK', explainComError(raw))
}

/** Traduit les erreurs COM courantes d'Outlook en phrases compréhensibles. */
export function explainComError(raw: string): string {
  if (/0x80004004|opération abandonnée|operation aborted/i.test(raw))
    return "Outlook a refusé l'envoi automatique (fenêtre d'avertissement fermée par « Refuser »). Réessayez et cliquez sur « Autoriser »."
  if (/SentOnBehalfOf|send as|envoyer en tant que|de la part de|ne disposez pas des autorisations|permission/i.test(raw))
    return `Outlook n'a pas le droit d'envoyer depuis cette boîte partagée : ${raw}`
  return `Outlook : ${raw}`
}

// ---------------------------------------------------------------------------
// Protocole : une ligne = du JSON encodé en base64 (UTF-8).

export function encodeLine(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64')
}

export function decodeLine(line: string): { id: number; ok: boolean; value?: unknown; error?: string } | null {
  const t = line.trim()
  if (!t || !/^[A-Za-z0-9+/=]+$/.test(t)) return null
  try {
    return JSON.parse(Buffer.from(t, 'base64').toString('utf8'))
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Processus PowerShell

interface Pending {
  resolve: (v: unknown) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}

let proc: ChildProcessWithoutNullStreams | null = null
let ready: Promise<void> | null = null
let nextId = 1
let stderrTail = ''
const pending = new Map<number, Pending>()
let scriptDir = tmpdir()

/** Dossier où le script est écrit avant d'être lancé (dossier de données du logiciel). */
export function setBridgeDir(dir: string): void {
  scriptDir = dir
}

function stop(reason: string): void {
  const p = proc
  proc = null
  ready = null
  for (const [, w] of pending) {
    clearTimeout(w.timer)
    w.reject(new OutlookError('PONT', reason))
  }
  pending.clear()
  if (p && p.exitCode === null) p.kill()
}

function start(): Promise<void> {
  if (ready) return ready
  ready = new Promise<void>((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(new OutlookError('NON_WINDOWS', "L'envoi par Outlook ne fonctionne que sous Windows."))
      return
    }
    mkdirSync(scriptDir, { recursive: true })
    const file = join(scriptDir, 'pont-outlook.ps1')
    writeFileSync(file, '﻿' + BRIDGE_SCRIPT, 'utf8')
    // Le script est lu puis exécuté comme bloc de code : la stratégie d'exécution des scripts ne s'applique pas.
    const boot = `& ([ScriptBlock]::Create([IO.File]::ReadAllText('${file.replace(/'/g, "''")}', [Text.Encoding]::UTF8)))`
    const child = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', boot],
      { windowsHide: true }
    )
    proc = child
    stderrTail = ''
    let buf = ''
    const startTimer = setTimeout(() => {
      reject(new OutlookError('PONT', 'PowerShell ne démarre pas (délai dépassé).'))
      stop('PowerShell ne démarre pas.')
    }, 30_000)

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buf += chunk
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const msg = decodeLine(buf.slice(0, i))
        buf = buf.slice(i + 1)
        if (!msg) continue
        if (msg.id === 0) {
          clearTimeout(startTimer)
          resolve()
          continue
        }
        const w = pending.get(msg.id)
        if (!w) continue
        pending.delete(msg.id)
        clearTimeout(w.timer)
        if (msg.ok) w.resolve(msg.value)
        else w.reject(parseBridgeError(msg.error ?? 'erreur inconnue'))
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-2000)
    })
    child.on('error', (e) => {
      clearTimeout(startTimer)
      reject(new OutlookError('PONT', `PowerShell est introuvable ou bloqué : ${e.message}`))
      stop(e.message)
    })
    child.on('exit', (code) => {
      clearTimeout(startTimer)
      const detail = stderrTail.trim() ? ` ${stderrTail.trim().split('\n').slice(-3).join(' ')}` : ''
      reject(new OutlookError('PONT', `PowerShell s'est arrêté (code ${code}).${detail}`))
      if (proc === child) stop(`PowerShell s'est arrêté (code ${code}).${detail}`)
    })
  })
  const mine = ready
  mine.catch(() => {
    if (ready === mine) ready = null
  })
  return mine
}

// Les demandes passent une par une : Outlook n'aime pas les appels simultanés.
let queue: Promise<unknown> = Promise.resolve()

function call<T>(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 90_000): Promise<T> {
  const run = async (): Promise<T> => {
    await start()
    const id = nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        // Outlook est sans doute bloqué par une fenêtre (avertissement de sécurité, choix du profil…).
        stop('délai dépassé')
        reject(
          new OutlookError(
            'DELAI',
            "Outlook ne répond pas. Une fenêtre d'Outlook attend peut-être une réponse (avertissement « Un programme tente d'envoyer un e-mail », choix du profil, mot de passe) : regardez dans la barre des tâches, répondez, puis cliquez sur « Reprendre »."
          )
        )
      }, timeoutMs)
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      proc!.stdin.write(encodeLine({ id, cmd, args }) + '\n')
    })
  }
  const p = queue.then(run, run)
  queue = p.catch(() => undefined)
  return p
}

export function shutdownOutlookBridge(): void {
  if (proc) {
    try {
      proc.stdin.write(encodeLine({ id: -1, cmd: 'quit', args: {} }) + '\n')
    } catch {
      /* déjà fermé */
    }
    setTimeout(() => stop('fermeture'), 500)
  }
}

// ---------------------------------------------------------------------------
// Commandes

let lastStatus: OutlookStatus = { available: false, account: null, accounts: [], problem: null }

/** Vérifie qu'Outlook classique répond (l'ouvre s'il est fermé) et renvoie le compte utilisé. */
export async function checkOutlook(): Promise<OutlookStatus> {
  try {
    const s = await call<{ version: string; name: string; smtp: string; accounts: string[] | null }>(
      'status',
      {},
      120_000
    )
    const accounts = (s.accounts ?? []).map((a) => a.toLowerCase())
    lastStatus = {
      available: true,
      account: { username: s.smtp || accounts[0] || '', name: s.name || s.smtp },
      accounts,
      problem: null
    }
  } catch (e) {
    lastStatus = { available: false, account: null, accounts: [], problem: (e as Error).message }
  }
  return lastStatus
}

export function outlookStatus(): OutlookStatus {
  return lastStatus
}

export interface OutlookMessage {
  to: string
  toName: string
  subject: string
  html: string
  /** Boîte d'envoi : un compte d'Outlook, ou une boîte partagée (envoi « en tant que »). */
  mailbox: string
  /** Référence cachée dans l'e-mail, pour le retrouver après une coupure. */
  ref: string | null
  headers: { name: string; value: string }[]
}

export function sendMail(m: OutlookMessage): Promise<void> {
  return call('send', { ...m }, 90_000)
}

/** L'e-mail de cette référence est-il déjà dans la boîte d'envoi ou les éléments envoyés ? */
export function findSent(ref: string, mailbox: string): Promise<boolean> {
  return call<boolean>('find', { ref, mailbox }, 120_000)
}

/** Nombre d'e-mails en attente dans la boîte d'envoi d'Outlook. */
export function outboxCount(): Promise<number> {
  return call<number>('outbox', {}, 60_000)
}

export interface InboxItem {
  id: string
  subject: string
  from: string
  received: string
  body: string
}

export async function listUnread(mailbox: string): Promise<InboxItem[]> {
  const r = await call<InboxItem[] | InboxItem | null>('inbox', { mailbox }, 180_000)
  if (!r) return []
  return Array.isArray(r) ? r : [r]
}

export function markProcessed(mailbox: string, ids: string[], folder: string): Promise<number> {
  if (ids.length === 0) return Promise.resolve(0)
  return call<number>('done', { mailbox, ids, folder }, 180_000)
}
