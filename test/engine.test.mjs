import test from "node:test";
import assert from "node:assert/strict";
import {tokenize, queryTerms, splitPassages, rank, highlight, SearchError} from "../hosting/engine.mjs";

const DOCS = [
  {id: "p1", document_id: "policy", title: "Retention policy", text: "Retention policy requires deletion of customer records thirty days after the account closes."},
  {id: "p2", document_id: "policy", title: "Retention policy", text: "Backups are kept for ninety days and are encrypted at rest."},
  {id: "p3", document_id: "network", title: "Network notes", text: "Restart the gateway after maintenance. Never expose the admin port to the internet."}
];

test("tokenising drops stopwords and keeps real terms", () => {
  assert.deepEqual(tokenize("The Retention POLICY, 30 days!"), ["the", "retention", "policy", "30", "days"]);
  assert.deepEqual(queryTerms("What is the retention policy?"), ["retention", "policy"]);
  assert.deepEqual(queryTerms("a the of"), []);
});

test("paragraphs and long paragraphs become passages", () => {
  const passages = splitPassages("First paragraph.\n\nSecond paragraph.");
  assert.deepEqual(passages, ["First paragraph.", "Second paragraph."]);
  const long = splitPassages("Sentence one is here. ".repeat(60));
  assert.ok(long.length > 1, "a long paragraph must be split");
  assert.ok(long.every(passage => passage.length <= 600));
  assert.throws(() => splitPassages("   "), error => error instanceof SearchError);
});

test("ranking puts the passage with the query terms first, with reasons", () => {
  const result = rank("retention policy", DOCS, 3);
  assert.equal(result.results[0].document_id, "policy");
  assert.ok(result.results[0].score > 0);
  assert.deepEqual(result.results[0].matched, ["retention", "policy"]);
  assert.equal(result.results[0].contributions.length, 2);
  assert.equal(result.results.some(item => item.document_id === "network"), false);
});

test("a question with no matching words returns nothing rather than everything", () => {
  const result = rank("kubernetes operator", DOCS, 3);
  assert.deepEqual(result.results, []);
  assert.deepEqual(result.terms, ["kubernetes", "operator"]);
});

test("questions and corpora are validated", () => {
  assert.throws(() => rank("", DOCS), error => error.code === "empty_question");
  assert.throws(() => rank("x".repeat(501), DOCS), error => error.code === "question_too_long");
  assert.throws(() => rank("policy", []), error => error.code === "no_documents");
  assert.throws(() => rank("the of", DOCS), error => error.code === "no_terms");
});

test("highlight marks terms and escapes everything else", () => {
  const html = highlight("Policy <script>alert(1)</script> policy", ["policy"]);
  assert.match(html, /<mark>Policy<\/mark>/);
  assert.match(html, /&lt;script&gt;/);
  assert.equal(html.includes("<script>"), false);
});
