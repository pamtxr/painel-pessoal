// Norte: metas do ano e de longo prazo. O progresso vem das caixinhas e da Estante quando dá.
import { batch, query } from "../api.js";
import { PRATELEIRAS, prateleiraDe } from "../acervo.js";
import { loadFinance, money, parseValor } from "../db.js";
import { MESES, monthOf, nomeMes, today } from "../datas.js";
import { icone } from "../icones.js";
import { app, confirmar, empty, esc, input, openSheet, progress, sectionTitle, select, textarea, toast, valorInput } from "../ui.js";
import { acoesFaculdade, enviosFaculdade, ladosNorte, telaFaculdade, telaMateria } from "./faculdade.js";

const MAX_FOCO = 3;
const MEDIDAS = [["check", "Feito ou não"], ["count", "Contagem (ex.: 2 viagens)"], ["money", "Dinheiro juntado (caixinha)"],
  ["livros", "Livros lidos (Estante)"], ["filmes", "Filmes vistos (Estante)"], ["series", "Séries vistas (Estante)"],
  ["materias", "Matérias concluídas (Faculdade)"]];
const PERGUNTAS = [["orgulho", "Do que mais me orgulho?"], ["aprendi", "O que aprendi?"], ["metas", "Que metas eu tinha e o que aconteceu com elas?"],
  ["deixar", "O que quero deixar para trás?"], ["mais", "Do que quero mais no próximo ano?"]];

let dados = null;
const state = { ano: null };

const anoAtual = () => Number(today().slice(0, 4));
/** In December the screen already opens on the year being planned. */
export const anoPadrao = () => (today().slice(5, 7) === "12" ? anoAtual() + 1 : anoAtual());
const mesAtual = () => monthOf(today());
const daEstante = (medida) => Boolean(PRATELEIRAS[medida]);
const porId = (id) => dados.metas.find((m) => m.id === Number(id));

export async function carregarMetas() {
  const [[metas, itens, alvos, tarefas, revisoes, materias], fin] = await Promise.all([
    batch([["SELECT * FROM metas ORDER BY id"], ["SELECT kind,done,done_on,created_at FROM notes WHERE done=1"], ["SELECT * FROM goals"],
      ["SELECT id,done_at FROM tasks"], ["SELECT * FROM reviews"],
      ["SELECT done_on FROM subjects WHERE status='concluida'"]]),
    loadFinance(),
  ]);
  return { metas, itens, alvos, tarefas, revisoes, materias, fin };
}

const alvoEstante = (d, medida, ano) => d.alvos.find((a) => a.kind === PRATELEIRAS[medida].icone && a.year === ano)?.target || 0;

/** Months from now until `ate` (YYYY-MM), counting this one. */
function mesesAte(ate) {
  const [y, m] = mesAtual().split("-").map(Number);
  const [ay, am] = ate.split("-").map(Number);
  return Math.max(1, (ay - y) * 12 + (am - m) + 1);
}

/** {frac, texto} of a goal. */
export function progressoMeta(m, d) {
  const feita = m.status === "feita";
  if (m.measure === "materias") {
    const feitas = d.materias.filter((x) => x.done_on.startsWith(String(m.year))).length;
    return { frac: feita ? 1 : feitas / (m.target || 1), texto: `${feitas} de ${m.target} matérias` };
  }
  if (m.measure === "count") return { frac: feita ? 1 : m.current / (m.target || 1), texto: `${m.current} de ${m.target}` };
  if (daEstante(m.measure)) {
    const p = PRATELEIRAS[m.measure];
    const alvo = alvoEstante(d, m.measure, m.year);
    const feitos = d.itens.filter((n) => prateleiraDe(n.kind) === m.measure && (n.done_on || n.created_at).startsWith(String(m.year))).length;
    return { frac: feita ? 1 : alvo ? feitos / alvo : 0, texto: alvo ? `${feitos} de ${alvo} ${p.nomes}` : `Defina quantos ${p.nomes}` };
  }
  if (m.measure === "money") {
    const caixa = d.fin.boxes.find((b) => b.id === m.box_id);
    if (!caixa) return { frac: feita ? 1 : 0, texto: `Falta ligar a uma caixinha, meta de ${money(m.target)}` };
    const falta = m.target - caixa.balance;
    let texto = `${money(caixa.balance)} de ${money(m.target)}`;
    if (!feita && falta > 0.005) texto += ` · ${money(Math.ceil((falta / mesesAte(m.deadline || `${m.year}-12`)) * 100) / 100)} por mês`;
    return { frac: feita ? 1 : caixa.balance / (m.target || 1), texto };
  }
  return { frac: feita ? 1 : 0, texto: "" };
}

