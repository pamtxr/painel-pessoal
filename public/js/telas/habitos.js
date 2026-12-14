import { batch, query } from "../api.js";
import { addDays, addMonths, DIAS_ABREV, daysBetween, daysInMonth, diaMes, monthOf, nomeMes, today, weekday, ymd } from "../datas.js";
import { app, badge, comboInput, confirmar, empty, esc, fmtNum, input, openSheet, progress, row2, sectionTitle, segTabs, select, stat, toast } from "../ui.js";

const ABAS = [["hoje", "Hoje"], ["semana", "Semana"], ["mes", "Mês"], ["lista", "Meus hábitos"]];
const EMOJIS = ["✅", "📖", "💧", "🏃", "🧘", "🧴", "💪", "🥗", "😴", "🧹", "💊", "🚶", "🎧", "✍️", "🦷", "🌞",
  "🧠", "🎨", "🐶", "🪥", "🍎", "☕", "🛏️", "💰", "📵", "🧺", "🌱", "🚿"];
const UNIDADES = ["L", "ml", "copos", "min", "h", "páginas", "km", "passos", "vezes"];
const TAGS_PADRAO = ["Saúde", "Fitness", "Social", "Trabalho", "Manhã", "Estudo", "Casa", "Bem-estar"];
const FREQUENCIAS = [["day", "Todo dia"], ["week", "Vezes por semana"], ["month", "Vezes por mês"]];
const CHECK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>`;

const state = { dia: null, semana: 0, tags: new Set(), mes: null, mostrar: "todos" };
let cache = {}; // dados da última tela, usados pelas ações
const refresh = () => app.refresh();

const rotuloFreq = (h) => (h.freq_type === "week" ? `${h.freq_count}x por semana` : h.freq_type === "month" ? `${h.freq_count}x por mês` : "Todo dia");
const rotuloMeta = (h) => (h.unit ? `${fmtNum(h.target)} ${h.unit}` : "Feito / não feito");
const titulo = (h) => `<div class="card-title"><span>${esc(h.name)}</span>${h.tag ? badge(h.tag, "green") : ""}</div>`;

/** Days in a row up to `dia`; today still being open does not break the streak. */
function sequencia(datas, dia) {
  let d = datas.has(dia) ? dia : addDays(dia, -1);
  let total = 0;
  while (datas.has(d)) { total++; d = addDays(d, -1); }
  return total;
}

function agrupar(rows) {
  const out = new Map();
  for (const r of rows) {
    if (!out.has(r.habit_id)) out.set(r.habit_id, new Set());
    out.get(r.habit_id).add(r.logged_on);
  }
  return out;
}

const registrar = (habitId, dia, feito, quantidade) =>
  query(`INSERT INTO habit_logs(habit_id,logged_on,done,amount) VALUES(?,?,?,?)
    ON CONFLICT(habit_id,logged_on) DO UPDATE SET done=excluded.done,amount=excluded.amount`, [habitId, dia, feito ? 1 : 0, quantidade]);

// ---------- Hoje ----------
async function telaHoje() {
  const hoje = today();
  const dia = state.dia && state.dia <= hoje ? state.dia : hoje;
  const [habits, feitosRows] = await batch([
    [`SELECT h.id,h.name,h.emoji,h.tag,h.freq_type,h.freq_count,h.target,h.unit,COALESCE(l.done,0) AS done,l.amount
      FROM habits h LEFT JOIN habit_logs l ON l.habit_id=h.id AND l.logged_on=? WHERE h.active=1 ORDER BY h.id`, [dia]],
    ["SELECT habit_id,logged_on FROM habit_logs WHERE done=1 AND logged_on<=?", [dia]],
  ]);
  cache.habits = habits;
  cache.dia = dia;
  const datasPor = agrupar(feitosRows);
  const inicioSemana = addDays(dia, -weekday(dia));
  const semana = new Set(Array.from({ length: 7 }, (_, i) => addDays(inicioSemana, i)));
  const label = dia === hoje ? "Hoje" : dia === addDays(hoje, -1) ? "Ontem" : new Date(`${dia}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "short" });

  let concluidos = 0, devidos = 0;
  const cards = habits.map((h) => {
    const datas = datasPor.get(h.id) || new Set();
    const feito = Boolean(h.done);
    const qtd = Number(h.amount || 0);
    let extra = "", metaCumprida = true;
    if (h.freq_type === "day") {
      const seguidos = sequencia(datas, dia);
      if (seguidos) extra = `<span class="habit-meta">🔥 ${seguidos} dia${seguidos > 1 ? "s" : ""} seguido${seguidos > 1 ? "s" : ""}</span>`;
    } else {
      const feitas = h.freq_type === "week" ? [...datas].filter((d) => semana.has(d)).length : [...datas].filter((d) => monthOf(d) === monthOf(dia)).length;
      extra = progress(feitas / h.freq_count, `${feitas} de ${h.freq_count} ${h.freq_type === "week" ? "nesta semana" : "neste mês"}`);
      metaCumprida = feitas >= h.freq_count;
    }
    concluidos += feito ? 1 : 0;
    devidos += h.freq_type === "day" || feito || !metaCumprida ? 1 : 0;

    const controle = h.unit
      ? `<div class="stepper">
          <button data-act="passo" data-id="${h.id}" data-step="-1" aria-label="Menos">−</button>
          <input type="text" inputmode="decimal" value="${fmtNum(qtd)}" data-change="quantidade" data-id="${h.id}" aria-label="Quanto você fez (${esc(h.unit)})">
          <button data-act="passo" data-id="${h.id}" data-step="1" aria-label="Mais">+</button>
          <span class="unit">${esc(h.unit)}</span></div>`
      : `<button class="check${feito ? " on" : ""}" data-act="alternar" data-id="${h.id}" aria-pressed="${feito}" aria-label="${feito ? "Desmarcar" : "Marcar"} ${esc(h.name)}">${CHECK}</button>`;
    return `<div class="card stack${feito ? " done" : ""}">
      <div class="habit"><span class="habit-emoji">${esc(h.emoji)}</span>
        <div class="habit-main">${titulo(h)}<span class="habit-meta">${esc(rotuloFreq(h))} · ${esc(rotuloMeta(h))}</span></div>
        ${h.unit ? "" : controle}</div>
      ${h.unit ? `<div class="spread">${controle}${feito ? badge("✓ Meta batida", "green") : ""}</div>${progress(qtd / h.target, `${fmtNum(qtd)} de ${fmtNum(h.target)} ${h.unit}`)}` : ""}
      ${extra}</div>`;
  });

  return `
    <div class="daynav card tight">
      <button class="icon-btn" data-act="dia" data-step="-1" aria-label="Dia anterior">◀</button>
      <strong>${esc(label.charAt(0).toUpperCase() + label.slice(1))}</strong>
      <button class="icon-btn" data-act="dia" data-step="1" aria-label="Dia seguinte"${dia >= hoje ? " disabled" : ""}>▶</button>
    </div>
    ${habits.length ? `<div class="card">${progress(devidos ? concluidos / devidos : 1, `${concluidos} de ${devidos} concluídos`)}</div>
      <div class="stack">${cards.join("")}</div>`
      : empty("🌱", "Nenhum hábito ainda. Cadastre o primeiro.", `<button class="btn primary" data-act="novo">Novo hábito</button>`)}`;
}

