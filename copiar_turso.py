"""Copia o banco do Turso para local.db, para testar no computador sem tocar nos dados de verdade.

    python copiar_turso.py                 -> cria local.db (não sobrescreve se já existir)
    python copiar_turso.py --substituir    -> apaga o local.db e copia de novo

Só lê do Turso; nada é alterado lá.
"""
import json
import sqlite3
import sys
import tomllib
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).parent
DESTINO = RAIZ / "local.db"

cfg = tomllib.loads((RAIZ / "streamlit_antigo/.streamlit/secrets.toml").read_text(encoding="utf-8-sig"))["turso"]
URL = cfg["url"].replace("libsql://", "https://").rstrip("/")


def ler(sql):
    body = json.dumps({"requests": [{"type": "execute", "stmt": {"sql": sql}}, {"type": "close"}]}).encode()
    req = urllib.request.Request(f"{URL}/v2/pipeline", body,
                                 {"authorization": f"Bearer {cfg['auth_token']}", "content-type": "application/json"})
    with urllib.request.urlopen(req) as res:
        item = json.load(res)["results"][0]
    if item["type"] != "ok":
        sys.exit(item["error"]["message"])

    def valor(v):
        if v["type"] == "null":
            return None
        return int(v["value"]) if v["type"] == "integer" else v["value"]

    result = item["response"]["result"]
    return [c["name"] for c in result["cols"]], [[valor(v) for v in row] for row in result["rows"]]


if DESTINO.exists():
    if "--substituir" not in sys.argv:
        sys.exit("local.db já existe. Use --substituir para copiar de novo.")
    DESTINO.unlink()

local = sqlite3.connect(DESTINO)
_, tabelas = ler("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL")
for nome, criar in tabelas:
    local.execute(criar)
    colunas, linhas = ler(f"SELECT * FROM {nome}")
    local.executemany(f"INSERT INTO {nome}({','.join(colunas)}) VALUES({','.join('?' * len(colunas))})", linhas)
    print(f"{nome}: {len(linhas)}")
local.commit()
local.close()
print(f"Pronto: {DESTINO}")
