// BM25 passage retrieval with exact source attribution.
//
// A document is split into passages at paragraph and sentence boundaries. A
// question is scored against every passage with BM25 (k1 = 1.2, b = 0.75), and
// each result reports which query terms matched and how much each contributed,
// so a reader can see why a passage was returned instead of trusting a score.

export class SearchError extends Error {
  constructor(message, code = "invalid_request") {
    super(message);
    this.name = "SearchError";
    this.code = code;
    this.status = 400;
  }
}

export const STOPWORDS = new Set(["a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "is", "it", "of", "on", "or", "our", "that", "the", "this", "to", "was", "what", "when", "where", "which", "who", "why", "with"]);
export const MAX_DOCUMENT_CHARS = 50000;
export const MAX_PASSAGES = 60;
export const MAX_RESULTS = 20;

export function tokenize(text) {
  return String(text || "").toLowerCase().match(/[a-z0-9]+/g) || [];
}

export function queryTerms(question) {
  const seen = new Set();
  const terms = [];
  for (const token of tokenize(question)) {
    if (STOPWORDS.has(token) || token.length < 2 || seen.has(token)) continue;
    seen.add(token);
    terms.push(token);
  }
  return terms;
}

/** Split a document into passages of at most ~600 characters on sentence boundaries. */
export function splitPassages(text) {
  if (typeof text !== "string" || !text.trim()) throw new SearchError("Add some text to index.", "empty");
  if (text.length > MAX_DOCUMENT_CHARS) throw new SearchError(`A document is limited to ${MAX_DOCUMENT_CHARS} characters.`, "too_large");

  const passages = [];
  const paragraphs = text.replace(/\r\n/g, "\n").split(/\n\s*\n/);
  for (const paragraph of paragraphs) {
    const clean = paragraph.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    if (clean.length <= 600) {
      passages.push(clean);
      continue;
    }
    let current = "";
    for (const sentence of clean.split(/(?<=[.!?])\s+/)) {
      if ((current + " " + sentence).trim().length > 600 && current) {
        passages.push(current.trim());
        current = sentence;
      } else {
        current = `${current} ${sentence}`.trim();
      }
    }
    if (current.trim()) passages.push(current.trim());
  }
  if (!passages.length) throw new SearchError("That text has nothing to index.", "empty");
  return passages.slice(0, MAX_PASSAGES);
}

/**
 * Rank passages for a question.
 * passages: [{id, document_id, title, text}]
 */
export function rank(question, passages, limit = 5) {
  if (typeof question !== "string" || !question.trim()) throw new SearchError("Ask a question first.", "empty_question");
  if (question.length > 500) throw new SearchError("Questions are limited to 500 characters.", "question_too_long");
  if (!Array.isArray(passages) || !passages.length) throw new SearchError("Index at least one document first.", "no_documents");

  const terms = queryTerms(question);
  if (!terms.length) throw new SearchError("That question has no searchable words. Try naming what you are looking for.", "no_terms");

  const prepared = passages.map(passage => {
    const tokens = tokenize(passage.text);
    const counts = new Map();
    for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1);
    return {...passage, counts, length: tokens.length};
  });
  const averageLength = prepared.reduce((sum, passage) => sum + passage.length, 0) / prepared.length || 1;

  const idf = new Map();
  for (const term of terms) {
    const matches = prepared.filter(passage => passage.counts.has(term)).length;
    idf.set(term, Math.log1p((prepared.length - matches + 0.5) / (matches + 0.5)));
  }

  const scored = [];
  for (const passage of prepared) {
    const contributions = [];
    let score = 0;
    for (const term of terms) {
      const tf = passage.counts.get(term) || 0;
      if (!tf) continue;
      const normalization = 1.2 * (0.25 + 0.75 * (passage.length / averageLength));
      const value = (idf.get(term) * tf * 2.2) / (tf + normalization);
      if (value <= 0) continue;
      score += value;
      contributions.push({term, tf, weight: Math.round(value * 1000) / 1000});
    }
    if (score > 0) {
      scored.push({
        document_id: passage.document_id,
        title: passage.title,
        passage_id: passage.id,
        text: passage.text,
        score: Math.round(score * 1000) / 1000,
        matched: contributions.sort((a, b) => b.weight - a.weight).map(item => item.term),
        contributions
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || (a.document_id < b.document_id ? -1 : 1) || a.passage_id - b.passage_id);
  return {terms, results: scored.slice(0, Math.min(Math.max(Number(limit) || 5, 1), MAX_RESULTS))};
}

/** Wrap query terms in <mark> for display, escaping everything else. */
export function highlight(text, terms) {
  const escape = value => String(value).replace(/[&<>"']/g, char => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[char]));
  if (!terms.length) return escape(text);
  const pattern = new RegExp(`\\b(${terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "gi");
  return escape(text).replace(pattern, "<mark>$1</mark>");
}
