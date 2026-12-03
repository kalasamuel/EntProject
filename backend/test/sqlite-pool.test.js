import test from "node:test";
import assert from "node:assert/strict";
import { createSqlitePool, translateSql } from "../src/sqlite-pool.js";

async function setup(t) {
  const pool = createSqlitePool(":memory:");
  t.after(() => pool.end());
  await pool.query(`
    CREATE TABLE items (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      active BOOL_INT NOT NULL DEFAULT 1,
      data JSON_TEXT NOT NULL DEFAULT '{}',
      tags ARRAY_TEXT NOT NULL DEFAULT '[]',
      created_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      score INTEGER CHECK (score >= 0)
    )
  `);
  return pool;
}

test("translateSql rewrites postgres syntax but leaves string literals alone", () => {
  assert.equal(
    translateSql("SELECT $1::jsonb, '$2::text', GREATEST(a,$2) FROM t WHERE x=$10"),
    "SELECT @p1, '$2::text', max(a,@p2) FROM t WHERE x=@p10",
  );
  assert.match(
    translateSql("VALUES (now() + interval '7 days')"),
    /strftime\('%Y-%m-%dT%H:%M:%fZ','now','\+7 days'\)/,
  );
  assert.equal(translateSql("BEGIN"), "BEGIN IMMEDIATE");
  assert.equal(
    translateSql("SELECT count(*)::int FROM t WHERE id=ANY($2::uuid[])"),
    "SELECT count(*) FROM t WHERE id IN (SELECT value FROM json_each(@p2))",
  );
  assert.equal(
    translateSql("SELECT jsonb_agg(jsonb_build_object('id',id)) FROM t"),
    "SELECT json_group_array(json_object('id',id)) FROM t",
  );
});

test("json built in a query comes back parsed", async (t) => {
  const pool = await setup(t);
  await pool.query("INSERT INTO items (id,name) VALUES ('a','first'),('b','second')");
  const result = await pool.query(`
    SELECT json_agg(json_build_object('id',id) ORDER BY id) AS list, '[not json' AS plain
    FROM items
  `);
  assert.deepEqual(result.rows[0].list, [{ id: "a" }, { id: "b" }]);
  assert.equal(result.rows[0].plain, "[not json");
});

test("array parameters work with = ANY", async (t) => {
  const pool = await setup(t);
  await pool.query("INSERT INTO items (id,name) VALUES ('a','first'),('b','second'),('c','third')");
  const result = await pool.query("SELECT id FROM items WHERE id=ANY($1::text[]) ORDER BY id", [["a", "c"]]);
  assert.deepEqual(result.rows.map((row) => row.id), ["a", "c"]);
});

test("query converts parameters and types results like pg", async (t) => {
  const pool = await setup(t);
  const inserted = await pool.query(
    "INSERT INTO items (id,name,active,data,tags,created_at,score) VALUES (gen_random_uuid(),$1,$2,$3::jsonb,$4,$5,$6) RETURNING *",
    ["first", false, { level: 2 }, ["a", "b"], new Date("2026-01-02T03:04:05.000Z"), 3],
  );
  assert.equal(inserted.rowCount, 1);
  const row = inserted.rows[0];
  assert.match(row.id, /^[0-9a-f-]{36}$/);
  assert.equal(row.active, false);
  assert.deepEqual(row.data, { level: 2 });
  assert.deepEqual(row.tags, ["a", "b"]);
  assert.ok(row.created_at instanceof Date);
  assert.equal(row.created_at.toISOString(), "2026-01-02T03:04:05.000Z");

  const counted = await pool.query("SELECT count(*)::int AS count FROM items WHERE created_at < now()");
  assert.equal(counted.rows[0].count, 1);

  const updated = await pool.query("UPDATE items SET score=GREATEST(score,$1) WHERE name=$2", [9, "first"]);
  assert.equal(updated.rowCount, 1);
});

test("constraint errors carry postgres error codes", async (t) => {
  const pool = await setup(t);
  await pool.query("INSERT INTO items (id,name) VALUES ('a','dup')");
  await assert.rejects(pool.query("INSERT INTO items (id,name) VALUES ('b','dup')"), { code: "23505" });
  await assert.rejects(pool.query("INSERT INTO items (id,name,score) VALUES ('c','neg',-1)"), { code: "23514" });
  await assert.rejects(pool.query("INSERT INTO items (id) VALUES ('d')"), { code: "23502" });
});

test("transactions roll back and do not interleave with other queries", async (t) => {
  const pool = await setup(t);
  // Started before connect(), so it runs in a separate async context like another request.
  const outside = new Promise((resolve) => setTimeout(resolve, 10))
    .then(() => pool.query("INSERT INTO items (id,name) VALUES ('t2','outside')"));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO items (id,name) VALUES ('t1','in-transaction')");
    await new Promise((resolve) => setTimeout(resolve, 30));
    const visible = await client.query("SELECT count(*) AS count FROM items");
    assert.equal(visible.rows[0].count, 1);
    await client.query("ROLLBACK");
  } finally {
    client.release();
  }
  await outside;

  const names = await pool.query("SELECT name FROM items ORDER BY name");
  assert.deepEqual(names.rows.map((row) => row.name), ["outside"]);
});

test("pool.query inside an open transaction runs on the same connection", async (t) => {
  const pool = await setup(t);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO items (id,name) VALUES ('x','nested')");
    const seen = await pool.query("SELECT name FROM items");
    assert.deepEqual(seen.rows, [{ name: "nested" }]);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  const after = await pool.query("SELECT count(*) AS count FROM items");
  assert.equal(after.rows[0].count, 1);
});

test("multi-statement scripts run through exec", async (t) => {
  const pool = await setup(t);
  await pool.query("CREATE TABLE a (x INTEGER); CREATE TABLE b (y INTEGER);");
  const tables = await pool.query("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('a','b') ORDER BY name");
  assert.deepEqual(tables.rows.map((row) => row.name), ["a", "b"]);
});
