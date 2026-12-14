// Axé: fichas de Orixás e guias, orações e pontos, e estudos. Fica separado do resto do Acervo
// (tabelas próprias), então não aparece no Caderno nem no "Relembrar" do Início.
import { batch, query } from "../api.js";
import { lados } from "../acervo.js";
import { dataBR, today } from "../datas.js";
import { icone } from "../icones.js";
import { app, badge, confirmar, empty, esc, input, openSheet, row2, sectionTitle, segTabs, select, textarea, toast } from "../ui.js";

const ABAS = { fichas: "Orixás e guias", oracoes: "Orações", estudos: "Estudos" };
const SECOES = { fichas: "ficha", oracoes: "oracao", estudos: "estudo" };
const TIPOS = { ficha: ["Orixá", "Guia ou linha"], oracao: ["Oração", "Ponto"] };
const CAMPOS_FICHA = [["greeting", "Saudação"], ["colors", "Cores"], ["day", "Dia"], ["element", "Elemento"], ["herbs", "Ervas"]];
let itens = [];
let anotacoes = [];
let aba = "fichas";

const porId = (id) => itens.find((i) => i.id === Number(id));
const fichas = () => itens.filter((i) => i.section === "ficha").sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
const abaDe = (i) => Object.keys(SECOES).find((k) => SECOES[k] === i.section);
const iconeDe = (i) => (i.section === "ficha" ? "brilho" : i.kind === "Ponto" ? "musica" : i.section === "oracao" ? "folha" : "busca");

// ---------- Formulários ----------

function formItem(secao, item = null) {
  const nomes = { ficha: "ficha", oracao: "oração ou ponto", estudo: "estudo" };
  const paraQuem = [["", "Sem ficha"], ...fichas().map((f) => [f.id, f.title])];
  openSheet({
    title: item ? "Editar" : `Nova ${secao === "estudo" ? "dúvida" : nomes[secao]}`,
    submit: item ? "Salvar alterações" : "Salvar",
    body: `
      ${input({ name: "titulo", label: secao === "ficha" ? "Nome" : secao === "oracao" ? "Título" : "O que quer estudar?", value: item?.title, autofocus: !item })}
      ${TIPOS[secao] ? select({ name: "tipo", label: "Tipo", options: TIPOS[secao], value: item?.kind || TIPOS[secao][0] }) : ""}
      ${secao === "ficha" ? `${row2(input({ name: "greeting", label: "Saudação", value: item?.greeting }), input({ name: "colors", label: "Cores", value: item?.colors }))}
        ${row2(input({ name: "day", label: "Dia", value: item?.day }), input({ name: "element", label: "Elemento", value: item?.element }))}
        ${input({ name: "herbs", label: "Ervas", value: item?.herbs })}` : ""}
      ${secao === "oracao" ? select({ name: "ficha", label: "Para quem (opcional)", options: paraQuem, value: item?.ficha_id || "" }) : ""}
      ${textarea({ name: "texto", label: secao === "oracao" ? "Letra ou texto" : secao === "ficha" ? "Sobre" : "Contexto", value: item?.body })}
      ${input({ name: "fonte", label: "Onde aprendi (opcional)", value: item?.source, placeholder: "Ex.: na casa, livro, com alguém" })}
      ${item ? `<div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir</button></div>` : ""}`,
    actions: {
      async excluir() {
        if (!(await confirmar(`Excluir "${item.title}"${item.section === "oracao" ? "" : " e as anotações"}?`, { ok: "Excluir" }))) return "Nada foi excluído.";
        await batch([["DELETE FROM axe_notes WHERE item_id=?", [item.id]], ["UPDATE axe SET ficha_id=NULL WHERE ficha_id=?", [item.id]], ["DELETE FROM axe WHERE id=?", [item.id]]]);
        toast("Excluído");
        location.hash = `#/axe/${abaDe(item)}`;
      },
    },
    async onSubmit(d) {
      const titulo = d.titulo.trim();
      if (!titulo) return "Escreva o nome ou título.";
      const t = (v) => (v || "").trim();
      const campos = [titulo, d.tipo || "", t(d.greeting), t(d.colors), t(d.day), t(d.element), t(d.herbs), t(d.texto), t(d.fonte), Number(d.ficha) || null];
      if (item) await query("UPDATE axe SET title=?,kind=?,greeting=?,colors=?,day=?,element=?,herbs=?,body=?,source=?,ficha_id=? WHERE id=?", [...campos, item.id]);
      else await query("INSERT INTO axe(title,kind,greeting,colors,day,element,herbs,body,source,ficha_id,section,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", [...campos, secao, today()]);
      toast("Salvo");
    },
  });
}

