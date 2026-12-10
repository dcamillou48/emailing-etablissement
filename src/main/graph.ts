// Appels à Microsoft Graph (envoi et lecture des e-mails des boîtes partagées).

import { getAccessToken } from './auth'

const BASE = 'https://graph.microsoft.com/v1.0'

export class GraphError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message)
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export interface GraphOptions {
  /** Appelé quand Microsoft demande de ralentir, avec l'attente en secondes. */
  onThrottle?: (seconds: number) => void
}

export async function graph<T = unknown>(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  opts: GraphOptions = {}
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const token = await getAccessToken()
    const res = await fetch(path.startsWith('http') ? path : BASE + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    })

    // Trop de requêtes (429) ou service momentanément indisponible : on attend puis on réessaie.
    if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt < 8) {
      const retryAfter = Number(res.headers.get('Retry-After')) || Math.min(2 ** attempt * 5, 120)
      opts.onThrottle?.(retryAfter)
      await sleep(retryAfter * 1000)
      continue
    }

    if (res.status === 204 || res.status === 202) return undefined as T
    const text = await res.text()
    if (!res.ok) {
      let code = 'Erreur'
      let message = text
      try {
        const j = JSON.parse(text) as { error?: { code?: string; message?: string } }
        code = j.error?.code ?? code
        message = j.error?.message ?? message
      } catch {
        /* réponse non JSON */
      }
      throw new GraphError(res.status, code, explain(res.status, code, message))
    }
    return (text ? JSON.parse(text) : undefined) as T
  }
}

function explain(status: number, code: string, message: string): string {
  if (status === 401) return 'Microsoft 365 a refusé la connexion : reconnectez-vous.'
  if (status === 403 || code === 'ErrorAccessDenied')
    return "Accès refusé par Microsoft 365 : votre compte n'a peut-être pas les droits « Accès total » et « Envoyer en tant que » sur cette boîte partagée, ou les permissions de l'application n'ont pas reçu le consentement administrateur."
  if (code === 'ErrorInvalidUser' || code === 'MailboxNotEnabledForRESTAPI' || status === 404)
    return `Boîte introuvable ou inaccessible (${message}). Vérifiez l'adresse de la boîte partagée de l'entité.`
  if (code === 'ErrorSendAsDenied') return "Envoi refusé : le droit « Envoyer en tant que » manque sur cette boîte partagée."
  return `${code} (${status}) : ${message}`
}

export function enc(s: string): string {
  return encodeURIComponent(s)
}
