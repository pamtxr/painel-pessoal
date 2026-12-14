import { comprometidoFuturo, filtrar, mesAtual, periodo, somar, somarMes } from "../analise.js";
import { money } from "../db.js";
import { diaMes, nomeMes } from "../datas.js";
import { app, empty, esc, sectionTitle, select } from "../ui.js";
import { barras, iconeCategoria, maiuscula, navMes, nomeCurto, opcoesOrigem } from "./fin_comum.js";

const state = { origem: "", mes: null };
let fin = null;

const compacto = (v) => (v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : Math.round(v).toLocaleString("pt-BR"));

function comparacao(agora, antes, mesAntes) {
  const nome = nomeMes(mesAntes).split(" ")[0];
  if (!antes) return `Sem gastos em ${nome} para comparar`;
  const dif = agora - antes;
  if (Math.abs(dif) < 0.005) return `Igual a ${nome}`;
  return `${money(Math.abs(dif))} a ${dif > 0 ? "mais" : "menos"} que em ${nome}`;
}

export function telaAnalise(dados) {
  fin = dados;
  if (state.origem && !opcoesOrigem(fin).some(([v]) => v === state.origem)) state.origem = "";
  const atual = mesAtual(fin, state.origem);
  const mes = state.mes || atual;
  const anterior = somarMes(mes, -1);
  const itens = filtrar(fin.entries, state.origem, "", mes);
  const antes = filtrar(fin.entries, state.origem, "", anterior);
  const total = somar(itens);

  const porCategoria = {};
  for (const e of itens) (porCategoria[e.category] ||= []).push(e);
  const categorias = Object.entries(porCategoria).map(([nome, lista]) => {
    const valor = somar(lista), passado = somar(antes.filter((e) => e.category === nome));
    return { nome, valor, icone: iconeCategoria(nome), nota: !antes.length ? "" : !passado ? "Não teve no mês anterior" : comparacao(valor, passado, anterior) };
  }).sort((a, b) => b.valor - a.valor);

  const meses = Array.from({ length: 6 }, (_, i) => somarMes(mes, i - 5));
  const serie = meses.map((m) => ({ mes: m, valor: somar(filtrar(fin.entries, state.origem, "", m)) }));
  const teto = Math.max(...serie.map((s) => s.valor), 1);
  const futuro = comprometidoFuturo(fin, state.origem).filter((f) => f.valor > 0);
  const { inicio, fim } = periodo(fin, state.origem, mes);

  return `
    ${select({ name: "origem", label: "Ver gastos de", options: opcoesOrigem(fin), value: state.origem, "data-change": "analiseOrigem" })}
    ${navMes("analiseMes", mes)}
    <div class="card stack-sm">
      <span class="muted small">${state.origem.startsWith("cartao:") ? `Fatura de ${diaMes(inicio)} a ${diaMes(fim)}` : "Total do mês"}${mes === atual ? ", em andamento" : ""}</span>
      <strong class="big-value">${money(total)}</strong>
      <span class="muted small">${comparacao(total, somar(antes), anterior)}</span>
    </div>

    ${sectionTitle("Para onde foi")}
    ${categorias.length ? `<div class="card">${barras(categorias, total)}</div>` : empty("recibo", "Nenhum gasto neste período.")}

    ${sectionTitle("Últimos 6 meses")}
    <div class="card"><div class="columns">${serie.map((s) => `
      <button class="column${s.mes === mes ? " on" : ""}" data-act="analiseIr" data-mes="${s.mes}" aria-pressed="${s.mes === mes}" aria-label="${esc(nomeMes(s.mes))}: ${money(s.valor)}">
        <span class="column-value">${s.valor ? compacto(s.valor) : ""}</span>
        <span class="column-area"><i style="height:${((100 * s.valor) / teto).toFixed(1)}%"></i></span>
        <span class="column-label">${nomeCurto(s.mes)}</span></button>`).join("")}</div></div>

    ${sectionTitle("Já comprometido")}
    ${futuro.length ? `<div class="card stack">${barras(futuro.map((f) => ({ nome: maiuscula(nomeMes(f.mes)), valor: f.valor })))}
      <p class="hint">Parcelas que ainda vão vencer e assinaturas ativas.</p></div>`
      : `<p class="muted">Nenhuma parcela ou assinatura para os próximos meses.</p>`}`;
}

export const acoesAnalise = {
  analiseMes(el) {
    state.mes = somarMes(state.mes || mesAtual(fin, state.origem), Number(el.dataset.step));
    return app.refresh();
  },
  analiseIr(el) { state.mes = el.dataset.mes; return app.refresh(); },
};

export const mudancasAnalise = {
  analiseOrigem(el) { state.origem = el.value; state.mes = null; return app.refresh(); },
};