function formAnotacao(a) {
  openSheet({
    title: `Anotação de ${dataBR(a.written_on)}`,
    submit: "Salvar alterações",
    body: `${textarea({ name: "texto", label: "Anotação", value: a.text })}
      <div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir anotação</button></div>`,
    actions: {
      async excluir() {
        if (!(await confirmar("Excluir esta anotação?", { ok: "Excluir" }))) return "Nada foi excluído.";
        await query("DELETE FROM axe_notes WHERE id=?", [a.id]);
        toast("Anotação excluída");
      },
    },
    async onSubmit(d) {
      if (!d.texto.trim()) return "Escreva a anotação, ou exclua.";
      await query("UPDATE axe_notes SET text=? WHERE id=?", [d.texto.trim(), a.id]);
      toast("Salvo");
    },
  });
}

// ---------- Telas ----------

const linha = (i, sub = "") => `<a class="list-item" href="#/axe/item-${i.id}"><span class="list-icon">${icone(iconeDe(i))}</span>
  <span class="list-main"><strong>${i.favorite ? icone("estrela", "ic-inline") : ""}${esc(i.title)}</strong>${sub ? `<small>${esc(sub)}</small>` : ""}</span>
  <span class="muted" aria-hidden="true">›</span></a>`;
const lista = (xs, sub) => `<div class="list">${xs.map((i) => linha(i, sub?.(i))).join("")}</div>`;

function corpo() {
  if (aba === "fichas") {
    const todas = fichas();
    if (!todas.length) return empty("brilho", "Crie uma ficha para cada Orixá ou guia e anote o que aprender na sua casa.", `<button class="btn primary" data-act="novo">Nova ficha</button>`);
    return TIPOS.ficha.map((t) => {
      const grupo = todas.filter((f) => f.kind === t);
      return grupo.length ? `${sectionTitle(t === "Orixá" ? "Orixás" : "Guias e linhas")}${lista(grupo, (f) => [f.colors, f.day].filter(Boolean).join(" · "))}` : "";
    }).join("");
  }
  if (aba === "oracoes") {
    const todas = itens.filter((i) => i.section === "oracao").sort((a, b) => b.favorite - a.favorite || a.title.localeCompare(b.title, "pt-BR"));
    if (!todas.length) return empty("folha", "Guarde aqui orações e pontos para abrir e ler com calma.", `<button class="btn primary" data-act="novo">Adicionar</button>`);
    return lista(todas, (i) => [i.kind, porId(i.ficha_id)?.title].filter(Boolean).join(" · "));
  }
  const estudos = itens.filter((i) => i.section === "estudo").sort((a, b) => b.id - a.id);
  const abertos = estudos.filter((i) => !i.done), feitos = estudos.filter((i) => i.done);
  return `<form class="quick" data-submit="estudo">
      <input name="titulo" placeholder="Estudar depois…" aria-label="Estudar depois" autocomplete="off" enterkeyhint="done">
      <button class="btn primary" type="submit">Anotar</button></form>
    ${abertos.length ? lista(abertos, (i) => `Anotado em ${dataBR(i.created_at)}`) : empty("busca", "Nenhuma dúvida na fila.")}
    ${feitos.length ? `${sectionTitle("Aprendi")}${lista(feitos)}` : ""}`;
}

