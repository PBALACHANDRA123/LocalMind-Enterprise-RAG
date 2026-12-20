# LocalMind Enterprise RAG

[Live app](https://localmind-enterprise-rag.pbalachandra002.workers.dev/) · [Code](https://github.com/PBALACHANDRA123/LocalMind-Enterprise-RAG)

Sign-in is limited to one Google account, so the screenshot is the running console rather than a public demo.

![A question answered with passages: scores, the matched terms and how much each one counted](docs/screenshots/console.png)

Ask your own documents a question and get the passages back, with the terms that matched and how much each one counted. No model writes the answer, so there is nothing to hallucinate.

The original Python demo is still here and still tested. The product is the hosted Worker in `hosting/`.

## What it does

- **Indexes your documents into passages.** Paragraphs are split at blank lines, long paragraphs at sentence boundaries, so a result is a readable passage rather than a whole file.
- **Searches with BM25.** k1 = 1.2, b = 0.75, stopwords removed, scores reported per passage. Each result lists the query terms that matched, how often they occurred and how much each contributed, so a reader can see why it ranked where it did.
- **Cites exactly.** A result is the verbatim passage plus its document title, with matches highlighted and everything else escaped.
- **Keeps a private workspace.** Documents, passages, questions and history are scoped to the signed-in account; another account gets a 404 and searches never cross workspaces.
- **Remembers questions.** Recent questions are one click away, with the number of hits each returned.

## What it does not do

- **No generated answer.** It returns passages, not prose. That is deliberate: there is no model in this path and nothing to hallucinate.
- **No embeddings or semantic search.** Matching is lexical; a question has to share words with the text. Synonyms are not bridged.
- **No file uploads.** You paste text. PDF and DOCX reading are not included here.
- **No multi-user collections, roles or sharing.**
- **Scoped for a workspace, not a corpus.** A search scores up to 4,000 passages and returns the best 20.

## Run it locally

```sh
npm ci
npm run check
npm test        # ranking, passage splitting, isolation, history, limits
npm run build   # dist/server/index.js
```

`npx wrangler dev` with a D1 binding named `DB` runs it locally. The Python demo is unchanged: `python app.py`.

## API

Every `/api` route except `/api/session` requires a verified Google session for the configured owner. The public Worker does not accept identity headers as credentials.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/session` | `{signedIn}` |
| POST | `/api/documents` | `{title, text}` -> indexed document |
| GET | `/api/documents` | Documents with passage counts |
| GET | `/api/documents/:id` | One document with its passages |
| DELETE | `/api/documents/:id` | Remove a document and its passages |
| POST | `/api/search` | `{question, limit}` -> ranked passages with contributions |
| GET | `/api/searches` | Recent questions |
| GET | `/api/stats` | Document, passage and question counts |
| GET | `/health` | `{ok, db, version}`; `503` when D1 is unreachable |
| GET | `/metrics` | Request counters |

Limits: 64 KiB request body, 50,000 characters per document, 60 passages per document, 500 characters per question, 120 requests per account per minute.

## Data

`documents`, `passages` and `searches` in D1, every row carrying `owner_id`. See `drizzle/0001_workspace.sql`; the Worker creates the same schema on first use.

## Tests

14 tests: tokenising and stopwords, paragraph and long-paragraph splitting, ranking order and per-term contributions, no-match behaviour, validation, highlight escaping, identity requirement, cross-workspace isolation on read/search/delete, deletion removing passages from search, question history, stats, and rate limits.

MIT.
