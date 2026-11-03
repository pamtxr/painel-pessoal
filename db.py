import calendar
import os
import sqlite3
from datetime import date, datetime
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
        # Habit details added later: emoji, frequency (day/week/month), daily target and unit.
        habit_columns = {row[1] for row in conn.execute("PRAGMA table_info(habits)")}
        for column, definition in [("emoji", "TEXT NOT NULL DEFAULT '✅'"),
                                   ("freq_type", "TEXT NOT NULL DEFAULT 'day'"),
                                   ("freq_count", "INTEGER NOT NULL DEFAULT 1"),
                                   ("target", "REAL NOT NULL DEFAULT 1"),
                                   ("unit", "TEXT NOT NULL DEFAULT ''"),
                                   ("tag", "TEXT NOT NULL DEFAULT ''")]:
            if column not in habit_columns:
                conn.execute(f"ALTER TABLE habits ADD COLUMN {column} {definition}")
        log_columns = {row[1] for row in conn.execute("PRAGMA table_info(habit_logs)")}
        if "amount" not in log_columns:
            conn.execute("ALTER TABLE habit_logs ADD COLUMN amount REAL")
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
        # Notes grew into a to-do/history list for research and recommendations (books, films...).
        note_columns = {row[1] for row in conn.execute("PRAGMA table_info(notes)")}
        for column, definition in [("kind", "TEXT NOT NULL DEFAULT 'Pesquisa'"),
                                   ("who", "TEXT NOT NULL DEFAULT ''"),
                                   ("observation", "TEXT NOT NULL DEFAULT ''"),
                                   ("rating", "INTEGER"),
                                   ("done_on", "TEXT NOT NULL DEFAULT ''")]:
            if column not in note_columns:
                conn.execute(f"ALTER TABLE notes ADD COLUMN {column} {definition}")
        # Credit cards, their paid invoices and monthly subscriptions.
        conn.execute("""CREATE TABLE IF NOT EXISTS credit_cards (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            credit_limit REAL NOT NULL DEFAULT 0,
            closing_day INTEGER NOT NULL,
            due_day INTEGER NOT NULL,
            wallet_id INTEGER REFERENCES wallets(id),
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (date('now','localtime'))
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS card_payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            card_id INTEGER NOT NULL REFERENCES credit_cards(id),
            ref_month TEXT NOT NULL,
            paid_on TEXT NOT NULL,
            amount REAL NOT NULL,
            wallet_id INTEGER REFERENCES wallets(id),
            UNIQUE(card_id, ref_month)
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            amount REAL NOT NULL CHECK(amount > 0),
            category TEXT NOT NULL DEFAULT 'Assinaturas',
            card_id INTEGER REFERENCES credit_cards(id),
            wallet_id INTEGER REFERENCES wallets(id),
            day INTEGER NOT NULL,
            start_on TEXT NOT NULL,
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (date('now','localtime'))
        )""")
        expense_columns = {row[1] for row in conn.execute("PRAGMA table_info(expenses)")}
        for column, definition in [("card_id", "INTEGER REFERENCES credit_cards(id)"),
                                   ("installments", "INTEGER NOT NULL DEFAULT 1"),
                                   ("subscription_id", "INTEGER REFERENCES subscriptions(id)")]:
            if column not in expense_columns:
                conn.execute(f"ALTER TABLE expenses ADD COLUMN {column} {definition}")


CATEGORIAS = ["Alimentação", "Transporte", "Moradia", "Saúde", "Lazer", "Contas", "Compras", "Educação", "Assinaturas", "Outros"]


# Money moved into a savings box leaves the wallet; withdrawals return to it.
# Yield only grows the box, so it never touches the wallet balance.
# Card purchases leave the wallet only when the invoice is paid.
def wallet_balances(conn):
    return conn.execute("""SELECT w.id,w.name,w.kind,w.initial_balance,
        w.initial_balance
        - COALESCE((SELECT SUM(amount) FROM expenses WHERE wallet_id=w.id),0)
        - COALESCE((SELECT SUM(amount) FROM card_payments WHERE wallet_id=w.id),0)
        - COALESCE((SELECT SUM(CASE be.kind WHEN 'deposit' THEN be.amount WHEN 'withdraw' THEN -be.amount ELSE 0 END)
            FROM box_entries be JOIN savings_boxes b ON b.id=be.box_id WHERE b.wallet_id=w.id),0) AS current_balance
        FROM wallets w WHERE w.active=1 ORDER BY w.id""").fetchall()


def add_months(d, n):
    year, month = divmod(d.year * 12 + d.month - 1 + n, 12)
    month += 1
    return date(year, month, min(d.day, calendar.monthrange(year, month)[1]))


def split_installments(amount, n):
    """Split a purchase into n installments of cents; the last one absorbs the rounding."""
    base = round(amount / n, 2)
    return [base] * (n - 1) + [round(amount - base * (n - 1), 2)]