function telaItem(i) {
  const minhas = anotacoes.filter((a) => a.item_id === i.id);
  const ligadas = itens.filter((x) => x.ficha_id === i.id);
  const ficha = porId(i.ficha_id);
  return `
    <a class="btn small ghost voltar" href="#/axe/${abaDe(i)}">${icone("esquerda")}${ABAS[abaDe(i)]}</a>
    <div class="card stack">
      <div class="card-head"><div class="note-title">${esc(i.title)}</div>
        <div class="row-gap">
          ${i.section === "oracao" ? `<button class="icon-btn${i.favorite ? " on" : ""}" data-act="favoritar" data-id="${i.id}" aria-pressed="${Boolean(i.favorite)}" aria-label="Favorita">${icone("estrela")}</button>` : ""}
          <button class="icon-btn" data-act="editar" data-id="${i.id}" aria-label="Editar">${icone("editar")}</button></div></div>
      ${i.kind || ficha ? `<div class="row-gap">${i.kind ? badge(i.kind) : ""}${ficha ? `<a href="#/axe/item-${ficha.id}">${badge(ficha.title, "green")}</a>` : ""}</div>` : ""}
      ${i.section === "ficha" ? `<dl class="ficha">${CAMPOS_FICHA.filter(([k]) => i[k]).map(([k, r]) => `<dt>${r}</dt><dd>${esc(i[k])}</dd>`).join("")}</dl>` : ""}
      ${i.body ? `<div class="note-body${i.section === "oracao" ? " leitura" : ""}">${esc(i.body)}</div>` : ""}
      ${i.source ? `<span class="muted small">Onde aprendi: ${esc(i.source)}</span>` : ""}
      ${i.section === "estudo" ? `<div><button class="btn small${i.done ? "" : " primary"}" data-act="aprendi" data-id="${i.id}">${icone(i.done ? "voltar" : "check")}${i.done ? "Reabrir" : "Aprendi"}</button></div>` : ""}
    </div>
    ${ligadas.length ? `${sectionTitle("Orações e pontos")}${lista(ligadas, (x) => x.kind)}` : ""}
    ${i.section === "oracao" ? "" : `${sectionTitle("Anotações")}
      <form class="stack" data-submit="anotar">
        <textarea name="texto" rows="3" placeholder="O que você aprendeu?" aria-label="Nova anotação"></textarea>
        <button class="btn" type="submit">Guardar anotação</button></form>
      ${minhas.length ? `<div class="list">${minhas.map((a) => `<button class="list-item" data-act="editarAnotacao" data-id="${a.id}">
        <span class="list-main"><small>${dataBR(a.written_on)}</small><span class="note-body">${esc(a.text)}</span></span></button>`).join("")}</div>` : ""}`}`;
}

const aberto = () => porId(location.hash.split("item-")[1]);

export default {
  title: "Acervo",

  async render(sub) {
    [itens, anotacoes] = await batch([["SELECT * FROM axe"], ["SELECT * FROM axe_notes ORDER BY written_on DESC, id DESC"]]);
    if (sub.startsWith("item-")) {
      const i = porId(sub.slice(5));
      return i ? telaItem(i) : empty("brilho", "Esse item não existe mais.", `<a class="btn" href="#/axe">Voltar</a>`);
    }
    aba = ABAS[sub] ? sub : "fichas";
    return { html: `${lados("axe")}${segTabs("axe", Object.entries(ABAS), aba)}${corpo()}`, fab: { label: "Adicionar", act: "novo" } };
  },

  submits: {
    async estudo(form) {
      const titulo = form.elements.titulo.value.trim();
      if (!titulo) return;
      await query("INSERT INTO axe(section,title,created_at) VALUES('estudo',?,?)", [titulo, today()]);
      form.reset();
      toast("Anotado");
      await app.refresh();
    },
    async anotar(form) {
      const texto = form.elements.texto.value.trim();
      if (!texto) return;
      await query("INSERT INTO axe_notes(item_id,written_on,text) VALUES(?,?,?)", [aberto().id, today(), texto]);
      form.reset();
      toast("Anotação guardada");
      await app.refresh();
    },
  },

  actions: {
    novo: () => formItem(SECOES[aba]),
    editar: (el) => formItem(porId(el.dataset.id).section, porId(el.dataset.id)),
    editarAnotacao: (el) => formAnotacao(anotacoes.find((a) => a.id === Number(el.dataset.id))),
    async favoritar(el) {
      await query("UPDATE axe SET favorite=1-favorite WHERE id=?", [Number(el.dataset.id)]);
      await app.refresh();
    },
    async aprendi(el) {
      await query("UPDATE axe SET done=1-done WHERE id=?", [Number(el.dataset.id)]);
      await app.refresh();
    },
  },
};
