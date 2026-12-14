import { query } from "../api.js";
import { carregarEventos, idade, iconeTipo, ocorrencias, REPETICOES, rotuloRepeticao, SEM_ANO, tomTipo } from "../agenda.js";
import { opcoesAtivas } from "../db.js";
import { addDays, addMonths, dataBR, daysBetween, daysInMonth, DIAS_ABREV, MESES, monthOf, nomeMes, today, weekday, ymd } from "../datas.js";
import { icone } from "../icones.js";
import { app, confirmar, empty, esc, input, openSheet, row2, sectionTitle, segTabs, select, textarea, toast } from "../ui.js";

const ABAS = [["mes", "Mês"], ["proximos", "Próximos"], ["aniversarios", "Aniversários"]];
const state = { mes: null, dia: null };
let eventos = [];
const refresh = () => app.refresh();

export const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const semana = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long" });

export function quando(data) {
  const n = daysBetween(today(), data);
  if (n === 0) return "Hoje";
  if (n === 1) return "Amanhã";
  return n > 1 ? `Em ${n} dias` : dataBR(data);
}

/** One row of the agenda, used here and on the home screen. */
export function itemEvento({ ev, data }, { mostrarData = false } = {}) {
  const anos = idade(ev, data);
  const detalhes = [mostrarData && `${data.slice(8)} de ${MESES[Number(data.slice(5, 7)) - 1]}`, ev.at_time, anos && `faz ${anos} anos`, ev.place, !mostrarData && ev.kind]
    .filter(Boolean).join(", ");
  return `<button class="list-item" data-act="verEvento" data-id="${ev.id}" data-data="${data}">
    <span class="list-icon tom-${tomTipo(ev.kind)}">${icone(iconeTipo(ev.kind))}</span>
    <span class="list-main"><strong>${esc(ev.title)}</strong><small>${esc(detalhes || ev.kind)}</small></span>
    ${mostrarData ? `<span class="list-end"><small>${quando(data)}</small></span>` : ""}</button>`;
}

