// Fonctions « pures » (sans accès à Electron, à la base ni à Internet) :
// mise en forme des e-mails, désinscription, contrôles d'import, tri des retours.
// Elles sont couvertes par les tests automatiques (tests/content.test.ts).

import { randomInt } from 'node:crypto'
import { convert } from 'html-to-text'
import type { BodyFormat, CampaignKind, ImportMapping } from '../shared/types'

export interface MergeContact {
  email: string
  firstName: string
  lastName: string
  classe: string
  unsubCode: string
}

export interface MergeEntity {
  name: string
  mailbox: string
  footer: string
}

// ---------------------------------------------------------------------------
// Adresses e-mail

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i

export function normalizeEmail(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null
  const s = String(raw).trim().replace(/^mailto:/i, '').toLowerCase()
  return EMAIL_RE.test(s) ? s : null
}

export function domainOf(email: string): string {
  return email.split('@')[1]?.toLowerCase() ?? ''
}

// ---------------------------------------------------------------------------
// Code de désinscription : 16 caractères, sans caractères ambigus (0/O, 1/I).

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function newUnsubCode(): string {
  let s = ''
  for (let i = 0; i < 16; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  return s
}

export const UNSUB_SUBJECT_PREFIX = 'DESINSCRIPTION'

export function unsubscribeMailto(mailbox: string, code: string): string {
  const subject = encodeURIComponent(`${UNSUB_SUBJECT_PREFIX} ${code}`)
  const body = encodeURIComponent(
    "Je ne souhaite plus recevoir ces messages d'information. (Il suffit d'envoyer cet e-mail sans le modifier.)"
  )
  return `mailto:${mailbox}?subject=${subject}&body=${body}`
}

export function extractUnsubCode(subject: string): string | null {
  const m = new RegExp(`${UNSUB_SUBJECT_PREFIX}\\s+([${CODE_ALPHABET}]{16})\\b`, 'i').exec(subject)
  return m ? m[1].toUpperCase() : null
}

// ---------------------------------------------------------------------------
// Personnalisation et mise en forme

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const FIELDS: Record<string, (c: MergeContact) => string> = {
  prenom: (c) => c.firstName,
  nom: (c) => c.lastName,
  classe: (c) => c.classe,
  email: (c) => c.email
}

/** Remplace {{prenom}}, {{nom}}, {{classe}}, {{email}}. */
export function personalize(template: string, c: MergeContact, html: boolean): string {
  return template.replace(/\{\{\s*([a-zé]+)\s*\}\}/gi, (whole, key: string) => {
    const k = key.toLowerCase().replace('é', 'e')
    const f = FIELDS[k]
    if (!f) return whole
    const v = f(c)
    return html ? escapeHtml(v) : v
  })
}

/** Texte simple → HTML : paragraphes sur ligne vide, retours à la ligne, liens cliquables. */
export function textToHtml(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const safe = escapeHtml(p).replace(
        /(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g,
        '<a href="$1" style="color:#1c5fb8">$1</a>'
      )
      return `<p style="margin:0 0 16px 0">${safe.replace(/\n/g, '<br>')}</p>`
    })
    .join('\n')
}

export interface RenderInput {
  subject: string
  body: string
  bodyFormat: BodyFormat
  kind: CampaignKind
  entity: MergeEntity
  contact: MergeContact
}

export interface RenderedEmail {
  subject: string
  html: string
  text: string
  unsubscribeMailto: string | null
}

