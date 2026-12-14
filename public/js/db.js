// Estrutura do banco e as regras de finanças (mesma lógica do antigo db.py).
import { batch } from "./api.js";
import { addMonths, daysInMonth, monthOf, today, ymd } from "./datas.js";

// ---------- Listas editáveis na tela Cadastros ----------
// Valores iniciais: entram só quando a lista ainda está vazia no banco.
export const LISTAS = {
  task_category: [["Casa", "casa"], ["Pessoal", "sorriso"], ["Saúde", "coracao"], ["Social", "conversa"], ["Estudos", "capelo"], ["Hobbies", "paleta"], ["Organização", "cesto"], ["Outros", "marcador"]],
  note_kind: [["Pesquisa", "busca"], ["Livro", "livro"], ["Filme", "filme"], ["Série", "tv"], ["Música", "musica"], ["Podcast", "microfone"], ["Jogo", "controle"], ["Outro", "marcador"]],
  income_kind: [["Salário", "moeda"], ["Pix recebido", "entrada"], ["Reembolso", "repetir"], ["Presente", "presente"], ["Outros", "caixa"]],
  event_kind: [["Aniversário", "bolo"], ["Consulta", "estetoscopio"], ["Terapia", "conversa"], ["Compromisso", "agenda"], ["Outro", "marcador"]],
  expense_category: [["Alimentação", "utensilios"], ["Transporte", "onibus"], ["Moradia", "casa"], ["Saúde", "coracao"], ["Lazer", "festa"], ["Contas", "recibo"],
    ["Compras", "sacola"], ["Educação", "livro"], ["Assinaturas", "repetir"], ["Outros", "caixa"]],
};

const vazio = () => Object.fromEntries(Object.keys(LISTAS).map((k) => [k, []]));
let opcoesCache = vazio();

/** Reads every list from the database (call again after changing them). */
export async function carregarOpcoes() {
  const rows = (await batch([["SELECT * FROM options ORDER BY position, id"]]))[0];
  opcoesCache = vazio();
  for (const r of rows) (opcoesCache[r.list] ||= []).push(r);
  return opcoesCache;
}

/** All items of a list (archived included), in order. */
export const opcoes = (list) => opcoesCache[list] || [];
/** Labels still offered when adding something new. */
export const opcoesAtivas = (list) => opcoes(list).filter((o) => o.active).map((o) => o.label);
/** The "emoji" column holds an icon name (older rows may still hold an emoji; see icones.js). */
export const emojiDe = (list, label, padrao = "marcador") => opcoes(list).find((o) => o.label === label)?.emoji || padrao;
export const categorias = () => opcoesAtivas("expense_category");

