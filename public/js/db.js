// Estrutura do banco e as regras de finanças (mesma lógica do antigo db.py).
import { batch } from "./api.js";
import { addMonths, daysInMonth, monthOf, today, ymd } from "./datas.js";

// ---------- Listas editáveis na tela Cadastros ----------
// Valores iniciais: entram só quando a lista ainda está vazia no banco.
export const LISTAS = {
  note_kind: [["Pesquisa", "🔎"], ["Livro", "📚"], ["Filme", "🎬"], ["Série", "📺"], ["Música", "🎵"], ["Podcast", "🎙️"], ["Jogo", "🎮"], ["Outro", "📌"]],
  expense_category: [["Alimentação", "🍽️"], ["Transporte", "🚌"], ["Moradia", "🏠"], ["Saúde", "💊"], ["Lazer", "🎉"], ["Contas", "🧾"],
    ["Compras", "🛍️"], ["Educação", "📚"], ["Assinaturas", "🔁"], ["Outros", "📦"]],
};

let opcoesCache = { note_kind: [], expense_category: [] };

/** Reads every list from the database (call again after changing them). */
export async function carregarOpcoes() {
  const rows = (await batch([["SELECT * FROM options ORDER BY position, id"]]))[0];
  opcoesCache = { note_kind: [], expense_category: [] };
  for (const r of rows) (opcoesCache[r.list] ||= []).push(r);
  return opcoesCache;
}

/** All items of a list (archived included), in order. */
export const opcoes = (list) => opcoesCache[list] || [];
/** Labels still offered when adding something new. */
export const opcoesAtivas = (list) => opcoes(list).filter((o) => o.active).map((o) => o.label);
export const emojiDe = (list, label, padrao = "📌") => opcoes(list).find((o) => o.label === label)?.emoji || padrao;
export const categorias = () => opcoesAtivas("expense_category");

const TABLES = [
  `CREATE TABLE IF NOT EXISTS options (id INTEGER PRIMARY KEY AUTOINCREMENT, list TEXT NOT NULL, label TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, UNIQUE(list, label))`,
  `CREATE TABLE IF NOT EXISTS wallets (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
    initial_balance REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (date('now','localtime')))`,
  `CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, spent_on TEXT NOT NULL, description TEXT NOT NULL,
    category TEXT NOT NULL, amount REAL NOT NULL CHECK(amount > 0), note TEXT DEFAULT '', wallet_id INTEGER REFERENCES wallets(id))`,
  `CREATE TABLE IF NOT EXISTS habits (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (date('now','localtime')))`,
  `CREATE TABLE IF NOT EXISTS habit_logs (habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE, logged_on TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(habit_id, logged_on))`,
  `CREATE TABLE IF NOT EXISTS savings_boxes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
    wallet_id INTEGER NOT NULL REFERENCES wallets(id), goal REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (date('now','localtime')))`,
  `CREATE TABLE IF NOT EXISTS box_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, box_id INTEGER NOT NULL REFERENCES savings_boxes(id),
    entry_on TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('deposit','withdraw','yield')), amount REAL NOT NULL CHECK(amount > 0), note TEXT DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, url TEXT DEFAULT '', body TEXT DEFAULT '',
    tags TEXT DEFAULT '', done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (date('now','localtime')))`,
  `CREATE TABLE IF NOT EXISTS credit_cards (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, credit_limit REAL NOT NULL DEFAULT 0,
    closing_day INTEGER NOT NULL, due_day INTEGER NOT NULL, wallet_id INTEGER REFERENCES wallets(id), active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (date('now','localtime')))`,
  `CREATE TABLE IF NOT EXISTS card_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER NOT NULL REFERENCES credit_cards(id),
    ref_month TEXT NOT NULL, paid_on TEXT NOT NULL, amount REAL NOT NULL, wallet_id INTEGER REFERENCES wallets(id), UNIQUE(card_id, ref_month))`,
  `CREATE TABLE IF NOT EXISTS subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, amount REAL NOT NULL CHECK(amount > 0),
    category TEXT NOT NULL DEFAULT 'Assinaturas', card_id INTEGER REFERENCES credit_cards(id), wallet_id INTEGER REFERENCES wallets(id),
    day INTEGER NOT NULL, start_on TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (date('now','localtime')))`,
];

// Colunas que versões antigas do banco podem não ter.
const COLUMNS = {
  expenses: [["wallet_id", "INTEGER REFERENCES wallets(id)"], ["card_id", "INTEGER REFERENCES credit_cards(id)"],
    ["installments", "INTEGER NOT NULL DEFAULT 1"], ["subscription_id", "INTEGER REFERENCES subscriptions(id)"]],
  habits: [["emoji", "TEXT NOT NULL DEFAULT '✅'"], ["freq_type", "TEXT NOT NULL DEFAULT 'day'"], ["freq_count", "INTEGER NOT NULL DEFAULT 1"],
    ["target", "REAL NOT NULL DEFAULT 1"], ["unit", "TEXT NOT NULL DEFAULT ''"], ["tag", "TEXT NOT NULL DEFAULT ''"]],
  habit_logs: [["amount", "REAL"]],
  notes: [["kind", "TEXT NOT NULL DEFAULT 'Pesquisa'"], ["who", "TEXT NOT NULL DEFAULT ''"], ["observation", "TEXT NOT NULL DEFAULT ''"],
    ["rating", "INTEGER"], ["done_on", "TEXT NOT NULL DEFAULT ''"]],
};

