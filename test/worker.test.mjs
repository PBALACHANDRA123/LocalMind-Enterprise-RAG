import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {signSession} from "../hosting/auth.mjs";

const ORIGIN = "https://localmind.example";

function fakeD1() {
  const db = new DatabaseSync(":memory:");
  const statement = (sql, args) => ({
    async first() {
      return db.prepare(sql).get(...args) ?? null;
    },
    async all() {
      return {results: db.prepare(sql).all(...args)};
    },
    async run() {
      const info = db.prepare(sql).run(...args);
      return {success: true, meta: {changes: Number(info.changes)}};
    }
  });
  return {
    prepare(sql) {
      return {...statement(sql, []), bind: (...args) => statement(sql, args)};
    },
    async batch(statements) {
      for (const item of statements) await item.run();
      return [];
    }
  };
}

async function loadWorker() {
  const dir = mkdtempSync(join(tmpdir(), "localmind-"));
  const outfile = join(dir, "worker.mjs");
  await build({
    entryPoints: ["hosting/worker.mjs"],
    bundle: true,
    format: "esm",
    platform: "browser",
    outfile,
    loader: {".html": "text", ".css": "text", ".client": "text"}
  });
  const module = await import(new URL(`file://${outfile}`).href + `?t=${Date.now()}`);
  return {worker: module.default, cleanup: () => rmSync(dir, {recursive: true, force: true})};
}

const TEST_SECRET = "local-test-secret";
const emailFor = owner => `${owner}@example.test`;
const envFor = (env, owner) => ({...env, SESSION_SECRET: TEST_SECRET, ALLOWED_EMAIL: emailFor(owner)});

async function as(owner, contentType = "application/json") {
  const token = await signSession(TEST_SECRET, {email: emailFor(owner), exp: 4102444800});
  return {Cookie: `app_session=${token}`, "Content-Type": contentType};
}

const POLICY = {
  title: "Retention policy",
  text: "Retention policy requires deletion of customer records thirty days after the account closes.\n\nBackups are kept for ninety days and are encrypted at rest."
};
const NETWORK = {title: "Network notes", text: "Restart the gateway after maintenance. Never expose the admin port to the internet."};

const addDoc = async (worker, env, owner, doc) => worker.fetch(new Request(`${ORIGIN}/api/documents`, {
  method: "POST", headers: await as(owner), body: JSON.stringify(doc)
}), envFor(env, owner));

const search = async (worker, env, owner, question) => worker.fetch(new Request(`${ORIGIN}/api/search`, {
  method: "POST", headers: await as(owner), body: JSON.stringify({question})
}), envFor(env, owner));

test("session, health, assets and metrics", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = {DB: fakeD1()};
  try {
    assert.deepEqual(await (await worker.fetch(new Request(`${ORIGIN}/api/session`), env)).json(), {signedIn: false, authMode: "none", email: null, loginUrl: "/auth/login", logoutUrl: "/auth/logout"});
    const health = await worker.fetch(new Request(`${ORIGIN}/health`), env);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).db, true);
    assert.equal((await worker.fetch(new Request(`${ORIGIN}/`), env)).status, 200);
    assert.equal((await worker.fetch(new Request(`${ORIGIN}/app.js`), env)).status, 200);
    assert.match(await (await worker.fetch(new Request(`${ORIGIN}/metrics`), env)).text(), /localmind_requests_total/);
  } finally {
    cleanup();
  }
});

test("the workspace is closed without an identity", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = {DB: fakeD1()};
  try {
    for (const path of ["/api/documents", "/api/search", "/api/searches", "/api/stats"]) {
      const response = await worker.fetch(new Request(ORIGIN + path, {method: path === "/api/search" ? "POST" : "GET"}), env);
      assert.equal(response.status, 401, path);
      assert.match((await response.json()).error, /Sign in/);
    }
  } finally {
    cleanup();
  }
});