const TABLES = [
  // Faculdade: status = pendente | cursando | concluida; aulas dentro de cada matéria
  `CREATE TABLE IF NOT EXISTS subjects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pendente',
    done_on TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS lessons (id INTEGER PRIMARY KEY AUTOINCREMENT, subject_id INTEGER NOT NULL, title TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0, done_on TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  // metas: measure = check | count | money | livros | filmes | series; status = ativa | feita | solta
  `CREATE TABLE IF NOT EXISTS metas (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, year INTEGER NOT NULL, measure TEXT NOT NULL DEFAULT 'check',
    target REAL NOT NULL DEFAULT 0, current INTEGER NOT NULL DEFAULT 0, box_id INTEGER, deadline TEXT NOT NULL DEFAULT '', focus INTEGER NOT NULL DEFAULT 0,
    why TEXT NOT NULL DEFAULT '', next_step TEXT NOT NULL DEFAULT '', plan TEXT NOT NULL DEFAULT '', task_id INTEGER, status TEXT NOT NULL DEFAULT 'ativa',
    done_on TEXT NOT NULL DEFAULT '', reviewed_month TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS reviews (year INTEGER PRIMARY KEY, answers TEXT NOT NULL)`,
  // Axé: section = ficha | oracao | estudo; separado do resto do Acervo
  `CREATE TABLE IF NOT EXISTS axe (id INTEGER PRIMARY KEY AUTOINCREMENT, section TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '',
    greeting TEXT NOT NULL DEFAULT '', colors TEXT NOT NULL DEFAULT '', day TEXT NOT NULL DEFAULT '', element TEXT NOT NULL DEFAULT '',
    herbs TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', ficha_id INTEGER,
    favorite INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS axe_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, written_on TEXT NOT NULL, text TEXT NOT NULL)`,
  // lista de compras: from_month é o mês a partir do qual olhar ('' = já), box_id a caixinha para juntar
  `CREATE TABLE IF NOT EXISTS wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, price REAL NOT NULL DEFAULT 0,
    link TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', from_month TEXT NOT NULL DEFAULT '', box_id INTEGER,
    bought_on TEXT NOT NULL DEFAULT '', paid REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  // meta do ano por prateleira da Estante (kind é o ícone: livro, filme, tv)
  `CREATE TABLE IF NOT EXISTS goals (kind TEXT NOT NULL, year INTEGER NOT NULL, target INTEGER NOT NULL, PRIMARY KEY(kind, year))`,
  // Tarefa e atividade são a mesma coisa: uma atividade nasce feita (spontaneous=1).
  `CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '', important INTEGER NOT NULL DEFAULT 0, planned_on TEXT NOT NULL DEFAULT '',
    done_at TEXT NOT NULL DEFAULT '', spontaneous INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS note_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, note_id INTEGER NOT NULL, written_on TEXT NOT NULL, text TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS transfers (id INTEGER PRIMARY KEY AUTOINCREMENT, moved_on TEXT NOT NULL, from_id INTEGER NOT NULL REFERENCES wallets(id),
    to_id INTEGER NOT NULL REFERENCES wallets(id), amount REAL NOT NULL CHECK(amount > 0), note TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS adjustments (id INTEGER PRIMARY KEY AUTOINCREMENT, wallet_id INTEGER NOT NULL REFERENCES wallets(id),
    adjusted_on TEXT NOT NULL, amount REAL NOT NULL, note TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS incomes (id INTEGER PRIMARY KEY AUTOINCREMENT, received_on TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL, amount REAL NOT NULL CHECK(amount > 0), wallet_id INTEGER NOT NULL REFERENCES wallets(id))`,
  `CREATE TABLE IF NOT EXISTS challenges (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, limit_amount REAL NOT NULL CHECK(limit_amount > 0),
    source TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', month TEXT NOT NULL, repeat INTEGER NOT NULL DEFAULT 0,
    end_month TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, kind TEXT NOT NULL, starts_on TEXT NOT NULL,
    at_time TEXT NOT NULL DEFAULT '', repeat TEXT NOT NULL DEFAULT 'none', until_on TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '', skips TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (date('now','localtime')))`,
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
  // prova ou trabalho ligado a uma matéria
  events: [["subject_id", "INTEGER"]],
  expenses: [["wallet_id", "INTEGER REFERENCES wallets(id)"], ["card_id", "INTEGER REFERENCES credit_cards(id)"],
    ["installments", "INTEGER NOT NULL DEFAULT 1"], ["subscription_id", "INTEGER REFERENCES subscriptions(id)"]],
  habits: [["emoji", "TEXT NOT NULL DEFAULT '✅'"], ["freq_type", "TEXT NOT NULL DEFAULT 'day'"], ["freq_count", "INTEGER NOT NULL DEFAULT 1"],
    ["target", "REAL NOT NULL DEFAULT 1"], ["unit", "TEXT NOT NULL DEFAULT ''"], ["tag", "TEXT NOT NULL DEFAULT ''"],
    // arquivado desde quando, e intervalos em que já esteve arquivado (para não contar contra você)
    ["archived_on", "TEXT NOT NULL DEFAULT ''"], ["pauses", "TEXT NOT NULL DEFAULT ''"]],
  habit_logs: [["amount", "REAL"], ["note", "TEXT NOT NULL DEFAULT ''"]],
  savings_boxes: [["initial_balance", "REAL NOT NULL DEFAULT 0"], ["goal_date", "TEXT NOT NULL DEFAULT ''"]],
  // conta de onde saiu / para onde voltou cada movimentação, para a troca de conta não reescrever o passado
  box_entries: [["wallet_id", "INTEGER"]],
  // desconto: parte da fatura que foi dada como quitada sem sair dinheiro (desconto, estorno)
  card_payments: [["discount", "REAL NOT NULL DEFAULT 0"]],
  // period 'month' ou 'year' (cobrada no mês `month`); launched_until evita recriar cobranças que você apagou
  subscriptions: [["period", "TEXT NOT NULL DEFAULT 'month'"], ["month", "INTEGER NOT NULL DEFAULT 0"], ["launched_until", "TEXT NOT NULL DEFAULT ''"]],
  incomes: [["challenge_id", "INTEGER"], ["challenge_month", "TEXT NOT NULL DEFAULT ''"]],
  notes: [["kind", "TEXT NOT NULL DEFAULT 'Pesquisa'"], ["who", "TEXT NOT NULL DEFAULT ''"], ["observation", "TEXT NOT NULL DEFAULT ''"],
    ["rating", "INTEGER"], ["done_on", "TEXT NOT NULL DEFAULT ''"],
    ["started", "INTEGER NOT NULL DEFAULT 0"], ["parent_id", "INTEGER"],
    ["page", "INTEGER NOT NULL DEFAULT 0"], ["pages", "INTEGER NOT NULL DEFAULT 0"], ["finish_by", "TEXT NOT NULL DEFAULT ''"],
    ["season", "INTEGER NOT NULL DEFAULT 0"], ["episode", "INTEGER NOT NULL DEFAULT 0"]],
};

// Duas telas abertas ao mesmo tempo podem tentar criar a mesma coluna; a segunda tentativa já a encontra.
export const initDb = () => prepararBanco().catch((e) => {
  if (/duplicate column/i.test(e.message)) return prepararBanco();
  throw e;
});

async function prepararBanco() {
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
  const antigas = ["UPDATE box_entries SET wallet_id=(SELECT wallet_id FROM savings_boxes WHERE id=box_entries.box_id) WHERE wallet_id IS NULL",
    // hábitos arquivados antes de existir a data: considera o dia seguinte ao último feito
    `UPDATE habits SET archived_on=COALESCE((SELECT date(MAX(logged_on),'+1 day') FROM habit_logs WHERE habit_id=habits.id AND done=1), substr(created_at,1,10))
      WHERE active=0 AND archived_on=''`,
    // a antiga "observação" vira a primeira anotação do item (na mesma transação, para não duplicar)
    `INSERT INTO note_entries(note_id,written_on,text) SELECT id, COALESCE(NULLIF(done_on,''),substr(created_at,1,10)), observation FROM notes WHERE observation<>''`,
    "UPDATE notes SET observation='' WHERE observation<>''"];
  await batch([...alters, ...antigas.map((sql) => [sql]), ...seeds]);
  await carregarOpcoes();
}

// ---------- Finanças ----------

export const money = (v) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const round2 = (v) => Math.round(v * 100) / 100;

/** "1.234,56" or "1234.56" -> number (NaN if invalid). */
export function parseValor(text) {
  let s = String(text ?? "").trim().replace(/^R\$\s*/, "").replace(/\s/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ""); // "12.000" é doze mil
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
  + COALESCE((SELECT SUM(amount) FROM incomes WHERE wallet_id=w.id),0)
  + COALESCE((SELECT SUM(amount) FROM transfers WHERE to_id=w.id),0)
  - COALESCE((SELECT SUM(amount) FROM transfers WHERE from_id=w.id),0)
  + COALESCE((SELECT SUM(amount) FROM adjustments WHERE wallet_id=w.id),0)
  - COALESCE((SELECT SUM(amount) FROM expenses WHERE wallet_id=w.id),0)
  - COALESCE((SELECT SUM(amount) FROM card_payments WHERE wallet_id=w.id),0)
  - COALESCE((SELECT SUM(CASE be.kind WHEN 'deposit' THEN be.amount WHEN 'withdraw' THEN -be.amount ELSE 0 END)
      FROM box_entries be JOIN savings_boxes b ON b.id=be.box_id WHERE COALESCE(be.wallet_id,b.wallet_id)=w.id),0) AS current_balance
  FROM wallets w WHERE w.active=1 ORDER BY w.id`;

const SQL_BOXES = `SELECT b.id,b.name,b.goal,b.goal_date,b.initial_balance,b.wallet_id,w.name AS wallet_name,
  b.initial_balance + COALESCE(SUM(CASE e.kind WHEN 'withdraw' THEN -e.amount ELSE e.amount END),0) AS balance,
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
      const fatura = r.card_id ? invoiceMonth(r.spent_on, r.closing_day, k) : null;
      entries.push({
        expense_id: r.id, purchase_date: r.spent_on, date: when, month: fatura || monthOf(when), k,
        description: r.description, category: r.category, amount: part, note: r.note || "",
        source: r.card_name || r.wallet_name || "Sem conta", wallet_id: r.wallet_id, card_id: r.card_id,
        installment: total > 1 ? `${k + 1}/${total}` : "", purchase_total: r.amount, installments: total,
        subscription_id: r.subscription_id,
        invoice_month: fatura,
      });
    });
  }
  return entries.sort((a, b) => (a.date === b.date ? b.expense_id - a.expense_id : a.date < b.date ? 1 : -1));
}

