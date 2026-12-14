// Contas dos hábitos: todas as telas (e o Início) usam as mesmas regras.
import { batch } from "./api.js";
import { addDays, daysBetween, daysInMonth, MESES, monthOf, today, weekday, ymd } from "./datas.js";

export const DIAS_NOME = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];

/** All habits (archived included), each with `logs` (date -> row), `feitos` (dates done) and `inicio`. */
export async function carregarHabitos() {
  const [habits, logs] = await batch([["SELECT * FROM habits ORDER BY id"], ["SELECT habit_id,logged_on,done,amount,note FROM habit_logs"]]);
  return preparar(habits, logs);
}

export function preparar(habits, logs) {
  const porId = new Map(habits.map((h) => [h.id, { ...h, logs: new Map(), feitos: new Set() }]));
  for (const r of logs) {
    const h = porId.get(r.habit_id);
    if (!h) continue;
    h.logs.set(r.logged_on, r);
    if (r.done) h.feitos.add(r.logged_on);
  }
  for (const h of porId.values()) {
    // Vale o que vier primeiro: a criação ou um dia marcado retroativamente.
    h.inicio = [h.created_at.slice(0, 10), ...h.feitos].sort()[0];
    h.intervalos = (h.pauses || "").split(",").filter(Boolean).map((p) => p.split(".."));
  }
  return [...porId.values()];
}

/** Whether the habit existed and wasn't archived on that day. */
export const ativoEm = (h, iso) =>
  iso >= h.inicio && !(h.archived_on && iso >= h.archived_on) && !h.intervalos.some(([de, ate]) => iso >= de && iso <= ate);

/** One day: daily habits are due; weekly/monthly ones only count on the days they were done. */
export function doDia(habitos, iso) {
  const devidos = habitos.filter((h) => h.feitos.has(iso) || (h.freq_type === "day" && ativoEm(h, iso)));
  return { devidos: devidos.length, feitos: devidos.filter((h) => h.feitos.has(iso)).length };
}

const segundaDe = (iso) => addDays(iso, -weekday(iso));

/**
 * How much of the plan was done between `de` and `ate`. A "3x per week" habit expects 3/7 per day,
 * and extra times in one week don't make up for another. The percentage runs up to yesterday,
 * since today is still open; `vezes` does include today.
 */
export function desempenho(habitos, de, ate, hoje = today()) {
  let feito = 0, esperado = 0, vezes = 0;
  const fim = ate < hoje ? ate : hoje;
  for (const h of habitos) {
    const grupos = new Map();
    for (let d = de; d <= fim; d = addDays(d, 1)) {
      const marcado = h.feitos.has(d);
      if (d === hoje) { vezes += marcado ? 1 : 0; continue; }
      if (!marcado && !ativoEm(h, d)) continue;
      const chave = h.freq_type === "week" ? segundaDe(d) : h.freq_type === "month" ? monthOf(d) : d;
      const g = grupos.get(chave) || grupos.set(chave, { dias: 0, feitos: 0, data: d }).get(chave);
      g.dias++;
      if (marcado) { g.feitos++; vezes++; }
    }
    for (const g of grupos.values()) {
      const meta = h.freq_type === "day" ? 1
        : h.freq_type === "week" ? (h.freq_count * g.dias) / 7
          : (h.freq_count * g.dias) / daysInMonth(Number(g.data.slice(0, 4)), Number(g.data.slice(5, 7)));
      esperado += meta;
      feito += Math.min(g.feitos, meta);
    }
  }
  return { vezes, pct: esperado ? Math.round((100 * feito) / esperado) : null };
}

/** First day with anything done, or null. */
export const primeiroRegistro = (habitos) => habitos.flatMap((h) => [...h.feitos]).sort()[0] || null;

/** Patterns only mean something after two weeks of use. */
export function temHistorico(habitos, hoje = today()) {
  const primeiro = primeiroRegistro(habitos);
  return Boolean(primeiro) && daysBetween(primeiro, hoje) >= 13;
}

