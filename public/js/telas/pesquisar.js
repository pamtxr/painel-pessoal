// Pesquisar: anotar na hora, pesquisar depois e guardar o que aprendeu.
import { batch, query } from "../api.js";
import { formProgresso, lados, PRATELEIRAS, prateleiraDe, temProgresso, textoProgresso, tipoCuriosidade } from "../acervo.js";
import { emojiDe, opcoesAtivas } from "../db.js";
import { dataBR, diaMes, nomeMes, today } from "../datas.js";
import { icone } from "../icones.js";
import { app, badge, confirmar, empty, esc, input, openSheet, sectionTitle, segTabs, select, textarea, toast } from "../ui.js";

const ABAS = { pendentes: "Para ver", andamento: "Andamento", historico: "Aprendi", caderno: "Caderno" };
const state = { tipos: new Set(), temas: new Set(), busca: "" };
let notas = [];
let anotacoes = [];
let aba = "pendentes";

const iconeDoTipo = (t) => emojiDe("note_kind", t);
const situacao = (n) => (n.done ? "historico" : n.started ? "andamento" : "pendentes");
const temasDe = (n) => String(n.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
const semAcento = (s) => String(s).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const porId = (id) => notas.find((n) => n.id === Number(id));
const curiosidades = () => notas.filter((n) => !prateleiraDe(n.kind));
const anotacoesDe = (id) => anotacoes.filter((a) => a.note_id === id);

function linkSeguro(url) {
  let u = url.trim();
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  return u;
}

async function carregar() {
  [notas, anotacoes] = await batch([
    ["SELECT * FROM notes ORDER BY id DESC"],
    ["SELECT * FROM note_entries ORDER BY written_on DESC, id DESC"],
  ]);
}

// ---------- Anotar rápido (usado aqui e no Início) ----------

export const capturaRapida = () => `<form class="quick" data-submit="rapida">
  <input name="titulo" placeholder="Pesquisar depois…" aria-label="Anotar para pesquisar depois" autocomplete="off" enterkeyhint="done">
  <button class="btn primary" type="submit">Anotar</button></form>`;

/** Saves what was typed with the first type; the rest can be filled in later. */
export async function salvarRapida(form, origem = null) {
  const titulo = form.elements.titulo.value.trim();
  if (!titulo) return false;
  const tipo = tipoCuriosidade();
  await query("INSERT INTO notes(kind,title,tags,parent_id,created_at) VALUES(?,?,?,?,?)", [tipo, titulo, origem?.tags || "", origem?.id || null, today()]);
  form.reset();
  toast(origem ? "Anotado em Para ver" : "Anotado");
  return true;
}

/** An old note to read again (one per day), or "" if nothing is a week old yet. */
export function relembrar(linhas) {
  if (!linhas.length) return "";
  const a = linhas[Math.floor(Date.parse(today()) / 86400000) % linhas.length];
  return `<a class="tile wide lembrete" href="#/pesquisar/item-${a.note_id}"><span class="tile-label">Relembrar</span>
    <span class="trecho">${esc(a.text)}</span><span class="tile-sub">${esc(a.title)}, ${dataBR(a.written_on)}</span></a>`;
}

// ---------- Formulários ----------

const estrelas = (value) => `<div class="field"><span class="field-label">Sua nota (opcional)</span><div class="stars">
  ${[5, 4, 3, 2, 1].map((n) => `<input type="radio" id="nota${n}" name="nota" value="${n}"${value === n ? " checked" : ""}><label for="nota${n}" title="${n} estrela(s)">${icone("estrela")}</label>`).join("")}
  </div></div>`;

function formNota(n = null) {
  const tipos = [...new Set([...(n ? [n.kind] : [tipoCuriosidade()]), ...opcoesAtivas("note_kind")])];
  openSheet({
    title: n ? "Editar" : "Adicionar",
    submit: n ? "Salvar alterações" : "Salvar",
    body: `
      ${input({ name: "titulo", label: "O que você quer pesquisar?", value: n?.title, placeholder: "Ex.: como funciona o CDB, Duna", autofocus: !n })}
      ${select({ name: "tipo", label: "Tipo", options: tipos, value: n?.kind || tipos[0] })}
      <details class="mais"${n && (n.who || n.url || n.tags || n.body) ? " open" : ""}><summary>Mais detalhes</summary>
        ${input({ name: "quem", label: "Autor, diretor ou quem falou", value: n?.who })}
        ${input({ name: "link", label: "Link", value: n?.url, inputmode: "url", placeholder: "https://…" })}
        ${input({ name: "tags", label: "Temas, separados por vírgula", value: n?.tags, placeholder: "finanças, história" })}
        ${textarea({ name: "detalhes", label: "Contexto", value: n?.body, placeholder: "Onde ouviu, por que ficou a curiosidade…" })}
      </details>
      ${n?.done ? estrelas(n.rating) : ""}
      ${n ? `<div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir</button></div>` : ""}`,
    actions: {
      async excluir() {
        if (!(await confirmar(`Excluir "${n.title}" e as anotações dele? Isso não pode ser desfeito.`, { ok: "Excluir" }))) return "Nada foi excluído.";
        await batch([
          ["DELETE FROM note_entries WHERE note_id=?", [n.id]],
          ["UPDATE notes SET parent_id=NULL WHERE parent_id=?", [n.id]],
          ["DELETE FROM notes WHERE id=?", [n.id]],
        ]);
        toast("Excluído");
        location.hash = `#/pesquisar/${situacao(n)}`;
      },
    },
    async onSubmit(d) {
      const titulo = d.titulo.trim();
      if (!titulo) return "Escreva o que você quer pesquisar.";
      if (!d.tipo) return "Cadastre um tipo em Cadastros (no topo da tela).";
      const campos = [d.tipo, titulo, d.quem.trim(), d.link.trim(), d.tags.trim(), d.detalhes.trim()];
      if (!n) await query("INSERT INTO notes(kind,title,who,url,tags,body,created_at) VALUES(?,?,?,?,?,?,?)", [...campos, today()]);
      else await query("UPDATE notes SET kind=?,title=?,who=?,url=?,tags=?,body=?,rating=? WHERE id=?", [...campos, n.done ? (d.nota ? Number(d.nota) : null) : n.rating, n.id]);
      toast(n ? "Salvo" : "Anotado");
    },
  });
}

function formConcluir(n) {
  openSheet({
    title: `Concluir: ${n.title}`,
    submit: "Concluir",
    body: `
      ${textarea({ name: "texto", label: prateleiraDe(n.kind) ? "O que você achou? (opcional)" : "Como você explicaria isso a um amigo? (opcional)", autofocus: true })}
      ${estrelas(n.rating)}
      ${input({ name: "dia", label: "Data", type: "date", value: today() })}`,
    async onSubmit(d) {
      const dia = d.dia || today(), texto = d.texto.trim();
      await batch([
        ["UPDATE notes SET done=1,done_on=?,rating=?,page=CASE WHEN pages>0 THEN pages ELSE page END WHERE id=?", [dia, d.nota ? Number(d.nota) : null, n.id]],
        ...(texto ? [["INSERT INTO note_entries(note_id,written_on,text) VALUES(?,?,?)", [n.id, dia, texto]]] : []),
      ]);
      toast("Concluído");
    },
  });
}

function formAnotacao(a) {
  openSheet({
    title: `Anotação de ${diaMes(a.written_on)}`,
    submit: "Salvar alterações",
    body: `${textarea({ name: "texto", label: "Anotação", value: a.text })}
      <div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir anotação</button></div>`,
    actions: {
      async excluir() {
        if (!(await confirmar("Excluir esta anotação?", { ok: "Excluir" }))) return "Nada foi excluído.";
        await query("DELETE FROM note_entries WHERE id=?", [a.id]);
        toast("Anotação excluída");
      },
    },
    async onSubmit(d) {
      if (!d.texto.trim()) return "Escreva a anotação, ou exclua.";
      await query("UPDATE note_entries SET text=? WHERE id=?", [d.texto.trim(), a.id]);
      toast("Salvo");
    },
  });
}

// ---------- Telas ----------

const chips = (act, valores, marcados, comIcone) => (valores.length < 2 ? "" : `<div class="chips">${valores.map((v) =>
  `<button class="chip${marcados.has(v) ? " on" : ""}" data-act="${act}" data-v="${esc(v)}">${comIcone ? icone(iconeDoTipo(v)) : ""}${esc(v)}</button>`).join("")}</div>`);

const textoDe = (n) => semAcento([n.title, n.kind, n.who, n.tags, n.body, ...anotacoesDe(n.id).map((a) => a.text)].join(" "));

function linha(n) {
  const primeira = anotacoesDe(n.id)[0];
  const info = aba === "historico" ? `Concluído em ${dataBR(n.done_on || n.created_at)}` : `Anotado em ${dataBR(n.created_at)}`;
  return `<a class="list-item" href="#/pesquisar/item-${n.id}">
    <span class="list-icon">${icone(iconeDoTipo(n.kind))}</span>
    <span class="list-main"><strong>${esc(n.title)}</strong>
      <small>${esc([n.kind !== "Pesquisa" && n.kind, n.who, info].filter(Boolean).join(" · "))}</small>
      ${primeira && aba !== "pendentes" ? `<small class="resto">${esc(primeira.text)}</small>` : ""}</span>
    <span class="muted" aria-hidden="true">›</span></a>`;
}

function listaHtml() {
  const busca = semAcento(state.busca.trim());
  if (aba === "caderno") {
    const itens = anotacoes.filter((a) => {
      const n = porId(a.note_id);
      return n && (!state.temas.size || temasDe(n).some((t) => state.temas.has(t)))
        && (!busca || semAcento(`${a.text} ${n.title} ${n.tags}`).includes(busca));
    });
    if (!itens.length) return empty("livro", anotacoes.length ? "Nada encontrado." : "Aqui ficam juntas todas as anotações do que você pesquisou.");
    const porMes = {};
    for (const a of itens) (porMes[a.written_on.slice(0, 7)] ||= []).push(a);
    return Object.entries(porMes).map(([mes, lista]) => `${sectionTitle(nomeMes(mes).replace(/^./, (c) => c.toUpperCase()))}
      <div class="stack">${lista.map((a) => `<a class="card stack anotacao" href="#/pesquisar/item-${a.note_id}">
        <p class="note-body">${esc(a.text)}</p>
        <span class="muted small">${esc(porId(a.note_id).title)}, ${diaMes(a.written_on)}</span></a>`).join("")}</div>`).join("");
  }

  const itens = curiosidades().filter((n) => situacao(n) === aba && (!state.tipos.size || state.tipos.has(n.kind)) && (!busca || textoDe(n).includes(busca)));
  if (aba === "historico") itens.sort((a, b) => (b.done_on || b.created_at).localeCompare(a.done_on || a.created_at) || b.id - a.id);
  if (!itens.length) {
    if (busca || state.tipos.size) return empty("busca", "Nada encontrado com esse filtro.");
    if (aba === "andamento") return empty("tocar", "O que você começar a ler ou pesquisar aparece aqui.");
    if (aba === "historico") return empty("marcador", "O que você concluir aparece aqui.");
    return empty("busca", "Nada na fila. Ouviu ou leu algo curioso? Anote na linha acima.");
  }
  return `<div class="list">${itens.map(linha).join("")}</div>`;
}

function telaLista() {
  const conta = (k) => curiosidades().filter((n) => situacao(n) === k).length;
  const rotulo = (k) => ((k !== "pendentes" && k !== "andamento") || !conta(k) ? ABAS[k] : `${ABAS[k]} (${conta(k)})`);
  const daAba = curiosidades().filter((n) => situacao(n) === aba);
  const tipos = [...new Set(daAba.map((n) => n.kind))];
  const temas = [...new Set(anotacoes.flatMap((a) => temasDe(porId(a.note_id) || {})))].sort();
  const marcados = aba === "caderno" ? state.temas : state.tipos;
  const validos = aba === "caderno" ? temas : tipos;
  for (const v of marcados) if (!validos.includes(v) || validos.length < 2) marcados.delete(v);
  const temItens = aba === "caderno" ? anotacoes.length : daAba.length;

  return `${lados("pesquisar")}${segTabs("pesquisar", Object.keys(ABAS).map((k) => [k, rotulo(k)]), aba)}
    ${aba === "pendentes" ? capturaRapida() : ""}
    ${temItens > 5 || state.busca ? `<label class="search">${icone("busca")}
      <input type="search" data-input="busca" value="${esc(state.busca)}" placeholder="Buscar" aria-label="Buscar"></label>` : ""}
    ${aba === "caderno" ? chips("tema", temas, state.temas, false) : chips("tipo", tipos, state.tipos, true)}
    <div id="notas">${listaHtml()}</div>`;
}

function telaItem(n) {
  const minhas = anotacoesDe(n.id);
  const origem = porId(n.parent_id);
  const puxou = notas.filter((x) => x.parent_id === n.id);
  const ligacao = (x, rotulo) => `<a class="list-item" href="#/pesquisar/item-${x.id}"><span class="list-icon">${icone(iconeDoTipo(x.kind))}</span>
    <span class="list-main"><strong>${esc(x.title)}</strong><small>${rotulo}</small></span><span class="muted" aria-hidden="true">›</span></a>`;

  const k = prateleiraDe(n.kind);
  const volta = k ? [`#/estante/${k}`, PRATELEIRAS[k].aba] : [`#/pesquisar/${situacao(n)}`, ABAS[situacao(n)]];
  const progresso = textoProgresso(n);

  return `
    <a class="btn small ghost voltar" href="${volta[0]}">${icone("esquerda")}${volta[1]}</a>
    <div class="card stack">
      <div class="card-head"><div class="note-title">${esc(n.title)}</div>
        <button class="icon-btn" data-act="editar" data-id="${n.id}" aria-label="Editar">${icone("editar")}</button></div>
      <div class="row-gap">${badge(n.kind)}${temasDe(n).map((t) => badge(t, "green")).join("")}</div>
      ${n.who ? `<span class="muted small">por ${esc(n.who)}</span>` : ""}
      ${n.url ? `<a href="${esc(linkSeguro(n.url))}" target="_blank" rel="noopener noreferrer" class="small inline-link">${icone("link")}Abrir link</a>` : ""}
      ${n.body ? `<div class="note-body">${esc(n.body)}</div>` : ""}
      ${progresso ? `<span class="small">${esc(progresso)}</span>` : ""}
      ${temProgresso(n) && !n.done ? `<div><button class="btn small ghost" data-act="progresso" data-id="${n.id}">${k === "series" ? "Onde parei" : "Atualizar página"}</button></div>` : ""}
      <span class="muted small">Anotado em ${dataBR(n.created_at)}${n.done ? `, concluído em ${dataBR(n.done_on || n.created_at)}` : ""}
        ${n.done && n.rating ? `<span class="rating" aria-label="${n.rating} de 5">${icone("estrela").repeat(n.rating)}</span>` : ""}</span>
      <div class="row-gap">
        ${n.done ? `<button class="btn small" data-act="reabrir" data-id="${n.id}">${icone("voltar")}Reabrir</button>`
          : `${k === "musica" ? "" : n.started ? `<button class="btn small ghost" data-act="parar" data-id="${n.id}">Voltar para a fila</button>`
                         : `<button class="btn small" data-act="comecar" data-id="${n.id}">${icone("tocar")}Começar</button>`}
             <button class="btn small primary" data-act="concluir" data-id="${n.id}">${icone("check")}${k === "musica" ? "Já ouvi" : "Concluir"}</button>`}
      </div>
    </div>
    ${sectionTitle("Anotações")}
    <form class="stack" data-submit="anotar">
      <textarea name="texto" rows="3" placeholder="O que você descobriu?" aria-label="Nova anotação"></textarea>
      <button class="btn" type="submit">Guardar anotação</button></form>
    ${minhas.length ? `<div class="list">${minhas.map((a) => `<button class="list-item" data-act="editarAnotacao" data-id="${a.id}">
      <span class="list-main"><small>${dataBR(a.written_on)}</small><span class="note-body">${esc(a.text)}</span></span></button>`).join("")}</div>` : ""}
    ${sectionTitle("Isso puxou outra curiosidade?")}
    <form class="quick" data-submit="puxar">
      <input name="titulo" placeholder="O que quer pesquisar agora?" aria-label="Nova pergunta a partir deste item" autocomplete="off" enterkeyhint="done">
      <button class="btn" type="submit">Anotar</button></form>
    ${origem || puxou.length ? `<div class="list">${origem ? ligacao(origem, "Surgiu daqui") : ""}${puxou.map((x) => ligacao(x, "Puxado deste")).join("")}</div>` : ""}`;
}

const redesenhar = () => { document.getElementById("notas").innerHTML = listaHtml(); };
const aberto = () => porId(location.hash.split("item-")[1]);
const alternar = (conjunto, el) => {
  const v = el.dataset.v;
  conjunto.has(v) ? conjunto.delete(v) : conjunto.add(v);
  el.classList.toggle("on");
  redesenhar();
};
async function mudar(sql, el, aviso) {
  await query(sql, [Number(el.dataset.id)]);
  toast(aviso);
  await app.refresh();
}

export default {
  title: "Acervo",

  async render(sub) {
    await carregar();
    if (sub.startsWith("item-")) {
      const n = porId(sub.slice(5));
      return n ? telaItem(n) : empty("busca", "Esse item não existe mais.", `<a class="btn" href="#/pesquisar">Voltar</a>`);
    }
    const nova = ABAS[sub] ? sub : "pendentes";
    if (nova !== aba) state.busca = "";
    aba = nova;
    return { html: telaLista(), fab: { label: "Adicionar com detalhes", act: "novo" } };
  },

  inputs: {
    busca(el) { state.busca = el.value; redesenhar(); },
  },

  submits: {
    async rapida(form) {
      if (await salvarRapida(form)) await app.refresh();
    },
    async puxar(form) {
      if (await salvarRapida(form, aberto())) await app.refresh();
    },
    async anotar(form) {
      const texto = form.elements.texto.value.trim();
      if (!texto) return;
      await query("INSERT INTO note_entries(note_id,written_on,text) VALUES(?,?,?)", [aberto().id, today(), texto]);
      form.reset();
      toast("Anotação guardada");
      await app.refresh();
    },
  },

  actions: {
    novo: () => formNota(),
    editar: (el) => formNota(porId(el.dataset.id)),
    progresso: (el) => formProgresso(porId(el.dataset.id)),
    concluir: (el) => formConcluir(porId(el.dataset.id)),
    editarAnotacao: (el) => formAnotacao(anotacoes.find((a) => a.id === Number(el.dataset.id))),
    tipo: (el) => alternar(state.tipos, el),
    tema: (el) => alternar(state.temas, el),
    comecar: (el) => mudar("UPDATE notes SET started=1 WHERE id=?", el, "Em andamento"),
    parar: (el) => mudar("UPDATE notes SET started=0 WHERE id=?", el, "Voltou para a fila"),
    reabrir: (el) => mudar("UPDATE notes SET done=0 WHERE id=?", el, "Reaberto"),
  },
};
