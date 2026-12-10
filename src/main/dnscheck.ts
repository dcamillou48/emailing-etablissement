// Vérifie les trois réglages DNS qui protègent la délivrabilité : SPF, DKIM, DMARC.

import { promises as dns } from 'node:dns'
import type { DomainCheck } from '../shared/types'

async function txt(name: string): Promise<string[]> {
  try {
    return (await dns.resolveTxt(name)).map((parts) => parts.join(''))
  } catch {
    return []
  }
}

async function cname(name: string): Promise<string | null> {
  try {
    return (await dns.resolveCname(name))[0] ?? null
  } catch {
    return null
  }
}

export async function checkDomain(domain: string): Promise<DomainCheck> {
  const spfRecord = (await txt(domain)).find((t) => t.toLowerCase().startsWith('v=spf1'))
  const spfOk = Boolean(spfRecord && /include:spf\.protection\.outlook\.com/i.test(spfRecord))

  const [s1, s2] = await Promise.all([cname(`selector1._domainkey.${domain}`), cname(`selector2._domainkey.${domain}`)])
  const dkimOk = Boolean(s1 && s2)

  const dmarcRecord = (await txt(`_dmarc.${domain}`)).find((t) => t.toLowerCase().startsWith('v=dmarc1'))
  const policy = dmarcRecord?.match(/;\s*p=(\w+)/i)?.[1]?.toLowerCase()

  return {
    domain,
    spf: {
      ok: spfOk,
      detail: spfRecord
        ? spfOk
          ? 'Microsoft 365 est autorisé à envoyer pour ce domaine.'
          : `Enregistrement présent mais sans include:spf.protection.outlook.com (${spfRecord}).`
        : 'Aucun enregistrement SPF trouvé.'
    },
    dkim: {
      ok: dkimOk,
      detail: dkimOk
        ? 'Les 2 enregistrements DKIM de Microsoft 365 sont publiés.'
        : 'Enregistrements DKIM selector1/selector2 absents : DKIM est sans doute désactivé.'
    },
    dmarc: {
      ok: Boolean(policy),
      detail: policy
        ? `Politique DMARC : p=${policy}${policy === 'none' ? ' (surveillance seulement, à durcir ensuite)' : ''}.`
        : 'Aucun enregistrement DMARC trouvé.'
    }
  }
}
