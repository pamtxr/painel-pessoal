"""Roda o app no computador, sem Netlify, usando um arquivo SQLite local.

    python servidor_local.py                  -> usa local.db (ou painel.db), sem senha, em http://localhost:8000
    python servidor_local.py outro.db 8080    -> outro arquivo / outra porta
    PAINEL_SENHA=minhasenha python servidor_local.py   -> exige senha, como no Netlify

Ele imita a função netlify/functions/sql.mjs: POST /api/sql com {"statements": [{"sql", "args"}]}.
"""
import hmac
import json
import os
import sqlite3
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PUBLIC = Path(__file__).with_name("public")
DB = Path(sys.argv[1]) if len(sys.argv) > 1 else next(p for p in (Path(__file__).with_name("local.db"), Path(__file__).with_name("painel.db")) if p.exists() or p.name == "painel.db")
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8000
SENHA = os.environ.get("PAINEL_SENHA", "")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _reply(self, body, status=200):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path != "/api/sql":
            return self._reply({"error": "Não encontrado."}, 404)
        given = self.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        if SENHA and not hmac.compare_digest(given.encode(), SENHA.encode()):
            return self._reply({"error": "Senha incorreta."}, 401)
        payload = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        conn = sqlite3.connect(DB, isolation_level=None)
        results = []
        try:
            conn.execute("BEGIN")
            for s in payload.get("statements", []):
                cur = conn.execute(s["sql"], s.get("args", []))
                results.append({
                    "columns": [d[0] for d in cur.description or []],
                    "rows": [list(r) for r in cur.fetchall()],
                    "rowsAffected": cur.rowcount,
                    "lastInsertRowid": cur.lastrowid,
                })
            conn.execute("COMMIT")
        except sqlite3.Error as e:
            conn.execute("ROLLBACK")
            return self._reply({"error": str(e)}, 400)
        finally:
            conn.close()
        self._reply({"results": results})


if __name__ == "__main__":
    print(f"Painel em http://localhost:{PORT}  (banco: {DB}{', com senha' if SENHA else ', sem senha'})")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
