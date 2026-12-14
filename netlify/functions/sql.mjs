// Ponte entre o app e o banco Turso. O token do Turso fica só aqui (variáveis de ambiente do Netlify),
// e cada chamada precisa da senha do painel. Todas as instruções de uma chamada rodam numa transação.
import { createHash, timingSafeEqual } from "node:crypto";

export const config = { path: "/api/sql" };

const env = (name) => (globalThis.Netlify?.env?.get(name) ?? process.env[name] ?? "").trim();

const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function samePassword(given, expected) {
  const hash = (s) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(given), hash(expected));
}

function toArg(v) {
  if (v === null || v === undefined) return { type: "null" };
  if (typeof v === "boolean") return { type: "integer", value: v ? "1" : "0" };
  if (typeof v === "number") return Number.isInteger(v) ? { type: "integer", value: String(v) } : { type: "float", value: v };
  return { type: "text", value: String(v) };
}

function fromValue(v) {
  if (v.type === "null") return null;
  if (v.type === "integer") return Number(v.value);
  return v.value ?? v.base64 ?? null;
}

export default async (req) => {
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);

  const password = env("APP_PASSWORD");
  const url = env("TURSO_URL").replace(/^libsql:\/\//, "https://").replace(/\/$/, "");
  const token = env("TURSO_AUTH_TOKEN");
  if (!password || !url || !token) return reply({ error: "Configure APP_PASSWORD, TURSO_URL e TURSO_AUTH_TOKEN no Netlify." }, 500);

  const given = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!given || !samePassword(given, password)) return reply({ error: "Senha incorreta." }, 401);

  let statements;
  try {
    ({ statements } = await req.json());
  } catch {
    return reply({ error: "Pedido inválido." }, 400);
  }
  if (!Array.isArray(statements) || statements.length > 500) return reply({ error: "Pedido inválido." }, 400);
  if (!statements.length) return reply({ results: [] });

  // BEGIN; cada instrução só roda se a anterior deu certo; COMMIT no fim, ROLLBACK se algo falhou.
  const n = statements.length;
  const steps = [{ stmt: { sql: "BEGIN" } }];
  statements.forEach((s, i) => steps.push({ stmt: { sql: String(s.sql), args: (s.args || []).map(toArg) }, condition: { type: "ok", step: i } }));
  steps.push({ stmt: { sql: "COMMIT" }, condition: { type: "ok", step: n } });
  steps.push({ stmt: { sql: "ROLLBACK" }, condition: { type: "not", cond: { type: "ok", step: n + 1 } } });

  const res = await fetch(`${url}/v2/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ requests: [{ type: "batch", batch: { steps } }, { type: "close" }] }),
  });
  if (!res.ok) return reply({ error: `Banco indisponível (${res.status}).` }, 502);

  const first = (await res.json()).results?.[0];
  if (first?.type !== "ok") return reply({ error: first?.error?.message || "Erro no banco." }, 400);
  const { step_results: results, step_errors: errors } = first.response.result;
  const failed = errors.slice(1, n + 2).find(Boolean);
  if (failed) return reply({ error: failed.message }, 400);

  return reply({
    results: results.slice(1, n + 1).map((r) => ({
      columns: r.cols.map((c) => c.name),
      rows: r.rows.map((row) => row.map(fromValue)),
      rowsAffected: r.affected_row_count,
      lastInsertRowid: r.last_insert_rowid == null ? null : Number(r.last_insert_rowid),
    })),
  });
};
