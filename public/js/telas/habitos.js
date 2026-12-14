import { batch, query } from "../api.js";
import { addDays, addMonths, DIAS_ABREV, daysInMonth, diaMes, monthOf, nomeMes, today, weekday, ymd } from "../datas.js";
import { parseValor } from "../db.js";
import {
  ativoEm, carregarHabitos, comparar, desempenho, desempenhoDoMes, DIAS_NOME, doDia, frasesDoMes, porDiaSemana, primeiroRegistro, sequencia, temHistorico,
} from "../habitos_calc.js";
import { app, badge, comboInput, confirmar, empty, esc, fmtNum, input, openSheet, progress, row2, sectionTitle, segTabs, select, textarea, toast } from "../ui.js";
import { icone, nomeIcone, seletorIcone } from "../icones.js";

const ABAS = [["hoje", "Hoje"], ["semana", "Semana"], ["mes", "Mês"], ["lista", "Meus hábitos"]];
const ICONES_HABITO = ["check-circulo", "livro", "gota", "corrida", "meditacao", "brilho", "haltere", "maca", "lua", "cesto", "pilula", "passos",
  "fone", "caneta", "sol", "cerebro", "paleta", "pata", "cafe", "cama", "moeda", "sem-celular", "folha", "chuveiro", "sorriso", "filme", "coracao", "musica"];
const UNIDADES = ["L", "ml", "copos", "min", "h", "páginas", "km", "passos", "vezes"];
const TAGS_PADRAO = ["Saúde", "Fitness", "Social", "Trabalho", "Manhã", "Estudo", "Casa", "Bem-estar"];
const FREQUENCIAS = [["day", "Todo dia"], ["week", "Vezes por semana"], ["month", "Vezes por mês"]];
const CHECK = icone("check");

const state = { dia: null, semana: 0, tags: new Set(), mes: null, mostrar: "todos" };
let cache = {}; // dados da última tela, usados pelas ações
const refresh = () => app.refresh();

const rotuloFreq = (h) => (h.freq_type === "week" ? `${h.freq_count}x por semana` : h.freq_type === "month" ? `${h.freq_count}x por mês` : "Todo dia");
const rotuloMeta = (h) => (h.unit ? `${fmtNum(h.target)} ${h.unit}` : "Feito / não feito");
const titulo = (h) => `<div class="card-title"><span>${esc(h.name)}</span>${h.tag ? badge(h.tag, "green") : ""}</div>`;

const registrar = (habitId, dia, feito, quantidade) =>
  query(`INSERT INTO habit_logs(habit_id,logged_on,done,amount) VALUES(?,?,?,?)
    ON CONFLICT(habit_id,logged_on) DO UPDATE SET done=excluded.done,amount=excluded.amount`, [habitId, dia, feito ? 1 : 0, quantidade]);

const vazio = () => empty("folha", "Nenhum hábito ainda. Cadastre o primeiro.", `<button class="btn primary" data-act="novo">Novo hábito</button>`);
const iconeHabito = (h) => icone(h.emoji, "", "check-circulo");

