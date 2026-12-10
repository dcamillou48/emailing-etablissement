import { describe, expect, it } from 'vitest'
import {
  classifyInboxMessage,
  delayBetweenSends,
  estimateDurationMinutes,
  extractUnsubCode,
  guessMapping,
  isSensitiveColumn,
  newUnsubCode,
  normalizeEmail,
  personalize,
  renderEmail,
  textToHtml,
  unsubscribeMailto
} from '../src/main/content'

const contact = { email: 'camille@exemple.fr', firstName: 'Camille', lastName: 'Durand', classe: '2nde A', unsubCode: 'ABCDEFGHJKLMNPQR' }
const entity = { name: 'Vie scolaire', mailbox: 'vie-scolaire@exemple.fr', footer: '1 rue de l’École\n75000 Paris' }

describe('adresses', () => {
  it('normalise et valide', () => {
    expect(normalizeEmail('  Camille.Durand@Exemple.FR ')).toBe('camille.durand@exemple.fr')
    expect(normalizeEmail('mailto:a@b.fr')).toBe('a@b.fr')
    expect(normalizeEmail('pas une adresse')).toBeNull()
    expect(normalizeEmail('a@b')).toBeNull()
    expect(normalizeEmail(null)).toBeNull()
  })
})

describe('désinscription', () => {
  it('génère des codes de 16 caractères sans ambiguïté', () => {
    const codes = new Set(Array.from({ length: 500 }, newUnsubCode))
    expect(codes.size).toBe(500)
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{16}$/)
  })
  it('retrouve le code dans l’objet, y compris dans une réponse', () => {
    expect(extractUnsubCode('DESINSCRIPTION ABCDEFGHJKLMNPQR')).toBe('ABCDEFGHJKLMNPQR')
    expect(extractUnsubCode('RE: desinscription abcdefghjklmnpqr')).toBe('ABCDEFGHJKLMNPQR')
    expect(extractUnsubCode('Question sur la sortie')).toBeNull()
  })
  it('construit un lien mailto pré-rempli', () => {
    const m = unsubscribeMailto('vs@exemple.fr', 'ABCDEFGHJKLMNPQR')
    expect(m.startsWith('mailto:vs@exemple.fr?subject=DESINSCRIPTION%20ABCDEFGHJKLMNPQR')).toBe(true)
  })
})

describe('personnalisation', () => {
  it('remplace les champs et échappe le HTML', () => {
    expect(personalize('Bonjour {{prenom}} {{ NOM }} ({{classe}})', contact, false)).toBe('Bonjour Camille Durand (2nde A)')
    expect(personalize('{{prénom}}', contact, false)).toBe('Camille')
    expect(personalize('{{prenom}}', { ...contact, firstName: '<b>x</b>' }, true)).toBe('&lt;b&gt;x&lt;/b&gt;')
    expect(personalize('{{inconnu}}', contact, false)).toBe('{{inconnu}}')
  })
  it('convertit le texte simple en paragraphes avec liens', () => {
    const h = textToHtml('Bonjour,\n\nVoir https://exemple.fr/page.\nMerci')
    expect(h).toContain('<p')
    expect(h).toContain('<a href="https://exemple.fr/page"')
    expect(h).toContain('<br>')
  })
})

describe('rendu de l’e-mail', () => {
  it('ajoute le lien de désinscription aux envois d’information', () => {
    const r = renderEmail({ subject: 'Info {{prenom}}', body: 'Bonjour {{prenom}}', bodyFormat: 'texte', kind: 'non_essentiel', entity, contact })
    expect(r.subject).toBe('Info Camille')
    expect(r.html).toContain('Bonjour Camille')
    expect(r.html).toContain('Se désinscrire')
    expect(r.unsubscribeMailto).toContain('ABCDEFGHJKLMNPQR')
    expect(r.text).toContain('Bonjour Camille')
    expect(r.text).toContain('75000 Paris')
  })
  it('n’en met pas aux envois essentiels', () => {
    const r = renderEmail({ subject: 'S', body: 'B', bodyFormat: 'texte', kind: 'essentiel', entity, contact })
    expect(r.unsubscribeMailto).toBeNull()
    expect(r.html).not.toContain('Se désinscrire')
  })
})

describe('import', () => {
  it('écarte les colonnes sensibles', () => {
    for (const h of ['Santé', 'Info médicale', 'Moyenne T1', 'Situation familiale', 'Boursier', 'PAI']) expect(isSensitiveColumn(h)).toBe(true)
    for (const h of ['Nom', 'Prénom', 'Classe', 'E-mail', 'Courriel élève']) expect(isSensitiveColumn(h)).toBe(false)
  })
  it('devine les colonnes', () => {
    expect(guessMapping(['NOM', 'Prénom', 'Division', 'Courriel', 'Santé'])).toEqual({
      email: 'Courriel', firstName: 'Prénom', lastName: 'NOM', classe: 'Division'
    })
    expect(guessMapping(['Nom de famille', 'Prenom', 'Classe', 'Adresse e-mail']).email).toBe('Adresse e-mail')
  })
})

describe('tri des retours', () => {
  it('reconnaît une désinscription', () => {
    expect(classifyInboxMessage({ subject: 'DESINSCRIPTION ABCDEFGHJKLMNPQR', from: 'x@y.fr', bodyText: '' })).toEqual({ kind: 'unsubscribe', code: 'ABCDEFGHJKLMNPQR' })
  })
  it('reconnaît un rebond définitif Microsoft', () => {
    const k = classifyInboxMessage({
      subject: 'Non remis : Info',
      from: 'postmaster@exemple.onmicrosoft.com',
      bodyText: "Impossible de remettre votre message à inconnu@gmail.com. Remote Server returned '550 5.1.1 User unknown'"
    })
    expect(k).toEqual({ kind: 'bounce', hard: true, addresses: ['inconnu@gmail.com'] })
  })
  it('reconnaît un rebond temporaire', () => {
    const k = classifyInboxMessage({ subject: 'Remise différée : Info', from: 'postmaster@x.fr', bodyText: 'a@b.fr 4.4.7 boîte pleine' })
    expect(k.kind === 'bounce' && k.hard).toBe(false)
  })
  it('laisse les réponses humaines', () => {
    expect(classifyInboxMessage({ subject: 'RE: Sortie au musée', from: 'parent@gmail.com', bodyText: 'Merci !' })).toEqual({ kind: 'reply' })
  })
})

describe('rythme', () => {
  it('respecte la limite de 30/min', () => {
    expect(delayBetweenSends(25)).toBe(2400)
    expect(delayBetweenSends(100)).toBe(2000)
    expect(estimateDurationMinutes(1000, 25)).toBe(40)
  })
})
