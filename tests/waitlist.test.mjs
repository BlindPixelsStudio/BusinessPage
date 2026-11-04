import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { createServer as createViteServer } from "vite";
import { PGlite } from "@electric-sql/pglite";

let vite;
let api;
let POST;
let UNSUBSCRIBE;
let database;
const received = [];
const emails = [];
const delivered = new Map();
let emailFailure = false;
let updateFailure = false;
const envNames = ["SUPABASE_URL", "SUPABASE_KEY", "RESEND_API_KEY", "WAITLIST_FROM_EMAIL", "CONTACT_FROM_EMAIL"];
const originalEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
const originalFetch = globalThis.fetch;

before(async () => {
  database = new PGlite();
  await database.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;");
  await database.exec(await readFile(new URL("../database/cursor-cane-waitlist.sql", import.meta.url), "utf8"));
  api = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    const body = raw ? JSON.parse(raw) : null;
    received.push({ url: request.url, method: request.method, headers: request.headers, body });
    response.setHeader("content-type", "application/json");
    try {
      const url = new URL(request.url, "http://localhost");
      assert.equal(url.pathname, "/rest/v1/cursor_cane_waitlist");
      if (body?.email === "failure@example.com" || (request.method === "PATCH" && updateFailure)) {
        response.writeHead(403).end(JSON.stringify({ code: "42501", message: "Permission denied" }));
        return;
      }
      let result;
      if (request.method === "POST") {
        result = await database.query(
          "INSERT INTO public.cursor_cane_waitlist (email) VALUES ($1) RETURNING *", [body.email],
        );
      } else {
        const parameters = [];
        const conditions = [];
        for (const column of ["email", "unsubscribe_token", "receipt_sent_at", "unsubscribed_at"]) {
          const filter = url.searchParams.get(column);
          if (filter === "is.null") conditions.push(`${column} IS NULL`);
          else if (filter?.startsWith("eq.")) {
            parameters.push(filter.slice(3));
            conditions.push(`${column} = $${parameters.length}`);
          }
        }
        assert.ok(conditions.length > 0);
        const where = conditions.join(" AND ");
        if (request.method === "GET") {
          result = await database.query(`SELECT * FROM public.cursor_cane_waitlist WHERE ${where}`, parameters);
        } else {
          assert.equal(request.method, "PATCH");
          const column = "receipt_sent_at" in body ? "receipt_sent_at" : "unsubscribed_at";
          parameters.push(body[column]);
          result = await database.query(
            `UPDATE public.cursor_cane_waitlist SET ${column} = $${parameters.length} WHERE ${where} RETURNING *`,
            parameters,
          );
        }
      }
      const single = request.headers.accept?.includes("application/vnd.pgrst.object+json");
      response.writeHead(request.method === "POST" ? 201 : 200)
        .end(JSON.stringify(single ? result.rows[0] : result.rows));
    } catch (error) {
      response.writeHead(error.code === "23505" ? 409 : 500)
        .end(JSON.stringify({ code: error.code ?? "unknown", message: "Mock database rejected request" }));
    }
  });
  await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
  process.env.SUPABASE_URL = `http://127.0.0.1:${api.address().port}`;
  process.env.SUPABASE_KEY = "test-server-only-key";
  process.env.RESEND_API_KEY = "test-resend-key";
  process.env.WAITLIST_FROM_EMAIL = "Blind Pixels Studio <test@example.com>";
  globalThis.fetch = async (input, options) => {
    if (input !== "https://api.resend.com/emails") return originalFetch(input, options);
    const payload = JSON.parse(options.body);
    emails.push({ payload, headers: options.headers });
    if (emailFailure) return new Response("Provider unavailable", { status: 503 });
    const key = options.headers["Idempotency-Key"];
    if (!delivered.has(key)) delivered.set(key, payload);
    return Response.json({ id: "mock-email-id" });
  };
  vite = await createViteServer({
    configFile: false,
    envDir: false,
    server: { middlewareMode: true },
    appType: "custom",
  });
  ({ POST } = await vite.ssrLoadModule("/src/pages/api/cursor-cane/waitlist.ts"));
  ({ POST: UNSUBSCRIBE } = await vite.ssrLoadModule("/src/pages/api/cursor-cane/unsubscribe.ts"));
});

after(async () => {
  for (const name of envNames) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
  globalThis.fetch = originalFetch;
  await vite?.close();
  if (api) await new Promise((resolve, reject) => api.close((error) => error ? reject(error) : resolve()));
  await database?.close();
});