/** Completion per weekday (Monday first) over the last `semanas` weeks, today excluded. */
export function porDiaSemana(habitos, hoje = today(), semanas = 8) {
  const soma = Array.from({ length: 7 }, () => ({ feitos: 0, devidos: 0 }));
  const primeiro = primeiroRegistro(habitos) || hoje;
  for (let i = 1; i <= semanas * 7; i++) {
    const d = addDays(hoje, -i);
    if (d < primeiro) break;
    const r = doDia(habitos, d);
    soma[weekday(d)].feitos += r.feitos;
    soma[weekday(d)].devidos += r.devidos;
  }
  return soma.map((s) => (s.devidos ? Math.round((100 * s.feitos) / s.devidos) : null));
}

/** Days in a row up to `dia`; today still being open does not break the streak. */
export function sequencia(datas, dia) {
  let d = datas.has(dia) ? dia : addDays(dia, -1);
  let total = 0;
  while (datas.has(d)) { total++; d = addDays(d, -1); }
  return total;
}

export const comparar = (atual, antes, rotulo) => {
  if (atual == null || antes == null) return "";
  const d = atual - antes;
  if (!d) return `igual ${rotulo.a}`;
  return `${Math.abs(d)} ponto${Math.abs(d) > 1 ? "s" : ""} ${d > 0 ? "acima" : "abaixo"} ${rotulo.de}`;
};

/** Month completion compared with the same days of the month before. */
export function desempenhoDoMes(habitos, mes, hoje = today()) {
  const y = Number(mes.slice(0, 4)), m = Number(mes.slice(5, 7));
  const atual = mes === monthOf(hoje);
  const ate = atual ? hoje : ymd(y, m, daysInMonth(y, m));
  const ay = m === 1 ? y - 1 : y, am = m === 1 ? 12 : m - 1;
  // no mês em andamento, compara os mesmos dias: até ontem
  const ateAntes = ymd(ay, am, atual ? Math.min(Number(hoje.slice(8)) - 1, daysInMonth(ay, am)) : daysInMonth(ay, am));
  const agora = desempenho(habitos, ymd(y, m, 1), ate, hoje);
  const antes = atual && hoje.slice(8) === "01" ? { pct: null } : desempenho(habitos, ymd(ay, am, 1), ateAntes, hoje);
  return { ...agora, comparacao: comparar(agora.pct, antes.pct, { a: `a ${MESES[am - 1]}`, de: `de ${MESES[am - 1]}` }) };
}

/** Short sentences about the month, built from the numbers. Empty until there is enough history. */
export function frasesDoMes(habitos, mes, hoje = today()) {
  if (!temHistorico(habitos, hoje)) return [];
  const { pct, comparacao } = desempenhoDoMes(habitos, mes, hoje);
  if (pct == null) return [];
  const nome = MESES[Number(mes.slice(5, 7)) - 1];
  const frases = [`${nome.charAt(0).toUpperCase() + nome.slice(1)}: ${pct}%${comparacao ? `, ${comparacao}` : ""}.`];
  if (mes !== monthOf(hoje)) return frases;

  const dias = porDiaSemana(habitos, hoje);
  const validos = dias.filter((v) => v != null);
  const maior = Math.max(...validos);
  if (maior > Math.min(...validos) && validos.filter((v) => v === maior).length === 1) {
    const dia = DIAS_NOME[dias.indexOf(maior)];
    frases.push(`${dia.charAt(0).toUpperCase() + dia.slice(1)} é seu melhor dia.`);
  }
  const [melhor] = habitos.filter((h) => h.active && h.freq_type === "day")
    .map((h) => ({ h, n: sequencia(h.feitos, hoje) })).sort((a, b) => b.n - a.n);
  if (melhor && melhor.n >= 3) frases.push(`${melhor.h.name} está há ${melhor.n} dias seguidos.`);
  return frases;
}
