import ExcelJS from 'exceljs'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type DB, openDatabase } from '../src/main/db'
import { previewImport, runImport } from '../src/main/importer'
import { listContacts } from '../src/main/store'

let dir: string
let db: DB
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'import-'))
  db = openDatabase(join(dir, 't.db'), 'k')
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('import Excel', () => {
  it('importe un .xlsx, ignore les adresses invalides, les doublons et les colonnes sensibles', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Élèves')
    ws.addRow(['NOM', 'Prénom', 'Classe', 'Courriel', 'Santé'])
    ws.addRow(['Durand', 'Camille', '2nde A', 'camille@exemple.fr', 'asthme'])
    ws.addRow(['Martin', 'Léo', '2nde B', { text: 'leo@exemple.fr', hyperlink: 'mailto:leo@exemple.fr' }, ''])
    ws.addRow(['Petit', 'Zoé', '1re A', 'pas-une-adresse', ''])
    ws.addRow(['Durand', 'Camille', '2nde A', 'CAMILLE@exemple.fr', ''])
    const file = join(dir, 'eleves.xlsx')
    await wb.xlsx.writeFile(file)

    const p = await previewImport(file)
    expect(p.rowCount).toBe(4)
    expect(p.sensitive).toEqual(['Santé'])
    expect(p.sample[0][4]).toBe('•••')
    expect(p.guess.email).toBe('Courriel')

    const r = runImport(db, p.token, p.guess)
    expect(r).toEqual({ added: 2, updated: 0, invalid: 1, duplicatesInFile: 1 })
    const { rows } = listContacts(db, {})
    expect(rows.map((c) => c.email).sort()).toEqual(['camille@exemple.fr', 'leo@exemple.fr'])
    expect(() => runImport(db, p.token, p.guess)).toThrow() // l'aperçu est oublié après l'import
  })

  it('lit un CSV à points-virgules (export Excel français)', async () => {
    const file = join(dir, 'eleves.csv')
    writeFileSync(file, 'Nom;Prénom;Classe;E-mail\nDurand;Camille;2nde A;camille@exemple.fr\n')
    const p = await previewImport(file)
    expect(p.headers).toEqual(['Nom', 'Prénom', 'Classe', 'E-mail'])
    expect(runImport(db, p.token, p.guess).added).toBe(1)
  })
})