// ---------- Semana ----------
async function telaSemana() {
  const hoje = today();
  const inicio = addDays(addDays(hoje, -weekday(hoje)), 7 * state.semana);
  const dias = Array.from({ length: 7 }, (_, i) => addDays(inicio, i));
  const fim = dias[6];
  const [habitos, registros] = await batch([
    [`SELECT id,name,emoji,tag,freq_type,freq_count,target,unit,created_at FROM habits
      WHERE active=1 OR id IN (SELECT habit_id FROM habit_logs WHERE done=1 AND logged_on BETWEEN ? AND ?) ORDER BY id`, [inicio, fim]],
    ["SELECT habit_id,logged_on FROM habit_logs WHERE done=1 AND logged_on<=?", [fim]],
  ]);
  const feitas = agrupar(registros);
  cache.semana = { habitos, feitas };
  const nav = `<div class="daynav card tight">
    <button class="icon-btn" data-act="semana" data-step="-1" aria-label="Semana anterior">◀</button>
    <strong>${diaMes(inicio)} a ${diaMes(fim)}${state.semana === 0 ? " · esta semana" : ""}</strong>
    <button class="icon-btn" data-act="semana" data-step="1" aria-label="Semana seguinte"${state.semana >= 0 ? " disabled" : ""}>▶</button></div>`;
  if (!habitos.length) return nav + empty("🌱", "Nenhum hábito ainda. Cadastre o primeiro.", `<button class="btn primary" data-act="novo">Novo hábito</button>`);

  const etiquetas = [...new Set(habitos.map((h) => h.tag).filter(Boolean))].sort();
  for (const t of state.tags) if (!etiquetas.includes(t)) state.tags.delete(t);
  const visiveis = habitos.filter((h) => !state.tags.size || state.tags.has(h.tag));
  const feitoEm = (h, iso) => feitas.get(h.id)?.has(iso);

  const faixa = dias.map((d, i) => {
    const futuro = d > hoje;
    const devidosDia = visiveis.filter((h) => (h.freq_type === "day" && h.created_at <= d) || feitoEm(h, d));
    const feitosDia = devidosDia.filter((h) => feitoEm(h, d)).length;
    const largura = futuro || !devidosDia.length ? 0 : Math.round((100 * feitosDia) / devidosDia.length);
    return `<div class="d${d === hoje ? " today" : ""}${futuro ? " future" : ""}"><div>${d === hoje ? "Hoje" : DIAS_ABREV[i]}</div>
      <div class="box">${futuro ? "–" : `${feitosDia}/${devidosDia.length}`}<div class="bar"><i style="width:${largura}%"></i></div></div></div>`;
  }).join("");

  const referencia = hoje < fim ? hoje : fim;
  const cards = visiveis.map((h) => {
    const datas = feitas.get(h.id) || new Set();
    const naSemana = dias.filter((d) => datas.has(d)).length;
    let status;
    if (h.freq_type === "day") {
      const seguidos = sequencia(datas, referencia);
      status = `${seguidos ? `🔥 ${seguidos} seguido(s) · ` : ""}${naSemana}/7 nesta semana`;
    } else if (h.freq_type === "week") status = `${naSemana}/${h.freq_count} nesta semana`;
    else status = `${[...datas].filter((d) => monthOf(d) === monthOf(referencia)).length}/${h.freq_count} no mês · ${naSemana} nesta semana`;
    if (h.unit) status += ` · marcar = ${fmtNum(h.target)} ${h.unit}`;
    return `<div class="card">
      <div class="habit"><span class="habit-emoji">${esc(h.emoji)}</span><div class="habit-main">${titulo(h)}<span class="habit-meta">${esc(status)}</span></div></div>
      <div class="weekpick">${dias.map((d, i) => `<button class="${datas.has(d) ? "on" : ""}" data-act="marcarDia" data-id="${h.id}" data-dia="${d}"
        aria-pressed="${datas.has(d)}" aria-label="${DIAS_ABREV[i]} ${diaMes(d)}"${d > hoje ? " disabled" : ""}>${DIAS_ABREV[i]}</button>`).join("")}</div></div>`;
  }).join("");

  return `${nav}
    ${etiquetas.length ? `<div class="chips">${etiquetas.map((t) => `<button class="chip${state.tags.has(t) ? " on" : ""}" data-act="tag" data-tag="${esc(t)}">${esc(t)}</button>`).join("")}</div>` : ""}
    <div class="strip">${faixa}</div>
    <div class="stack">${cards}</div>`;
}