/** What is still owed on an invoice (0 when the payment plus discount covers it). */
export const emAberto = (inv) => Math.max(round2(inv.total - (inv.paid ? inv.paid.amount + inv.paid.discount : 0)), 0);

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
  for (const month of Object.keys(paid)) invoices[month] ??= { total: 0, items: [] };
  for (const [month, inv] of Object.entries(invoices)) {
    inv.paid = paid[month] || null;
    Object.assign(inv, invoiceDates(month, card.closing_day, card.due_day));
  }
  return invoices;
}

/** Loads everything the finance screens need in one trip to the database. */
export async function loadFinance() {
  const mes = monthOf(today());
  const [wallets, boxes, expenses, cards, payments, subs, incomes, challenges] = await batch([
    [SQL_WALLETS], [SQL_BOXES, [mes]], [SQL_EXPENSES],
    ["SELECT * FROM credit_cards WHERE active=1 ORDER BY id"], ["SELECT * FROM card_payments"],
    ["SELECT * FROM subscriptions ORDER BY active DESC,id"],
    ["SELECT * FROM incomes ORDER BY received_on DESC,id DESC"], ["SELECT * FROM challenges ORDER BY id"],
  ]);
  const entries = expenseEntries(expenses);
  const usage = cards.map((card) => {
    const invoices = cardInvoices(card, entries, payments);
    const used = Object.values(invoices).reduce((s, inv) => s + emAberto(inv), 0);
    return { card, invoices, used: round2(used) };
  });
  const sum = (list, key) => list.reduce((s, x) => s + (x[key] || 0), 0);
  return {
    mes, wallets, boxes, entries, cards, usage, subs, incomes, challenges,
    nasContas: sum(wallets, "current_balance"),
    nasCaixinhas: sum(boxes, "balance"),
    faturasAbertas: sum(usage, "used"),
  };
}