function submit(body) {
  return POST({
    request: new Request("http://localhost/api/cursor-cane/waitlist", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  });
}

test("valid signup is normalized and inserted through Supabase", async () => {
  const response = await submit({ email: "  Reader@Example.com " });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { status: "joined" });
  const request = received.find((request) => request.body?.email === "reader@example.com");
  assert.equal(request.method, "POST");
  assert.ok(request.url.startsWith("/rest/v1/cursor_cane_waitlist?select="));
  assert.equal(request.headers.apikey, "test-server-only-key");
  assert.deepEqual(request.body, { email: "reader@example.com" });
  const email = emails.at(-1);
  assert.deepEqual(email.payload.to, ["reader@example.com"]);
  assert.equal(email.headers.Authorization, "Bearer test-resend-key");
  assert.match(email.payload.text, /No further action is needed/);
  assert.match(email.payload.text, /When Can We Play\?/);
  assert.match(email.payload.text, /See My Eyes/);
  assert.match(email.payload.text, /Video Cursor Tracker/);
  assert.doesNotMatch(email.payload.text, /RiffRamp/);
  assert.match(email.payload.html, /Unsubscribe from Cursor Cane emails/);
  assert.match(email.payload.html, /<title>You're on the Cursor Cane waitlist<\/title>/);
  assert.match(email.payload.html, /When Can We Play\?/);
  assert.equal((email.payload.html.match(/class="app-card"/g) ?? []).length, 3);
  assert.match(email.payload.html, /role="presentation"/);
  assert.match(email.payload.html, /<!--\[if mso\]>/);
  assert.match(email.payload.html, /WAITLIST CONFIRMED/);
  assert.match(email.payload.html, /@media screen and \(max-width: 600px\)/);
  assert.doesNotMatch(email.payload.html, /<script|<link[^>]+stylesheet|<img/i);
  assert.ok(Buffer.byteLength(email.payload.html) < 100_000);
  assert.doesNotMatch(email.payload.html, /\{\{unsubscribeUrl\}\}|<!-- apps:/);
  assert.match(email.payload.text, /https:\/\/blindpixelsstudio\.com\/privacy/);
  assert.match(email.payload.html, /href="https:\/\/blindpixelsstudio\.com\/privacy"/);
  assert.equal(email.payload.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  const row = (await database.query("SELECT * FROM public.cursor_cane_waitlist WHERE email = 'reader@example.com'")).rows[0];
  assert.ok(row.receipt_sent_at);
  assert.ok(email.payload.text.includes(`/unsubscribe?token=${row.unsubscribe_token}`));
  assert.ok(email.payload.headers["List-Unsubscribe"].includes(`/api/cursor-cane/unsubscribe?token=${row.unsubscribe_token}`));
  assert.equal(new URL(email.payload.headers["List-Unsubscribe"].slice(1, -1)).origin, "https://blindpixelsstudio.com");
  assert.ok(email.payload.text.includes(`https://blindpixelsstudio.com/cursor-cane/unsubscribe?token=${row.unsubscribe_token}`));
});

test("duplicate email preserves the existing 409 response", async () => {
  await submit({ email: "duplicate@example.com" });
  const count = emails.length;
  const response = await submit({ email: "DUPLICATE@example.com" });
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "already_signed_up" });
  assert.equal(emails.length, count);
});

test("Gmail aliases cannot trigger more receipts", async () => {
  await submit({ email: "gmail.reader+launch@gmail.com" });
  const count = emails.length;
  for (const email of ["gmailreader@gmail.com", "gmail.reader+other@googlemail.com"]) {
    assert.equal((await submit({ email })).status, 409);
  }
  assert.equal(emails.length, count);
});

test("simultaneous signup requests deliver only one receipt", async () => {
  const count = delivered.size;
  const responses = await Promise.all([
    submit({ email: "simultaneous@example.com" }),
    submit({ email: "simultaneous@example.com" }),
  ]);
  assert.ok(responses.some((response) => response.status === 201));
  assert.ok(responses.every((response) => [201, 409].includes(response.status)));
  assert.equal(delivered.size, count + 1);
});

test("failed delivery preserves signup and the original address can retry", async () => {
  emailFailure = true;
  let response;
  try {
    response = await submit({ email: "retry+launch@gmail.com" });
  } finally {
    emailFailure = false;
  }
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "receipt_failed" });
  const failed = emails.at(-1);
  const row = (await database.query("SELECT * FROM public.cursor_cane_waitlist WHERE email = 'retry+launch@gmail.com'")).rows[0];
  assert.equal(row.receipt_sent_at, null);
  assert.equal((await submit({ email: "retry@gmail.com" })).status, 409);
  assert.equal((await submit({ email: "retry+launch@gmail.com" })).status, 201);
  assert.equal(emails.at(-1).headers["Idempotency-Key"], failed.headers["Idempotency-Key"]);
  assert.equal((await submit({ email: "retry+launch@gmail.com" })).status, 409);
});