// ---------- Mês ----------
async function telaMes() {
  const hoje = today();
  const [[{ primeiro }]] = await batch([["SELECT MIN(d) AS primeiro FROM (SELECT MIN(created_at) AS d FROM habits UNION ALL SELECT MIN(logged_on) FROM habit_logs)"]]);
  const primeiroMes = monthOf(primeiro || hoje);
  const atual = monthOf(hoje);
  const mes = state.mes && state.mes >= primeiroMes && state.mes <= atual ? state.mes : atual;
  const y = Number(mes.slice(0, 4)), m = Number(mes.slice(5, 7));
  const total = daysInMonth(y, m);
  const inicioMes = ymd(y, m, 1);
  const fimMes = ymd(y, m, total);
  const ultimoDia = fimMes < hoje ? fimMes : hoje;

  const [habitos, registros] = await batch([
    [`SELECT id,name,emoji,tag,freq_type,freq_count,target,unit,created_at FROM habits
      WHERE active=1 OR id IN (SELECT habit_id FROM habit_logs WHERE done=1 AND substr(logged_on,1,7)=?) ORDER BY id`, [mes]],
    ["SELECT habit_id,logged_on,done,amount FROM habit_logs WHERE substr(logged_on,1,7)=?", [mes]],
  ]);
  const nav = `<div class="daynav card tight">
    <button class="icon-btn" data-act="mes" data-step="-1" aria-label="Mês anterior"${mes > primeiroMes ? "" : " disabled"}>◀</button>
    <strong>${esc(nomeMes(mes).replace(/^./, (c) => c.toUpperCase()))}</strong>
    <button class="icon-btn" data-act="mes" data-step="1" aria-label="Mês seguinte"${mes < atual ? "" : " disabled"}>▶</button></div>`;
  if (!habitos.length) return nav + empty("🌱", "Nenhum hábito ainda. Cadastre o primeiro.", `<button class="btn primary" data-act="novo">Novo hábito</button>`);

  const diasFeitos = new Map(), qtd = new Map(), diasQtd = new Map();
  for (const r of registros) {
    if (r.done) (diasFeitos.get(r.habit_id) || diasFeitos.set(r.habit_id, new Set()).get(r.habit_id)).add(r.logged_on);
    if (r.amount) { qtd.set(r.habit_id, (qtd.get(r.habit_id) || 0) + Number(r.amount)); diasQtd.set(r.habit_id, (diasQtd.get(r.habit_id) || 0) + 1); }
  }
  const resumos = habitos.map((h) => {
    const feitos = diasFeitos.get(h.id) || new Set();
    // Dias antes do hábito existir (ou do primeiro registro) não contam contra ele.
    const comeco = [h.created_at.slice(0, 10), ...feitos].sort()[0];
    const desde = comeco > inicioMes ? comeco : inicioMes;
    const elegiveis = Math.max(daysBetween(desde, ultimoDia) + 1, 0);
    const esperado = h.freq_type === "day" ? elegiveis : h.freq_type === "month" ? h.freq_count : Math.ceil((h.freq_count * elegiveis) / 7);
    return { h, feitos, esperado };
  });
  const cumpridos = resumos.filter((r) => r.esperado && r.feitos.size >= r.esperado).length;
  const diasComRegistro = new Set(resumos.flatMap((r) => [...r.feitos])).size;
  const registrosTotal = resumos.reduce((s, r) => s + r.feitos.size, 0);

  if (state.mostrar !== "todos" && !habitos.some((h) => String(h.id) === state.mostrar)) state.mostrar = "todos";
  const celulas = DIAS_ABREV.map((d) => `<div class="h">${d}</div>`);
  for (let i = 0; i < weekday(inicioMes); i++) celulas.push('<div class="c blank"></div>');
  for (let d = 1; d <= total; d++) {
    const iso = ymd(y, m, d);
    let classes = `c${iso === hoje ? " today" : ""}${iso > hoje ? " future" : ""}`;
    let estilo = "", detalhe = "";
    if (state.mostrar === "todos") {
      const devidos = habitos.filter((h) => (h.freq_type === "day" && h.created_at <= iso) || diasFeitos.get(h.id)?.has(iso));
      const feitos = devidos.filter((h) => diasFeitos.get(h.id)?.has(iso)).length;
      if (iso <= hoje && devidos.length) {
        detalhe = `<small>${feitos}/${devidos.length}</small>`;
        if (feitos) estilo = ` style="background:color-mix(in srgb, var(--accent) ${Math.round(20 + (70 * feitos) / devidos.length)}%, transparent)"`;
      }
    } else if (diasFeitos.get(Number(state.mostrar))?.has(iso)) {
      classes += " done";
      detalhe = "<small>✓</small>";
    }
    celulas.push(`<div class="${classes}"${estilo}>${d}${detalhe}</div>`);
  }

  return `${nav}
    <div class="stats three">${stat("Metas cumpridas", `${cumpridos} de ${resumos.length}`)}${stat("Registros no mês", String(registrosTotal))}${stat("Dias com registro", String(diasComRegistro))}</div>
    ${sectionTitle("Calendário")}
    <div class="card stack">
      <select data-change="mostrar" aria-label="Mostrar">
        <option value="todos">Todos os hábitos</option>
        ${habitos.map((h) => `<option value="${h.id}"${String(h.id) === state.mostrar ? " selected" : ""}>${esc(h.emoji)} ${esc(h.name)}</option>`).join("")}
      </select>
      <div class="cal">${celulas.join("")}</div>
    </div>
    ${sectionTitle("Por hábito")}
    <div class="stack">${resumos.map(({ h, feitos, esperado }) => {
      const soma = qtd.get(h.id) || 0, n = diasQtd.get(h.id) || 0;
      return `<div class="card stack">
        <div class="habit"><span class="habit-emoji">${esc(h.emoji)}</span><div class="habit-main">${titulo(h)}<span class="habit-meta">${esc(rotuloFreq(h))} · ${esc(rotuloMeta(h))}</span></div></div>
        ${esperado ? progress(feitos.size / esperado, `${feitos.size} de ${esperado}`) : `<span class="habit-meta">${feitos.size} registro(s)</span>`}
        ${h.unit ? `<span class="habit-meta">Total: ${fmtNum(soma)} ${esc(h.unit)} · média de ${fmtNum(n ? soma / n : 0)} ${esc(h.unit)} por dia com registro</span>` : ""}
      </div>`;
    }).join("")}</div>`;
}

