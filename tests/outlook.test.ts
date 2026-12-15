import { describe, expect, it } from 'vitest'
import { checkOutlook, decodeLine, encodeLine, parseBridgeError, shutdownOutlookBridge } from '../src/main/outlook'

describe('pont Outlook', () => {
  it('encode et décode une ligne avec des accents', () => {
    const msg = { id: 3, ok: true, value: { subject: 'Réunion parents-élèves à 18 h' } }
    const line = encodeLine(msg)
    expect(line).toMatch(/^[A-Za-z0-9+/=]+$/)
    expect(decodeLine(line + '\r')).toEqual(msg)
  })

  it('ignore les lignes qui ne viennent pas du script', () => {
    expect(decodeLine('')).toBeNull()
    expect(decodeLine('AVERTISSEMENT : quelque chose')).toBeNull()
    expect(decodeLine('bm9uIGpzb24=')).toBeNull()
  })

  it('reconnaît les erreurs codées du script', () => {
    const e = parseBridgeError("[OUTLOOK_ABSENT] Outlook classique n'est pas installé.")
    expect(e.code).toBe('OUTLOOK_ABSENT')
    expect(e.blocking).toBe(true)
    expect(e.message).toBe("Outlook classique n'est pas installé.")
  })

  it('traduit une erreur COM inconnue sans bloquer la campagne', () => {
    const e = parseBridgeError('Exception from HRESULT: 0x80004004 (E_ABORT)')
    expect(e.blocking).toBe(false)
    expect(e.message).toMatch(/Autoriser/)
  })

  // Sur Windows (CI), lance vraiment le script PowerShell : sans Outlook, il doit le dire clairement.
  it.runIf(process.platform === 'win32')(
    'signale clairement un poste sans Outlook classique',
    async () => {
      const s = await checkOutlook()
      shutdownOutlookBridge()
      if (s.available) return // poste de développement avec Outlook
      expect(s.problem).toMatch(/Outlook/)
      expect(s.problem).not.toMatch(/^\[/)
    },
    150_000
  )

  it.runIf(process.platform !== 'win32')('refuse proprement hors Windows', async () => {
    const s = await checkOutlook()
    expect(s.available).toBe(false)
    expect(s.problem).toMatch(/Windows/)
  })
})
