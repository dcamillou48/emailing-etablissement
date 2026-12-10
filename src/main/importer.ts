// Import des contacts depuis un fichier Excel (.xlsx) ou CSV.
// Le fichier n'est jamais copié : ses lignes sont lues en mémoire, importées, puis oubliées.
// Les colonnes qui ressemblent à des données sensibles ne sont jamais importées.

import ExcelJS from 'exceljs'
import { randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import type { ImportMapping, ImportPreview, ImportResult } from '../shared/types'
import { type DB, log } from './db'
import { guessMapping, isSensitiveColumn, normalizeEmail } from './content'
import { upsertContact } from './store'

interface Parsed {
  fileName: string
  headers: string[]
  rows: string[][]
}

const pending = new Map<string, Parsed>()

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (v instanceof Date) return v.toLocaleDateString('fr-FR')
  if (typeof v === 'object') {
    if ('text' in v && typeof v.text === 'string') return v.text.trim() // lien hypertexte
    if ('richText' in v) return v.richText.map((t) => t.text).join('').trim()
    if ('result' in v) return cellText(v.result as ExcelJS.CellValue) // formule
  }
  return String(v).trim()
}

export async function readSpreadsheet(file: string): Promise<Parsed> {
  const wb = new ExcelJS.Workbook()
  const ext = extname(file).toLowerCase()
  let ws: ExcelJS.Worksheet | undefined
  if (ext === '.csv') {
    ws = await wb.csv.readFile(file, {
      parserOptions: { delimiter: await sniffDelimiter(file) }
    })
  } else if (ext === '.xlsx') {
    await wb.xlsx.readFile(file)
    ws = wb.worksheets[0]
  } else {
    throw new Error(
      'Format non pris en charge. Dans Excel, faites « Fichier > Enregistrer sous » et choisissez « Classeur Excel (.xlsx) ».'
    )
  }
  if (!ws) throw new Error('Le fichier ne contient aucune feuille.')

  const all: string[][] = []
  ws.eachRow({ includeEmpty: false }, (row) => {
    const values = row.values as ExcelJS.CellValue[] // l'indice 0 est vide chez ExcelJS
    all.push(values.slice(1).map(cellText))
  })
  if (all.length === 0) throw new Error('Le fichier est vide.')

  const width = Math.max(...all.map((r) => r.length))
  const headers = Array.from({ length: width }, (_, i) => all[0][i] || `Colonne ${i + 1}`)
  const rows = all
    .slice(1)
    .map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''))
    .filter((r) => r.some((c) => c !== ''))
  return { fileName: basename(file), headers, rows }
}

async function sniffDelimiter(file: string): Promise<string> {
  const { readFile } = await import('node:fs/promises')
  const first = (await readFile(file, 'utf8')).split(/\r?\n/, 1)[0] ?? ''
  return (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ','
}

export async function previewImport(file: string): Promise<ImportPreview> {
  const parsed = await readSpreadsheet(file)
  const token = randomUUID()
  pending.set(token, parsed)
  const sensitive = parsed.headers.filter(isSensitiveColumn)
  // On ne montre jamais le contenu des colonnes sensibles, même en aperçu.
  const sample = parsed.rows
    .slice(0, 5)
    .map((r) => r.map((v, i) => (sensitive.includes(parsed.headers[i]) ? '•••' : v)))
  return {
    token,
    fileName: parsed.fileName,
    headers: parsed.headers,
    sample,
    rowCount: parsed.rows.length,
    sensitive,
    guess: guessMapping(parsed.headers)
  }
}

export function cancelImport(token: string): void {
  pending.delete(token)
}

export function runImport(db: DB, token: string, mapping: ImportMapping): ImportResult {
  const parsed = pending.get(token)
  if (!parsed) throw new Error("L'aperçu a expiré : choisissez à nouveau le fichier.")
  if (!mapping.email) throw new Error('Indiquez la colonne qui contient les adresses e-mail.')
  for (const col of Object.values(mapping)) {
    if (col && isSensitiveColumn(col)) throw new Error(`La colonne « ${col} » ressemble à une donnée sensible : elle ne peut pas être importée.`)
  }
  const idx = (col: string | null) => (col ? parsed.headers.indexOf(col) : -1)
  const iEmail = idx(mapping.email)
  const iFirst = idx(mapping.firstName)
  const iLast = idx(mapping.lastName)
  const iClasse = idx(mapping.classe)
  const get = (r: string[], i: number) => (i >= 0 ? r[i] ?? '' : '')

  const result: ImportResult = { added: 0, updated: 0, invalid: 0, duplicatesInFile: 0 }
  const seen = new Set<string>()
  db.transaction(() => {
    for (const r of parsed.rows) {
      const email = normalizeEmail(get(r, iEmail))
      if (!email) {
        result.invalid++
        continue
      }
      if (seen.has(email)) {
        result.duplicatesInFile++
        continue
      }
      seen.add(email)
      const outcome = upsertContact(db, {
        email,
        firstName: get(r, iFirst),
        lastName: get(r, iLast),
        classe: get(r, iClasse)
      })
      result[outcome]++
    }
    log(
      db,
      'Import de contacts',
      `${parsed.fileName} : ${result.added} ajouté(s), ${result.updated} mis à jour, ${result.invalid} invalide(s)`
    )
  })()
  pending.delete(token)
  return result
}
