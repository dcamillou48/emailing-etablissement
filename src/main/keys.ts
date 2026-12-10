// Clé de chiffrement de la base.
// Tirée au hasard au premier lancement, puis rangée chiffrée par Windows (DPAPI,
// via safeStorage d'Electron) : seule la session Windows de l'utilisateur peut la relire.
// La même clé, affichée une seule fois, sert de « clé de secours » pour restaurer
// une sauvegarde sur un autre ordinateur.

import { app, safeStorage } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const KEY_FILE = () => join(app.getPath('userData'), 'cle-base.bin')

export interface DbKey {
  key: string
  /** true si la clé vient d'être créée (premier lancement). */
  created: boolean
}

export function loadOrCreateDbKey(): DbKey {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Le coffre sécurisé de Windows n'est pas disponible : impossible de protéger la base.")
  }
  const file = KEY_FILE()
  if (existsSync(file)) {
    return { key: safeStorage.decryptString(readFileSync(file)), created: false }
  }
  const key = randomBytes(32).toString('hex').toUpperCase()
  writeFileSync(file, safeStorage.encryptString(key), { mode: 0o600 })
  return { key, created: true }
}

/** Présentation lisible : 8 groupes de 8 caractères. */
export function formatRecoveryKey(key: string): string {
  return key.match(/.{1,8}/g)?.join('-') ?? key
}