def invoice_month(purchase, closing_day, k=0):
    """Invoice (identified by its closing month) that installment k of a purchase falls into."""
    first = purchase.replace(day=1)
    if purchase.day > closing_day:
        first = add_months(first, 1)
    return add_months(first, k).strftime("%Y-%m")


def invoice_dates(ref_month, closing_day, due_day):
    year, month = int(ref_month[:4]), int(ref_month[5:])
    closing = date(year, month, min(closing_day, calendar.monthrange(year, month)[1]))
    due_base = date(year, month, 1) if due_day > closing_day else add_months(date(year, month, 1), 1)
    due = due_base.replace(day=min(due_day, calendar.monthrange(due_base.year, due_base.month)[1]))
    return closing, due


def expense_entries(conn):
    """Every expense expanded into its installments (one entry per month), newest first."""
    rows = conn.execute("""SELECT e.id,e.spent_on,e.description,e.category,e.amount,e.note,e.installments,e.subscription_id,
        e.wallet_id,e.card_id,w.name AS wallet_name,c.name AS card_name,c.closing_day
        FROM expenses e LEFT JOIN wallets w ON w.id=e.wallet_id LEFT JOIN credit_cards c ON c.id=e.card_id""").fetchall()
    entries = []
    for r in rows:
        bought = date.fromisoformat(r["spent_on"])
        total = r["installments"] or 1
        for k, part in enumerate(split_installments(r["amount"], total)):
            when = add_months(bought, k)
            entries.append({
                "expense_id": r["id"], "purchase_date": r["spent_on"], "date": when.isoformat(), "month": when.strftime("%Y-%m"),
                "description": r["description"], "category": r["category"], "amount": part, "note": r["note"] or "",
                "source": r["card_name"] or r["wallet_name"] or "Sem conta", "wallet_id": r["wallet_id"], "card_id": r["card_id"],
                "installment": f"{k + 1}/{total}" if total > 1 else "", "purchase_total": r["amount"], "installments": total,
                "subscription_id": r["subscription_id"],
                "invoice_month": invoice_month(bought, r["closing_day"], k) if r["card_id"] else None,
            })
    entries.sort(key=lambda e: (e["date"], e["expense_id"]), reverse=True)
    return entries


def card_invoices(conn, card, entries=None):
    """Invoices of one card as {ref_month: {"total", "items", "paid"(payment row or None), "closing", "due"}}."""
    entries = expense_entries(conn) if entries is None else entries
    paid = {p["ref_month"]: p for p in conn.execute("SELECT * FROM card_payments WHERE card_id=?", (card["id"],)).fetchall()}
    invoices = {}
    for e in entries:
        if e["card_id"] == card["id"]:
            inv = invoices.setdefault(e["invoice_month"], {"total": 0.0, "items": []})
            inv["total"] = round(inv["total"] + e["amount"], 2)
            inv["items"].append(e)
    for month, inv in invoices.items():
        inv["paid"] = paid.get(month)
        inv["closing"], inv["due"] = invoice_dates(month, card["closing_day"], card["due_day"])
    return invoices


def card_usage(conn, entries=None):
    """For each active card: (card row, invoices, amount of unpaid invoices)."""
    entries = expense_entries(conn) if entries is None else entries
    result = []
    for card in conn.execute("SELECT * FROM credit_cards WHERE active=1 ORDER BY id").fetchall():
        invoices = card_invoices(conn, card, entries)
        used = sum(max(inv["total"] - (inv["paid"]["amount"] if inv["paid"] else 0.0), 0.0) for inv in invoices.values())
        result.append((card, invoices, used))
    return result


def generate_subscriptions(conn):
    """Create the monthly expense of every active subscription up to today. Safe to run repeatedly."""
    limit = today()
    existing = {(r[0], r[1][:7]) for r in conn.execute("SELECT subscription_id,spent_on FROM expenses WHERE subscription_id IS NOT NULL")}
    for sub in conn.execute("SELECT * FROM subscriptions WHERE active=1").fetchall():
        start = date.fromisoformat(sub["start_on"])
        month = start.replace(day=1)
        while month <= limit:
            charge = month.replace(day=min(sub["day"], calendar.monthrange(month.year, month.month)[1]))
            if start <= charge <= limit and (sub["id"], charge.isoformat()[:7]) not in existing:
                conn.execute("INSERT INTO expenses(spent_on,description,category,amount,note,wallet_id,card_id,installments,subscription_id) VALUES(?,?,?,?,?,?,?,?,?)",
                             (charge.isoformat(), sub["name"], sub["category"], sub["amount"], "Assinatura", sub["wallet_id"], sub["card_id"], 1, sub["id"]))
            month = add_months(month, 1)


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
