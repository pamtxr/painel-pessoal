// Maré: tarefas sem prazo, o que foi planejado, a lista de compras e o que já foi feito.
import { batch, query } from "../api.js";
import { emojiDe, opcoesAtivas } from "../db.js";
import { addDays, addMonths, dataBR, daysInMonth, MESES, monthOf, today, weekday, ymd } from "../datas.js";
import { icone } from "../icones.js";
import { acoesCompras, adicionarCompra, telaCompras } from "./compras.js";
import { app, confirmar, empty, esc, input, openSheet, sectionTitle, segTabs, select, textarea, toast } from "../ui.js";

const DIAS_NOME = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
const state = { busca: "", categorias: new Set() };
let tarefas = [];
let aba = "hoje";

const semAcento = (s) => String(s).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const porId = (id) => tarefas.find((t) => t.id === Number(id));
const agora = () => `${today()} ${new Date().toTimeString().slice(0, 5)}`;
const iconeCategoria = (c) => (c ? emojiDe("task_category", c) : "marcador");

export async function carregarTarefas() {
  return query("SELECT * FROM tasks ORDER BY important DESC, id DESC");
}

/** "Hoje", "Amanhã", "sexta, 18/12" or "20/01/2027". */
export function quando(iso, hoje = today()) {
  if (iso === hoje) return "hoje";
  if (iso === addDays(hoje, 1)) return "amanhã";
  if (iso === addDays(hoje, -1)) return "ontem";
  const curta = `${iso.slice(8)}/${iso.slice(5, 7)}`;
  if (iso > hoje && iso < addDays(hoje, 7)) return `${DIAS_NOME[weekday(iso)]}, ${curta}`;
  return iso.slice(0, 4) === hoje.slice(0, 4) ? curta : dataBR(iso);
}

export const abertas = (lista) => lista.filter((t) => !t.done_at && !t.archived);
export const paraHoje = (lista, hoje = today()) => abertas(lista).filter((t) => t.planned_on === hoje);
export const ficaram = (lista, hoje = today()) => abertas(lista).filter((t) => t.planned_on && t.planned_on < hoje);
export const pendencias = (lista) => abertas(lista).filter((t) => !t.planned_on);
export const feitasEm = (lista, dia) => lista.filter((t) => t.done_at.slice(0, 10) === dia);

// ---------- Entender a data escrita ----------

const DIA_SEMANA = "(segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo)(?:-feira)?";
const EXPRESSAO = `(hoje|depois de amanh[ãa]|amanh[ãa]|(?:(?:na|no|pr[óo]xim[ao])\\s+)*${DIA_SEMANA}|(?:no\\s+)?dia\\s+\\d{1,2}|\\d{1,2}/\\d{1,2})`;
const NO_COMECO = new RegExp(`^${EXPRESSAO},?\\s+(.+)$`, "iu");
const NO_FIM = new RegExp(`^(.+?),?\\s+(?:(?:para|pra)\\s+)?${EXPRESSAO}$`, "iu");
// "segunda via do boleto" não é segunda-feira
const NAO_E_DIA = /^(via|vez|m[ãa]o|parte|temporada|edi[çc][ãa]o|chance|s[ée]rie|fase|etapa|op[çc][ãa]o|dose|camada)\b/iu;

function dataDe(expr, hoje) {
  const e = semAcento(expr);
  if (e === "hoje") return hoje;
  if (e === "amanha") return addDays(hoje, 1);
  if (e === "depois de amanha") return addDays(hoje, 2);
  const barra = e.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (barra) {
    const d = Number(barra[1]), m = Number(barra[2]);
    let ano = Number(hoje.slice(0, 4));
    if (m < 1 || m > 12 || d < 1 || d > daysInMonth(ano, m)) return null;
    if (ymd(ano, m, d) < hoje) ano++;
    return d <= daysInMonth(ano, m) ? ymd(ano, m, d) : null;
  }
  const noDia = e.match(/dia (\d{1,2})$/);
  if (noDia) {
    const d = Number(noDia[1]);
    for (let i = 0; i < 3 && d >= 1 && d <= 31; i++) {
      const base = addMonths(`${monthOf(hoje)}-01`, i);
      const y = Number(base.slice(0, 4)), m = Number(base.slice(5, 7));
      if (d <= daysInMonth(y, m) && ymd(y, m, d) >= hoje) return ymd(y, m, d);
    }
    return null;
  }
  const alvo = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"].findIndex((n) => e.replace("-feira", "").endsWith(n));
  if (alvo < 0) return null;
  return addDays(hoje, (alvo - weekday(hoje) + 7) % 7 || 7);
}