export function formEvento(ev = null, dataInicial = null, ocorrencia = null) {
  const tipos = [...new Set([...opcoesAtivas("event_kind"), ...(ev ? [ev.kind] : [])])];
  if (!tipos.length) return toast("Cadastre um tipo de compromisso em Cadastros.", "error");
  const tipo = ev?.kind || tipos.find((t) => iconeTipo(t) === "agenda") || tipos[0];
  const semAno = ev?.starts_on.startsWith(SEM_ANO);
  const dataCampo = ev ? (semAno ? `${(ocorrencia || today()).slice(0, 4)}${ev.starts_on.slice(4)}` : ev.starts_on) : dataInicial || today();

  openSheet({
    title: ev ? "Editar compromisso" : "Novo compromisso",
    submit: ev ? "Salvar alterações" : "Salvar",
    body: `
      ${select({ name: "tipo", label: "Tipo", options: tipos, value: tipo })}
      ${input({ name: "titulo", label: "Título ou nome da pessoa", value: ev?.title, placeholder: "Ex.: Aniversário da Ana, Dermatologista", autofocus: !ev })}
      ${row2(input({ name: "data", label: "Data", type: "date", value: dataCampo }), input({ name: "hora", label: "Horário (opcional)", type: "time", value: ev?.at_time }))}
      <label class="check-line semano"><input type="checkbox" name="semano"${semAno ? " checked" : ""}> Não sei o ano de nascimento</label>
      ${select({ name: "repete", label: "Repetição", options: REPETICOES, value: ev?.repeat || "none" })}
      <div class="ate">${input({ name: "ate", label: "Repetir até (opcional)", type: "date", value: ev?.until_on })}</div>
      ${input({ name: "local", label: "Local (opcional)", value: ev?.place })}
      ${textarea({ name: "obs", label: "Observação (opcional)", value: ev?.note })}
      ${ev ? `<div class="sheet-section row-gap">
        ${ev.repeat !== "none" && ocorrencia ? `<button type="button" class="btn" data-sheet-act="pular">Remover só o dia ${dataBR(ocorrencia).slice(0, 5)}</button>` : ""}
        <button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir</button></div>` : ""}`,
    onReady(dlg) {
      const $ = (n) => dlg.querySelector(`[name=${n}]`);
      const atualizar = () => {
        const aniversario = tomTipo($("tipo").value) === "rosa";
        dlg.querySelector(".semano").hidden = !aniversario;
        dlg.querySelector(".ate").hidden = aniversario || $("repete").value === "none";
      };
      $("tipo").addEventListener("change", () => {
        if (tomTipo($("tipo").value) === "rosa") $("repete").value = "yearly";
        atualizar();
      });
      $("repete").addEventListener("change", atualizar);
      if (!ev && tomTipo(tipo) === "rosa") $("repete").value = "yearly";
      atualizar();
    },
    actions: {
      async pular() {
        const skips = [...(ev.skips || "").split(",").filter(Boolean), ocorrencia].join(",");
        await query("UPDATE events SET skips=? WHERE id=?", [skips, ev.id]);
        toast("Data removida");
      },
      async excluir() {
        const aviso = ev.repeat === "none" ? `Excluir "${ev.title}"?` : `Excluir "${ev.title}" e todas as repetições?`;
        if (!(await confirmar(aviso, { ok: "Excluir" }))) return "Nada foi excluído.";
        await query("DELETE FROM events WHERE id=?", [ev.id]);
        toast("Excluído");
      },
    },
    async onSubmit(d) {
      const titulo = d.titulo.trim();
      if (!titulo) return "Digite o título.";
      if (!d.data) return "Escolha a data.";
      const aniversario = tomTipo(d.tipo) === "rosa";
      const inicio = aniversario && d.semano ? `${SEM_ANO}${d.data.slice(4)}` : d.data;
      const ate = !aniversario && d.repete !== "none" ? d.ate : "";
      if (ate && ate < inicio) return "A data final precisa ser depois da primeira.";
      const args = [titulo, d.tipo, inicio, d.hora, d.repete, ate, d.local.trim(), d.obs.trim()];
      if (ev) await query("UPDATE events SET title=?,kind=?,starts_on=?,at_time=?,repeat=?,until_on=?,place=?,note=? WHERE id=?", [...args, ev.id]);
      else await query("INSERT INTO events(title,kind,starts_on,at_time,repeat,until_on,place,note,created_at) VALUES(?,?,?,?,?,?,?,?,?)", [...args, today()]);
      state.dia = d.data;
      state.mes = monthOf(d.data);
      toast("Salvo no calendário");
    },
  });
}

function telaMes() {
  const hoje = today();
  const mes = state.mes || monthOf(hoje);
  const y = Number(mes.slice(0, 4)), m = Number(mes.slice(5, 7));
  const total = daysInMonth(y, m);
  const primeiro = ymd(y, m, 1);
  if (!state.dia || monthOf(state.dia) !== mes) state.dia = monthOf(hoje) === mes ? hoje : primeiro;

  const porDia = {};
  for (const o of ocorrencias(eventos, primeiro, ymd(y, m, total))) (porDia[o.data] ||= []).push(o);

  const celulas = DIAS_ABREV.map((d) => `<div class="h">${d}</div>`);
  for (let i = 0; i < weekday(primeiro); i++) celulas.push("<div></div>");
  for (let d = 1; d <= total; d++) {
    const iso = ymd(y, m, d);
    const itens = porDia[iso] || [];
    const classes = ["c", iso === hoje && "today", iso === state.dia && "sel"].filter(Boolean).join(" ");
    celulas.push(`<button class="${classes}" data-act="escolherDia" data-dia="${iso}" aria-pressed="${iso === state.dia}"
      aria-label="${d} de ${MESES[m - 1]}, ${itens.length} compromisso(s)"><span>${d}</span>
      <span class="dots">${itens.slice(0, 3).map((o) => `<i class="tom-${tomTipo(o.ev.kind)}"></i>`).join("")}</span></button>`);
  }
  const doDia = porDia[state.dia] || [];

  return `
    <div class="card cal-card">
      <div class="daynav">
        <button class="icon-btn" data-act="mes" data-step="-1" aria-label="Mês anterior">${icone("esquerda")}</button>
        <h2>${esc(maiuscula(nomeMes(mes)))}</h2>
        <button class="icon-btn" data-act="mes" data-step="1" aria-label="Mês seguinte">${icone("direita")}</button>
      </div>
      <div class="cal agenda-cal">${celulas.join("")}</div>
    </div>
    ${sectionTitle(`${maiuscula(semana(state.dia))}, ${Number(state.dia.slice(8))} de ${MESES[m - 1]}`,
      `<button class="btn small ghost" data-act="novoNoDia">Adicionar</button>`)}
    ${doDia.length ? `<div class="list">${doDia.map((o) => itemEvento(o)).join("")}</div>` : `<p class="muted">Nada marcado neste dia.</p>`}`;
}

