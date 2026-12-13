# LocalMind Enterprise RAG

Search a local corpus and inspect the passages used as evidence.

This offline extractive demo ranks English text with BM25 and returns verbatim passages with source IDs. It does not call a generative model or ingest PDF files. English tokenization and ranking are designed for the bundled sample rather than multilingual production use.

## Run locally

Use Python 3.11 or later. The core demo uses only the Python standard library.

```sh
python app.py
```

Open http://127.0.0.1:8000 to edit the checked-in sample and run the analysis.

```sh
python -m unittest -v
python benchmark.py
docker build -t portfolio-app .
docker run --rm -p 127.0.0.1:8000:8000 -v portfolio-data:/data portfolio-app
```

## Architecture

```mermaid
flowchart LR
  Browser[Browser] --> API[HTTP JSON API]
  API --> Engine[Analysis engine]
  API --> Store[SQLite run history]
  Tests[Tests and benchmark] --> Engine
```

`POST /api/run` accepts up to 64 KiB of JSON. The example input and expected output are in `public/sample.json` and `expected.json`. SQLite retains the last 100 successful results. The demo uses one shared on-disk store, so use synthetic data. It binds to loopback by default and needs a managed ingress with authentication and request limits for private data or an exposed deployment.

Benchmarks use 100 warm-up calls and 1,000 timed calls against the sample. They exclude HTTP and SQLite overhead. The workflow builds and smoke-tests the image when GitHub Actions executes the workflow.

## Browser demo

[Run the sample engine](https://pbalachandra123.github.io/demos.html?project=LocalMind-Enterprise-RAG). The browser runs the Python engine via WebAssembly. Run locally or use the container for the HTTP API and persistent run history. Successful main-branch CI runs export the smoke-tested image as a GitHub Actions artifact for seven days.

## Local file search

Install with `python -m pip install -r requirements-files.txt`. Run `python search_files.py "deployment" notes.txt guide.pdf policy.docx` with trusted files. Page numbers refer to PDF pages. Word paragraphs and text files are treated as one page. Citations include character offsets. Tables, scans and access isolation are unsupported. No external model is called. The JSON server has no file upload feature.

Run `python eval_search.py` for the [identifier lookup benchmark](evidence/search.json). This tests exact terms on 100 generated documents, not answer quality or semantic retrieval.

## Optional browser semantic search

[Browser demo](https://pbalachandra123.github.io/demos.html?project=LocalMind-Enterprise-RAG) offers MiniLM embeddings on this device. The first run downloads external weights. Select Semantic search after loading sample text. Up to 50 passages are encoded sequentially. The 0.25 cosine cutoff and 80/20 cosine and lexical weights are provisional. Empty results indicate insufficient matches. Quotes are verbatim. This is an in-memory index, with no cloud accounts or generated answers. Run `node test-semantic.mjs` for deterministic ranking checks.

## Local API controls and load checks

When RUN_TOKEN is set, POST /api/run requires the matching bearer token. Use an API client in this mode. The sample UI sends no credentials. STORE_RESULTS=0 skips SQLite writes for future runs. It does not erase historical results. Neither setting creates user accounts. Keep this development server on loopback with synthetic inputs. Avoid sensitive information in saved runs. Run `python load_check.py` from the repository root to replay the bundled sample against a temporary local SQLite database. See evidence/load.json for measured latency and failures by concurrency level.