/** {titulo, data} when the text starts or ends with a day; otherwise null. */
export function lerData(texto, hoje = today()) {
  const limpo = texto.trim();
  let expr, titulo;
  const inicio = limpo.match(NO_COMECO);
  if (inicio) {
    [expr, titulo] = [inicio[1], inicio[inicio.length - 1]];
    if (/^(segunda|quarta|quinta|sexta)$/iu.test(expr) && NAO_E_DIA.test(titulo)) return null;
  } else {
    const fim = limpo.match(NO_FIM);
    if (!fim) return null;
    [titulo, expr] = [fim[1], fim[2]];
    if (/\s(a|o|as|os|da|do|de)$/iu.test(titulo)) return null;
  }
  const data = dataDe(expr, hoje);
  return data ? { titulo: titulo.trim(), data } : null;
}

// ---------- Pendência parecida ----------

const PARADAS = new Set("o a os as um uma de do da dos das em no na nos nas para pra com e meu minha meus minhas que".split(" "));
const palavras = (s) => semAcento(s).split(/[^a-z0-9]+/).filter((w) => w && !PARADAS.has(w));
// "lavei" e "lavar", "limpei" e "limpar": compara o começo da palavra
const mesma = (a, b) => {
  const n = Math.max(3, Math.min(a.length, b.length) - 2);
  return a === b || (a.length >= 4 && b.length >= 4 && a.slice(0, n) === b.slice(0, n));
};

export function parecida(texto, lista) {
  const a = palavras(texto);
  return lista.find((t) => {
    const b = palavras(t.title);
    const [menor, maior] = a.length <= b.length ? [a, b] : [b, a];
    return menor.length && (menor.length >= 2 || maior.length === 1) && menor.every((w) => maior.some((x) => mesma(w, x)));
  });
}

// ---------- Caixa de anotar (aqui e no Início) ----------

export const caixa = ({ pesquisar = false } = {}) => `<form class="caixa" data-submit="caixa">
  <input name="titulo" data-input="previa" placeholder="O que está na sua cabeça?" aria-label="O que está na sua cabeça?" autocomplete="off" enterkeyhint="done">
  <button type="button" class="chip previa" data-act="semData" hidden></button>
  <div class="row-gap">
    <button class="btn primary small" type="submit" value="fazer">Fazer</button>
    <button class="btn small" type="submit" value="feito">Já fiz</button>
    ${pesquisar ? `<button class="btn small" type="submit" value="pesquisar">Pesquisar</button>` : ""}
  </div></form>`;

/** Shows which day "Fazer" understood, before saving. */
export function previa(el) {
  const form = el.form;
  if (!el.value.trim()) delete form.dataset.semData;
  const lido = form.dataset.semData ? null : lerData(el.value);
  const chip = form.querySelector(".previa");
  chip.hidden = !lido;
  if (lido) chip.innerHTML = `${icone("calendario")}Vai para ${quando(lido.data)}${icone("fechar")}`;
}

export function semData(el) {
  el.form.dataset.semData = "1";
  el.hidden = true;
}

const inserir = (campos) => query(
  `INSERT INTO tasks(title,category,planned_on,done_at,spontaneous,created_at) VALUES(?,?,?,?,?,?)`,
  [maiuscula(campos.title), campos.category || "", campos.planned_on || "", campos.done_at || "", campos.spontaneous || 0, today()]);

export async function salvarCaixa(form, botao) {
  const texto = form.elements.titulo.value.trim();
  if (!texto) return false;
  const limpar = () => { form.reset(); delete form.dataset.semData; form.querySelector(".previa").hidden = true; };

  if (botao?.value === "feito") {
    const ontem = texto.match(/^(anteontem|ontem),?\s+(.+)$/iu) || texto.match(/^(.+?),?\s+(anteontem|ontem)$/iu);
    let titulo = texto, atras = 0;
    if (ontem) {
      const primeiro = /^(anteontem|ontem)$/iu.test(ontem[1]);
      titulo = primeiro ? ontem[2] : ontem[1];
      atras = semAcento(primeiro ? ontem[1] : ontem[2]) === "ontem" ? 1 : 2;
    }
    const momento = atras ? `${addDays(today(), -atras)} ${agora().slice(11)}` : agora();
    const registrar = async () => {
      await inserir({ title: titulo, done_at: momento, spontaneous: 1 });
      limpar();
      toast(atras ? `Registrado em ${quando(momento.slice(0, 10))}` : "Registrado");
    };
    const igual = parecida(titulo, abertas(await carregarTarefas()));
    if (!igual) { await registrar(); return true; }
    openSheet({
      title: "É essa da sua lista?",
      submit: "Sim, marcar como feita",
      body: `<p>${esc(igual.title)}</p><button type="button" class="btn" data-sheet-act="outra">Não, registrar separado</button>`,
      actions: { outra: registrar },
      async onSubmit() {
        await query("UPDATE tasks SET done_at=? WHERE id=?", [momento, igual.id]);
        limpar();
        toast("Feita");
      },
    });
    return false;
  }

  const lido = form.dataset.semData ? null : lerData(texto);
  await inserir({ title: lido?.titulo || texto, planned_on: lido?.data });
  limpar();
  toast(lido ? `Planejada para ${quando(lido.data)}` : "Guardada nas pendências");
  return true;
}

