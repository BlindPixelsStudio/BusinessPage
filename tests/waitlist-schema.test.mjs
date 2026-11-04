import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const schema = await readFile(new URL("../database/cursor-cane-waitlist.sql", import.meta.url), "utf8");
const roles = "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;";
let database;

before(async () => {
  database = new PGlite();
  await database.exec(roles);
  await database.exec(schema);
});

after(async () => {
  await database?.close();
});

function insert(email) {
  return database.query("INSERT INTO public.cursor_cane_waitlist (email) VALUES ($1)", [email]);
}

test("Gmail aliases share a database-enforced unique inbox", async () => {
  await insert("reader.name@gmail.com");
  for (const email of [
    "reader.name+news@gmail.com",
    "readername@gmail.com",
    "readername@googlemail.com",
    " Reader.Name+OTHER@GoogleMail.com ",
  ]) {
    await assert.rejects(insert(email), { code: "23505" });
  }
});

test("a tagged delivery address is preserved when it signs up first", async () => {
  const email = "original.address+launch@googlemail.com";
  await insert(email);
  await assert.rejects(insert("originaladdress@gmail.com"), { code: "23505" });
  const result = await database.query(
    "SELECT email FROM public.cursor_cane_waitlist WHERE email = $1",
    [email],
  );
  assert.deepEqual(result.rows, [{ email }]);
});

test("plus tags and dots remain distinct outside consumer Gmail domains", async () => {
  for (const domain of ["example.com", "outlook.com", "gmail.com.example.com"]) {
    for (const local of ["person", "person+tag", "per.son"]) {
      await insert(`${local}@${domain}`);
    }
  }
  await assert.rejects(insert("person@example.com"), { code: "23505" });
  await assert.rejects(insert(" PERSON@EXAMPLE.COM "), { code: "23505" });
});

test("schema can be reapplied without losing signups", async () => {
  const before = await database.query("SELECT email FROM public.cursor_cane_waitlist ORDER BY email");
  await database.exec(schema);
  const after = await database.query("SELECT email FROM public.cursor_cane_waitlist ORDER BY email");
  assert.deepEqual(after.rows, before.rows);
});

test("tokens are unique and unsubscribe state survives schema reapplication", async () => {
  await insert("suppressed@example.com");
  await database.query("UPDATE public.cursor_cane_waitlist SET unsubscribed_at = now() WHERE email = 'suppressed@example.com'");
  const before = await database.query("SELECT * FROM public.cursor_cane_waitlist WHERE email = 'suppressed@example.com'");
  await database.exec(schema);
  const after = await database.query("SELECT * FROM public.cursor_cane_waitlist WHERE email = 'suppressed@example.com'");
  assert.deepEqual(after.rows, before.rows);
  const tokens = await database.query("SELECT unsubscribe_token FROM public.cursor_cane_waitlist");
  assert.equal(new Set(tokens.rows.map((row) => row.unsubscribe_token)).size, tokens.rows.length);
});

test("only the server role can read and update subscription records", async () => {
  for (const role of ["anon", "authenticated"]) {
    await database.exec(`SET ROLE ${role}`);
    try {
      await assert.rejects(database.query("SELECT * FROM public.cursor_cane_waitlist"), { code: "42501" });
      await assert.rejects(insert("browser@example.com"), { code: "42501" });
      await assert.rejects(database.query("UPDATE public.cursor_cane_waitlist SET unsubscribed_at = now()"), { code: "42501" });
    } finally {
      await database.exec("RESET ROLE");
    }
  }
  await database.exec("SET ROLE service_role");
  try {
    await insert("server@example.com");
    const result = await database.query("UPDATE public.cursor_cane_waitlist SET receipt_sent_at = now() WHERE email = 'server@example.com' RETURNING email");
    assert.deepEqual(result.rows, [{ email: "server@example.com" }]);
  } finally {
    await database.exec("RESET ROLE");
  }
});

test("migration rejects existing alias conflicts without deleting them", async () => {
  const existing = new PGlite();
  try {
    await existing.exec(roles);
    await existing.exec(`
      CREATE TABLE public.cursor_cane_waitlist (
        email text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO public.cursor_cane_waitlist (email)
      VALUES ('existing@gmail.com'), ('existing+tag@gmail.com');
    `);
    await assert.rejects(existing.exec(schema), { code: "23505" });
    const result = await existing.query("SELECT email FROM public.cursor_cane_waitlist ORDER BY email");
    assert.deepEqual(result.rows, [
      { email: "existing+tag@gmail.com" },
      { email: "existing@gmail.com" },
    ]);
  } finally {
    await existing.close();
  }
});

test("migration backfills private tokens without sending to existing signups", async () => {
  const existing = new PGlite();
  try {
    await existing.exec(roles);
    await existing.exec(`
      CREATE TABLE public.cursor_cane_waitlist (
        email text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO public.cursor_cane_waitlist (email) VALUES ('old@example.com'), ('other@example.com');
    `);
    await existing.exec(schema);
    const { rows } = await existing.query("SELECT * FROM public.cursor_cane_waitlist ORDER BY email");
    assert.deepEqual(rows.map((row) => row.email), ["old@example.com", "other@example.com"]);
    assert.equal(new Set(rows.map((row) => row.unsubscribe_token)).size, 2);
    for (const row of rows) {
      assert.match(row.unsubscribe_token, /^[0-9a-f-]{36}$/);
      assert.equal(row.receipt_sent_at, null);
      assert.equal(row.unsubscribed_at, null);
    }
  } finally {
    await existing.close();
  }
});
