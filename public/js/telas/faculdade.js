// Faculdade (lado do Norte): só controle de matérias, aulas pendentes e datas de prova.
// Prova e trabalho são compromissos do calendário ligados à matéria (events.subject_id).
import { batch, query } from "../api.js";
import { carregarEventos } from "../agenda.js";
import { carregarOpcoes } from "../db.js";
import { today } from "../datas.js";
import { icone } from "../icones.js";
import { app, confirmar, empty, esc, input, openSheet, progress, row2, sectionTitle, select, textarea, toast } from "../ui.js";
import { acoesEvento, itemEvento, quando, usarEventos } from "./calendario.js";

const SITUACAO = { pendente: "Pendente", cursando: "Cursando", concluida: "Concluída" };
let materias = [];
let aulas = [];
let eventos = [];
let antes = 0; // matérias concluídas antes de começar a usar o painel

const porId = (id) => materias.find((m) => m.id === Number(id));
const aulasDe = (id) => aulas.filter((a) => a.subject_id === id);
const provasDe = (id) => eventos.filter((e) => e.subject_id === id);
const proxima = (id) => provasDe(id).filter((e) => e.starts_on >= today()).sort((a, b) => a.starts_on.localeCompare(b.starts_on))[0];
const abertaEm = () => porId(location.hash.split("materia-")[1]);
const linhas = (texto) => String(texto || "").split("\n").map((l) => l.trim()).filter(Boolean);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

export const ladosNorte = (atual) => `<nav class="lados" aria-label="Lados do Norte">${[["metas", "#/norte", "Metas"], ["faculdade", "#/norte/faculdade", "Faculdade"]]
  .map(([k, href, l]) => `<a href="${href}"${k === atual ? ' class="on" aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;

async function carregar() {
  let ajuste;
  [materias, aulas, ajuste] = await batch([["SELECT * FROM subjects ORDER BY name"], ["SELECT * FROM lessons ORDER BY id"],
    ["SELECT value FROM settings WHERE key='materias_antes'"]]);
  materias.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }));
  antes = Number(ajuste[0]?.value) || 0;
  eventos = await carregarEventos();
  usarEventos(eventos);
}

// ---------- Formulários ----------

function formNovasMaterias() {
  openSheet({
    title: "Adicionar matérias",
    submit: "Adicionar",
    body: `${textarea({ name: "nomes", label: "Uma matéria por linha", placeholder: "Estatística\nContabilidade\nEconomia", autofocus: true })}
      ${select({ name: "situacao", label: "Situação", options: [["pendente", "Pendentes"], ["cursando", "Estou cursando"]] })}`,
    async onSubmit(d) {
      const tem = new Set(materias.map((m) => m.name.toLowerCase()));
      const novas = linhas(d.nomes).filter((n) => !tem.has(n.toLowerCase()) && tem.add(n.toLowerCase()));
      if (!novas.length) return linhas(d.nomes).length ? "Essas matérias já estão na lista." : "Escreva ao menos uma matéria.";
      await batch(novas.map((n) => ["INSERT INTO subjects(name,status,created_at) VALUES(?,?,?)", [n, d.situacao, today()]]));
      toast(plural(novas.length, "matéria adicionada", "matérias adicionadas"));
    },
  });
}

function formMateria(m) {
  openSheet({
    title: "Editar matéria",
    submit: "Salvar alterações",
    body: `${input({ name: "nome", label: "Nome", value: m.name })}
      <div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir matéria</button></div>`,
    actions: {
      async excluir() {
        if (!(await confirmar(`Excluir "${m.name}", com as aulas e as datas de prova?`, { ok: "Excluir" }))) return "Nada foi excluído.";
        await batch([["DELETE FROM lessons WHERE subject_id=?", [m.id]], ["DELETE FROM events WHERE subject_id=?", [m.id]], ["DELETE FROM subjects WHERE id=?", [m.id]]]);
        toast("Excluída");
        location.hash = "#/norte/faculdade";
      },
    },
    async onSubmit(d) {
      const nome = d.nome.trim();
      if (!nome) return "Escreva o nome.";
      if (materias.some((x) => x.id !== m.id && x.name.toLowerCase() === nome.toLowerCase())) return "Já existe uma matéria com esse nome.";
      await batch([["UPDATE subjects SET name=? WHERE id=?", [nome, m.id]], ["UPDATE events SET title=kind||': '||? WHERE subject_id=?", [nome, m.id]]]);
      toast("Salvo");
    },
  });
}

async function criarAulas(materia, titulos) {
  await batch(titulos.map((t) => ["INSERT INTO lessons(subject_id,title) VALUES(?,?)", [materia.id, t]]));
}