// ---------- Formulários ----------

function formMeta(m = null) {
  const ano = m?.year || state.ano;
  const anos = Array.from({ length: 6 }, (_, i) => anoAtual() + i);
  if (!anos.includes(ano)) anos.unshift(ano);
  const caixas = [["", "Ligar depois"], ["nova", "Criar uma caixinha nova"], ...dados.fin.boxes.map((b) => [b.id, `${b.name} (${money(b.balance)})`])];
  const medida = m?.measure || "check";
  openSheet({
    title: m ? "Editar meta" : "Nova meta",
    submit: m ? "Salvar alterações" : "Criar meta",
    body: `
      ${input({ name: "titulo", label: "Qual é a meta?", value: m?.title, placeholder: "Ex.: fazer duas viagens, trocar de carro", autofocus: !m })}
      ${select({ name: "ano", label: "Para quando", options: anos.map((a) => [a, a]), value: ano })}
      ${select({ name: "medida", label: "Como vou saber que cumpri", options: MEDIDAS, value: medida })}
      <div data-de="count livros filmes series materias">${input({ name: "quantos", label: "Quantos", type: "number", min: 1, inputmode: "numeric",
        value: daEstante(medida) ? alvoEstante(dados, medida, ano) || "" : m?.target || "" })}</div>
      <div data-de="money" class="pilha">
        ${valorInput({ name: "valor", label: "Quanto preciso juntar (R$)", value: medida === "money" ? m?.target : "" })}
        ${select({ name: "caixa", label: "Onde guardar", options: caixas, value: m?.box_id || "" })}
        <div class="conta-nova">${select({ name: "conta", label: "Em qual conta?", options: dados.fin.wallets.map((w) => [w.id, w.name]) })}</div>
        ${input({ name: "ate", label: "Quero ter o valor até (opcional)", type: "month", value: m?.deadline || "" })}
      </div>
      ${input({ name: "passo", label: "Próximo passo (opcional)", value: m?.next_step, placeholder: "Ex.: pesquisar destinos" })}
      <label class="check-line"><input type="checkbox" name="foco"${m?.focus ? " checked" : ""}><span>Em foco (até ${MAX_FOCO} por ano)</span></label>
      <details class="mais"${m && (m.why || m.plan) ? " open" : ""}><summary>Mais detalhes</summary>
        ${textarea({ name: "porque", label: "Por que isso importa", value: m?.why })}
        ${input({ name: "plano", label: "Meu plano", value: m?.plan, placeholder: "Quando receber o salário, guardo R$ 200" })}
      </details>`,
    onReady(dlg) {
      const campo = (n) => dlg.querySelector(`[name=${n}]`);
      const mostrar = () => {
        const v = campo("medida").value;
        dlg.querySelectorAll("[data-de]").forEach((el) => (el.hidden = !el.dataset.de.split(" ").includes(v)));
        dlg.querySelector(".conta-nova").hidden = campo("caixa").value !== "nova";
      };
      dlg.addEventListener("change", (e) => {
        if (["medida", "ano"].includes(e.target.name) && daEstante(campo("medida").value)) campo("quantos").value = alvoEstante(dados, campo("medida").value, Number(campo("ano").value)) || "";
        mostrar();
      });
      mostrar();
    },
    async onSubmit(d) {
      const titulo = d.titulo.trim(), ano = Number(d.ano), foco = d.foco ? 1 : 0;
      if (!titulo) return "Escreva a meta.";
      if (foco && dados.metas.filter((x) => x.focus && x.status === "ativa" && x.year === ano && x.id !== m?.id).length >= MAX_FOCO) {
        return `Já há ${MAX_FOCO} metas em foco em ${ano}. Tire uma do foco primeiro.`;
      }
      let alvo = 0, caixa = null;
      if (["count", "materias"].includes(d.medida) || daEstante(d.medida)) {
        alvo = parseInt(d.quantos, 10) || 0;
        if (alvo < 1) return "Diga quantos.";
      }
      if (d.medida === "money") {
        alvo = parseValor(d.valor);
        if (!(alvo > 0)) return "Diga quanto precisa juntar.";
        if (d.ate && !/^\d{4}-\d{2}$/.test(d.ate)) return "Escreva o prazo como ano-mês, por exemplo 2028-12.";
        if (d.caixa === "nova") {
          if (!dados.fin.wallets.length) return "Cadastre uma conta em Finanças primeiro.";
          const [existe] = await query("SELECT id FROM savings_boxes WHERE lower(name)=lower(?)", [titulo]);
          if (existe) return "Já existe uma caixinha com esse nome. Escolha em \"Onde guardar\".";
          caixa = (await query("INSERT INTO savings_boxes(name,wallet_id,goal,goal_date) VALUES(?,?,?,?)", [titulo, Number(d.conta), alvo, d.ate || `${ano}-12`])).lastId;
        } else caixa = Number(d.caixa) || null;
      }
      const passo = d.passo.trim();
      const campos = [titulo, ano, d.medida, alvo, caixa, d.medida === "money" ? d.ate || "" : "", foco, d.porque.trim(), passo, d.plano.trim()];
      const comandos = [m
        ? ["UPDATE metas SET title=?,year=?,measure=?,target=?,box_id=?,deadline=?,focus=?,why=?,next_step=?,plan=?,task_id=CASE WHEN next_step=? THEN task_id ELSE NULL END WHERE id=?", [...campos, passo, m.id]]
        : ["INSERT INTO metas(title,year,measure,target,box_id,deadline,focus,why,next_step,plan,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)", [...campos, today()]]];
      // A meta de livros, filmes e séries é a mesma que aparece na Estante.
      if (daEstante(d.medida)) comandos.push(["INSERT INTO goals(kind,year,target) VALUES(?,?,?) ON CONFLICT(kind,year) DO UPDATE SET target=excluded.target", [PRATELEIRAS[d.medida].icone, ano, alvo]]);
      await batch(comandos);
      toast(m ? "Salvo" : "Meta criada");
    },
  });
}

