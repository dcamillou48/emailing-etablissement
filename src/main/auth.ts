// Connexion Microsoft 365 en mode « délégué » (client public, sans secret).
// La page de connexion Microsoft s'ouvre dans le navigateur, avec la double
// authentification de l'établissement. Les jetons sont gardés dans un fichier
// chiffré par Windows (safeStorage / DPAPI).

import { PublicClientApplication, type AccountInfo, type ICachePlugin } from '@azure/msal-node'
import { app, safeStorage, shell } from 'electron'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AuthStatus } from '../shared/types'

export const SCOPES = ['User.Read', 'Mail.Send.Shared', 'Mail.ReadWrite.Shared']

const CACHE_FILE = () => join(app.getPath('userData'), 'jetons-microsoft.bin')

const cachePlugin: ICachePlugin = {
  async beforeCacheAccess(ctx) {
    const f = CACHE_FILE()
    if (existsSync(f)) {
      try {
        ctx.tokenCache.deserialize(safeStorage.decryptString(readFileSync(f)))
      } catch {
        // Cache illisible (changement de session Windows…) : on repart de zéro.
      }
    }
  },
  async afterCacheAccess(ctx) {
    if (ctx.cacheHasChanged) {
      writeFileSync(CACHE_FILE(), safeStorage.encryptString(ctx.tokenCache.serialize()), { mode: 0o600 })
    }
  }
}

let pca: PublicClientApplication | null = null
let pcaKey = ''
let cfg = { tenantId: '', clientId: '' }

export function configureAuth(tenantId: string, clientId: string): void {
  cfg = { tenantId: tenantId.trim(), clientId: clientId.trim() }
}

function client(): PublicClientApplication {
  if (!cfg.tenantId || !cfg.clientId) {
    throw new Error(
      "La connexion Microsoft 365 n'est pas configurée : saisissez l'identifiant du locataire et celui de l'application dans Réglages."
    )
  }
  const key = `${cfg.tenantId}/${cfg.clientId}`
  if (!pca || pcaKey !== key) {
    pca = new PublicClientApplication({
      auth: {
        clientId: cfg.clientId,
        authority: `https://login.microsoftonline.com/${cfg.tenantId}`
      },
      cache: { cachePlugin }
    })
    pcaKey = key
  }
  return pca
}

async function currentAccount(): Promise<AccountInfo | null> {
  if (!cfg.tenantId || !cfg.clientId) return null
  const accounts = await client().getTokenCache().getAllAccounts()
  return accounts[0] ?? null
}

export async function authStatus(): Promise<AuthStatus> {
  const configured = Boolean(cfg.tenantId && cfg.clientId)
  const acc = configured ? await currentAccount() : null
  return { configured, account: acc ? { username: acc.username, name: acc.name ?? acc.username } : null }
}

const PAGE = (title: string, text: string): string =>
  `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>${title}</title>
  <body style="font-family:Segoe UI,Arial,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f3f4f6">
  <div style="background:#fff;padding:32px 40px;border-radius:8px;max-width:480px;text-align:center">
  <h2 style="margin-top:0">${title}</h2><p>${text}</p></div></body></html>`

export async function login(): Promise<AuthStatus> {
  await client().acquireTokenInteractive({
    scopes: SCOPES,
    prompt: 'select_account',
    openBrowser: async (url) => {
      await shell.openExternal(url)
    },
    successTemplate: PAGE('Connexion réussie', 'Vous pouvez fermer cet onglet et revenir au logiciel.'),
    errorTemplate: PAGE('Échec de la connexion', 'Revenez au logiciel et réessayez.')
  })
  return authStatus()
}

export async function logout(): Promise<AuthStatus> {
  const acc = await currentAccount()
  if (acc) await client().getTokenCache().removeAccount(acc)
  const f = CACHE_FILE()
  if (existsSync(f)) unlinkSync(f)
  return authStatus()
}

export class NotSignedInError extends Error {
  constructor() {
    super('Vous n’êtes pas connecté à Microsoft 365 : cliquez sur « Se connecter ».')
  }
}

/** Jeton d'accès valide pour Microsoft Graph, renouvelé sans intervention tant que possible. */
export async function getAccessToken(): Promise<string> {
  const account = await currentAccount()
  if (!account) throw new NotSignedInError()
  try {
    const r = await client().acquireTokenSilent({ account, scopes: SCOPES })
    return r.accessToken
  } catch {
    throw new NotSignedInError()
  }
}