export async function initDb() {
  const tables = Object.keys(COLUMNS);
  const results = await batch([...TABLES.map((sql) => [sql]), ...tables.map((t) => [`PRAGMA table_info(${t})`])]);
  const alters = [];
  tables.forEach((t, i) => {
    const have = new Set(results[TABLES.length + i].map((r) => r.name));
    for (const [col, def] of COLUMNS[t]) if (!have.has(col)) alters.push([`ALTER TABLE ${t} ADD COLUMN ${col} ${def}`]);
  });
  // Preenche cada lista com os valores iniciais, só se ela estiver vazia (numa única instrução).
  const seeds = Object.entries(LISTAS).map(([list, itens]) => [
    `INSERT INTO options(list,label,emoji,position) SELECT column1,column2,column3,column4 FROM (VALUES ${itens.map(() => "(?,?,?,?)").join(",")})
     WHERE NOT EXISTS (SELECT 1 FROM options WHERE list=?)`,
    [...itens.flatMap(([label, emoji], i) => [list, label, emoji, i]), list],
  ]);
  await batch([...alters, ...seeds]);
  await carregarOpcoes();
}

// ---------- Finanças ----------

export const money = (v) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const round2 = (v) => Math.round(v * 100) / 100;

/** "1.234,56" or "1234.56" -> number (NaN if invalid). */
export function parseValor(text) {
  let s = String(text ?? "").trim().replace(/^R\$\s*/, "").replace(/\s/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return s === "" ? NaN : Number(s);
}

export function splitInstallments(amount, n) {
  const base = round2(amount / n);
  return [...Array(n - 1).fill(base), round2(amount - base * (n - 1))];
}

/** Invoice (named by its closing month) that installment k of a purchase falls into. */
export function invoiceMonth(purchase, closingDay, k = 0) {
  let first = purchase.slice(0, 8) + "01";
  if (Number(purchase.slice(8, 10)) > closingDay) first = addMonths(first, 1);
  return monthOf(addMonths(first, k));
}

export function invoiceDates(refMonth, closingDay, dueDay) {
  const y = Number(refMonth.slice(0, 4)), m = Number(refMonth.slice(5, 7));
  const closing = ymd(y, m, Math.min(closingDay, daysInMonth(y, m)));
  const base = dueDay > closingDay ? ymd(y, m, 1) : addMonths(ymd(y, m, 1), 1);
  const by = Number(base.slice(0, 4)), bm = Number(base.slice(5, 7));
  return { closing, due: ymd(by, bm, Math.min(dueDay, daysInMonth(by, bm))) };
}

// Dinheiro guardado em caixinha sai da conta; resgate volta. Rendimento só aumenta a caixinha.
// Compra no cartão só sai da conta quando a fatura é paga.
const SQL_WALLETS = `SELECT w.id,w.name,w.kind,w.initial_balance,
  w.initial_balance
  - COALESCE((SELECT SUM(amount) FROM expenses WHERE wallet_id=w.id),0)
  - COALESCE((SELECT SUM(amount) FROM card_payments WHERE wallet_id=w.id),0)
  - COALESCE((SELECT SUM(CASE be.kind WHEN 'deposit' THEN be.amount WHEN 'withdraw' THEN -be.amount ELSE 0 END)
      FROM box_entries be JOIN savings_boxes b ON b.id=be.box_id WHERE b.wallet_id=w.id),0) AS current_balance
  FROM wallets w WHERE w.active=1 ORDER BY w.id`;

const SQL_BOXES = `SELECT b.id,b.name,b.goal,b.wallet_id,w.name AS wallet_name,
  COALESCE(SUM(CASE e.kind WHEN 'withdraw' THEN -e.amount ELSE e.amount END),0) AS balance,
  COALESCE(SUM(CASE WHEN e.kind='yield' THEN e.amount END),0) AS total_yield,
  COALESCE(SUM(CASE WHEN e.kind='yield' AND substr(e.entry_on,1,7)=? THEN e.amount END),0) AS month_yield
  FROM savings_boxes b JOIN wallets w ON w.id=b.wallet_id LEFT JOIN box_entries e ON e.box_id=b.id
  WHERE b.active=1 GROUP BY b.id ORDER BY b.id`;

const SQL_EXPENSES = `SELECT e.id,e.spent_on,e.description,e.category,e.amount,e.note,e.installments,e.subscription_id,
  e.wallet_id,e.card_id,w.name AS wallet_name,c.name AS card_name,c.closing_day
  FROM expenses e LEFT JOIN wallets w ON w.id=e.wallet_id LEFT JOIN credit_cards c ON c.id=e.card_id`;

/** Every expense expanded into its installments (one entry per month), newest first. */
export function expenseEntries(rows) {
  const entries = [];
  for (const r of rows) {
    const total = r.installments || 1;
    splitInstallments(r.amount, total).forEach((part, k) => {
      const when = addMonths(r.spent_on, k);
      entries.push({
        expense_id: r.id, purchase_date: r.spent_on, date: when, month: monthOf(when),
        description: r.description, category: r.category, amount: part, note: r.note || "",
        source: r.card_name || r.wallet_name || "Sem conta", wallet_id: r.wallet_id, card_id: r.card_id,
        installment: total > 1 ? `${k + 1}/${total}` : "", purchase_total: r.amount, installments: total,
        subscription_id: r.subscription_id,
        invoice_month: r.card_id ? invoiceMonth(r.spent_on, r.closing_day, k) : null,
      });
    });
  }
  return entries.sort((a, b) => (a.date === b.date ? b.expense_id - a.expense_id : a.date < b.date ? 1 : -1));
}

/** {ref_month: {total, items, paid (payment or null), closing, due}} for one card. */
export function cardInvoices(card, entries, payments) {
  const paid = Object.fromEntries(payments.filter((p) => p.card_id === card.id).map((p) => [p.ref_month, p]));
  const invoices = {};
  for (const e of entries) {
    if (e.card_id !== card.id) continue;
    const inv = (invoices[e.invoice_month] ??= { total: 0, items: [] });
    inv.total = round2(inv.total + e.amount);
    inv.items.push(e);
  }
  for (const [month, inv] of Object.entries(invoices)) {
    inv.paid = paid[month] || null;
    Object.assign(inv, invoiceDates(month, card.closing_day, card.due_day));
  }
  return invoices;
}

/** Loads everything the finance screens need in one trip to the database. */
export async function loadFinance() {
  const mes = monthOf(today());
  const [wallets, boxes, expenses, cards, payments, subs] = await batch([
    [SQL_WALLETS], [SQL_BOXES, [mes]], [SQL_EXPENSES],
    ["SELECT * FROM credit_cards WHERE active=1 ORDER BY id"], ["SELECT * FROM card_payments"],
    ["SELECT * FROM subscriptions ORDER BY active DESC,id"],
  ]);
  const entries = expenseEntries(expenses);
  const usage = cards.map((card) => {
    const invoices = cardInvoices(card, entries, payments);
    const used = Object.values(invoices).reduce((s, inv) => s + Math.max(inv.total - (inv.paid ? inv.paid.amount : 0), 0), 0);
    return { card, invoices, used: round2(used) };
  });
  const sum = (list, key) => list.reduce((s, x) => s + (x[key] || 0), 0);
  return {
    mes, wallets, boxes, entries, cards, usage, subs,
    nasContas: sum(wallets, "current_balance"),
    nasCaixinhas: sum(boxes, "balance"),
    faturasAbertas: sum(usage, "used"),
  };
}

/** Ways to pay: {"conta:1": {label, wallet_id, card_id}, "cartao:2": {...}}. */
export function meiosPagamento(wallets, cards) {
  const meios = {};
  for (const w of wallets) meios[`conta:${w.id}`] = { label: `🏦 ${w.name}`, wallet_id: w.id, card_id: null };
  for (const c of cards) meios[`cartao:${c.id}`] = { label: `💳 ${c.name}`, wallet_id: null, card_id: c.id };
  return meios;
}
export const chaveMeio = (walletId, cardId) => (cardId ? `cartao:${cardId}` : `conta:${walletId}`);

/** Creates each active subscription's monthly expense up to today. Safe to run again. */
export async function generateSubscriptions() {
  const limit = today();
  const [subs, existing] = await batch([
    ["SELECT * FROM subscriptions WHERE active=1"],
    ["SELECT subscription_id,spent_on FROM expenses WHERE subscription_id IS NOT NULL"],
  ]);
  const have = new Set(existing.map((r) => `${r.subscription_id}|${monthOf(r.spent_on)}`));
  const inserts = [];
  for (const sub of subs) {
    let month = sub.start_on.slice(0, 8) + "01";
    while (month <= limit) {
      const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
      const charge = ymd(y, m, Math.min(sub.day, daysInMonth(y, m)));
      if (sub.start_on <= charge && charge <= limit && !have.has(`${sub.id}|${monthOf(charge)}`)) {
        inserts.push(["INSERT INTO expenses(spent_on,description,category,amount,note,wallet_id,card_id,installments,subscription_id) VALUES(?,?,?,?,?,?,?,?,?)",
          [charge, sub.name, sub.category, sub.amount, "Assinatura", sub.wallet_id, sub.card_id, 1, sub.id]]);
      }
      month = addMonths(month, 1);
    }
  }
  if (inserts.length) await batch(inserts);
}