// ---------- Formulários ----------

function formTarefa(t = null) {
  const cats = [...new Set([...opcoesAtivas("task_category"), ...(t?.category ? [t.category] : [])])];
  const feita = Boolean(t?.done_at);
  openSheet({
    title: t ? "Editar" : "Nova tarefa",
    submit: t ? "Salvar alterações" : "Salvar",
    body: `
      ${input({ name: "titulo", label: "Título", value: t?.title, placeholder: "Ex.: lavar o carro", autofocus: !t })}
      ${select({ name: "categoria", label: "Categoria", options: [["", "Sem categoria"], ...cats.map((c) => [c, c])], value: t?.category || "" })}
      ${feita ? input({ name: "feito", label: "Feito em", type: "datetime-local", value: t.done_at.replace(" ", "T") })
        : input({ name: "dia", label: "Data (opcional)", type: "date", value: t?.planned_on || "", hint: "Sem data, fica nas pendências." })}
      ${feita ? "" : `<label class="check-line"><input type="checkbox" name="importante"${t?.important ? " checked" : ""}><span>Importante</span></label>`}
      ${textarea({ name: "obs", label: "Observação (opcional)", value: t?.note })}
      ${t ? `<div class="sheet-section row-gap">
        ${feita ? "" : t.archived ? `<button type="button" class="btn" data-sheet-act="desarquivar">Tirar do arquivo</button>`
          : `<button type="button" class="btn" data-sheet-act="arquivar">Arquivar</button>`}
        <button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir</button></div>` : ""}`,
    actions: {
      async arquivar() { await query("UPDATE tasks SET archived=1 WHERE id=?", [t.id]); toast("Arquivada"); },
      async desarquivar() { await query("UPDATE tasks SET archived=0 WHERE id=?", [t.id]); toast("De volta à lista"); },
      async excluir() {
        if (!(await confirmar(`Excluir "${t.title}" de vez?`, { ok: "Excluir" }))) return "Nada foi excluído.";
        await query("DELETE FROM tasks WHERE id=?", [t.id]);
        toast("Excluída");
      },
    },
    async onSubmit(d) {
      const titulo = d.titulo.trim();
      if (!titulo) return "Escreva o título.";
      if (feita) {
        if (!d.feito) return "Informe quando foi feito.";
        await query("UPDATE tasks SET title=?,category=?,note=?,done_at=? WHERE id=?", [titulo, d.categoria, d.obs.trim(), d.feito.replace("T", " ").slice(0, 16), t.id]);
      } else {
        const campos = [titulo, d.categoria, d.obs.trim(), d.dia || "", d.importante ? 1 : 0];
        if (t) await query("UPDATE tasks SET title=?,category=?,note=?,planned_on=?,important=? WHERE id=?", [...campos, t.id]);
        else await query("INSERT INTO tasks(title,category,note,planned_on,important,created_at) VALUES(?,?,?,?,?,?)", [...campos, today()]);
      }
      toast("Salvo");
    },
  });
}

const planejarPara = (id, dia) => query("UPDATE tasks SET planned_on=? WHERE id=?", [dia, id]);

function formPlanejar(t) {
  const marcar = (dia, aviso) => async () => { await planejarPara(t.id, dia); toast(aviso); };
  openSheet({
    title: t.title,
    submit: "Planejar nesta data",
    body: `
      <div class="row-gap">
        <button type="button" class="btn" data-sheet-act="hoje">Hoje</button>
        <button type="button" class="btn" data-sheet-act="amanha">Amanhã</button>
        ${t.planned_on ? `<button type="button" class="btn" data-sheet-act="soltar">Sem data</button>` : ""}
      </div>
      ${input({ name: "dia", label: "Ou escolha o dia", type: "date", value: t.planned_on > today() ? t.planned_on : "" })}`,
    actions: {
      hoje: marcar(today(), "Planejada para hoje"),
      amanha: marcar(addDays(today(), 1), "Planejada para amanhã"),
      soltar: marcar("", "Voltou para as pendências"),
    },
    async onSubmit(d) {
      if (!d.dia) return "Escolha um dia.";
      await planejarPara(t.id, d.dia);
      toast(`Planejada para ${quando(d.dia)}`);
    },
  });
}