function formRevisaoAno(ano) {
  const salvas = JSON.parse(dados.revisoes.find((r) => r.year === ano)?.answers || "{}");
  openSheet({
    title: `Como foi ${ano}`,
    submit: "Salvar revisão",
    body: `<p class="muted small">Responda só o que quiser.</p>
      ${PERGUNTAS.map(([k, p]) => textarea({ name: k, label: p, value: salvas[k] })).join("")}`,
    async onSubmit(d) {
      const respostas = Object.fromEntries(PERGUNTAS.map(([k]) => [k, d[k].trim()]));
      await query("INSERT INTO reviews(year,answers) VALUES(?,?) ON CONFLICT(year) DO UPDATE SET answers=excluded.answers", [ano, JSON.stringify(respostas)]);
      toast("Revisão guardada");
    },
  });
}

/** Active goals of this year that existed before this month and weren't reviewed yet in it. */
const paraRevisar = () => dados.metas.filter((m) => m.status === "ativa" && m.year === anoAtual()
  && m.created_at.slice(0, 7) < mesAtual() && m.reviewed_month !== mesAtual());

function formRevisaoMes(metas) {
  openSheet({
    title: `Revisão de ${MESES[Number(today().slice(5, 7)) - 1]}`,
    submit: "Concluir revisão",
    body: metas.map((m) => `<div class="revisar">
      <strong>${esc(m.title)}</strong><span class="muted small">${esc(progressoMeta(m, dados).texto)}</span>
      ${select({ name: `s${m.id}`, label: "O que fazer", options: [["seguir", "Seguir"], ["feita", "Já cumpri"], ["solta", "Soltar, sem culpa"]] })}
      ${input({ name: `p${m.id}`, label: "Próximo passo", value: m.next_step })}</div>`).join(""),
    async onSubmit(d) {
      await batch(metas.map((m) => {
        const status = d[`s${m.id}`] === "seguir" ? "ativa" : d[`s${m.id}`], passo = d[`p${m.id}`].trim();
        return ["UPDATE metas SET status=?,done_on=?,focus=CASE WHEN ?='ativa' THEN focus ELSE 0 END,task_id=CASE WHEN next_step=? THEN task_id ELSE NULL END,next_step=?,reviewed_month=? WHERE id=?",
          [status, status === "feita" ? today() : "", status, passo, passo, mesAtual(), m.id]];
      }));
      toast("Revisão feita");
    },
  });
}

