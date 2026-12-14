import { batch } from "../api.js";
import { carregarEventos, ocorrencias } from "../agenda.js";
import { loadFinance, money } from "../db.js";
import { addDays, MESES, nomeMes, today } from "../datas.js";
import { icone } from "../icones.js";
import { desafiosAtuais } from "../analise.js";
import { cartaoDesafio } from "./fin_desafios.js";
import { carregarHabitos, doDia, frasesDoMes } from "../habitos_calc.js";
import { capturaRapida, relembrar, salvarRapida } from "./pesquisar.js";
import { app, esc } from "../ui.js";
import { acoesEvento, formEvento, itemEvento, maiuscula, usarEventos } from "./calendario.js";

function saudacao() {
  const h = new Date().getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

const anel = (frac) => `<svg class="ring" viewBox="0 0 36 36" aria-hidden="true">
  <circle cx="18" cy="18" r="15.5"/><circle cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${Math.round(frac * 100)} 100"/></svg>`;

export default {
  title: "Início",

  async render() {
    const hoje = today();
    const [fin, eventos, habitos, [counts, antigas]] = await Promise.all([
      loadFinance(),
      carregarEventos(),
      carregarHabitos(),
      batch([["SELECT COUNT(*) AS pendentes FROM notes WHERE done=0"],
        ["SELECT e.note_id,e.written_on,e.text,n.title FROM note_entries e JOIN notes n ON n.id=e.note_id WHERE e.written_on<=? ORDER BY e.id", [addDays(hoje, -7)]]]),
    ]);
    usarEventos(eventos);
    const c = counts[0];
    const dia = doDia(habitos, hoje);
    const frases = frasesDoMes(habitos, hoje.slice(0, 7));
    const doMes = fin.entries.filter((e) => e.month === fin.mes).reduce((s, e) => s + e.amount, 0);
    const deHoje = ocorrencias(eventos, hoje, hoje);
    // Só a próxima data de cada compromisso, para uma terapia semanal não ocupar a lista inteira.
    const depois = ocorrencias(eventos, addDays(hoje, 1), addDays(hoje, 366))
      .filter((o, i, todas) => todas.findIndex((x) => x.ev.id === o.ev.id) === i).slice(0, 4);
    const semana = new Date().toLocaleDateString("pt-BR", { weekday: "long" });

    return `
      ${capturaRapida()}
      <div class="bento">
        <section class="tile today-tile">
          <div class="today-date">
            <span class="today-num">${Number(hoje.slice(8))}</span>
            <span class="today-words"><strong>${esc(maiuscula(semana))}</strong><span>${maiuscula(MESES[Number(hoje.slice(5, 7)) - 1])} de ${hoje.slice(0, 4)}</span></span>
          </div>
          ${deHoje.length ? `<div class="plain-list">${deHoje.map((o) => itemEvento(o)).join("")}</div>`
            : `<p class="muted">${saudacao()}. Não há nada marcado para hoje.</p>`}
        </section>

        <a class="tile" href="#/habitos">
          <span class="tile-label">Hábitos de hoje</span>
          <div class="ring-wrap">${anel(dia.devidos ? dia.feitos / dia.devidos : 0)}<strong>${dia.feitos}<small>/${dia.devidos}</small></strong></div>
        </a>

        <a class="tile" href="#/pesquisar">
          <span class="tile-label">Para pesquisar</span>
          <strong class="tile-big">${c.pendentes}</strong>
          <span class="tile-sub">${c.pendentes === 1 ? "item esperando" : "itens esperando"}</span>
        </a>

        ${frases.length ? `<a class="tile wide resumo-habitos" href="#/habitos/mes"><span class="tile-label">Seu mês em hábitos</span><span>${esc(frases.join(" "))}</span></a>` : ""}

        <a class="tile wide money-tile" href="#/financas">
          <span class="tile-label">Patrimônio</span>
          <strong class="tile-big">${money(fin.nasContas + fin.nasCaixinhas)}</strong>
          <div class="money-row">
            <span><small>Gastos de ${nomeMes(fin.mes).split(" ")[0]}</small>${money(doMes)}</span>
            <span><small>Faturas em aberto</small>${money(fin.faturasAbertas)}</span>
          </div>
        </a>

        ${desafiosAtuais(fin).filter((s) => s.status !== "futuro").map((s) =>
          `<a class="wide-link" href="#/financas/desafios">${cartaoDesafio(fin, s, { compacto: true })}</a>`).join("")}

        ${relembrar(antigas)}

        <section class="tile wide">
          <div class="spread"><span class="tile-label">Próximos compromissos</span>
            <a href="#/calendario" class="btn small ghost">Ver calendário</a></div>
          ${depois.length ? `<div class="plain-list">${depois.map((o) => itemEvento(o, { mostrarData: true })).join("")}</div>`
            : `<p class="muted">Nada marcado para os próximos dias.</p><button class="btn small" data-act="novoEvento">${icone("mais")} Adicionar compromisso</button>`}
        </section>
      </div>`;
  },

  submits: {
    async rapida(form) {
      if (await salvarRapida(form)) await app.refresh();
    },
  },

  actions: { ...acoesEvento, novoEvento: () => formEvento() },
};