/** Produit l'e-mail final d'un destinataire : HTML lisible sur téléphone et dans Outlook, plus sa version texte. */
export function renderEmail(input: RenderInput): RenderedEmail {
  const { entity, contact } = input
  const subject = personalize(input.subject, contact, false)
  const bodyTemplate = input.bodyFormat === 'texte' ? textToHtml(input.body) : input.body
  const bodyHtml = personalize(bodyTemplate, contact, true)

  const unsub =
    input.kind === 'non_essentiel' ? unsubscribeMailto(entity.mailbox, contact.unsubCode) : null

  const footerLines = [
    entity.footer ? textToHtml(entity.footer) : '',
    unsub
      ? `<p style="margin:0">Vous recevez ce message car vous êtes inscrit(e) auprès de ${escapeHtml(
          entity.name
        )}. <a href="${unsub}" style="color:#555">Se désinscrire</a> (un e-mail pré-rempli s'ouvre : il suffit de l'envoyer).</p>`
      : `<p style="margin:0">Message d'information de ${escapeHtml(entity.name)}.</p>`
  ].join('\n')

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:6px">
<tr><td style="padding:20px 28px;border-bottom:3px solid #1c5fb8;font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:bold;color:#1f2937">${escapeHtml(
    entity.name
  )}</td></tr>
<tr><td style="padding:24px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">
${bodyHtml}
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e5e7eb;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#6b7280">
${footerLines}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`

  const text = convert(html, {
    wordwrap: 78,
    selectors: [
      { selector: 'a', options: { hideLinkHrefIfSameAsText: true } },
      { selector: 'title', format: 'skip' }
    ]
  })

  return { subject, html, text, unsubscribeMailto: unsub }
}

// ---------------------------------------------------------------------------
// Import Excel : minimisation et devinette des colonnes

const SENSITIVE_RE =
  /sant[eé]|m[eé]dic|maladie|handicap|allerg|traitement|pai\b|religi|confession|origine|ethni|nationalit|casier|judic|sanction|discipl|note|moyenne|bulletin|appr[eé]ciation|famil|divorc|garde|social|boursi|revenu|quotient|nir|s[eé]cu|num[eé]ro de s[eé]curit/i

export function isSensitiveColumn(header: string): boolean {
  return SENSITIVE_RE.test(header)
}

function norm(h: string): string {
  return h
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
}

export function guessMapping(headers: string[]): ImportMapping {
  const find = (tests: RegExp[]): string | null => {
    for (const t of tests) {
      const h = headers.find((x) => !isSensitiveColumn(x) && t.test(norm(x)))
      if (h) return h
    }
    return null
  }
  return {
    email: find([/^e?mail$/, /^courriel$/, /^adressee?mail/, /mail/, /courriel/]),
    firstName: find([/^prenom/, /^firstname/, /prenom/]),
    lastName: find([/^nom$/, /^nomdefamille/, /^nomeleve/, /^lastname/, /^nom/]),
    classe: find([/^classe$/, /^division$/, /^groupe$/, /classe/, /^niveau/])
  }
}

// ---------------------------------------------------------------------------
// Tri des messages arrivés dans la boîte partagée

export type InboxKind =
  | { kind: 'unsubscribe'; code: string }
  | { kind: 'bounce'; hard: boolean; addresses: string[] }
  | { kind: 'reply' }

const NDR_SUBJECT_RE =
  /^(undeliverable|non remis|impossible de remettre|[ée]chec de (la )?remise|delivery status notification|mail delivery (failed|subsystem)|returned mail|delivery has failed|remise diff[ée]r[ée]e|delayed)/i
const NDR_FROM_RE = /(postmaster|mailer-daemon|microsoftexchange[0-9a-f]+)@/i

export function classifyInboxMessage(msg: { subject: string; from: string; bodyText: string }): InboxKind {
  const code = extractUnsubCode(msg.subject)
  if (code) return { kind: 'unsubscribe', code }

  if (NDR_SUBJECT_RE.test(msg.subject.trim()) || NDR_FROM_RE.test(msg.from)) {
    const body = msg.bodyText
    const codes = [...body.matchAll(/\b([245])\.\d{1,3}\.\d{1,3}\b/g)].map((m) => m[1])
    const delayed = /remise diff[ée]r[ée]e|delayed|n'a pas encore pu|has not yet been delivered/i.test(
      msg.subject + ' ' + body
    )
    const hard = codes.includes('5') && !delayed
    const addresses = [
      ...new Set(
        [...body.matchAll(/[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)]
          .map((m) => m[0].toLowerCase())
          .filter((a) => !NDR_FROM_RE.test(a + '@'))
      )
    ]
    return { kind: 'bounce', hard, addresses }
  }

  return { kind: 'reply' }
}

// ---------------------------------------------------------------------------
// Rythme d'envoi

export function delayBetweenSends(ratePerMinute: number): number {
  const r = Math.min(Math.max(ratePerMinute, 1), 30)
  return Math.ceil(60_000 / r)
}

export function estimateDurationMinutes(count: number, ratePerMinute: number): number {
  return Math.ceil((count * delayBetweenSends(ratePerMinute)) / 60_000)
}