test("provider acceptance followed by status failure retries idempotently", async () => {
  const count = delivered.size;
  updateFailure = true;
  try {
    assert.equal((await submit({ email: "status-retry@example.com" })).status, 502);
  } finally {
    updateFailure = false;
  }
  assert.equal((await submit({ email: "status-retry@example.com" })).status, 201);
  assert.equal(delivered.size, count + 1);
});

function unsubscribe(token) {
  return UNSUBSCRIBE({ url: new URL(`https://studio.example.com/api/cursor-cane/unsubscribe?token=${token}`) });
}

test("unsubscribe is persistent, repeatable, and prevents re-enrollment", async () => {
  await submit({ email: "leave+tag@gmail.com" });
  const row = (await database.query("SELECT * FROM public.cursor_cane_waitlist WHERE email = 'leave+tag@gmail.com'")).rows[0];
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await unsubscribe(row.unsubscribe_token);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  const saved = (await database.query("SELECT * FROM public.cursor_cane_waitlist WHERE email = 'leave+tag@gmail.com'")).rows[0];
  assert.ok(saved.unsubscribed_at);
  const count = emails.length;
  assert.equal((await submit({ email: "leave+tag@gmail.com" })).status, 409);
  assert.equal((await submit({ email: "leave@gmail.com" })).status, 409);
  assert.equal(emails.length, count);
});

test("unsubscribe also suppresses receipts still pending after delivery failure", async () => {
  emailFailure = true;
  try {
    await submit({ email: "pending-leave@example.com" });
  } finally {
    emailFailure = false;
  }
  const row = (await database.query("SELECT * FROM public.cursor_cane_waitlist WHERE email = 'pending-leave@example.com'")).rows[0];
  assert.equal((await unsubscribe(row.unsubscribe_token)).status, 200);
  const count = emails.length;
  assert.equal((await submit({ email: "pending-leave@example.com" })).status, 409);
  assert.equal(emails.length, count);
});

test("invalid or unknown unsubscribe tokens do not claim success", async () => {
  assert.equal((await unsubscribe("invalid")).status, 400);
  assert.equal((await unsubscribe("00000000-0000-0000-0000-000000000000")).status, 404);
  updateFailure = true;
  try {
    assert.equal((await unsubscribe("00000000-0000-0000-0000-000000000000")).status, 503);
  } finally {
    updateFailure = false;
  }
});

test("malformed JSON and invalid emails never reach the database", async () => {
  const count = received.length;
  for (const body of ["{", null, [], {}, { email: 123 }, { email: "invalid" }, { email: "x".repeat(255) + "@example.com" }]) {
    assert.equal((await submit(body)).status, 400);
  }
  assert.equal(received.length, count);
});

test("database failure is not reported as a successful signup", async () => {
  const count = emails.length;
  const response = await submit({ email: "failure@example.com" });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "waitlist_unavailable" });
  assert.equal(emails.length, count);
});

test("missing email configuration does not save a new signup", async () => {
  const key = process.env.RESEND_API_KEY;
  const count = received.length;
  try {
    process.env.RESEND_API_KEY = "";
    const response = await submit({ email: "no-email-config@example.com" });
    assert.equal(response.status, 503);
    assert.equal(received.length, count);
  } finally {
    process.env.RESEND_API_KEY = key;
  }
});

test("sender is required before saving", async () => {
  const count = received.length;
  const saved = process.env.WAITLIST_FROM_EMAIL;
  const contactFrom = process.env.CONTACT_FROM_EMAIL;
  try {
    process.env.WAITLIST_FROM_EMAIL = "";
    process.env.CONTACT_FROM_EMAIL = "";
    assert.equal((await submit({ email: "incomplete-config@example.com" })).status, 503);
  } finally {
    process.env.WAITLIST_FROM_EMAIL = saved;
    if (contactFrom === undefined) delete process.env.CONTACT_FROM_EMAIL;
    else process.env.CONTACT_FROM_EMAIL = contactFrom;
  }
  assert.equal(received.length, count);
});

test("invalid sender is rejected before saving", async () => {
  const from = process.env.WAITLIST_FROM_EMAIL;
  const count = received.length;
  try {
    for (const value of ["not-an-email", "sender@example.com\r\nBcc: other@example.com"]) {
      process.env.WAITLIST_FROM_EMAIL = value;
      assert.equal((await submit({ email: "bad-config@example.com" })).status, 503);
    }
    assert.equal(received.length, count);
  } finally {
    process.env.WAITLIST_FROM_EMAIL = from;
  }
});

test("missing configuration returns 503 without calling Supabase", async () => {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_KEY;
  const count = received.length;
  try {
    process.env.SUPABASE_URL = "";
    process.env.SUPABASE_KEY = "";
    const response = await submit({ email: "missing@example.com" });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "waitlist_unavailable" });
    assert.equal(received.length, count);
  } finally {
    process.env.SUPABASE_URL = url;
    process.env.SUPABASE_KEY = key;
  }
});
