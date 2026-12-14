// Contas da análise de gastos e dos desafios.
// Regra do painel: compra no cartão conta no mês da FATURA (só a parcela daquele mês); o resto, pela data.
import { cobrancaNoMes, invoiceDates, invoiceMonth, round2 } from "./db.js";
import { addDays, addMonths, daysBetween, daysInMonth, monthOf, today, ymd } from "./datas.js";

export const somar = (lista) => round2(lista.reduce((s, x) => s + x.amount, 0));
export const somarMes = (mes, n) => monthOf(addMonths(`${mes}-01`, n));

export function cartaoDe(fin, origem) {
  return origem.startsWith("cartao:") ? fin.cards.find((c) => c.id === Number(origem.slice(7))) : null;
}

/** The month that is "running" now for this source: the open invoice for a card, else the calendar month. */
export function mesAtual(fin, origem, hoje = today()) {
  const cartao = cartaoDe(fin, origem);
  return cartao ? invoiceMonth(hoje, cartao.closing_day) : monthOf(hoje);
}

export function periodo(fin, origem, mes) {
  const cartao = cartaoDe(fin, origem);
  if (cartao) {
    const fecha = (m) => invoiceDates(m, cartao.closing_day, cartao.due_day).closing;
    return { inicio: addDays(fecha(somarMes(mes, -1)), 1), fim: fecha(mes) };
  }
  const y = Number(mes.slice(0, 4)), m = Number(mes.slice(5, 7));
  return { inicio: ymd(y, m, 1), fim: ymd(y, m, daysInMonth(y, m)) };
}

export function filtrar(entries, origem, categoria = "", mes = null) {
  return entries.filter((e) => (!mes || e.month === mes) && (!categoria || e.category === categoria)
    && (!origem || (origem.startsWith("cartao:") ? e.card_id === Number(origem.slice(7)) : !e.card_id && e.wallet_id === Number(origem.slice(6)))));
}

/** Where a challenge stands in one month. */
export function situacao(fin, desafio, mes, hoje = today()) {
  const { inicio, fim } = periodo(fin, desafio.source, mes);
  const itens = filtrar(fin.entries, desafio.source, desafio.category, mes);
  // Reembolsos apontados para este desafio e mês diminuem o que foi gasto.
  const reembolso = somar(fin.incomes.filter((i) => i.challenge_id === desafio.id && i.challenge_month === mes));
  const gasto = round2(Math.max(somar(itens) - reembolso, 0));
  // Parcelas de compras anteriores e assinaturas: já estavam decididas antes.
  const comprometido = somar(itens.filter((e) => e.k > 0 || e.subscription_id));
  const resta = round2(desafio.limit_amount - gasto);
  const passou = hoje > fim, futuro = hoje < inicio;
  const diasTotais = daysBetween(inicio, fim) + 1;
  const diasRestantes = passou ? 0 : futuro ? diasTotais : daysBetween(hoje, fim) + 1;
  const porDia = diasRestantes && resta > 0 ? Math.floor((resta / diasRestantes) * 100) / 100 : 0;

  let status = "ritmo";
  if (resta < 0) status = "estourou";
  else if (passou) status = "cumprido";
  else if (futuro) status = "futuro";
  else {
    const livre = desafio.limit_amount - comprometido;
    const usado = livre > 0 ? (gasto - comprometido) / livre : 1;
    if (usado > (diasTotais - diasRestantes + 1) / diasTotais + 0.1) status = "atencao";
  }
  return { desafio, mes, inicio, fim, gasto, reembolso, comprometido, resta, diasRestantes, porDia, status };
}

const ultimoMes = (desafio) => (desafio.repeat ? desafio.end_month || "9999-12" : desafio.month);

/** Challenges running now (or scheduled), each in its current month. */
export function desafiosAtuais(fin, hoje = today()) {
  return fin.challenges.flatMap((d) => {
    const agora = mesAtual(fin, d.source, hoje);
    const mes = d.month > agora ? d.month : agora;
    return mes <= ultimoMes(d) ? [situacao(fin, d, mes, hoje)] : [];
  });
}

/** Finished months of every challenge, newest first. */
export function historico(fin, hoje = today()) {
  const out = [];
  for (const d of fin.challenges) {
    const agora = mesAtual(fin, d.source, hoje);
    for (let mes = d.month, i = 0; mes < agora && mes <= ultimoMes(d) && i < 60; mes = somarMes(mes, 1), i++) out.push(situacao(fin, d, mes, hoje));
  }
  return out.sort((a, b) => b.mes.localeCompare(a.mes) || a.desafio.id - b.desafio.id);
}

/** How many finished months in a row a challenge was met. */
export function sequencia(fin, desafio, hoje = today()) {
  let n = 0;
  for (const s of historico(fin, hoje).filter((x) => x.desafio.id === desafio.id)) {
    if (s.status !== "cumprido") break;
    n++;
  }
  return n;
}

/** Money already promised for the next months: remaining installments plus active subscriptions. */
export function comprometidoFuturo(fin, origem, quantos = 6, hoje = today()) {
  const atual = mesAtual(fin, origem, hoje);
  const meses = Array.from({ length: quantos }, (_, i) => somarMes(atual, i + 1));
  const total = Object.fromEntries(meses.map((m) => [m, 0]));
  for (const e of filtrar(fin.entries, origem)) if (e.month in total) total[e.month] += e.amount;
  for (const s of fin.subs.filter((x) => x.active)) {
    for (let i = 0; i <= quantos + 1; i++) {
      const base = addMonths(`${monthOf(hoje)}-01`, i);
      const cobranca = cobrancaNoMes(s, monthOf(base));
      if (!cobranca || cobranca <= hoje || cobranca < s.start_on) continue; // as passadas já estão nos gastos
      const cartao = s.card_id && fin.cards.find((c) => c.id === s.card_id);
      const item = { amount: s.amount, category: s.category, card_id: s.card_id, wallet_id: s.wallet_id, month: cartao ? invoiceMonth(cobranca, cartao.closing_day) : monthOf(cobranca) };
      if (item.month in total && filtrar([item], origem).length) total[item.month] += s.amount;
    }
  }
  return meses.map((mes) => ({ mes, valor: round2(total[mes]) }));
}
