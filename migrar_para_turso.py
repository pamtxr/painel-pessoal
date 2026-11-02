"""Copy the data from the local painel.db to the Turso database. Run once: python migrar_para_turso.py"""
import sqlite3
import sys
from db import DB_PATH, _turso_config, connect, init_db

TABLES = ["wallets", "expenses", "habits", "habit_logs", "savings_boxes", "box_entries", "notes"]

if not _turso_config():
    sys.exit("Turso não configurado em .streamlit/secrets.toml.")

init_db()  # creates the tables on Turso
local = sqlite3.connect(DB_PATH)
with connect() as remote:
    ocupadas = [t for t in TABLES if remote.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]]
    if ocupadas:
        sys.exit(f"O Turso já tem dados em {ocupadas}. Nada foi copiado, para não duplicar.")
    for table in TABLES:
        cursor = local.execute(f"SELECT * FROM {table}")
        columns = [d[0] for d in cursor.description]
        rows = cursor.fetchall()
        sql = f"INSERT INTO {table}({','.join(columns)}) VALUES({','.join('?' * len(columns))})"
        for row in rows:
            remote.execute(sql, row)
        print(f"{table}: {len(rows)} linha(s) copiada(s)")