/** Ways to pay: {"conta:1": {label, wallet_id, card_id}, "cartao:2": {...}}. */
export function meiosPagamento(wallets, cards) {
  const meios = {};
  for (const w of wallets) meios[`conta:${w.id}`] = { icone: w.kind === "Dinheiro em mãos" ? "nota" : "banco", label: w.name, wallet_id: w.id, card_id: null };
  for (const c of cards) meios[`cartao:${c.id}`] = { icone: "cartao", label: c.name, wallet_id: null, card_id: c.id };
  return meios;
}
export const chaveMeio = (walletId, cardId) => (cardId ? `cartao:${cardId}` : `conta:${walletId}`);

/** Charge date of a subscription in month `ym`, or null if it isn't charged that month. */
export function cobrancaNoMes(sub, ym) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  if (sub.period === "year" && sub.month !== m) return null;
  return ymd(y, m, Math.min(sub.day, daysInMonth(y, m)));
}

/** What a subscription costs per month (yearly ones are spread over 12). */
export const porMes = (sub) => (sub.period === "year" ? sub.amount / 12 : sub.amount);

/** Next charge not yet recorded in the expenses. */
export function proximaCobranca(sub, hoje = today()) {
  for (let i = 0; i <= 25; i++) {
    const data = cobrancaNoMes(sub, monthOf(addMonths(`${monthOf(hoje)}-01`, i)));
    if (data && data >= hoje && data >= sub.start_on && monthOf(data) > sub.launched_until) return data;
  }
  return null;
}

/** Records each active subscription's charges up to today, once. Safe to run again. */
export async function generateSubscriptions() {
  const limit = today();
  const [subs, existing] = await batch([
    ["SELECT * FROM subscriptions WHERE active=1"],
    ["SELECT subscription_id,spent_on FROM expenses WHERE subscription_id IS NOT NULL"],
  ]);
  const have = new Set(existing.map((r) => `${r.subscription_id}|${monthOf(r.spent_on)}`));
  const inserts = [], marks = [];
  for (const sub of subs) {
    let last = "";
    for (let month = sub.start_on.slice(0, 8) + "01"; month <= limit; month = addMonths(month, 1)) {
      const charge = cobrancaNoMes(sub, monthOf(month));
      if (!charge || charge < sub.start_on || charge > limit || monthOf(charge) <= sub.launched_until) continue;
      last = monthOf(charge);
      if (have.has(`${sub.id}|${last}`)) continue;
      // as condições repetem a checagem dentro da transação, caso duas telas abram juntas
      inserts.push([`INSERT INTO expenses(spent_on,description,category,amount,note,wallet_id,card_id,installments,subscription_id)
        SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM subscriptions WHERE id=? AND launched_until<?)
        AND NOT EXISTS(SELECT 1 FROM expenses WHERE subscription_id=? AND substr(spent_on,1,7)=?)`,
        [charge, sub.name, sub.category, sub.amount, "Assinatura", sub.wallet_id, sub.card_id, 1, sub.id, sub.id, last, sub.id, last]]);
    }
    if (last) marks.push(["UPDATE subscriptions SET launched_until=? WHERE id=?", [last, sub.id]]);
  }
  if (inserts.length || marks.length) await batch([...inserts, ...marks]);
}