function formVariasAulas(m) {
  openSheet({
    title: "Várias aulas",
    submit: "Adicionar",
    body: `${input({ name: "quantas", label: "Quantas aulas faltam?", type: "number", min: 1, inputmode: "numeric" })}
      ${textarea({ name: "nomes", label: "Ou escreva os nomes, um por linha", hint: "Com os nomes preenchidos, o número é ignorado." })}`,
    async onSubmit(d) {
      let titulos = linhas(d.nomes);
      if (!titulos.length) {
        const n = parseInt(d.quantas, 10) || 0;
        if (n < 1 || n > 200) return "Diga um número de 1 a 200, ou escreva os nomes.";
        const ja = aulasDe(m.id).length;
        titulos = Array.from({ length: n }, (_, i) => `Aula ${ja + i + 1}`);
      }
      await criarAulas(m, titulos);
      toast(plural(titulos.length, "aula adicionada", "aulas adicionadas"));
    },
  });
}

function formAula(a) {
  openSheet({
    title: "Editar aula",
    submit: "Salvar alterações",
    body: `${input({ name: "titulo", label: "Aula", value: a.title })}
      <div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir aula</button></div>`,
    actions: {
      async excluir() {
        await query("DELETE FROM lessons WHERE id=?", [a.id]);
        toast("Aula excluída");
      },
    },
    async onSubmit(d) {
      if (!d.titulo.trim()) return "Escreva o nome da aula.";
      await query("UPDATE lessons SET title=? WHERE id=?", [d.titulo.trim(), a.id]);
      toast("Salvo");
    },
  });
}

function formProva(m) {
  openSheet({
    title: "Marcar data",
    submit: "Salvar",
    body: `${select({ name: "tipo", label: "O que é", options: ["Prova", "Trabalho"] })}
      ${row2(input({ name: "data", label: "Data", type: "date" }), input({ name: "hora", label: "Horário (opcional)", type: "time" }))}
      ${input({ name: "obs", label: "Observação (opcional)", placeholder: "Ex.: P1, substitutiva" })}`,
    async onSubmit(d) {
      if (!d.data) return "Escolha a data.";
      await batch([
        // cria o tipo no Calendário na primeira vez que for usado
        ["INSERT OR IGNORE INTO options(list,label,emoji,position) VALUES('event_kind',?,'capelo',50)", [d.tipo]],
        ["INSERT INTO events(title,kind,starts_on,at_time,note,subject_id,created_at) VALUES(?,?,?,?,?,?,?)",
          [`${d.tipo}: ${m.name}`, d.tipo, d.data, d.hora, d.obs.trim(), m.id, today()]],
      ]);
      await carregarOpcoes();
      toast("Marcado no calendário");
    },
  });
}