// ---------- Telas ----------

const barra = (m) => {
  const { frac, texto } = progressoMeta(m, dados);
  if (m.measure === "check") return "";
  return progress(frac, texto);
};

function passoHtml(m) {
  if (!m.next_step) return "";
  const tarefa = dados.tarefas.find((t) => t.id === m.task_id);
  if (tarefa?.done_at) return `<span class="small">Passo feito: ${esc(m.next_step)}. Qual é o próximo?</span>`;
  return `<div class="passo"><span class="small">Próximo: ${esc(m.next_step)}</span>
    ${tarefa ? `<a class="muted small" href="#/meudia">na Maré</a>` : `<button class="btn small" data-act="levar" data-id="${m.id}">Levar para a Maré</button>`}</div>`;
}

const maisUm = (m) => (m.measure === "count" && m.status === "ativa" && m.year <= anoAtual()
  ? `<div><button class="btn small" data-act="somar" data-id="${m.id}">${icone("mais")}Fiz mais um</button></div>` : "");

const cartaoFoco = (m) => `<div class="card stack">
  <a class="titulo-item" href="#/norte/meta-${m.id}"><strong class="note-title">${esc(m.title)}</strong></a>
  ${barra(m)}${passoHtml(m)}${maisUm(m)}</div>`;

const linha = (m, comAno = false) => {
  const sub = [comAno && m.year, progressoMeta(m, dados).texto].filter(Boolean).join(" · ");
  return `<a class="list-item" href="#/norte/meta-${m.id}"><span class="list-icon">${icone(m.status === "feita" ? "check" : m.measure === "money" ? "cofre" : "estrela")}</span>
    <span class="list-main"><strong>${esc(m.title)}</strong>${sub ? `<small>${esc(sub)}</small>` : ""}</span><span class="muted" aria-hidden="true">›</span></a>`;
};

const grupoFechado = (titulo, metas) => (metas.length ? `<details class="mais"><summary>${titulo} (${metas.length})</summary><div class="list">${metas.map((m) => linha(m)).join("")}</div></details>` : "");