// ---------- Linhas ----------

/** One task row. Spontaneous records have no checkbox: they were born done. */
export function linhaTarefa(t, { data = false } = {}) {
  const feita = Boolean(t.done_at);
  const info = [feita ? t.done_at.slice(11) : data && t.planned_on && maiuscula(quando(t.planned_on)), t.category,
    feita && (t.spontaneous ? "registro" : "tarefa"), t.note].filter(Boolean).join(" · ");
  const marca = t.spontaneous
    ? `<span class="list-icon">${icone(iconeCategoria(t.category))}</span>`
    : `<button class="check${feita ? " on" : ""}" data-act="${feita ? "reabrir" : "concluir"}" data-id="${t.id}"
        aria-pressed="${feita}" aria-label="${feita ? "Desmarcar" : "Concluir"} ${esc(t.title)}">${icone("check")}</button>`;
  return `<div class="list-item tarefa">${marca}
    <button class="list-main plain-btn" data-act="editarTarefa" data-id="${t.id}">
      <strong>${t.important && !feita ? icone("estrela", "ic-inline") : ""}${esc(t.title)}</strong>${info ? `<small>${esc(info)}</small>` : ""}</button>
    ${feita || t.archived ? "" : `<button class="icon-btn" data-act="planejar" data-id="${t.id}" aria-label="Planejar ${esc(t.title)}">${icone("calendario")}</button>`}
  </div>`;
}

const lista = (itens, opcoes) => `<div class="list">${itens.map((t) => linhaTarefa(t, opcoes)).join("")}</div>`;

// ---------- Telas ----------

function telaHoje() {
  const hoje = today();
  const doDia = paraHoje(tarefas), atrasadas = ficaram(tarefas), feitas = feitasEm(tarefas, hoje);
  const proximas = abertas(tarefas).filter((t) => t.planned_on > hoje).sort((a, b) => a.planned_on.localeCompare(b.planned_on));
  return `
    ${caixa()}
    ${atrasadas.length ? `${sectionTitle("Ficaram")}<div class="list">${atrasadas.map((t) => `${linhaTarefa(t, { data: true })}
      <div class="ficou-acoes">
        <button class="btn small" data-act="trazer" data-id="${t.id}">Hoje</button>
        <button class="btn small ghost" data-act="planejar" data-id="${t.id}">Outro dia</button>
        <button class="btn small ghost" data-act="soltar" data-id="${t.id}">Soltar</button></div>`).join("")}</div>` : ""}
    ${sectionTitle("Para hoje", feitas.length ? `<span class="muted small">${feitas.length} feita${feitas.length > 1 ? "s" : ""}</span>` : "")}
    ${doDia.length ? lista(doDia) : `<p class="muted">Nada planejado para hoje.</p>`}
    ${feitas.length ? `${sectionTitle("Feito hoje")}${lista([...feitas].sort((a, b) => b.done_at.localeCompare(a.done_at)))}` : ""}
    ${proximas.length ? `${sectionTitle("Próximos dias")}${lista(proximas, { data: true })}` : ""}`;
}

function filtros(base) {
  const cats = [...new Set(base.map((t) => t.category).filter(Boolean))].sort();
  for (const c of state.categorias) if (!cats.includes(c) || cats.length < 2) state.categorias.delete(c);
  return `${base.length > 5 || state.busca ? `<label class="search">${icone("busca")}
      <input type="search" data-input="busca" value="${esc(state.busca)}" placeholder="Buscar" aria-label="Buscar"></label>` : ""}
    ${cats.length > 1 ? `<div class="chips">${cats.map((c) => `<button class="chip${state.categorias.has(c) ? " on" : ""}" data-act="categoria" data-v="${esc(c)}">${icone(iconeCategoria(c))}${esc(c)}</button>`).join("")}</div>` : ""}`;
}

function filtrar(itens) {
  const busca = semAcento(state.busca.trim());
  return itens.filter((t) => (!state.categorias.size || state.categorias.has(t.category))
    && (!busca || semAcento(`${t.title} ${t.note} ${t.category}`).includes(busca)));
}