function telaProximos() {
  const hoje = today();
  const lista = ocorrencias(eventos, hoje, addDays(hoje, 90));
  if (!lista.length) return empty("calendario", "Nada marcado nos próximos 3 meses.", `<button class="btn primary" data-act="novo">Novo compromisso</button>`);
  const porMes = {};
  for (const o of lista) (porMes[monthOf(o.data)] ||= []).push(o);
  return Object.entries(porMes).map(([mes, itens]) =>
    `${sectionTitle(maiuscula(nomeMes(mes)))}<div class="list">${itens.map((o) => itemEvento(o, { mostrarData: true })).join("")}</div>`).join("");
}

function telaAniversarios() {
  const hoje = today();
  const lista = ocorrencias(eventos.filter((e) => tomTipo(e.kind) === "rosa"), hoje, addDays(hoje, 366))
    .filter((o, i, todas) => todas.findIndex((x) => x.ev.id === o.ev.id) === i);
  if (!lista.length) return empty("bolo", "Guarde aqui os aniversários de quem você gosta.", `<button class="btn primary" data-act="novoAniversario">Adicionar aniversário</button>`);
  return `<div class="list">${lista.map((o) => itemEvento(o, { mostrarData: true })).join("")}</div>`;
}

export const acoesEvento = {
  verEvento(el) {
    const ev = eventos.find((e) => e.id === Number(el.dataset.id));
    if (ev) formEvento(ev, null, el.dataset.data);
  },
};
export const usarEventos = (lista) => { eventos = lista; };

export default {
  title: "Calendário",

  async render(sub) {
    const aba = ABAS.some(([k]) => k === sub) ? sub : "mes";
    eventos = await carregarEventos();
    const tela = { mes: telaMes, proximos: telaProximos, aniversarios: telaAniversarios }[aba];
    const act = aba === "aniversarios" ? "novoAniversario" : aba === "mes" ? "novoNoDia" : "novo";
    return { html: segTabs("calendario", ABAS, aba) + tela(), fab: { label: "Novo compromisso", act } };
  },

  actions: {
    ...acoesEvento,
    novo: () => formEvento(),
    novoNoDia: () => formEvento(null, state.dia),
    novoAniversario() {
      formEvento();
      const sel = document.querySelector("dialog [name=tipo]");
      const tipo = opcoesAtivas("event_kind").find((t) => tomTipo(t) === "rosa");
      if (sel && tipo) { sel.value = tipo; sel.dispatchEvent(new Event("change")); }
    },
    escolherDia(el) { state.dia = el.dataset.dia; return refresh(); },
    mes(el) {
      state.mes = addMonths(`${state.mes || monthOf(today())}-01`, Number(el.dataset.step)).slice(0, 7);
      return refresh();
    },
  },
};