function telaLista() {
  const ano = state.ano;
  const doAno = dados.metas.filter((m) => m.year === ano);
  const ativas = doAno.filter((m) => m.status === "ativa");
  const foco = ativas.filter((m) => m.focus), outras = ativas.filter((m) => !m.focus);
  const adiante = dados.metas.filter((m) => m.status === "ativa" && m.year > ano).sort((a, b) => a.year - b.year);
  const pendentes = ano === anoAtual() ? paraRevisar() : [];
  const anterior = ano - 1;
  const temRevisao = dados.revisoes.some((r) => r.year === anterior);
  const primeiro = Math.min(anoAtual(), ...dados.metas.map((m) => m.year));

  return `
    ${ladosNorte("metas")}
    <div class="daynav card tight">
      <button class="icon-btn" data-act="ano" data-step="-1" aria-label="Ano anterior"${ano > primeiro ? "" : " disabled"}>${icone("esquerda")}</button>
      <strong>${ano}</strong>
      <button class="icon-btn" data-act="ano" data-step="1" aria-label="Ano seguinte">${icone("direita")}</button>
    </div>
    ${anterior <= anoAtual() ? `<div class="sem-meta"><button class="btn small ghost" data-act="revisarAno" data-ano="${anterior}">${temRevisao ? `Ver revisão de ${anterior}` : `Revisar ${anterior}`}</button></div>` : ""}
    ${pendentes.length ? `<div class="notice spread"><span>Revisão de ${nomeMes(mesAtual()).split(" ")[0]}: 5 minutos.</span><button class="btn small" data-act="revisarMes">Começar</button></div>` : ""}
    ${foco.length ? `${sectionTitle("Em foco")}<div class="stack">${foco.map(cartaoFoco).join("")}</div>` : ""}
    ${outras.length ? `${sectionTitle(foco.length ? `Também em ${ano}` : `Metas de ${ano}`)}<div class="list">${outras.map((m) => linha(m)).join("")}</div>` : ""}
    ${ativas.length && !foco.length ? `<p class="hint">Abra uma meta e coloque em foco: até ${MAX_FOCO}. São elas que aparecem no Início.</p>` : ""}
    ${doAno.length ? "" : empty("estrela", `Nenhuma meta para ${ano} ainda.`, `<button class="btn primary" data-act="novaMeta">Criar meta</button>`)}
    ${adiante.length ? `${sectionTitle("Mais adiante")}<div class="list">${adiante.map((m) => linha(m, true)).join("")}</div>` : ""}
    ${grupoFechado("Cumpridas", doAno.filter((m) => m.status === "feita"))}
    ${grupoFechado("Soltas", doAno.filter((m) => m.status === "solta"))}`;
}

function telaMeta(m) {
  const ativa = m.status === "ativa";
  return `
    <a class="btn small ghost voltar" href="#/norte">${icone("esquerda")}Metas</a>
    <div class="card stack">
      <div class="card-head"><div class="note-title">${esc(m.title)}</div>
        <button class="icon-btn" data-act="editarMeta" data-id="${m.id}" aria-label="Editar">${icone("editar")}</button></div>
      <span class="muted small">${m.year}${m.focus ? " · em foco" : ""}${m.status === "feita" ? " · cumprida" : m.status === "solta" ? " · solta" : ""}</span>
      ${barra(m)}
      ${ativa ? passoHtml(m) : ""}
      ${maisUm(m)}
      ${m.why ? `<div><div class="muted small">Por que importa</div><div class="note-body">${esc(m.why)}</div></div>` : ""}
      ${m.plan ? `<div><div class="muted small">Meu plano</div><div class="note-body">${esc(m.plan)}</div></div>` : ""}
      ${m.measure === "money" && m.box_id ? `<a class="small inline-link" href="#/financas/contas">${icone("cofre")}Ver caixinha em Finanças</a>` : ""}
      ${m.measure === "materias" ? `<a class="small inline-link" href="#/norte/faculdade">${icone("capelo")}Ver matérias</a>` : ""}
      ${daEstante(m.measure) ? `<a class="small inline-link" href="#/estante/${m.measure}">${icone("livro")}Abrir a Estante</a>` : ""}
    </div>
    <div class="row-gap">
      ${ativa ? `<button class="btn primary" data-act="cumprir" data-id="${m.id}">${icone("check")}Cumpri</button>
        <button class="btn" data-act="focar" data-id="${m.id}">${m.focus ? "Tirar do foco" : "Colocar em foco"}</button>
        <button class="btn ghost" data-act="soltarMeta" data-id="${m.id}">Soltar</button>`
      : `<button class="btn" data-act="retomar" data-id="${m.id}">${icone("voltar")}Retomar</button>
        <button class="btn danger-ghost" data-act="excluirMeta" data-id="${m.id}">Excluir</button>`}
    </div>`;
}

async function mudar(sql, args, aviso) {
  await query(sql, args);
  if (aviso) toast(aviso);
  await app.refresh();
}

