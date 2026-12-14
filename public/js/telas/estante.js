// Estante: livros, filmes, séries e música. Os itens são os mesmos das Curiosidades (tabela notes).
import { batch, query } from "../api.js";
import { formProgresso, lados, PRATELEIRAS, prateleiraDe, temProgresso, textoProgresso, tipoDaPrateleira } from "../acervo.js";
import { dataBR, daysBetween, today } from "../datas.js";
import { icone } from "../icones.js";
import { app, empty, esc, input, openSheet, progress, sectionTitle, segTabs, select, textarea, toast } from "../ui.js";

let aba = "livros";
let itens = [];
let metas = [];

const porId = (el) => itens.find((n) => n.id === Number(el.dataset.id));
const anoAtual = () => Number(today().slice(0, 4));
const metaDe = (k, ano) => metas.find((m) => m.kind === PRATELEIRAS[k].icone && m.year === ano)?.target || 0;
const feitosNoAno = (lista, ano) => lista.filter((n) => n.done && (n.done_on || n.created_at).startsWith(String(ano))).length;

/** One plain sentence about the pace needed; no red, no "behind". */
export function frasePace(falta, dias, p) {
  if (falta <= 0) return "Meta cumprida.";
  if (falta === 1) return `Falta ${p.um.toLowerCase()}, em ${dias} dia${dias === 1 ? "" : "s"}.`;
  const cada = Math.floor(dias / falta);
  if (cada >= 14) return `${p.um} a cada ${Math.floor(cada / 7)} semanas fecha a meta.`;
  if (cada >= 2) return `${p.um} a cada ${cada} dias fecha a meta.`;
  return `Faltam ${falta} em ${dias} dia${dias === 1 ? "" : "s"}.`;
}

function cartaoMeta(lista) {
  const p = PRATELEIRAS[aba];
  if (!p.meta) return "";
  const ano = anoAtual(), meta = metaDe(aba, ano), proxima = metaDe(aba, ano + 1);
  const botao = (texto) => `<button class="btn small ghost" data-act="meta">${texto}</button>`;
  if (meta) {
    const feitos = feitosNoAno(lista, ano);
    const frase = frasePace(meta - feitos, daysBetween(today(), `${ano}-12-31`) + 1, p);
    return `<div class="card stack"><div class="card-head"><div class="card-title">${ano}: ${feitos} de ${meta} ${meta === 1 ? p.nome : p.nomes}</div>${botao("Editar")}</div>
      ${progress(feitos / meta, frase)}</div>`;
  }
  if (proxima) {
    return `<div class="card"><div class="card-head"><div><div class="card-title">Meta de ${ano + 1}: ${proxima} ${proxima === 1 ? p.nome : p.nomes}</div>
      <span class="muted small">Começa a contar em janeiro. ${frasePace(proxima, 365, p)}</span></div>${botao("Editar")}</div></div>`;
  }
  return `<div class="sem-meta">${botao("Definir meta do ano")}</div>`;
}

function linha(n) {
  const info = [n.who, n.done && `em ${dataBR(n.done_on || n.created_at)}`, !n.done && textoProgresso(n)].filter(Boolean).join(" · ");
  return `<a class="list-item" href="#/pesquisar/item-${n.id}">
    <span class="list-icon">${icone(PRATELEIRAS[aba].icone)}</span>
    <span class="list-main"><strong>${esc(n.title)}</strong>${info ? `<small>${esc(info)}</small>` : ""}</span>
    ${n.done && n.rating ? `<span class="rating" aria-label="${n.rating} de 5">${icone("estrela").repeat(n.rating)}</span>` : `<span class="muted" aria-hidden="true">›</span>`}</a>`;
}

function emAndamento(n) {
  const progresso = textoProgresso(n);
  const serie = prateleiraDe(n.kind) === "series";
  return `<div class="card stack">
    <a class="titulo-item" href="#/pesquisar/item-${n.id}"><strong class="note-title">${esc(n.title)}</strong>${n.who ? `<span class="muted small">${esc(n.who)}</span>` : ""}</a>
    ${n.pages ? progress(n.page / n.pages, progresso) : progresso ? `<span class="muted small">${esc(progresso)}</span>` : ""}
    ${temProgresso(n) ? `<div class="row-gap">
      ${serie ? `<button class="btn small" data-act="proximoEp" data-id="${n.id}">${icone("mais")}Vi mais um episódio</button>` : ""}
      <button class="btn small${serie ? " ghost" : ""}" data-act="progresso" data-id="${n.id}">${serie ? "Ajustar" : "Atualizar página"}</button></div>` : ""}</div>`;
}

function corpo() {
  const p = PRATELEIRAS[aba];
  const lista = itens.filter((n) => prateleiraDe(n.kind) === aba);
  const fazendo = p.fazendo ? lista.filter((n) => !n.done && n.started) : [];
  const fila = lista.filter((n) => !n.done && (!n.started || !p.fazendo));
  const feitos = lista.filter((n) => n.done).sort((a, b) => (b.done_on || b.created_at).localeCompare(a.done_on || a.created_at) || b.id - a.id);

  return `
    ${cartaoMeta(lista)}
    <form class="quick" data-submit="adicionar">
      <input name="titulo" placeholder="${p.novo}" aria-label="${p.novo}" autocomplete="off" enterkeyhint="done">
      <button class="btn primary" type="submit">Adicionar</button></form>
    ${fazendo.length ? `${sectionTitle(p.fazendo)}<div class="stack">${fazendo.map(emAndamento).join("")}</div>` : ""}
    ${fila.length ? `${sectionTitle(`${p.quero} (${fila.length})`, fila.length > 1 ? `<button class="btn small ghost" data-act="sortear">Escolher um pra mim</button>` : "")}
      <div class="list">${fila.map(linha).join("")}</div>` : ""}
    ${feitos.length ? `${sectionTitle(`${p.feito} (${feitos.length})`)}<div class="list">${feitos.map(linha).join("")}</div>` : ""}
    ${lista.length ? "" : empty(p.icone, `Nenhum ${p.nome} ainda. Anote na linha acima o que você quer ${aba === "livros" ? "ler" : aba === "musica" ? "ouvir" : "ver"}.`)}`;
}

