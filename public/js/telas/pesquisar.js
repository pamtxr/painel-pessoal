import { query } from "../api.js";
import { emojiDe, opcoesAtivas } from "../db.js";
import { dataBR, today } from "../datas.js";
import { app, badge, confirmar, empty, esc, input, openSheet, segTabs, select, textarea, toast } from "../ui.js";

const rotuloTipo = (t) => `${emojiDe("note_kind", t)} ${t}`;
/** Active types, plus any type still used by a note (even if archived), plus the current one. */
const tiposVisiveis = (atual) => [...new Set([...opcoesAtivas("note_kind"), ...notas.map((n) => n.kind), ...(atual ? [atual] : [])])];
const state = { tipos: new Set(), busca: "" };
let notas = [];
let aba = "pendentes";

function linkSeguro(url) {
  let u = url.trim();
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  return u;
}

const estrelas = (name, value) => `<div class="field"><span class="field-label">Sua nota</span><div class="stars">
  ${[5, 4, 3, 2, 1].map((n) => `<input type="radio" id="${name}${n}" name="${name}" value="${n}"${value === n ? " checked" : ""}><label for="${name}${n}" title="${n} estrela(s)">★</label>`).join("")}
  </div></div>`;

function cartao(n) {
  const concluido = Boolean(n.done);
  return `<div class="card stack">
    <div class="card-head"><div class="note-title">${esc(n.title)}</div>${badge(rotuloTipo(n.kind), "blue")}</div>
    ${n.who ? `<span class="muted small">por ${esc(n.who)}</span>` : ""}
    ${n.url ? `<a href="${esc(linkSeguro(n.url))}" target="_blank" rel="noopener noreferrer" class="small">🔗 abrir link</a>` : ""}
    ${n.body ? `<div class="note-body">${esc(n.body)}</div>` : ""}
    ${n.tags ? `<span class="muted small">🏷️ ${esc(n.tags)}</span>` : ""}
    ${concluido
      ? `<span class="muted small">✔ Concluído em ${dataBR(n.done_on || n.created_at)}${n.rating ? ` · <span class="rating">${"★".repeat(n.rating)}</span>` : ""}</span>
         ${n.observation ? `<div class="note-body"><strong>Observação:</strong> ${esc(n.observation)}</div>` : ""}`
      : `<span class="muted small">Anotado em ${dataBR(n.created_at)}</span>`}
    <div class="row-gap">
      ${concluido ? `<button class="btn small" data-act="reabrir" data-id="${n.id}">↩ Reabrir</button>`
                  : `<button class="btn small primary" data-act="concluir" data-id="${n.id}">✔ Concluir</button>`}
      <button class="btn small" data-act="editar" data-id="${n.id}">Editar</button>
      <button class="btn small danger-ghost" data-act="excluir" data-id="${n.id}">Excluir</button>
    </div></div>`;
}

function filtradas() {
  const busca = state.busca.trim().toLowerCase();
  return notas.filter((n) => (!state.tipos.size || state.tipos.has(n.kind))
    && (!busca || `${n.title} ${n.who} ${n.tags} ${n.body} ${n.observation}`.toLowerCase().includes(busca)));
}

function listaHtml() {
  const lista = filtradas();
  const pendentes = lista.filter((n) => !n.done);
  const historico = lista.filter((n) => n.done).sort((a, b) => {
    const da = a.done_on || a.created_at, db = b.done_on || b.created_at;
    return da === db ? b.id - a.id : da < db ? 1 : -1;
  });
  const itens = aba === "historico" ? historico : pendentes;
  if (!itens.length) {
    return aba === "historico" ? empty("📜", "Quando você concluir um item, ele aparece aqui.")
      : empty("🔎", notas.length ? "Nada pendente com esse filtro." : "Nada pendente. Anote algo para pesquisar, ler ou assistir depois.",
        `<button class="btn primary" data-act="novo">Adicionar</button>`);
  }
  return `<div class="stack">${itens.map(cartao).join("")}</div>`;
}