/** Row actions shared with the home page. */
export const acoesMeta = {
  async levar(el) {
    const m = porId(el.dataset.id);
    const { lastId } = await query("INSERT INTO tasks(title,created_at) VALUES(?,?)", [m.next_step, today()]);
    await mudar("UPDATE metas SET task_id=? WHERE id=?", [lastId, m.id], "Está nas pendências da Maré");
  },
  somar: (el) => mudar("UPDATE metas SET current=current+1 WHERE id=?", [Number(el.dataset.id)], "Mais um"),
};

export const usarMetas = (d) => { dados = d; };

/** Home: the goals in focus for the year being looked at. */
export function quadroFoco(d) {
  dados = d;
  const ano = anoPadrao();
  const foco = d.metas.filter((m) => m.focus && m.status === "ativa" && (m.year === ano || m.year === anoAtual()));
  if (!foco.length) {
    return today().slice(5, 7) === "12" && !d.metas.some((m) => m.year === ano)
      ? `<a class="tile wide" href="#/norte"><span class="tile-label">Norte</span><span>Que tal escolher as metas de ${ano}?</span></a>` : "";
  }
  return `<section class="tile wide"><div class="spread"><span class="tile-label">Em foco</span><a href="#/norte" class="btn small ghost">Ver metas</a></div>
    ${foco.slice(0, MAX_FOCO).map((m) => `<a class="titulo-item foco-inicio" href="#/norte/meta-${m.id}"><strong>${esc(m.title)}</strong>
      <span class="muted small">${esc([progressoMeta(m, d).texto, m.next_step && `próximo: ${m.next_step}`].filter(Boolean).join(" · "))}</span></a>`).join("")}</section>`;
}

export default {
  title: "Norte",

  async render(sub) {
    if (sub === "faculdade") return telaFaculdade();
    if (sub.startsWith("materia-")) return telaMateria(sub.slice(8));
    dados = await carregarMetas();
    state.ano ||= anoPadrao();
    if (sub.startsWith("meta-")) {
      const m = porId(sub.slice(5));
      return m ? telaMeta(m) : empty("estrela", "Essa meta não existe mais.", `<a class="btn" href="#/norte">Voltar</a>`);
    }
    return { html: telaLista(), fab: { label: "Nova meta", act: "novaMeta" } };
  },

  submits: enviosFaculdade,

  actions: {
    ...acoesFaculdade,
    ...acoesMeta,
    novaMeta: () => formMeta(),
    editarMeta: (el) => formMeta(porId(el.dataset.id)),
    ano(el) { state.ano += Number(el.dataset.step); return app.refresh(); },
    revisarAno: (el) => formRevisaoAno(Number(el.dataset.ano)),
    revisarMes: () => formRevisaoMes(paraRevisar()),
    cumprir: (el) => mudar("UPDATE metas SET status='feita',focus=0,done_on=? WHERE id=?", [today(), Number(el.dataset.id)], "Meta cumprida"),
    soltarMeta: (el) => mudar("UPDATE metas SET status='solta',focus=0 WHERE id=?", [Number(el.dataset.id)], "Meta solta, sem culpa"),
    retomar: (el) => mudar("UPDATE metas SET status='ativa',done_on='' WHERE id=?", [Number(el.dataset.id)], "Retomada"),
    focar(el) {
      const m = porId(el.dataset.id);
      if (!m.focus && dados.metas.filter((x) => x.focus && x.status === "ativa" && x.year === m.year).length >= MAX_FOCO) {
        return toast(`Já há ${MAX_FOCO} em foco em ${m.year}. Tire uma primeiro.`, "error");
      }
      return mudar("UPDATE metas SET focus=? WHERE id=?", [m.focus ? 0 : 1, m.id]);
    },
    async excluirMeta(el) {
      const m = porId(el.dataset.id);
      if (!(await confirmar(`Excluir "${m.title}" de vez?${m.box_id ? " A caixinha e o dinheiro continuam em Finanças." : ""}`, { ok: "Excluir" }))) return;
      await query("DELETE FROM metas WHERE id=?", [m.id]);
      toast("Excluída");
      location.hash = "#/norte";
    },
  },
};