function formAdicionar() {
  const p = PRATELEIRAS[aba];
  openSheet({
    title: `Adicionar: ${p.nome}`,
    body: `
      ${input({ name: "titulo", label: "Título", autofocus: true })}
      ${input({ name: "quem", label: `${p.quem} (opcional)` })}
      ${aba === "livros" ? input({ name: "paginas", label: "Total de páginas (opcional)", type: "number", min: 0, inputmode: "numeric" }) : ""}
      ${input({ name: "tags", label: "Temas, separados por vírgula (opcional)" })}
      ${textarea({ name: "detalhes", label: "Quem indicou, por que quer… (opcional)" })}`,
    async onSubmit(d) {
      if (!d.titulo.trim()) return "Escreva o título.";
      await inserir(d.titulo, { who: d.quem, pages: parseInt(d.paginas, 10) || 0, tags: d.tags, body: d.detalhes });
      toast("Adicionado");
    },
  });
}

async function inserir(titulo, { who = "", pages = 0, tags = "", body = "" } = {}) {
  const tipo = tipoDaPrateleira(aba);
  if (!tipo) throw new Error(`Crie em Cadastros um tipo com o ícone de ${PRATELEIRAS[aba].nome}.`);
  await query("INSERT INTO notes(kind,title,who,pages,tags,body,created_at) VALUES(?,?,?,?,?,?,?)", [tipo, titulo.trim(), who.trim(), pages, tags.trim(), body.trim(), today()]);
}

function formMeta() {
  const p = PRATELEIRAS[aba];
  const ano = anoAtual();
  // Em dezembro, a meta mais útil é a do ano que vem.
  const padrao = metaDe(aba, ano) || today().slice(5, 7) !== "12" ? ano : ano + 1;
  openSheet({
    title: `Meta de ${p.nomes}`,
    submit: "Salvar meta",
    body: `
      ${select({ name: "ano", label: "Ano", options: [[ano, ano], [ano + 1, ano + 1]], value: padrao })}
      ${input({ name: "total", label: `Quantos ${p.nomes} nesse ano?`, type: "number", min: 0, inputmode: "numeric", value: metaDe(aba, padrao) || "", hint: "Deixe 0 para ficar sem meta." })}`,
    async onSubmit(d) {
      const total = Math.max(0, parseInt(d.total, 10) || 0), escolhido = Number(d.ano);
      if (total) await query("INSERT INTO goals(kind,year,target) VALUES(?,?,?) ON CONFLICT(kind,year) DO UPDATE SET target=excluded.target", [p.icone, escolhido, total]);
      else await query("DELETE FROM goals WHERE kind=? AND year=?", [p.icone, escolhido]);
      toast(total ? "Meta salva" : "Sem meta");
    },
  });
}

function sortear() {
  const p = PRATELEIRAS[aba];
  const fila = itens.filter((n) => prateleiraDe(n.kind) === aba && !n.done && (!n.started || !p.fazendo));
  let atual = Math.floor(Math.random() * fila.length);
  const texto = () => `<strong class="note-title">${esc(fila[atual].title)}</strong>${fila[atual].who ? `<br><span class="muted">${esc(fila[atual].who)}</span>` : ""}`;
  openSheet({
    title: "Que tal este?",
    submit: p.fazendo ? "Começar este" : "Vou ouvir este",
    body: `<p data-sorteado>${texto()}</p><button type="button" class="btn" data-outro>Outro</button>`,
    onReady(dlg) {
      dlg.querySelector("[data-outro]").addEventListener("click", () => {
        atual = (atual + 1 + Math.floor(Math.random() * (fila.length - 1))) % fila.length;
        dlg.querySelector("[data-sorteado]").innerHTML = texto();
      });
    },
    async onSubmit() {
      if (p.fazendo) await query("UPDATE notes SET started=1 WHERE id=?", [fila[atual].id]);
      else location.hash = `#/pesquisar/item-${fila[atual].id}`;
      toast(p.fazendo ? `${p.fazendo}: ${fila[atual].title}` : "Boa escuta");
    },
  });
}

export default {
  title: "Acervo",

  async render(sub) {
    aba = PRATELEIRAS[sub] ? sub : "livros";
    [itens, metas] = await batch([["SELECT * FROM notes ORDER BY id DESC"], ["SELECT * FROM goals"]]);
    return {
      fab: { label: "Adicionar com detalhes", act: "novo" },
      html: `${lados("estante")}${segTabs("estante", Object.entries(PRATELEIRAS).map(([k, p]) => [k, p.aba]), aba)}${corpo()}`,
    };
  },

  submits: {
    async adicionar(form) {
      const titulo = form.elements.titulo.value.trim();
      if (!titulo) return;
      await inserir(titulo);
      form.reset();
      toast("Adicionado");
      await app.refresh();
    },
  },

  actions: {
    novo: () => formAdicionar(),
    meta: () => formMeta(),
    sortear: () => sortear(),
    progresso: (el) => formProgresso(porId(el)),
    async proximoEp(el) {
      const n = porId(el);
      await query("UPDATE notes SET season=?,episode=episode+1 WHERE id=?", [n.season || 1, n.id]);
      toast(`Episódio ${(n.episode || 0) + 1}`);
      await app.refresh();
    },
  },
};