function formNota(n = null) {
  openSheet({
    title: n ? "Editar" : "Adicionar",
    submit: n ? "Salvar alterações" : "Salvar",
    body: `
      ${select({ name: "tipo", label: "Tipo", options: [...new Set([...opcoesAtivas("note_kind"), ...(n ? [n.kind] : [])])].map((t) => [t, rotuloTipo(t)]), value: n?.kind || opcoesAtivas("note_kind")[0] })}
      ${input({ name: "titulo", label: "Título ou assunto", value: n?.title, placeholder: "Ex.: como funciona o CDB, Duna, Interestelar", autofocus: !n })}
      ${input({ name: "quem", label: "Autor, diretor ou quem indicou (opcional)", value: n?.who })}
      ${input({ name: "link", label: "Link (opcional)", value: n?.url, type: "url", inputmode: "url", placeholder: "https://…" })}
      ${input({ name: "tags", label: "Etiquetas (opcional)", value: n?.tags, placeholder: "finanças, estudo, fim de semana" })}
      ${textarea({ name: "detalhes", label: "Detalhes (opcional)", value: n?.body })}
      ${n?.done ? `${textarea({ name: "obs", label: "Observação", value: n.observation })}${estrelas("nota", n.rating)}` : ""}`,
    async onSubmit(d) {
      const titulo = d.titulo.trim();
      if (!titulo) return "Digite o título ou assunto.";
      if (!d.tipo) return "Cadastre um tipo em Cadastros (⚙️ no topo).";
      const campos = [d.tipo, titulo, d.quem.trim(), d.link.trim(), d.tags.trim(), d.detalhes.trim()];
      if (!n) await query("INSERT INTO notes(kind,title,who,url,tags,body,created_at) VALUES(?,?,?,?,?,?,?)", [...campos, today()]);
      else if (n.done) await query("UPDATE notes SET kind=?,title=?,who=?,url=?,tags=?,body=?,observation=?,rating=? WHERE id=?", [...campos, d.obs.trim(), d.nota ? Number(d.nota) : null, n.id]);
      else await query("UPDATE notes SET kind=?,title=?,who=?,url=?,tags=?,body=? WHERE id=?", [...campos, n.id]);
      toast(n ? "Salvo ✓" : "Anotado ✓");
    },
  });
}

function formConcluir(n) {
  openSheet({
    title: `Concluir: ${n.title}`,
    submit: "Mover para o histórico",
    body: `
      ${textarea({ name: "obs", label: "Observação (o que aprendeu ou o que achou)", autofocus: true })}
      ${estrelas("nota", null)}
      ${input({ name: "dia", label: "Data", type: "date", value: today() })}`,
    async onSubmit(d) {
      await query("UPDATE notes SET done=1,done_on=?,observation=?,rating=? WHERE id=?", [d.dia || today(), d.obs.trim(), d.nota ? Number(d.nota) : null, n.id]);
      toast("Movido para o histórico ✓");
    },
  });
}

const porId = (el) => notas.find((n) => n.id === Number(el.dataset.id));

export default {
  title: "Quero pesquisar",

  async render(sub) {
    aba = sub === "historico" ? "historico" : "pendentes";
    notas = await query("SELECT * FROM notes ORDER BY id DESC");
    const pend = notas.filter((n) => !n.done).length;
    return {
      fab: { label: "Adicionar", act: "novo" },
      html: `${segTabs("pesquisar", [["pendentes", `Pendentes (${pend})`], ["historico", `Histórico (${notas.length - pend})`]], aba)}
        <label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
          <input type="search" data-input="busca" value="${esc(state.busca)}" placeholder="Buscar título, autor, etiqueta ou texto" aria-label="Buscar"></label>
        <div class="chips">${tiposVisiveis().map((t) => `<button class="chip${state.tipos.has(t) ? " on" : ""}" data-act="tipo" data-tipo="${esc(t)}">${esc(rotuloTipo(t))}</button>`).join("")}</div>
        <div id="notas">${listaHtml()}</div>`,
    };
  },

  inputs: {
    busca(el) {
      state.busca = el.value;
      document.getElementById("notas").innerHTML = listaHtml();
    },
  },

  actions: {
    novo: () => formNota(),
    editar: (el) => formNota(porId(el)),
    concluir: (el) => formConcluir(porId(el)),
    tipo(el) {
      const t = el.dataset.tipo;
      state.tipos.has(t) ? state.tipos.delete(t) : state.tipos.add(t);
      el.classList.toggle("on");
      document.getElementById("notas").innerHTML = listaHtml();
    },
    async reabrir(el) {
      await query("UPDATE notes SET done=0 WHERE id=?", [porId(el).id]);
      toast("Reaberto");
      await app.refresh();
    },
    async excluir(el) {
      const n = porId(el);
      if (!(await confirmar(`Excluir "${n.title}" de vez? Isso não pode ser desfeito.`, { ok: "Excluir" }))) return;
      await query("DELETE FROM notes WHERE id=?", [n.id]);
      toast("Excluído");
      await app.refresh();
    },
  },
};
