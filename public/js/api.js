// Conversa com /api/sql. A senha fica guardada neste aparelho depois do primeiro login.
const KEY = "painel_senha";

export class AuthError extends Error {}

export const auth = {
  get: () => localStorage.getItem(KEY) || "",
  set: (s) => localStorage.setItem(KEY, s),
  clear: () => localStorage.removeItem(KEY),
};

const FRIENDLY = [
  [/UNIQUE constraint failed: (\w+)\.name/i, "Já existe um item com esse nome."],
  [/UNIQUE constraint/i, "Esse registro já existe."],
  [/CHECK constraint/i, "Confira os valores: algum está zerado ou inválido."],
  [/Failed to fetch|NetworkError|Load failed/i, "Sem conexão. Verifique a internet e tente de novo."],
];

function friendly(message) {
  const hit = FRIENDLY.find(([re]) => re.test(message));
  return hit ? hit[1] : message;
}

/** Runs the statements in one transaction. Each item: [sql, args]. Returns one result per statement. */
export async function batch(statements, password = auth.get()) {
  let res;
  try {
    res = await fetch("/api/sql", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${password}` },
      body: JSON.stringify({ statements: statements.map(([sql, args = []]) => ({ sql, args })) }),
    });
  } catch (e) {
    throw new Error(friendly(String(e.message || e)));
  }
  const body = await res.json().catch(() => ({ error: `Erro ${res.status}` }));
  if (res.status === 401) throw new AuthError(body.error || "Senha incorreta.");
  if (!res.ok) throw new Error(friendly(body.error || `Erro ${res.status}`));
  return body.results.map((r) => {
    const rows = r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i]])));
    rows.lastId = r.lastInsertRowid;
    rows.changes = r.rowsAffected;
    return rows;
  });
}

export const query = async (sql, args = []) => (await batch([[sql, args]]))[0];
export const run = query;