function corpoPendencias() {
  const itens = filtrar(pendencias(tarefas));
  const arquivadas = tarefas.filter((t) => t.archived && !t.done_at);
  return `${itens.length ? lista(itens)
    : state.busca || state.categorias.size ? empty("busca", "Nada encontrado com esse filtro.")
      : empty("folha", "Nenhuma pendência. O que você anotar sem data aparece aqui.")}
    ${arquivadas.length ? `<details class="mais"><summary>Arquivadas (${arquivadas.length})</summary>${lista(arquivadas)}</details>` : ""}`;
}

function corpoFeito() {
  const itens = filtrar(tarefas.filter((t) => t.done_at)).sort((a, b) => b.done_at.localeCompare(a.done_at) || b.id - a.id);
  if (!itens.length) return empty("check-circulo", state.busca || state.categorias.size ? "Nada encontrado com esse filtro." : "O que você concluir ou registrar aparece aqui.");
  const mes = monthOf(today());
  const noMes = itens.filter((t) => monthOf(t.done_at) === mes).length;
  const porDia = {};
  for (const t of itens) (porDia[t.done_at.slice(0, 10)] ||= []).push(t);
  const titulo = (dia) => (dia === today() || dia === addDays(today(), -1) ? maiuscula(quando(dia))
    : `${maiuscula(DIAS_NOME[weekday(dia)])}, ${Number(dia.slice(8))} de ${MESES[Number(dia.slice(5, 7)) - 1]}`);
  return `<p class="muted"><strong class="num destaque">${noMes}</strong> em ${MESES[Number(mes.slice(5, 7)) - 1]}${state.busca && itens.length !== noMes ? ` · ${itens.length} ao todo` : ""}</p>
    ${Object.entries(porDia).map(([dia, ts]) => `${sectionTitle(titulo(dia))}${lista(ts)}`).join("")}`;
}

const redesenhar = () => { document.getElementById("tarefas").innerHTML = aba === "feito" ? corpoFeito() : corpoPendencias(); };

const tocar = async (sql, args, aviso) => {
  await query(sql, args);
  if (aviso) toast(aviso);
  await app.refresh();
};

/** Actions of a task row, shared with the home page. */
export const acoesTarefa = {
  concluir: (el) => tocar("UPDATE tasks SET done_at=? WHERE id=?", [agora(), Number(el.dataset.id)], "Feita"),
  reabrir: (el) => tocar("UPDATE tasks SET done_at='' WHERE id=?", [Number(el.dataset.id)], "Voltou para a lista"),
  editarTarefa: (el) => formTarefa(porId(el.dataset.id)),
  planejar: (el) => formPlanejar(porId(el.dataset.id)),
  semData,
};

/** The home page loads the tasks itself and hands them over to the row actions. */
export const usarTarefas = (lista) => { tarefas = lista; };

export default {
  title: "Maré",

  async render(sub) {
    tarefas = await carregarTarefas();
    const nova = ["pendencias", "compras", "feito"].includes(sub) ? sub : "hoje";
    if (nova !== aba) { state.busca = ""; state.categorias.clear(); }
    aba = nova;
    const n = pendencias(tarefas).length;
    const abas = [["hoje", "Hoje"], ["pendencias", n ? `Pendências (${n})` : "Pendências"], ["compras", "Compras"], ["feito", "Feito"]];
    if (aba === "compras") return { html: segTabs("meudia", abas, aba) + (await telaCompras()), fab: { label: "Nova compra", act: "novaCompra" } };
    const corpo = aba === "hoje" ? telaHoje()
      : `${filtros(aba === "feito" ? tarefas.filter((t) => t.done_at) : pendencias(tarefas))}
         <div id="tarefas">${aba === "feito" ? corpoFeito() : corpoPendencias()}</div>`;
    return { html: segTabs("meudia", abas, aba) + corpo, fab: { label: "Nova tarefa", act: "novaTarefa" } };
  },

  inputs: {
    previa,
    busca(el) { state.busca = el.value; redesenhar(); },
  },

  submits: {
    async caixa(form, botao) {
      if (await salvarCaixa(form, botao)) await app.refresh();
    },
    compra: adicionarCompra,
  },

  actions: {
    ...acoesTarefa,
    ...acoesCompras,
    novaTarefa: () => formTarefa(),
    trazer: (el) => tocar("UPDATE tasks SET planned_on=? WHERE id=?", [today(), Number(el.dataset.id)], "Trazida para hoje"),
    soltar: (el) => tocar("UPDATE tasks SET planned_on='' WHERE id=?", [Number(el.dataset.id)], "Voltou para as pendências"),
    categoria(el) {
      const v = el.dataset.v;
      state.categorias.has(v) ? state.categorias.delete(v) : state.categorias.add(v);
      el.classList.toggle("on");
      redesenhar();
    },
  },
};