test("a document is indexed into passages and answers a question", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = {DB: fakeD1()};
  try {
    const created = await addDoc(worker, env, "owner-a", POLICY);
    assert.equal(created.status, 201);
    const body = await created.json();
    assert.equal(body.document.passages, 2);

    const docs = await (await worker.fetch(new Request(`${ORIGIN}/api/documents`, {headers: await as("owner-a")}), envFor(env, "owner-a"))).json();
    assert.equal(docs.documents.length, 1);
    assert.equal(docs.documents[0].title, "Retention policy");

    const answer = await search(worker, env, "owner-a", "when are customer records deleted?");
    assert.equal(answer.status, 200);
    const result = await answer.json();
    assert.equal(result.results.length, 1);
    assert.match(result.results[0].text, /deletion of customer records/);
    assert.match(result.results[0].html, /<mark>/);
    assert.ok(result.terms.includes("records"));
    assert.equal(typeof result.tookMs, "number");
  } finally {
    cleanup();
  }
});

test("one workspace cannot read, search or delete another's documents", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = {DB: fakeD1()};
  try {
    const created = await (await addDoc(worker, env, "owner-a", POLICY)).json();
    const id = created.document.id;

    const list = await (await worker.fetch(new Request(`${ORIGIN}/api/documents`, {headers: await as("owner-b")}), envFor(env, "owner-b"))).json();
    assert.equal(list.documents.length, 0);
    assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/documents/${id}`, {headers: await as("owner-b")}), envFor(env, "owner-b"))).status, 404);
    assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/documents/${id}`, {method: "DELETE", headers: await as("owner-b")}), envFor(env, "owner-b"))).status, 404);

    const foreignSearch = await (await search(worker, env, "owner-b", "retention policy")).json();
    assert.equal(foreignSearch.results.length, 0);

    const own = await (await search(worker, env, "owner-a", "retention policy")).json();
    assert.equal(own.results.length, 1);
  } finally {
    cleanup();
  }
});

test("deleting a document removes its passages from search", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = {DB: fakeD1()};
  try {
    const created = await (await addDoc(worker, env, "owner-a", NETWORK)).json();
    assert.equal((await (await search(worker, env, "owner-a", "gateway")).json()).results.length, 1);
    assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/documents/${created.document.id}`, {method: "DELETE", headers: await as("owner-a")}), envFor(env, "owner-a"))).status, 200);
    assert.equal((await (await search(worker, env, "owner-a", "gateway")).json()).results.length, 0);
    assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/documents/${created.document.id}`, {headers: await as("owner-a")}), envFor(env, "owner-a"))).status, 404);
  } finally {
    cleanup();
  }
});

test("questions are kept as history and counted in stats", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = {DB: fakeD1()};
  try {
    await addDoc(worker, env, "owner-a", POLICY);
    await search(worker, env, "owner-a", "retention policy");
    await search(worker, env, "owner-a", "nothing matches this");
    const searches = await (await worker.fetch(new Request(`${ORIGIN}/api/searches`, {headers: await as("owner-a")}), envFor(env, "owner-a"))).json();
    assert.equal(searches.searches.length, 2);
    const stats = await (await worker.fetch(new Request(`${ORIGIN}/api/stats`, {headers: await as("owner-a")}), envFor(env, "owner-a"))).json();
    assert.deepEqual(stats, {documents: 1, passages: 2, searches: 2});
  } finally {
    cleanup();
  }
});

test("bad input is refused with a clear status", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = {DB: fakeD1()};
  try {
    const noTitle = await addDoc(worker, env, "owner-a", {title: "", text: "hello"});
    assert.equal(noTitle.status, 400);
    const noText = await addDoc(worker, env, "owner-a", {title: "x", text: "   "});
    assert.equal(noText.status, 400);
    const empty = await search(worker, env, "owner-a", "   ");
    assert.equal(empty.status, 400);
    const wrongType = await worker.fetch(new Request(`${ORIGIN}/api/documents`, {
      method: "POST", headers: await as("owner-a", "text/plain"), body: "x"
    }), envFor(env, "owner-a"));
    assert.equal(wrongType.status, 415);
  } finally {
    cleanup();
  }
});

