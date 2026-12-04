import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import Database from "better-sqlite3";

// A small pg.Pool look-alike backed by better-sqlite3, so the same SQL
// (written for PostgreSQL) can run on SQLite when no DATABASE_URL is set.

const STRIPPED_CASTS = /::(jsonb|json|text|uuid|timestamptz|boolean|int|integer|bigint|numeric)\b(\[\])?/gi;

const ERROR_CODES = {
  SQLITE_CONSTRAINT_UNIQUE: "23505",
  SQLITE_CONSTRAINT_PRIMARYKEY: "23505",
  SQLITE_CONSTRAINT_FOREIGNKEY: "23503",
  SQLITE_CONSTRAINT_CHECK: "23514",
  SQLITE_CONSTRAINT_NOTNULL: "23502",
  SQLITE_CONSTRAINT_TRIGGER: "P0001",
};

export function isoNow() {
  return new Date().toISOString();
}

// Rewrites PostgreSQL-only syntax outside string literals.
export function translateSql(sql) {
  sql = sql
    .replace(/now\(\)\s*([+-])\s*interval\s*'(\d+)\s+(day|days|hour|hours|minute|minutes|second|seconds)'/gi,
      (_m, sign, amount, unit) => `strftime('%Y-%m-%dT%H:%M:%fZ','now','${sign}${amount} ${unit.toLowerCase().replace(/s$/, "")}s')`);
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") j += 2;
        else if (sql[j] === "'") break;
        else j += 1;
      }
      out += sql.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch === "-" && sql[i + 1] === "-") {
      const end = sql.indexOf("\n", i);
      i = end === -1 ? sql.length : end;
      continue;
    }
    let j = i;
    while (j < sql.length && sql[j] !== "'" && !(sql[j] === "-" && sql[j + 1] === "-")) j += 1;
    out += translateCode(sql.slice(i, j));
    i = j;
  }
  return out;
}

function translateCode(code) {
  return code
    .replace(STRIPPED_CASTS, "")
    .replace(/\$(\d+)/g, "@p$1")
    .replace(/\bGREATEST\(/gi, "max(")
    .replace(/\bLEAST\(/gi, "min(")
    .replace(/=\s*ANY\(\s*@p(\d+)\s*\)/gi, " IN (SELECT value FROM json_each(@p$1))")
    .replace(/\bjsonb?_agg\(/gi, "json_group_array(")
    .replace(/\bjsonb?_build_object\(/gi, "json_object(")
    .replace(/\bIS DISTINCT FROM\b/gi, "IS NOT")
    .replace(/^\s*BEGIN\s*;?\s*$/i, "BEGIN IMMEDIATE");
}

function toSqliteValue(value) {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === "bigint") return value;
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return value;
}

// Computed columns have no declared type. In queries that build JSON, pg returns
// those values parsed, so do the same here.
function parseBuiltJson(value) {
  if (typeof value !== "string" || !/^[[{]/.test(value)) return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function fromSqliteValue(value, declaredType) {
  if (value === null || value === undefined || !declaredType) return value;
  switch (declaredType.toUpperCase()) {
    case "JSON_TEXT":
    case "ARRAY_TEXT":
      return typeof value === "string" ? JSON.parse(value) : value;
    case "TIMESTAMP_TEXT":
      return typeof value === "string" ? new Date(value) : value;
    case "BOOL_INT":
      return Boolean(value);
    default:
      return value;
  }
}

function mapError(error) {
  if (error && typeof error.code === "string" && error.code.startsWith("SQLITE_")) {
    error.sqliteCode = error.code;
    error.code = ERROR_CODES[error.code] || error.code;
  }
  return error;
}

class Mutex {
  #tail = Promise.resolve();

  acquire() {
    let release;
    const next = new Promise((resolve) => { release = resolve; });
    const ready = this.#tail.then(() => release);
    this.#tail = this.#tail.then(() => next);
    return ready;
  }
}

export function createSqlitePool(filename) {
  if (filename !== ":memory:") {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }
  const db = new Database(filename);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.function("now", () => isoNow());
  db.function("gen_random_uuid", () => crypto.randomUUID());

  const lock = new Mutex();
  const transactionContext = new AsyncLocalStorage();
  const statementCache = new Map();

  function prepare(sql) {
    let statement = statementCache.get(sql);
    if (!statement) {
      const translated = translateSql(sql);
      statement = db.prepare(translated);
      statement.parameterIndexes = [...new Set([...translated.matchAll(/@p(\d+)/g)].map((m) => Number(m[1])))];
      statement.buildsJson = /\bjson_(group_array|object)\(/i.test(translated);
      statementCache.set(sql, statement);
    }
    return statement;
  }

  function execute(sql, params = []) {
    try {
      let statement;
      try {
        statement = prepare(sql);
      } catch (error) {
        if (params.length === 0 && /more than one statement/i.test(error.message)) {
          db.exec(translateSql(sql));
          return { rows: [], rowCount: 0 };
        }
        throw error;
      }
      const values = {};
      for (const index of statement.parameterIndexes) {
        values[`p${index}`] = toSqliteValue(params[index - 1]);
      }
      if (!statement.reader) {
        const info = statement.run(values);
        return { rows: [], rowCount: info.changes };
      }
      const columns = statement.columns();
      const rows = statement.all(values).map((row) => {
        const typed = {};
        for (const column of columns) {
          typed[column.name] = column.type || !statement.buildsJson
            ? fromSqliteValue(row[column.name], column.type)
            : parseBuiltJson(row[column.name]);
        }
        return typed;
      });
      return { rows, rowCount: rows.length };
    } catch (error) {
      throw mapError(error);
    }
  }

  async function runExclusive(fn) {
    const release = await lock.acquire();
    try {
      return fn();
    } finally {
      release();
    }
  }

  const pool = {
    dialect: "sqlite",
    sqlite: db,

    async query(sql, params) {
      if (transactionContext.getStore()?.active) {
        return execute(sql, params);
      }
      return runExclusive(() => execute(sql, params));
    },

    connect() {
      const store = { active: false };
      transactionContext.enterWith(store);
      return lock.acquire().then((release) => {
        store.active = true;
        let released = false;
        return {
          async query(sql, params) {
            return execute(sql, params);
          },
          release() {
            if (released) return;
            released = true;
            store.active = false;
            if (db.inTransaction) db.exec("ROLLBACK");
            release();
          },
        };
      });
    },

    async end() {
      const release = await lock.acquire();
      try {
        if (db.open) db.close();
      } finally {
        release();
      }
    },
  };
  return pool;
}
