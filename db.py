import os
import sqlite3
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

DB_PATH = Path(__file__).with_name("painel.db")


def today():
    # The hosted app runs in UTC; "today" must follow the user's calendar.
    return datetime.now(ZoneInfo("America/Sao_Paulo")).date()


def _turso_config():
    """Return (url, token) when Turso is configured, else None (use the local file)."""
    if os.environ.get("PAINEL_DB") == "local":
        return None
    try:
        import streamlit as st
        cfg = st.secrets["turso"]
        url, token = cfg["url"], cfg["auth_token"]
    except Exception:
        return None
    return (url, token) if url.startswith("libsql://") and "COLE" not in token else None


class _Row(tuple):
    """Tuple that also answers row["column"], like sqlite3.Row."""
    _names = ()

    def __getitem__(self, key):
        if isinstance(key, str):
            return super().__getitem__(self._names.index(key))
        return super().__getitem__(key)


def _make_row(names, values):
    row = _Row(values)
    row._names = names
    return row


class _Cursor:
    def __init__(self, cursor):
        self._cursor = cursor

    def _names(self):
        return [d[0] for d in self._cursor.description or []]

    def __iter__(self):
        return iter(self.fetchall())

    def fetchone(self):
        row = self._cursor.fetchone()
        return None if row is None else _make_row(self._names(), row)

    def fetchall(self):
        names = self._names()
        return [_make_row(names, row) for row in self._cursor.fetchall()]


class _TursoConnection:
    """Wraps libsql so the pages can keep using `with connect() as conn`."""

    def __init__(self, url, token):
        import libsql
        self._conn = libsql.connect(url, auth_token=token)

    def execute(self, sql, params=()):
        return _Cursor(self._conn.execute(sql, tuple(params)))

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        if exc_type is None:
            self._conn.commit()
        else:
            self._conn.rollback()
        self._conn.close()
        return False


def connect():
    turso = _turso_config()
    if turso:
        return _TursoConnection(*turso)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with connect() as conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS expenses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            spent_on TEXT NOT NULL,
            description TEXT NOT NULL,
            category TEXT NOT NULL,
            amount REAL NOT NULL CHECK(amount > 0),
            note TEXT DEFAULT '',
            wallet_id INTEGER REFERENCES wallets(id)
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS wallets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            kind TEXT NOT NULL,
            initial_balance REAL NOT NULL DEFAULT 0,
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (date('now','localtime'))
        )""")
        # Add the wallet link to databases created by earlier versions of the app.
        expense_columns = {row[1] for row in conn.execute("PRAGMA table_info(expenses)")}
        if "wallet_id" not in expense_columns:
            conn.execute("ALTER TABLE expenses ADD COLUMN wallet_id INTEGER REFERENCES wallets(id)")
        conn.execute("""CREATE TABLE IF NOT EXISTS habits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (date('now','localtime'))
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS habit_logs (
            habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
            logged_on TEXT NOT NULL,
            done INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY(habit_id, logged_on)
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS savings_boxes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            wallet_id INTEGER NOT NULL REFERENCES wallets(id),
            goal REAL NOT NULL DEFAULT 0,
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (date('now','localtime'))
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS box_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            box_id INTEGER NOT NULL REFERENCES savings_boxes(id),
            entry_on TEXT NOT NULL,
            kind TEXT NOT NULL CHECK(kind IN ('deposit','withdraw','yield')),
            amount REAL NOT NULL CHECK(amount > 0),
            note TEXT DEFAULT ''
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            url TEXT DEFAULT '',
            body TEXT DEFAULT '',
            tags TEXT DEFAULT '',
            done INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (date('now','localtime'))
        )""")


# Money moved into a savings box leaves the wallet; withdrawals return to it.
# Yield only grows the box, so it never touches the wallet balance.
def wallet_balances(conn):
    return conn.execute("""SELECT w.id,w.name,w.kind,w.initial_balance,
        w.initial_balance
        - COALESCE((SELECT SUM(amount) FROM expenses WHERE wallet_id=w.id),0)
        - COALESCE((SELECT SUM(CASE be.kind WHEN 'deposit' THEN be.amount WHEN 'withdraw' THEN -be.amount ELSE 0 END)
            FROM box_entries be JOIN savings_boxes b ON b.id=be.box_id WHERE b.wallet_id=w.id),0) AS current_balance
        FROM wallets w WHERE w.active=1 ORDER BY w.id""").fetchall()


def box_balances(conn, month):
    return conn.execute("""SELECT b.id,b.name,b.goal,b.wallet_id,w.name AS wallet_name,
        COALESCE(SUM(CASE e.kind WHEN 'withdraw' THEN -e.amount ELSE e.amount END),0) AS balance,
        COALESCE(SUM(CASE WHEN e.kind='yield' THEN e.amount END),0) AS total_yield,
        COALESCE(SUM(CASE WHEN e.kind='yield' AND substr(e.entry_on,1,7)=? THEN e.amount END),0) AS month_yield
        FROM savings_boxes b JOIN wallets w ON w.id=b.wallet_id
        LEFT JOIN box_entries e ON e.box_id=b.id
        WHERE b.active=1 GROUP BY b.id ORDER BY b.id""", (month,)).fetchall()


def money(value):
    return f"R$ {value:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