test("rate limits one workspace without touching another", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = {DB: fakeD1()};
  try {
    let last = 0;
    for (let i = 0; i < 125; i += 1) {
      last = (await worker.fetch(new Request(`${ORIGIN}/api/stats`, {headers: await as("noisy")}), envFor(env, "noisy"))).status;
    }
    assert.equal(last, 429);
    assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/stats`, {headers: await as("quiet")}), envFor(env, "quiet"))).status, 200);
  } finally {
    cleanup();
  }
});

test("a signed Google session cookie is the owner, and only for the owner address", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = {DB: fakeD1(), SESSION_SECRET: "test-secret"};
  const future = Math.floor(Date.now() / 1000) + 3600;
  try {
    const mine = await signSession("test-secret", {email: "pbalachandra002@gmail.com", exp: future});
    const session = await worker.fetch(new Request(`${ORIGIN}/api/session`, {headers: {cookie: `app_session=${mine}`}}), env);
    assert.deepEqual(await session.json(), {signedIn: true, authMode: "google", email: "pbalachandra002@gmail.com", loginUrl: "/auth/login", logoutUrl: "/auth/logout"});
    const other = await signSession("test-secret", {email: "someone@example.com", exp: future});
    assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/documents`, {headers: {cookie: `app_session=${other}`}}), env)).status, 401);
    const tampered = mine.slice(0, -3) + "abc";
    assert.equal((await (await worker.fetch(new Request(`${ORIGIN}/api/session`, {headers: {cookie: `app_session=${tampered}`}}), env)).json()).signedIn, false);
  } finally {
    cleanup();
  }
});

test("the sign-in routes exist and refuse a callback without a matching state", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = {DB: fakeD1(), SESSION_SECRET: "s", GOOGLE_CLIENT_ID: "client-1", GOOGLE_CLIENT_SECRET: "shh"};
  try {
    const login = await worker.fetch(new Request(`${ORIGIN}/auth/login`), env);
    assert.equal(login.status, 302);
    assert.equal(new URL(login.headers.get("location")).hostname, "accounts.google.com");
    assert.equal((await worker.fetch(new Request(`${ORIGIN}/auth/callback?code=x&state=y`), env)).status, 400);
    assert.equal((await worker.fetch(new Request(`${ORIGIN}/auth/logout`), env)).status, 302);
  } finally {
    cleanup();
  }
});


test("the fixed Worker ignores forwarded identity metadata and preserves Google sessions", async () => {
  const {worker, cleanup} = await loadWorker();
  const env = envFor({DB: fakeD1()}, "fixture");
  try {
    // Run in process with synthetic data only.
    for (const name of ["oai-authenticated-user-id", "cf-access-authenticated-user-email"]) {
      const headers = {[name]: "untrusted@example.test"};
      assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/documents`, {headers}), env)).status, 401);
      const session = await worker.fetch(new Request(`${ORIGIN}/api/session`, {headers}), env);
      assert.equal((await session.json()).signedIn, false);
      const signed = await worker.fetch(new Request(`${ORIGIN}/api/session`, {
        headers: {...headers, ...await as("fixture")}
      }), env);
      const body = await signed.json();
      assert.equal(body.authMode, "google");
      assert.equal(body.email, emailFor("fixture"));
    }
  } finally {
    cleanup();
  }
});

test("D1 failure returns correlated 503, logs safely and appears in metrics", async () => {
  const {worker, cleanup} = await loadWorker();
  const lines = [];
  const saved = console.error;
  const requestId = "local-health-check";
  console.error = line => lines.push(JSON.parse(line));
  try {
    const DB = {prepare: () => { throw new Error("private connection detail"); }};
    const response = await worker.fetch(new Request(`${ORIGIN}/health`, {headers: {"X-Request-Id": requestId}}), {DB});
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("X-Request-Id"), requestId);
    assert.equal((await response.json()).db, false);
    assert.equal(lines.some(line => line.requestId === requestId && line.status === 503 && line.event === "request"), true);
    assert.doesNotMatch(JSON.stringify(lines), /private connection detail/);
    const metrics = await worker.fetch(new Request(`${ORIGIN}/metrics`), {DB});
    const body = await metrics.text();
    assert.match(body, /localmind_requests_total\{route="route:GET \/health:503"\} 1/);
    assert.match(body, /localmind_request_duration_milliseconds_count\{route="GET \/health"\} 1/);
  } finally {
    console.error = saved;
    cleanup();
  }
});
