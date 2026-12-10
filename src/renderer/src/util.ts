import { notifications } from '@mantine/notifications'

export function notifyError(e: unknown): void {
  notifications.show({ color: 'red', title: 'Erreur', message: (e as Error).message ?? String(e), autoClose: 10000 })
}

export function notifyOk(message: string): void {
  notifications.show({ color: 'green', message })
}

/** Exécute une action et affiche l'erreur éventuelle. */
export async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn()
  } catch (e) {
    notifyError(e)
    return undefined
  }
}

export function formatDate(s: string | null): string {
  if (!s) return '—'
  // Les dates SQLite sont en UTC sans fuseau.
  const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z')
  return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

export const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  brouillon: { label: 'Brouillon', color: 'gray' },
  en_cours: { label: 'Envoi en cours', color: 'blue' },
  en_pause: { label: 'En pause', color: 'orange' },
  terminee: { label: 'Terminée', color: 'green' },
  a_envoyer: { label: 'À envoyer', color: 'gray' },
  envoye: { label: 'Envoyé', color: 'green' },
  echec: { label: 'Échec', color: 'red' },
  rebond: { label: 'Rebond', color: 'orange' },
  actif: { label: 'Actif', color: 'green' }
}
