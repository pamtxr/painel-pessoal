// Dinheiro que entra: salário, reembolso, Pix recebido…
import { desafiosAtuais, historico, somarMes } from "../analise.js";
import { query } from "../api.js";
import { emojiDe, money, opcoesAtivas, parseValor, round2 } from "../db.js";
import { dataBR, monthOf, nomeMes, today } from "../datas.js";
import { icone } from "../icones.js";
import { app, confirmar, empty, esc, input, openSheet, row2, select, stat, toast, valorInput } from "../ui.js";
import { navMes } from "./fin_comum.js";

const state = { mes: null };
let fin = null;

/** Lets another screen (the account statement) open the income form. */
export const usarEntradas = (dados) => { fin = dados; };

export function telaEntradas(dados) {
  fin = dados;
  const mes = state.mes || fin.mes;
  const lista = fin.incomes.filter((i) => monthOf(i.received_on) === mes);
  const total = round2(lista.reduce((s, i) => s + i.amount, 0));
  const gastos = round2(fin.entries.filter((e) => e.month === mes).reduce((s, e) => s + e.amount, 0));
  return `
    ${navMes("entradasMes", mes)}
    <div class="stats three">
      ${stat("Entrou", money(total))}
      ${stat("Gastos", money(gastos))}
      ${stat(total - gastos >= 0 ? "Sobrou" : "Faltou", money(Math.abs(total - gastos)))}
    </div>
    ${lista.length ? `<div class="list">${lista.map((i) => `
      <button class="list-item" data-act="editarEntrada" data-id="${i.id}">
        <span class="list-icon tom-salvia">${icone(emojiDe("income_kind", i.kind, "entrada"))}</span>
        <span class="list-main"><strong>${esc(i.description || i.kind)}</strong>
          <small>${esc([dataBR(i.received_on), i.kind, fin.wallets.find((w) => w.id === i.wallet_id)?.name || "conta arquivada"].join(", "))}</small></span>
        <span class="list-end">${money(i.amount)}</span></button>`).join("")}</div>`
      : empty("entrada", "Nenhuma entrada neste mês.", `<button class="btn primary" data-act="novaEntrada">Registrar entrada</button>`)}`;
}

/** Challenges a reimbursement can be taken off: the running month and the last finished one of each. */
function opcoesAbater(entrada) {
  const recentes = historico(fin).filter((s, i, todos) => todos.findIndex((x) => x.desafio.id === s.desafio.id) === i);
  const lista = [...desafiosAtuais(fin), ...recentes].map((s) => [`${s.desafio.id}|${s.mes}`, `${s.desafio.name}, ${nomeMes(s.mes)}`]);
  if (entrada?.challenge_id && !lista.some(([v]) => v === `${entrada.challenge_id}|${entrada.challenge_month}`)) {
    const d = fin.challenges.find((c) => c.id === entrada.challenge_id);
    if (d) lista.push([`${d.id}|${entrada.challenge_month}`, `${d.name}, ${nomeMes(entrada.challenge_month)}`]);
  }
  return lista.length ? [["", "Não abater"], ...lista] : [];
}

function formEntrada(e = null) {
  if (!fin.wallets.length) return toast("Cadastre uma conta primeiro.", "error");
  const tipos = [...new Set([...opcoesAtivas("income_kind"), ...(e ? [e.kind] : [])])];
  if (!tipos.length) return toast("Cadastre um tipo de entrada em Cadastros.", "error");
  const abater = opcoesAbater(e);
  openSheet({
    title: e ? "Editar entrada" : "Nova entrada",
    submit: e ? "Salvar alterações" : "Salvar entrada",
    body: `
      ${select({ name: "tipo", label: "Tipo", options: tipos, value: e?.kind || tipos[0] })}
      ${row2(valorInput({ name: "valor", label: "Valor (R$)", value: e?.amount ?? "", autofocus: !e }),
             input({ name: "dia", label: "Data", type: "date", value: e?.received_on || today() }))}
      <fieldset class="field"><legend class="field-label">Caiu em</legend><div class="pay-grid">${fin.wallets.map((w) => `
        <label class="pay"><input type="radio" name="conta" value="${w.id}"${e?.wallet_id === w.id ? " checked" : ""}>
          <span>${icone(w.kind === "Dinheiro em mãos" ? "nota" : "banco")}<em>${esc(w.name)}</em></span></label>`).join("")}</div></fieldset>
      ${input({ name: "descricao", label: "Descrição (opcional)", value: e?.description, placeholder: "Ex.: salário de dezembro, rolê que a Ana pagou de volta" })}
      ${abater.length ? select({ name: "abater", label: "Abater de um desafio", options: abater, value: e?.challenge_id ? `${e.challenge_id}|${e.challenge_month}` : "",
        hint: "Para quando é dinheiro que te devolveram: o valor sai do que você gastou no desafio." }) : ""}
      ${e ? `<div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir entrada</button></div>` : ""}`,
    actions: {
      async excluir() {
        if (!(await confirmar("Excluir esta entrada? O valor sai do saldo da conta.", { ok: "Excluir" }))) return "Nada foi excluído.";
        await query("DELETE FROM incomes WHERE id=?", [e.id]);
        toast("Entrada excluída");
      },
    },
    async onSubmit(d) {
      const valor = parseValor(d.valor);
      if (!(valor > 0)) return "Digite um valor maior que zero.";
      if (!d.dia) return "Escolha a data.";
      if (!d.conta) return "Escolha em qual conta o dinheiro caiu.";
      const [desafio, mesDesafio = ""] = (d.abater || "").split("|");
      const args = [d.dia, d.descricao.trim(), d.tipo, valor, Number(d.conta), desafio ? Number(desafio) : null, mesDesafio];
      if (e) await query("UPDATE incomes SET received_on=?,description=?,kind=?,amount=?,wallet_id=?,challenge_id=?,challenge_month=? WHERE id=?", [...args, e.id]);
      else await query("INSERT INTO incomes(received_on,description,kind,amount,wallet_id,challenge_id,challenge_month) VALUES(?,?,?,?,?,?,?)", args);
      state.mes = monthOf(d.dia);
      toast(desafio ? "Entrada salva e abatida do desafio" : "Entrada salva");
    },
  });
}

export const acoesEntradas = {
  novaEntrada: () => formEntrada(),
  editarEntrada: (el) => formEntrada(fin.incomes.find((i) => i.id === Number(el.dataset.id))),
  entradasMes(el) {
    state.mes = somarMes(state.mes || fin.mes, Number(el.dataset.step));
    return app.refresh();
  },
};