// ---------- Hoje ----------
async function telaHoje() {
  const hoje = today();
  const dia = state.dia && state.dia <= hoje ? state.dia : hoje;
  const todos = await carregarHabitos();
  // Hábitos ativos, mais os arquivados depois, quando se olha um dia anterior em que foram feitos.
  const habits = todos.filter((h) => h.active || h.feitos.has(dia));
  cache.habits = habits;
  cache.dia = dia;
  const inicioSemana = addDays(dia, -weekday(dia));
  const fimSemana = addDays(inicioSemana, 6);
  const label = dia === hoje ? "Hoje" : dia === addDays(hoje, -1) ? "Ontem" : new Date(`${dia}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "short" });

  const cards = habits.map((h) => {
    const log = h.logs.get(dia);
    const feito = h.feitos.has(dia);
    const qtd = Number(log?.amount || 0);
    const datas = [...h.feitos].filter((d) => d <= dia);
    let extra = "";
    if (h.freq_type === "day") {
      const seguidos = sequencia(h.feitos, dia);
      if (seguidos) extra = `<span class="habit-meta">${icone("chama")}${seguidos} dia${seguidos > 1 ? "s" : ""} seguido${seguidos > 1 ? "s" : ""}</span>`;
    } else {
      const feitas = h.freq_type === "week" ? datas.filter((d) => d >= inicioSemana && d <= fimSemana).length : datas.filter((d) => monthOf(d) === monthOf(dia)).length;
      extra = progress(feitas / h.freq_count, `${feitas} de ${h.freq_count} ${h.freq_type === "week" ? "nesta semana" : "neste mês"}`);
    }

    const anotar = feito || log?.note
      ? `<button class="icon-btn" data-act="anotar" data-id="${h.id}" data-dia="${dia}" aria-label="Observação de ${esc(h.name)}">${icone("editar")}</button>` : "";
    const controle = h.unit
      ? `<div class="stepper">
          <button data-act="passo" data-id="${h.id}" data-step="-1" aria-label="Menos">${icone("menos")}</button>
          <input type="text" inputmode="decimal" value="${fmtNum(qtd)}" data-change="quantidade" data-id="${h.id}" aria-label="Quanto você fez (${esc(h.unit)})">
          <button data-act="passo" data-id="${h.id}" data-step="1" aria-label="Mais">${icone("mais")}</button>
          <span class="unit">${esc(h.unit)}</span></div>`
      : `<button class="check${feito ? " on" : ""}" data-act="alternar" data-id="${h.id}" aria-pressed="${feito}" aria-label="${feito ? "Desmarcar" : "Marcar"} ${esc(h.name)}">${CHECK}</button>`;
    return `<div class="card stack${feito ? " done" : ""}">
      <div class="habit"><span class="habit-icon">${iconeHabito(h)}</span>
        <div class="habit-main">${titulo(h)}<span class="habit-meta">${esc(rotuloFreq(h))} · ${esc(rotuloMeta(h))}</span></div>
        ${anotar}${h.unit ? "" : controle}</div>
      ${h.unit ? `<div class="spread">${controle}${feito ? badge("Meta batida", "green") : ""}</div>${progress(qtd / h.target, `${fmtNum(qtd)} de ${fmtNum(h.target)} ${h.unit}`)}` : ""}
      ${log?.note ? `<p class="nota">${esc(log.note)}</p>` : ""}
      ${extra}</div>`;
  });
  const { devidos, feitos } = doDia(todos, dia);

  return `
    <div class="daynav card tight">
      <button class="icon-btn" data-act="dia" data-step="-1" aria-label="Dia anterior">${icone("esquerda")}</button>
      <strong>${esc(label.charAt(0).toUpperCase() + label.slice(1))}</strong>
      <button class="icon-btn" data-act="dia" data-step="1" aria-label="Dia seguinte"${dia >= hoje ? " disabled" : ""}>${icone("direita")}</button>
    </div>
    ${habits.length ? `${devidos ? `<div class="card">${progress(feitos / devidos, `${feitos} de ${devidos} concluídos`)}</div>` : ""}
      <div class="stack">${cards.join("")}</div>` : vazio()}`;
}

// ---------- Semana ----------
async function telaSemana() {
  const hoje = today();
  const inicio = addDays(addDays(hoje, -weekday(hoje)), 7 * state.semana);
  const dias = Array.from({ length: 7 }, (_, i) => addDays(inicio, i));
  const fim = dias[6];
  const todos = await carregarHabitos();
  const habitos = todos.filter((h) => h.active || dias.some((d) => h.feitos.has(d)));
  cache.semana = habitos;
  const nav = `<div class="daynav card tight">
    <button class="icon-btn" data-act="semana" data-step="-1" aria-label="Semana anterior">${icone("esquerda")}</button>
    <strong>${diaMes(inicio)} a ${diaMes(fim)}${state.semana === 0 ? " · esta semana" : ""}</strong>
    <button class="icon-btn" data-act="semana" data-step="1" aria-label="Semana seguinte"${state.semana >= 0 ? " disabled" : ""}>${icone("direita")}</button></div>`;
  if (!habitos.length) return nav + vazio();

  const etiquetas = [...new Set(habitos.map((h) => h.tag).filter(Boolean))].sort();
  for (const t of state.tags) if (!etiquetas.includes(t)) state.tags.delete(t);
  const filtrar = (lista) => lista.filter((h) => !state.tags.size || state.tags.has(h.tag));
  const visiveis = filtrar(habitos);

  // A semana em andamento é comparada com a anterior até o mesmo dia da semana.
  const corte = fim < hoje ? fim : hoje;
  const fechado = fim < hoje ? fim : addDays(hoje, -1); // último dia já encerrado
  const agora = desempenho(filtrar(todos), inicio, fechado);
  const antes = desempenho(filtrar(todos), addDays(inicio, -7), addDays(fechado, -7));
  const comparacao = comparar(agora.pct, antes.pct, state.semana === 0 ? { a: "à semana passada", de: "da semana passada" } : { a: "à semana anterior", de: "da semana anterior" });

  const faixa = dias.map((d, i) => {
    const futuro = d > hoje;
    const r = doDia(visiveis, d);
    const largura = futuro || !r.devidos ? 0 : Math.round((100 * r.feitos) / r.devidos);
    return `<div class="d${d === hoje ? " today" : ""}${futuro ? " future" : ""}"><div>${d === hoje ? "Hoje" : DIAS_ABREV[i]}</div>
      <div class="box">${futuro || !r.devidos ? "–" : `${r.feitos}/${r.devidos}`}<div class="bar"><i style="width:${largura}%"></i></div></div></div>`;
  }).join("");

  const cards = visiveis.map((h) => {
    const naSemana = dias.filter((d) => h.feitos.has(d)).length;
    let status;
    if (h.freq_type === "day") {
      const seguidos = sequencia(h.feitos, corte);
      status = `${seguidos ? `${seguidos} seguido(s), ` : ""}${naSemana}/7 nesta semana`;
    } else if (h.freq_type === "week") status = `${naSemana}/${h.freq_count} nesta semana`;
    else status = `${[...h.feitos].filter((d) => monthOf(d) === monthOf(corte)).length}/${h.freq_count} no mês · ${naSemana} nesta semana`;
    if (h.unit) status += ` · marcar = ${fmtNum(h.target)} ${h.unit}`;
    return `<div class="card">
      <div class="habit"><span class="habit-icon">${iconeHabito(h)}</span><div class="habit-main">${titulo(h)}<span class="habit-meta">${esc(status)}</span></div></div>
      <div class="weekpick">${dias.map((d, i) => {
        const feito = h.feitos.has(d);
        const parcial = !feito && h.logs.get(d)?.amount > 0;
        return `<button class="${feito ? "on" : parcial ? "parcial" : ""}" data-act="marcarDia" data-id="${h.id}" data-dia="${d}"
          aria-pressed="${feito}" aria-label="${DIAS_ABREV[i]} ${diaMes(d)}${parcial ? ", parcial" : ""}"${d > hoje ? " disabled" : ""}>${DIAS_ABREV[i]}</button>`;
      }).join("")}</div></div>`;
  }).join("");

  return `${nav}
    ${etiquetas.length ? `<div class="chips">${etiquetas.map((t) => `<button class="chip${state.tags.has(t) ? " on" : ""}" data-act="tag" data-tag="${esc(t)}">${esc(t)}</button>`).join("")}</div>` : ""}
    ${agora.pct != null ? `<p class="muted"><strong class="num destaque">${agora.pct}%</strong>${state.semana === 0 ? " até ontem" : ""}${comparacao ? ` · ${comparacao}` : ""}</p>` : ""}
    <div class="strip">${faixa}</div>
    <div class="stack">${cards}</div>`;
}

// ---------- Mês ----------
const barra = (rotulo, pct, maior = 100) => `<div class="bar-row">
  <span>${esc(rotulo)}</span><span class="bar-val">${pct}%</span>
  <div class="bar-track"><i style="width:${maior ? ((100 * pct) / maior).toFixed(1) : 0}%"></i></div></div>`;

async function telaMes() {
  const hoje = today();
  const todos = await carregarHabitos();
  const primeiroMes = monthOf([...todos.map((h) => h.inicio), primeiroRegistro(todos) || hoje].sort()[0] || hoje);
  const atual = monthOf(hoje);
  const mes = state.mes && state.mes >= primeiroMes && state.mes <= atual ? state.mes : atual;
  const y = Number(mes.slice(0, 4)), m = Number(mes.slice(5, 7));
  const total = daysInMonth(y, m);
  const inicioMes = ymd(y, m, 1);
  const fimMes = ymd(y, m, total);
  const ultimoDia = fimMes < hoje ? fimMes : hoje;
  const dias = Array.from({ length: total }, (_, i) => ymd(y, m, i + 1));

  // Só entra quem esteve ativo em algum dia do mês ou foi feito nele.
  const habitos = todos.filter((h) => dias.some((d) => h.feitos.has(d) || (d <= ultimoDia && ativoEm(h, d))));
  cache.mes = habitos;
  const nav = `<div class="daynav card tight">
    <button class="icon-btn" data-act="mes" data-step="-1" aria-label="Mês anterior"${mes > primeiroMes ? "" : " disabled"}>${icone("esquerda")}</button>
    <strong>${esc(nomeMes(mes).replace(/^./, (c) => c.toUpperCase()))}</strong>
    <button class="icon-btn" data-act="mes" data-step="1" aria-label="Mês seguinte"${mes < atual ? "" : " disabled"}>${icone("direita")}</button></div>`;
  if (!habitos.length) return nav + vazio();

  const resumo = desempenhoDoMes(todos, mes);
  const frases = frasesDoMes(todos, mes).slice(1); // a primeira frase repete o número grande

  if (state.mostrar !== "todos" && !habitos.some((h) => String(h.id) === state.mostrar)) state.mostrar = "todos";
  const um = habitos.find((h) => String(h.id) === state.mostrar);
  const celulas = DIAS_ABREV.map((d) => `<div class="h">${d}</div>`);
  for (let i = 0; i < weekday(inicioMes); i++) celulas.push('<div class="c blank"></div>');
  dias.forEach((iso, i) => {
    let classes = `c${iso === hoje ? " today" : ""}${iso > hoje ? " future" : ""}`;
    let estilo = "", detalhe = "";
    if (!um) {
      const r = doDia(habitos, iso);
      if (iso <= hoje && r.devidos) {
        detalhe = `<small>${r.feitos}/${r.devidos}</small>`;
        if (r.feitos) estilo = ` style="background:color-mix(in srgb, var(--accent) ${Math.round(20 + (70 * r.feitos) / r.devidos)}%, transparent)"`;
      }
    } else if (um.feitos.has(iso)) classes += " done";
    celulas.push(`<div class="${classes}"${estilo}>${i + 1}${detalhe}</div>`);
  });

  const semanais = mes === atual && temHistorico(todos) ? porDiaSemana(todos) : null;
  const maiorDia = semanais ? Math.max(...semanais.map((v) => v || 0)) : 0;
  const etiquetas = [...new Set(habitos.map((h) => h.tag).filter(Boolean))].sort()
    .map((t) => ({ t, pct: desempenho(habitos.filter((h) => h.tag === t), inicioMes, ultimoDia).pct }))
    .filter((x) => x.pct != null);

  return `${nav}
    ${resumo.pct != null ? `<div class="card stack">
      <div><strong class="big-value">${resumo.pct}%</strong> <span class="muted small">${resumo.comparacao || "do planejado"}</span></div>
      ${frases.length ? `<p>${esc(frases.join(" "))}</p>` : ""}</div>` : ""}
    <div class="card stack">
      <select data-change="mostrar" aria-label="Mostrar">
        <option value="todos">Todos os hábitos</option>
        ${habitos.map((h) => `<option value="${h.id}"${String(h.id) === state.mostrar ? " selected" : ""}>${esc(h.name)}</option>`).join("")}
      </select>
      <div class="cal">${celulas.join("")}</div>
    </div>
    ${semanais && maiorDia ? `${sectionTitle("Dias da semana")}
      <div class="card"><div class="bars">${semanais.map((v, i) => (v == null ? "" : barra(DIAS_NOME[i].replace(/^./, (c) => c.toUpperCase()), v, maiorDia))).join("")}</div>
      <p class="hint">Quanto você cumpre em cada dia, nas últimas 8 semanas.</p></div>` : ""}
    ${etiquetas.length > 1 ? `${sectionTitle("Por etiqueta")}<div class="card"><div class="bars">${etiquetas.map((x) => barra(x.t, x.pct)).join("")}</div></div>` : ""}
    ${sectionTitle("Por hábito")}
    <div class="stack">${habitos.map((h) => {
      const r = desempenho([h], inicioMes, ultimoDia);
      const registros = dias.map((d) => h.logs.get(d)).filter(Boolean);
      const comQtd = registros.filter((l) => l.amount > 0);
      const soma = comQtd.reduce((s, l) => s + Number(l.amount), 0);
      const notas = registros.filter((l) => l.note).reverse();
      return `<div class="card stack">
        <div class="habit"><span class="habit-icon">${iconeHabito(h)}</span><div class="habit-main">${titulo(h)}<span class="habit-meta">${esc(rotuloFreq(h))} · ${esc(rotuloMeta(h))}</span></div></div>
        ${r.pct != null ? progress(r.pct / 100, `${r.vezes} ${r.vezes === 1 ? "vez" : "vezes"} · ${r.pct}%`) : `<span class="habit-meta">${r.vezes ? `${r.vezes} ${r.vezes === 1 ? "vez" : "vezes"}` : "Ainda sem registros"}</span>`}
        ${h.unit && comQtd.length ? `<span class="habit-meta">Total: ${fmtNum(soma)} ${esc(h.unit)} · média de ${fmtNum(soma / comQtd.length)} ${esc(h.unit)} por dia com registro</span>` : ""}
        ${notas.length ? `<details class="notas"><summary>${notas.length} ${notas.length === 1 ? "observação" : "observações"}</summary>
          ${notas.map((l) => `<button class="nota" data-act="anotar" data-id="${h.id}" data-dia="${l.logged_on}"><strong>${diaMes(l.logged_on)}</strong> ${esc(l.note)}</button>`).join("")}</details>` : ""}
      </div>`;
    }).join("")}</div>`;
}

// ---------- Meus hábitos ----------
async function telaLista() {
  const todos = await query("SELECT * FROM habits ORDER BY id");
  cache.lista = todos;
  const ativos = todos.filter((h) => h.active), arquivados = todos.filter((h) => !h.active);
  if (!todos.length) return vazio();
  return `${ativos.length ? `<div class="list">${ativos.map((h) => `
    <button class="list-item" data-act="editar" data-id="${h.id}">
      <span class="list-icon">${iconeHabito(h)}</span>
      <span class="list-main"><strong>${esc(h.name)}</strong><small>${esc([rotuloFreq(h), rotuloMeta(h), h.tag].filter(Boolean).join(" · "))}</small></span>
      <span class="muted" aria-hidden="true">›</span></button>`).join("")}</div>
    <p class="hint">Toque num hábito para editar ou arquivar.</p>` : vazio()}
    ${arquivados.length ? `${sectionTitle("Arquivados")}<div class="list">${arquivados.map((h) => `
      <div class="list-item"><span class="list-icon">${iconeHabito(h)}</span>
        <span class="list-main"><strong>${esc(h.name)}</strong><small>O histórico está guardado</small></span>
        <button class="btn small" data-act="restaurar" data-id="${h.id}">Restaurar</button></div>`).join("")}</div>` : ""}`;
}

function formNota(h, dia) {
  openSheet({
    title: `${h.name}, ${diaMes(dia)}`,
    submit: "Salvar observação",
    body: textarea({ name: "nota", label: "Observação", value: h.logs.get(dia)?.note || "", placeholder: "Como foi? Ex.: li 2 capítulos" }),
    async onSubmit(d) {
      await query(`INSERT INTO habit_logs(habit_id,logged_on,done,note) VALUES(?,?,0,?)
        ON CONFLICT(habit_id,logged_on) DO UPDATE SET note=excluded.note`, [h.id, dia, d.nota.trim()]);
      toast("Observação salva");
    },
  });
}

/** Week view: a day that already has a partial (or extra) amount is edited, never overwritten. */
function formQuantidade(h, dia) {
  openSheet({
    title: `${h.name}, ${diaMes(dia)}`,
    body: input({ name: "qtd", label: `Quanto você fez (${h.unit})`, value: fmtNum(h.logs.get(dia)?.amount || 0), inputmode: "decimal", autocomplete: "off",
      hint: `A meta é ${fmtNum(h.target)} ${h.unit}.` }),
    async onSubmit(d) {
      const q = d.qtd.trim() ? parseValor(d.qtd) : 0;
      if (!(q >= 0)) return "Digite um número.";
      await registrar(h.id, dia, q >= h.target, q);
      toast("Salvo");
    },
  });
}

async function formHabito(h = null) {
  const usadas = (await query("SELECT DISTINCT tag FROM habits WHERE tag<>''")).map((r) => r.tag);
  const tags = [...new Set([...TAGS_PADRAO, ...usadas])].sort();
  openSheet({
    title: h ? "Editar hábito" : "Novo hábito",
    submit: h ? "Salvar alterações" : "Cadastrar hábito",
    body: `
      ${input({ name: "nome", label: "Nome do hábito", value: h?.name, placeholder: "Ex.: leitura, beber água, limpeza de pele", autofocus: !h })}
      ${seletorIcone(ICONES_HABITO, nomeIcone(h?.emoji, "check-circulo"))}
      ${comboInput({ name: "tag", label: "Etiqueta (opcional)", value: h?.tag, options: tags, placeholder: "Saúde, Fitness, Casa…", hint: "Para agrupar e filtrar. Escolha uma ou digite outra." })}
      ${row2(select({ name: "freq", label: "Frequência", options: FREQUENCIAS, value: h?.freq_type || "day" }),
             `<div class="vezes"${!h || h.freq_type === "day" ? " hidden" : ""}>${input({ name: "vezes", label: "Quantas vezes", type: "number", min: 1, max: 31, inputmode: "numeric", value: h?.freq_count || 3 })}</div>`)}
      ${row2(comboInput({ name: "unidade", label: "Unidade (opcional)", value: h?.unit, options: UNIDADES, placeholder: "L, min, páginas…" }),
             input({ name: "meta", label: "Meta por dia", type: "text", inputmode: "decimal", value: h ? fmtNum(h.target) : "1" }))}
      <p class="hint">Sem unidade, o hábito é só marcar como feito. Com unidade (ex.: 2 L de água), ele conta como feito quando você atinge a meta.</p>
      ${h ? `<div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="arquivar">Arquivar hábito</button></div>` : ""}`,
    onReady(dlg) {
      dlg.querySelector("[name=freq]").addEventListener("change", (e) => { dlg.querySelector(".vezes").hidden = e.target.value === "day"; });
    },
    actions: {
      async arquivar() {
        if (!(await confirmar(`Arquivar "${h.name}"? O histórico dele é mantido.`, { ok: "Arquivar" }))) return "Nada mudou.";
        await query("UPDATE habits SET active=0,archived_on=? WHERE id=?", [today(), h.id]);
        toast("Hábito arquivado");
      },
    },
    async onSubmit(d) {
      const nome = d.nome.trim(), unidade = d.unidade.trim();
      const vezes = parseInt(d.vezes, 10) || 1;
      const meta = parseValor(d.meta);
      if (!nome) return "Digite o nome do hábito.";
      const [igual] = await query("SELECT active FROM habits WHERE lower(name)=lower(?) AND id<>?", [nome, h?.id || 0]);
      if (igual) return igual.active ? "Você já tem um hábito com esse nome." : "Há um hábito arquivado com esse nome. Restaure em Meus hábitos.";
      if (d.freq === "week" && vezes > 7) return "Por semana, o máximo é 7 vezes.";
      if (unidade && !(meta > 0)) return "A meta precisa ser maior que zero.";
      const args = [nome, d.icone || "check-circulo", d.tag.trim(), d.freq, d.freq === "day" ? 1 : vezes, unidade ? meta : 1, unidade];
      if (h) await query("UPDATE habits SET name=?,emoji=?,tag=?,freq_type=?,freq_count=?,target=?,unit=? WHERE id=?", [...args, h.id]);
      else await query("INSERT INTO habits(name,emoji,tag,freq_type,freq_count,target,unit,created_at) VALUES(?,?,?,?,?,?,?,?)", [...args, today()]);
      toast(h ? "Hábito atualizado" : "Hábito criado");
    },
  });
}

const TELAS = { hoje: telaHoje, semana: telaSemana, mes: telaMes, lista: telaLista };

async function salvarQuantidade(h, valor) {
  const q = Math.max(0, Math.round(valor * 100) / 100);
  await registrar(h.id, cache.dia, q >= h.target, q);
  await refresh();
}

export default {
  title: "Hábitos",

  async render(sub) {
    const aba = TELAS[sub] ? sub : "hoje";
    return { html: segTabs("habitos", ABAS, aba) + (await TELAS[aba]()), fab: { label: "Novo hábito", act: "novo" } };
  },

  actions: {
    novo: () => formHabito(),
    editar: (el) => formHabito(cache.lista.find((h) => h.id === Number(el.dataset.id))),
    dia(el) {
      const hoje = today();
      const novo = addDays(cache.dia || hoje, Number(el.dataset.step));
      state.dia = novo > hoje ? hoje : novo;
      return refresh();
    },
    async alternar(el) {
      const h = cache.habits.find((x) => x.id === Number(el.dataset.id));
      const feito = h.feitos.has(cache.dia);
      el.classList.toggle("on");
      await registrar(h.id, cache.dia, !feito, feito ? 0 : 1);
      await refresh();
    },
    passo(el) {
      const h = cache.habits.find((x) => x.id === Number(el.dataset.id));
      // 2 L -> 0,5 · 8 copos -> 1 · 1500 ml -> 100 · 10000 passos -> 1000
      const step = h.target < 5 ? 0.5 : h.target < 50 ? 1 : 10 ** (Math.floor(Math.log10(h.target)) - 1);
      return salvarQuantidade(h, Number(h.logs.get(cache.dia)?.amount || 0) + step * Number(el.dataset.step));
    },
    semana(el) { state.semana = Math.min(0, state.semana + Number(el.dataset.step)); return refresh(); },
    tag(el) {
      const t = el.dataset.tag;
      state.tags.has(t) ? state.tags.delete(t) : state.tags.add(t);
      return refresh();
    },
    async marcarDia(el) {
      const h = cache.semana.find((x) => x.id === Number(el.dataset.id));
      const dia = el.dataset.dia;
      const feito = h.feitos.has(dia);
      const qtd = Number(h.logs.get(dia)?.amount || 0);
      if (h.unit && qtd && !(feito && qtd === h.target)) return formQuantidade(h, dia);
      el.classList.toggle("on");
      await registrar(h.id, dia, !feito, feito ? 0 : h.unit ? h.target : 1);
      await refresh();
    },
    anotar(el) {
      const lista = location.hash.endsWith("/mes") ? cache.mes : cache.habits;
      formNota(lista.find((h) => h.id === Number(el.dataset.id)), el.dataset.dia);
    },
    async restaurar(el) {
      const h = cache.lista.find((x) => x.id === Number(el.dataset.id));
      const ontem = addDays(today(), -1);
      // O tempo em que ficou arquivado vira um intervalo que não conta contra você.
      const pausas = h.archived_on && h.archived_on <= ontem ? [h.pauses, `${h.archived_on}..${ontem}`].filter(Boolean).join(",") : h.pauses;
      await query("UPDATE habits SET active=1,archived_on='',pauses=? WHERE id=?", [pausas, h.id]);
      toast("Hábito restaurado");
      await refresh();
    },
    mes(el) {
      state.mes = addMonths(`${state.mes || monthOf(today())}-01`, Number(el.dataset.step)).slice(0, 7);
      return refresh();
    },
  },

  changes: {
    quantidade(el) {
      const h = cache.habits.find((x) => x.id === Number(el.dataset.id));
      const v = el.value.trim() ? parseValor(el.value) : 0;
      if (Number.isNaN(v)) return toast("Digite um número.", "error");
      return salvarQuantidade(h, v);
    },
    mostrar(el) { state.mostrar = el.value; return refresh(); },
  },
};