function formAntes() {
  openSheet({
    title: "Já concluídas",
    submit: "Salvar",
    body: input({ name: "n", label: "Quantas matérias você já tinha concluído?", type: "number", min: 0, inputmode: "numeric", value: antes || "",
      hint: "Só o número, para o progresso ficar certo. Não precisa cadastrar as antigas." }),
    async onSubmit(d) {
      await query("INSERT INTO settings(key,value) VALUES('materias_antes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [String(Math.max(0, parseInt(d.n, 10) || 0))]);
      toast("Salvo");
    },
  });
}

// ---------- Telas ----------

function linhaMateria(m) {
  const minhas = aulasDe(m.id);
  const faltam = minhas.filter((a) => !a.done).length;
  const prova = m.status !== "concluida" && proxima(m.id);
  const sub = [
    m.status !== "concluida" && minhas.length && (faltam ? plural(faltam, "aula pendente", "aulas pendentes") : "aulas em dia"),
    prova && `${prova.kind.toLowerCase()} ${quando(prova.starts_on).toLowerCase()}`,
  ].filter(Boolean).join(" · ");
  return `<a class="list-item" href="#/norte/materia-${m.id}"><span class="list-icon">${icone(m.status === "concluida" ? "check" : "capelo")}</span>
    <span class="list-main"><strong>${esc(m.name)}</strong>${sub ? `<small>${esc(sub)}</small>` : ""}</span><span class="muted" aria-hidden="true">›</span></a>`;
}

const lista = (xs) => `<div class="list">${xs.map(linhaMateria).join("")}</div>`;

export async function telaFaculdade() {
  await carregar();
  const de = (s) => materias.filter((m) => m.status === s);
  const cursando = de("cursando"), pendentes = de("pendente"), concluidas = de("concluida");
  const feitas = antes + concluidas.length, total = antes + materias.length;
  const corpo = materias.length
    ? `<div class="card stack">${progress(total ? feitas / total : 0, `${feitas} de ${total} concluídas · faltam ${total - feitas}`)}
        <div><button class="btn small" data-act="ajustarAntes">${antes ? `Inclui ${antes} de antes` : "Já tinha concluído algumas?"}</button></div></div>
      ${cursando.length ? `${sectionTitle("Cursando")}${lista(cursando)}` : ""}
      ${pendentes.length ? `${sectionTitle(`Pendentes (${pendentes.length})`)}${lista(pendentes)}` : ""}
      ${concluidas.length ? `<details class="mais"><summary>Concluídas (${concluidas.length})</summary>${lista(concluidas)}</details>` : ""}`
    : empty("capelo", "Cole aqui a lista das matérias que faltam, uma por linha.", `<button class="btn primary" data-act="novaMateria">Adicionar matérias</button>`);
  return { html: ladosNorte("faculdade") + corpo, fab: { label: "Adicionar matérias", act: "novaMateria" } };
}

const linhaAula = (a) => `<div class="list-item tarefa">
  <button class="check${a.done ? " on" : ""}" data-act="marcarAula" data-id="${a.id}" aria-pressed="${Boolean(a.done)}" aria-label="${a.done ? "Desmarcar" : "Marcar como vista"}: ${esc(a.title)}">${icone("check")}</button>
  <button class="list-main plain-btn${a.done ? " muted" : ""}" data-act="editarAula" data-id="${a.id}"><strong>${esc(a.title)}</strong></button></div>`;

export async function telaMateria(id) {
  await carregar();
  const m = porId(id);
  if (!m) return empty("capelo", "Essa matéria não existe mais.", `<a class="btn" href="#/norte/faculdade">Voltar</a>`);
  const minhas = aulasDe(m.id), faltam = minhas.filter((a) => !a.done), vistas = minhas.filter((a) => a.done);
  const datas = provasDe(m.id).sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  const concluida = m.status === "concluida";
  return `
    <a class="btn small ghost voltar" href="#/norte/faculdade">${icone("esquerda")}Faculdade</a>
    <div class="card stack">
      <div class="card-head"><div class="note-title">${esc(m.name)}</div>
        <button class="icon-btn" data-act="editarMateria" aria-label="Editar">${icone("editar")}</button></div>
      <span class="muted small">${SITUACAO[m.status]}</span>
      ${minhas.length ? progress(vistas.length / minhas.length, `${vistas.length} de ${plural(minhas.length, "aula", "aulas")}`) : ""}
      <div class="row-gap">
        ${concluida ? `<button class="btn small" data-act="situacao" data-para="cursando">${icone("voltar")}Reabrir</button>`
          : `<button class="btn small primary" data-act="situacao" data-para="concluida">${icone("check")}Concluir matéria</button>
             <button class="btn small" data-act="situacao" data-para="${m.status === "cursando" ? "pendente" : "cursando"}">${m.status === "cursando" ? "Voltar para pendente" : "Comecei a cursar"}</button>`}
      </div>
    </div>
    ${sectionTitle("Provas e trabalhos", `<button class="btn small ghost" data-act="marcarProva">Marcar data</button>`)}
    ${datas.length ? `<div class="list">${datas.map((ev) => itemEvento({ ev, data: ev.starts_on }, { mostrarData: true })).join("")}</div>` : `<p class="muted">Nenhuma data marcada.</p>`}
    ${sectionTitle("Aulas pendentes", `<button class="btn small ghost" data-act="variasAulas">Várias de uma vez</button>`)}
    <form class="quick" data-submit="aula">
      <input name="titulo" placeholder="Nova aula…" aria-label="Nova aula" autocomplete="off" enterkeyhint="done">
      <button class="btn primary" type="submit">Adicionar</button></form>
    ${faltam.length ? `<div class="list">${faltam.map(linhaAula).join("")}</div>` : `<p class="muted">${minhas.length ? "Todas as aulas vistas." : "Nenhuma aula cadastrada."}</p>`}
    ${vistas.length ? `<details class="mais"><summary>Vistas (${vistas.length})</summary><div class="list">${vistas.map(linhaAula).join("")}</div></details>` : ""}`;
}

export const acoesFaculdade = {
  ...acoesEvento,
  novaMateria: () => formNovasMaterias(),
  editarMateria: () => formMateria(abertaEm()),
  marcarProva: () => formProva(abertaEm()),
  variasAulas: () => formVariasAulas(abertaEm()),
  editarAula: (el) => formAula(aulas.find((a) => a.id === Number(el.dataset.id))),
  ajustarAntes: () => formAntes(),
  async marcarAula(el) {
    const a = aulas.find((x) => x.id === Number(el.dataset.id));
    const feita = a.done ? 0 : 1;
    // ver uma aula já indica que a matéria está sendo cursada
    await batch([["UPDATE lessons SET done=?,done_on=? WHERE id=?", [feita, feita ? today() : "", a.id]],
      ["UPDATE subjects SET status='cursando' WHERE id=? AND status='pendente' AND ?=1", [a.subject_id, feita]]]);
    await app.refresh();
  },
  async situacao(el) {
    const para = el.dataset.para;
    await query("UPDATE subjects SET status=?,done_on=? WHERE id=?", [para, para === "concluida" ? today() : "", abertaEm().id]);
    if (para === "concluida") toast("Matéria concluída");
    await app.refresh();
  },
};

export const enviosFaculdade = {
  async aula(form) {
    const titulo = form.elements.titulo.value.trim();
    if (!titulo) return;
    await criarAulas(abertaEm(), [titulo]);
    form.reset();
    await app.refresh();
    document.querySelector("form[data-submit=aula] input")?.focus({ preventScroll: true });
  },
};
