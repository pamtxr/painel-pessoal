import { batch } from "../api.js";
import { loadFinance, money } from "../db.js";
import { today } from "../datas.js";
import { esc, stat } from "../ui.js";

function saudacao() {
  const h = new Date().getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

export default {
  title: "Início",

  async render() {
    const hoje = today();
    const [fin, [counts]] = await Promise.all([
      loadFinance(),
      batch([[`SELECT
        (SELECT COUNT(*) FROM habits WHERE active=1 AND (freq_type='day' OR id IN (SELECT habit_id FROM habit_logs WHERE logged_on=? AND done=1))) AS devidos,
        (SELECT COUNT(*) FROM habit_logs l JOIN habits h ON h.id=l.habit_id WHERE h.active=1 AND l.logged_on=? AND l.done=1) AS feitos,
        (SELECT COUNT(*) FROM notes WHERE done=0) AS pendentes`, [hoje, hoje]]]),
    ]);
    const c = counts[0];
    const doMes = fin.entries.filter((e) => e.month === fin.mes).reduce((s, e) => s + e.amount, 0);
    const deHoje = fin.entries.filter((e) => e.date === hoje).reduce((s, e) => s + e.amount, 0);
    const data = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });

    const atalho = (href, icon, title, text) => `<a class="list-item" href="${href}">
      <span class="list-icon">${icon}</span><span class="list-main"><strong>${esc(title)}</strong><small>${esc(text)}</small></span>
      <span class="muted" aria-hidden="true">›</span></a>`;

    return `
      <div><p class="muted">${esc(data.charAt(0).toUpperCase() + data.slice(1))}</p><h2 style="font-size:1.25rem">${saudacao()} 🌿</h2></div>
      <div class="stats">
        ${stat("Patrimônio (contas + caixinhas)", money(fin.nasContas + fin.nasCaixinhas), `Depois das faturas: ${money(fin.nasContas + fin.nasCaixinhas - fin.faturasAbertas)}`, "hero")}
        ${stat("Gastos neste mês", money(doMes))}
        ${stat("Gastos hoje", money(deHoje))}
        ${stat("Hábitos de hoje", `${c.feitos} / ${c.devidos}`)}
        ${stat("Faturas em aberto", money(fin.faturasAbertas))}
        ${stat("Nas contas", money(fin.nasContas))}
        ${stat("Para pesquisar", String(c.pendentes))}
      </div>
      <div class="section-title"><h3>Seu espaço</h3></div>
      <div class="list">
        ${atalho("#/financas", "💰", "Finanças", "Gastos, contas, cartões, assinaturas e caixinhas")}
        ${atalho("#/habitos", "✅", "Hábitos", "Rotina, consistência e acompanhamento")}
        ${atalho("#/pesquisar", "🔎", "Quero pesquisar", "Assuntos, livros, filmes e ideias para depois")}
        ${atalho("#/cadastros", "⚙️", "Cadastros", "Tipos de pesquisa e categorias de gastos")}
      </div>`;
  },
};
