// Base de données locale chiffrée (SQLite + SQLCipher, AES-256).
// La structure évolue par « migrations » numérotées : on n'en modifie jamais une
// déjà publiée, on en ajoute une nouvelle à la fin de la liste.

import Database from 'better-sqlite3-multiple-ciphers'
import { createHash } from 'node:crypto'

export type DB = Database.Database

const MIGRATIONS: string[] = [
  // 1 — structure initiale
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE entities (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    mailbox     TEXT NOT NULL,
    sender_name TEXT NOT NULL DEFAULT '',
    footer      TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE contacts (
    id           INTEGER PRIMARY KEY,
    email        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    first_name   TEXT NOT NULL DEFAULT '',
    last_name    TEXT NOT NULL DEFAULT '',
    classe       TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'actif' CHECK (status IN ('actif','rebond')),
    soft_bounces INTEGER NOT NULL DEFAULT 0,
    unsub_code   TEXT NOT NULL UNIQUE,
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX contacts_classe ON contacts(classe);

  CREATE TABLE unsubscribes (
    id         INTEGER PRIMARY KEY,
    contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    entity_id  INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    source     TEXT NOT NULL,
    at         TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (contact_id, entity_id)
  );

  CREATE TABLE campaigns (
    id            INTEGER PRIMARY KEY,
    entity_id     INTEGER REFERENCES entities(id) ON DELETE SET NULL,
    name          TEXT NOT NULL,
    subject       TEXT NOT NULL DEFAULT '',
    body          TEXT NOT NULL DEFAULT '',
    body_format   TEXT NOT NULL DEFAULT 'texte' CHECK (body_format IN ('texte','html')),
    kind          TEXT NOT NULL DEFAULT 'non_essentiel' CHECK (kind IN ('essentiel','non_essentiel')),
    target_classe TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL DEFAULT 'brouillon'
                  CHECK (status IN ('brouillon','en_cours','en_pause','terminee')),
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    started_at    TEXT,
    finished_at   TEXT
  );

  -- Une ligne par destinataire et par campagne : c'est la « file d'envoi ».
  CREATE TABLE sends (
    id                  INTEGER PRIMARY KEY,
    campaign_id         INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    contact_id          INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    email               TEXT NOT NULL,
    mailbox             TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'a_envoyer'
                        CHECK (status IN ('a_envoyer','en_cours','envoye','echec','rebond')),
    ref                 TEXT NOT NULL UNIQUE,
    graph_id            TEXT,
    internet_message_id TEXT,
    error               TEXT,
    sent_at             TEXT,
    UNIQUE (campaign_id, contact_id)
  );
  CREATE INDEX sends_status ON sends(campaign_id, status);
  CREATE INDEX sends_quota ON sends(mailbox, sent_at);

  CREATE TABLE inbox_replies (
    id         INTEGER PRIMARY KEY,
    entity_id  INTEGER REFERENCES entities(id) ON DELETE CASCADE,
    graph_id   TEXT NOT NULL UNIQUE,
    received   TEXT,
    seen       INTEGER NOT NULL DEFAULT 0
  );

  -- Journal chaîné : chaque ligne contient l'empreinte de la précédente.
  CREATE TABLE journal (
    id        INTEGER PRIMARY KEY,
    at        TEXT NOT NULL,
    action    TEXT NOT NULL,
    detail    TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    hash      TEXT NOT NULL
  );
  `
]

export function openDatabase(file: string, key: string): DB {
  const db = new Database(file)
  db.pragma(`cipher='sqlcipher'`)
  db.pragma(`legacy=4`)
  db.pragma(`key='${key.replace(/'/g, "''")}'`)
  // Vérifie que la clé est la bonne (lève une erreur sinon).
  db.prepare('SELECT count(*) FROM sqlite_master').get()
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  migrate(db)
  return db
}

export function migrate(db: DB): void {
  const current = db.pragma('user_version', { simple: true }) as number
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v])
      db.pragma(`user_version = ${v + 1}`)
    })()
  }
}

// ---------------------------------------------------------------------------
// Réglages (clé/valeur)

export function getSetting(db: DB, key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row ? row.value : null
}

export function setSetting(db: DB, key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value)
}

// ---------------------------------------------------------------------------
// Journal infalsifiable

function journalHash(prev: string, at: string, action: string, detail: string): string {
  return createHash('sha256').update(`${prev}|${at}|${action}|${detail}`).digest('hex')
}

export function log(db: DB, action: string, detail = ''): void {
  const last = db.prepare('SELECT hash FROM journal ORDER BY id DESC LIMIT 1').get() as
    | { hash: string }
    | undefined
  const prev = last?.hash ?? 'origine'
  const at = new Date().toISOString()
  db.prepare('INSERT INTO journal(at, action, detail, prev_hash, hash) VALUES (?, ?, ?, ?, ?)').run(
    at,
    action,
    detail,
    prev,
    journalHash(prev, at, action, detail)
  )
}

export function verifyJournal(db: DB): { ok: boolean; entries: number; brokenAt: number | null } {
  const rows = db.prepare('SELECT * FROM journal ORDER BY id').all() as {
    id: number
    at: string
    action: string
    detail: string
    prev_hash: string
    hash: string
  }[]
  let prev = 'origine'
  for (const r of rows) {
    if (r.prev_hash !== prev || r.hash !== journalHash(prev, r.at, r.action, r.detail)) {
      return { ok: false, entries: rows.length, brokenAt: r.id }
    }
    prev = r.hash
  }
  return { ok: true, entries: rows.length, brokenAt: null }
}