// ---------- Meus hábitos ----------
async function telaLista() {
  const habitos = await query("SELECT * FROM habits WHERE active=1 ORDER BY id");
  cache.lista = habitos;
  if (!habitos.length) return empty("🌱", "Nenhum hábito ainda. Cadastre o primeiro.", `<button class="btn primary" data-act="novo">Novo hábito</button>`);
  return `<div class="list">${habitos.map((h) => `
    <button class="list-item" data-act="editar" data-id="${h.id}">
      <span class="list-icon">${esc(h.emoji)}</span>
      <span class="list-main"><strong>${esc(h.name)}</strong><small>${esc([rotuloFreq(h), rotuloMeta(h), h.tag].filter(Boolean).join(" · "))}</small></span>
      <span class="muted" aria-hidden="true">›</span></button>`).join("")}</div>
    <p class="hint">Toque num hábito para editar ou arquivar. Arquivar esconde o hábito e mantém o histórico.</p>`;
}

async function formHabito(h = null) {
  const usadas = (await query("SELECT DISTINCT tag FROM habits WHERE tag<>''")).map((r) => r.tag);
  const tags = [...new Set([...TAGS_PADRAO, ...usadas])].sort();
  const emojis = h && !EMOJIS.includes(h.emoji) ? [...EMOJIS, h.emoji] : EMOJIS;
  const escolhido = h?.emoji || EMOJIS[0];
  openSheet({
    title: h ? "Editar hábito" : "Novo hábito",
    submit: h ? "Salvar alterações" : "Cadastrar hábito",
    body: `
      ${input({ name: "nome", label: "Nome do hábito", value: h?.name, placeholder: "Ex.: leitura, beber água, limpeza de pele", autofocus: !h })}
      <div class="field"><span class="field-label">Emoji</span>
        <div class="emoji-grid">${emojis.map((e) => `<label><input type="radio" name="emoji" value="${esc(e)}"${e === escolhido ? " checked" : ""}><span>${esc(e)}</span></label>`).join("")}</div>
        <input name="emojiOutro" placeholder="ou cole outro emoji aqui" maxlength="8" autocomplete="off"></div>
      ${comboInput({ name: "tag", label: "Etiqueta (opcional)", value: h?.tag, options: tags, placeholder: "Saúde, Fitness, Casa…", hint: "Para agrupar e filtrar. Escolha uma ou digite outra." })}
      ${row2(select({ name: "freq", label: "Frequência", options: FREQUENCIAS, value: h?.freq_type || "day" }),
             `<div class="vezes"${!h || h.freq_type === "day" ? " hidden" : ""}>${input({ name: "vezes", label: "Quantas vezes", type: "number", min: 1, max: 31, inputmode: "numeric", value: h?.freq_count || 3 })}</div>`)}
      ${row2(comboInput({ name: "unidade", label: "Unidade (opcional)", value: h?.unit, options: UNIDADES, placeholder: "L, min, páginas…" }),
             input({ name: "meta", label: "Meta por dia", type: "text", inputmode: "decimal", value: h ? fmtNum(h.target) : "1" }))}
      <p class="hint">Sem unidade, o hábito é só marcar como feito. Com unidade (ex.: 2 L de água), ele conta como feito quando você atinge a meta.</p>
      ${h ? `<div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="arquivar">Arquivar hábito</button></div>` : ""}`,
    onReady(dlg) {
      dlg.querySelector("[name=freq]").addEventListener("change", (e) => { dlg.querySelector(".vezes").hidden = e.target.value === "day"; });
      dlg.querySelector("[name=emojiOutro]").addEventListener("input", (e) => {
        if (e.target.value.trim()) dlg.querySelectorAll("[name=emoji]").forEach((r) => (r.checked = false));
      });
    },
    actions: {
      async arquivar() {
        if (!(await confirmar(`Arquivar "${h.name}"? O histórico dele é mantido.`, { ok: "Arquivar" }))) return "Nada mudou.";
        await query("UPDATE habits SET active=0 WHERE id=?", [h.id]);
        toast("Hábito arquivado");
      },
    },
    async onSubmit(d) {
      const nome = d.nome.trim(), unidade = d.unidade.trim();
      const vezes = parseInt(d.vezes, 10) || 1;
      const meta = Number(String(d.meta).replace(",", "."));
      if (!nome) return "Digite o nome do hábito.";
      if (d.freq === "week" && vezes > 7) return "Por semana, o máximo é 7 vezes.";
      if (unidade && !(meta > 0)) return "A meta precisa ser maior que zero.";
      const args = [nome, (d.emojiOutro || d.emoji || "✅").trim(), d.tag.trim(), d.freq, d.freq === "day" ? 1 : vezes, unidade ? meta : 1, unidade];
      if (h) await query("UPDATE habits SET name=?,emoji=?,tag=?,freq_type=?,freq_count=?,target=?,unit=? WHERE id=?", [...args, h.id]);
      else await query("INSERT INTO habits(name,emoji,tag,freq_type,freq_count,target,unit,created_at) VALUES(?,?,?,?,?,?,?,?)", [...args, today()]);
      toast(h ? "Hábito atualizado" : "Hábito criado 🌱");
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
      el.classList.toggle("on");
      await registrar(h.id, cache.dia, !h.done, h.done ? 0 : 1);
      await refresh();
    },
    passo(el) {
      const h = cache.habits.find((x) => x.id === Number(el.dataset.id));
      // 2 L -> 0,5 · 8 copos -> 1 · 1500 ml -> 100 · 10000 passos -> 1000
      const step = h.target < 5 ? 0.5 : h.target < 50 ? 1 : 10 ** (Math.floor(Math.log10(h.target)) - 1);
      return salvarQuantidade(h, Number(h.amount || 0) + step * Number(el.dataset.step));
    },
    semana(el) { state.semana = Math.min(0, state.semana + Number(el.dataset.step)); return refresh(); },
    tag(el) {
      const t = el.dataset.tag;
      state.tags.has(t) ? state.tags.delete(t) : state.tags.add(t);
      return refresh();
    },
    async marcarDia(el) {
      const h = cache.semana.habitos.find((x) => x.id === Number(el.dataset.id));
      const feito = cache.semana.feitas.get(h.id)?.has(el.dataset.dia);
      el.classList.toggle("on");
      await registrar(h.id, el.dataset.dia, !feito, feito ? 0 : h.unit ? h.target : 1);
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
      const v = Number(el.value.replace(",", "."));
      if (Number.isNaN(v)) return toast("Digite um número.", "error");
      return salvarQuantidade(h, v);
    },
    mostrar(el) { state.mostrar = el.value; return refresh(); },
  },
};
