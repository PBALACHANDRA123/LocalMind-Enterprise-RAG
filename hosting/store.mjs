// D1 persistence for a private document workspace.
// Every statement is scoped by owner_id; no query here can reach another account.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS documents (
     id TEXT PRIMARY KEY,
     owner_id TEXT NOT NULL,
     title TEXT NOT NULL,
     text TEXT NOT NULL,
     passages INTEGER NOT NULL,
     created_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS documents_owner ON documents(owner_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS passages (
     id TEXT NOT NULL,
     owner_id TEXT NOT NULL,
     document_id TEXT NOT NULL,
     ordinal INTEGER NOT NULL,
     text TEXT NOT NULL,
     PRIMARY KEY (id)
   )`,
  `CREATE INDEX IF NOT EXISTS passages_owner ON passages(owner_id, document_id)`,
  `CREATE TABLE IF NOT EXISTS searches (
     id TEXT PRIMARY KEY,
     owner_id TEXT NOT NULL,
     question TEXT NOT NULL,
     hits INTEGER NOT NULL,
     asked_at TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS searches_owner ON searches(owner_id, asked_at DESC)`
];

const ready = new WeakMap();

export function ensureSchema(db) {
  if (!db) return Promise.reject(new Error("DB binding is not configured."));
  let pending = ready.get(db);
  if (pending) return pending;
  pending = (async () => {
    for (const statement of SCHEMA) await db.prepare(statement).run();
  })();
  ready.set(db, pending);
  pending.catch(() => ready.delete(db));
  return pending;
}

export async function addDocument(db, ownerId, {id, title, text, passages, createdAt}) {
  await ensureSchema(db);
  const statements = [
    db.prepare("INSERT INTO documents(id, owner_id, title, text, passages, created_at) VALUES (?,?,?,?,?,?)")
      .bind(id, ownerId, title, text, passages.length, createdAt)
  ];
  passages.forEach((passage, ordinal) => {
    statements.push(db.prepare("INSERT INTO passages(id, owner_id, document_id, ordinal, text) VALUES (?,?,?,?,?)")
      .bind(`${id}:${ordinal}`, ownerId, id, ordinal, passage));
  });
  await db.batch(statements);
  return {id, title, passages: passages.length, created_at: createdAt};
}

export async function listDocuments(db, ownerId, {limit = 50} = {}) {
  await ensureSchema(db);
  const size = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const result = await db.prepare(
    "SELECT id, title, passages, created_at, length(text) AS characters FROM documents WHERE owner_id=? ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(ownerId, size).all();
  return (result?.results || []).map(row => ({
    id: row.id,
    title: row.title,
    passages: row.passages,
    characters: row.characters,
    created_at: row.created_at
  }));
}

export async function getDocument(db, ownerId, id) {
  await ensureSchema(db);
  const document = await db.prepare("SELECT * FROM documents WHERE owner_id=? AND id=?").bind(ownerId, id).first();
  if (!document) return null;
  const passages = await db.prepare("SELECT ordinal, text FROM passages WHERE owner_id=? AND document_id=? ORDER BY ordinal")
    .bind(ownerId, id).all();
  return {
    id: document.id,
    title: document.title,
    text: document.text,
    created_at: document.created_at,
    passages: (passages?.results || []).map(row => ({ordinal: row.ordinal, text: row.text}))
  };
}

export async function deleteDocument(db, ownerId, id) {
  await ensureSchema(db);
  const owned = await db.prepare("SELECT id FROM documents WHERE owner_id=? AND id=?").bind(ownerId, id).first();
  if (!owned) return false;
  await db.batch([
    db.prepare("DELETE FROM passages WHERE owner_id=? AND document_id=?").bind(ownerId, id),
    db.prepare("DELETE FROM documents WHERE owner_id=? AND id=?").bind(ownerId, id)
  ]);
  return true;
}

/** Every passage the owner has, with its document title, for scoring. */
export async function passagesFor(db, ownerId, {limit = 4000} = {}) {
  await ensureSchema(db);
  const result = await db.prepare(
    `SELECT p.id, p.document_id, p.text, d.title
       FROM passages p JOIN documents d ON d.id = p.document_id AND d.owner_id = p.owner_id
      WHERE p.owner_id = ? ORDER BY p.document_id, p.ordinal LIMIT ?`
  ).bind(ownerId, Math.min(Math.max(Number(limit) || 4000, 1), 4000)).all();
  return (result?.results || []).map(row => ({id: row.id, document_id: row.document_id, title: row.title, text: row.text}));
}

export async function recordSearch(db, ownerId, {id, question, hits, askedAt}) {
  await ensureSchema(db);
  await db.prepare("INSERT INTO searches(id, owner_id, question, hits, asked_at) VALUES (?,?,?,?,?)")
    .bind(id, ownerId, question.slice(0, 500), hits, askedAt).run();
}

export async function recentSearches(db, ownerId, {limit = 10} = {}) {
  await ensureSchema(db);
  const result = await db.prepare("SELECT question, hits, asked_at FROM searches WHERE owner_id=? ORDER BY asked_at DESC, id DESC LIMIT ?")
    .bind(ownerId, Math.min(Math.max(Number(limit) || 10, 1), 50)).all();
  return (result?.results || []).map(row => ({question: row.question, hits: row.hits, asked_at: row.asked_at}));
}

export async function stats(db, ownerId) {
  await ensureSchema(db);
  const documents = await db.prepare("SELECT COUNT(*) AS documents, SUM(passages) AS passages FROM documents WHERE owner_id=?").bind(ownerId).first();
  const searches = await db.prepare("SELECT COUNT(*) AS searches FROM searches WHERE owner_id=?").bind(ownerId).first();
  return {
    documents: Number(documents?.documents || 0),
    passages: Number(documents?.passages || 0),
    searches: Number(searches?.searches || 0)
  };
}
