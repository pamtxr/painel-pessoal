// Aba "Contas e caixinhas": contas, transferências, ajuste de saldo, extrato e caixinhas.
import { somarMes } from "../analise.js";
import { batch, query } from "../api.js";
import { money, parseValor, round2 } from "../db.js";
import { dataBR, MESES, monthOf, today } from "../datas.js";
import { icone } from "../icones.js";
import { app, badge, confirmar, empty, esc, input, openSheet, progress, row2, sectionTitle, select, stat, toast, valorInput } from "../ui.js";
import { usarEntradas } from "./fin_entradas.js";

const TIPOS_CONTA = ["Conta bancária", "Dinheiro em mãos"];
const NOME_MOV = { deposit: "Depósito", withdraw: "Resgate", yield: "Rendimento" };
const ICONE_MOV = { deposit: "entrada", withdraw: "saida", yield: "rendimento" };
const state = { conta: null };
let fin = null;
let extratoCaixas = [];
let itensConta = [];

const soma = (lista, chave) => round2(lista.reduce((s, x) => s + (x[chave] || 0), 0));
const contaPor = (id) => fin.wallets.find((w) => w.id === Number(id));
const iconeConta = (w) => icone(w.kind === "Dinheiro em mãos" ? "nota" : "banco");

// ---------- Contas ----------

function formConta(conta = null) {
  openSheet({
    title: conta ? "Editar conta" : "Nova conta",
    submit: conta ? "Salvar alterações" : "Adicionar conta",
    body: `
      ${input({ name: "nome", label: "Nome", value: conta?.name, placeholder: "Ex.: Nubank, Conta salário, Carteira", autofocus: !conta })}
      ${select({ name: "tipo", label: "Tipo", options: TIPOS_CONTA, value: conta?.kind })}
      ${valorInput({ name: "saldo", label: "Saldo inicial (R$)", value: conta ? conta.initial_balance : "", hint: conta ? "Para acertar o saldo de hoje, prefira \"Ajustar saldo\" no extrato da conta." : "Quanto há nessa conta agora." })}
      ${conta ? `<div class="sheet-section"><p class="hint">Só dá para arquivar uma conta zerada. O histórico dela é mantido.</p>
        <button type="button" class="btn danger-ghost" data-sheet-act="arquivar">Arquivar conta</button></div>` : ""}`,
    actions: {
      async arquivar() {
        const [{ n }] = await query("SELECT COUNT(*) AS n FROM savings_boxes WHERE wallet_id=? AND active=1", [conta.id]);
        if (n) return "Essa conta ainda tem caixinhas. Mova ou arquive as caixinhas primeiro.";
        if (Math.abs(conta.current_balance) > 0.005) return `Essa conta ainda tem ${money(conta.current_balance)}. Transfira o dinheiro ou ajuste o saldo para zero antes.`;
        if (!(await confirmar(`Arquivar a conta ${conta.name}?`, { ok: "Arquivar" }))) return "Nada mudou.";
        await query("UPDATE wallets SET active=0 WHERE id=?", [conta.id]);
        state.conta = null;
        toast("Conta arquivada");
      },
    },
    async onSubmit(d) {
      const nome = d.nome.trim();
      const saldo = d.saldo.trim() ? parseValor(d.saldo) : 0;
      if (!nome) return "Digite o nome da conta.";
      if (Number.isNaN(saldo)) return "Saldo inválido.";
      if (conta) await query("UPDATE wallets SET name=?,kind=?,initial_balance=? WHERE id=?", [nome, d.tipo, saldo, conta.id]);
      else await query("INSERT INTO wallets(name,kind,initial_balance) VALUES(?,?,?)", [nome, d.tipo, saldo]);
      toast("Conta salva");
    },
  });
}

const escolhaConta = (name, label, marcada) => `<fieldset class="field"><legend class="field-label">${label}</legend><div class="pay-grid">${fin.wallets.map((w) => `
  <label class="pay"><input type="radio" name="${name}" value="${w.id}"${w.id === marcada ? " checked" : ""}>
    <span>${iconeConta(w)}<em>${esc(w.name)}<br><small>${money(w.current_balance)}</small></em></span></label>`).join("")}</div></fieldset>`;

function formTransferencia(origem = null) {
  if (fin.wallets.length < 2) return toast("Você precisa de pelo menos duas contas.", "error");
  openSheet({
    title: "Transferir entre contas",
    submit: "Transferir",
    body: `
      ${escolhaConta("de", "Sai de", origem)}
      ${escolhaConta("para", "Vai para", null)}
      ${row2(valorInput({ name: "valor", label: "Valor (R$)" }), input({ name: "dia", label: "Data", type: "date", value: today() }))}
      ${input({ name: "obs", label: "Observação (opcional)" })}
      <p class="hint">Transferência não é gasto nem entrada: só muda o dinheiro de lugar.</p>`,
    async onSubmit(d) {
      const valor = parseValor(d.valor);
      const de = contaPor(d.de), para = contaPor(d.para);
      if (!de || !para) return "Escolha de onde sai e para onde vai.";
      if (de.id === para.id) return "Escolha duas contas diferentes.";
      if (!(valor > 0)) return "Digite um valor maior que zero.";
      if (valor > de.current_balance + 0.005) return `${de.name} só tem ${money(de.current_balance)}. Se o banco mostra mais, ajuste o saldo antes.`;
      await query("INSERT INTO transfers(moved_on,from_id,to_id,amount,note) VALUES(?,?,?,?,?)", [d.dia || today(), de.id, para.id, valor, d.obs.trim()]);
      toast("Transferência feita");
    },
  });
}

function formAjuste(conta) {
  openSheet({
    title: `Ajustar saldo: ${conta.name}`,
    submit: "Ajustar",
    body: `
      <p>No painel: <strong>${money(conta.current_balance)}</strong></p>
      ${valorInput({ name: "saldo", label: "Saldo que o banco mostra agora (R$)", autofocus: true })}
      ${input({ name: "obs", label: "Motivo (opcional)", placeholder: "Ex.: tarifa, gasto esquecido" })}
      <p class="hint">A diferença fica registrada no extrato como ajuste. Não entra na Análise nem nos desafios.</p>`,
    async onSubmit(d) {
      const saldo = parseValor(d.saldo);
      if (Number.isNaN(saldo)) return "Digite o saldo atual.";
      const diferenca = round2(saldo - conta.current_balance);
      if (!diferenca) return "O saldo já está igual.";
      await query("INSERT INTO adjustments(wallet_id,adjusted_on,amount,note) VALUES(?,?,?,?)", [conta.id, today(), diferenca, d.obs.trim()]);
      toast(`Saldo ajustado em ${money(diferenca)}`);
    },
  });
}

// ---------- Caixinhas ----------

function formCaixinha(caixa = null) {
  if (!fin.wallets.length) return toast("Crie uma conta antes de adicionar caixinhas.", "error");
  openSheet({
    title: caixa ? "Editar caixinha" : "Nova caixinha",
    submit: caixa ? "Salvar alterações" : "Criar caixinha",
    body: `
      ${input({ name: "nome", label: "Nome da caixinha", value: caixa?.name, placeholder: "Ex.: Reserva de emergência, Viagem", autofocus: !caixa })}
      ${select({ name: "conta", label: "Conta", options: fin.wallets.map((w) => [w.id, w.name]), value: caixa?.wallet_id,
        hint: caixa ? "Trocar a conta vale daqui para frente; o que já foi depositado ou resgatado não muda." : "" })}
      ${valorInput({ name: "inicial", label: "Dinheiro que já estava guardado (R$)", value: caixa?.initial_balance || "", hint: "Não sai do saldo da conta." })}
      ${row2(valorInput({ name: "meta", label: "Meta (R$, opcional)", value: caixa?.goal || "" }),
             input({ name: "prazo", label: "Até quando", type: "month", value: caixa?.goal_date || "" }))}
      ${caixa ? `<div class="sheet-section"><p class="hint">Só dá para arquivar uma caixinha sem saldo.</p>
        <button type="button" class="btn danger-ghost" data-sheet-act="arquivar">Arquivar caixinha</button></div>` : ""}`,
    actions: {
      async arquivar() {
        if (Math.abs(caixa.balance) > 0.005) return `Essa caixinha ainda tem ${money(caixa.balance)}. Faça um resgate antes.`;
        await query("UPDATE savings_boxes SET active=0 WHERE id=?", [caixa.id]);
        toast("Caixinha arquivada");
      },
    },
    async onSubmit(d) {
      const nome = d.nome.trim();
      const meta = d.meta.trim() ? parseValor(d.meta) : 0;
      const inicial = d.inicial.trim() ? parseValor(d.inicial) : 0;
      if (!nome) return "Digite o nome da caixinha.";
      if (!(meta >= 0)) return "Meta inválida.";
      if (!(inicial >= 0)) return "Valor já guardado inválido.";
      if (d.prazo && !/^\d{4}-\d{2}$/.test(d.prazo)) return "Escreva o prazo como ano-mês, por exemplo 2027-06.";
      const args = [nome, Number(d.conta), meta, inicial, d.prazo || ""];
      if (caixa) await query("UPDATE savings_boxes SET name=?,wallet_id=?,goal=?,initial_balance=?,goal_date=? WHERE id=?", [...args, caixa.id]);
      else await query("INSERT INTO savings_boxes(name,wallet_id,goal,initial_balance,goal_date) VALUES(?,?,?,?,?)", args);
      toast("Caixinha salva");
    },
  });
}

/** New movement, or edit `mov` (a row of the savings statement). */
function formMovimento({ caixaId = null, mov = null } = {}) {
  if (!fin.boxes.length) return toast("Crie uma caixinha primeiro.", "error");
  const tipos = [["deposit", "Depósito (conta → caixinha)"], ["withdraw", "Resgate (caixinha → conta)"], ["yield", "Rendimento (valor que rendeu)"],
    ...(mov ? [] : [["saldo", "Informar saldo atual (calcula o rendimento)"]])];
  openSheet({
    title: mov ? "Editar movimentação" : "Movimentar caixinha",
    submit: mov ? "Salvar alterações" : "Salvar movimentação",
    body: `
      ${select({ name: "caixa", label: "Caixinha", options: fin.boxes.map((b) => [b.id, `${b.name}, ${money(b.balance)}`]), value: mov?.box_id || caixaId, disabled: Boolean(mov) })}
      ${select({ name: "tipo", label: "Tipo", options: tipos, value: mov?.kind || "deposit" })}
      ${row2(valorInput({ name: "valor", label: "Valor (R$)", value: mov?.amount ?? "", autofocus: !mov }), input({ name: "dia", label: "Data", type: "date", value: mov?.entry_on || today() }))}
      ${input({ name: "obs", label: "Observação (opcional)", value: mov?.note })}
      ${mov ? `<div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir movimentação</button></div>` : ""}`,
    onReady(dlg) {
      const tipo = dlg.querySelector("[name=tipo]");
      const rotulo = dlg.querySelector("[name=valor]").closest(".field").querySelector(".field-label");
      tipo.addEventListener("change", () => { rotulo.textContent = tipo.value === "saldo" ? "Saldo atual (R$)" : "Valor (R$)"; });
    },
    actions: {
      async excluir() {
        const caixa = fin.boxes.find((b) => b.id === mov.box_id);
        const semEle = caixa.balance + (mov.kind === "withdraw" ? mov.amount : -mov.amount);
        if (semEle < -0.005) return "Sem esta movimentação a caixinha ficaria negativa. Exclua primeiro o resgate.";
        if (!(await confirmar(`Excluir ${NOME_MOV[mov.kind].toLowerCase()} de ${money(mov.amount)}?`, { ok: "Excluir" }))) return "Nada foi excluído.";
        await query("DELETE FROM box_entries WHERE id=?", [mov.id]);
        toast("Movimentação excluída");
      },
    },
    async onSubmit(d) {
      const caixa = fin.boxes.find((b) => b.id === (mov?.box_id || Number(d.caixa)));
      const conta = contaPor(mov?.wallet_id || caixa.wallet_id);
      let tipo = d.tipo;
      let valor = parseValor(d.valor);
      if (tipo === "saldo") {
        const rendeu = round2(valor - caixa.balance);
        if (Number.isNaN(rendeu)) return "Digite o saldo atual.";
        if (rendeu <= 0) return `O painel já tem ${money(caixa.balance)}. Se saiu dinheiro, registre um resgate.`;
        tipo = "yield";
        valor = rendeu;
      }
      if (!(valor > 0)) return "Digite um valor maior que zero.";
      // Ao editar, desconta o efeito antigo antes de conferir.
      const antigo = mov ? (mov.kind === "withdraw" ? -mov.amount : mov.amount) : 0;
      const novo = caixa.balance - antigo + (tipo === "withdraw" ? -valor : valor);
      if (novo < -0.005) return `Essa caixinha só tem ${money(caixa.balance)}.`;
      const disponivel = (conta?.current_balance ?? 0) + (mov?.kind === "deposit" ? mov.amount : 0);
      if (tipo === "deposit" && valor > disponivel + 0.005) return `${conta?.name || "A conta"} só tem ${money(disponivel)}.`;
      const args = [d.dia || today(), tipo, valor, d.obs.trim()];
      if (mov) await query("UPDATE box_entries SET entry_on=?,kind=?,amount=?,note=? WHERE id=?", [...args, mov.id]);
      else await query("INSERT INTO box_entries(entry_on,kind,amount,note,box_id,wallet_id) VALUES(?,?,?,?,?,?)", [...args, caixa.id, caixa.wallet_id]);
      toast(d.tipo === "saldo" ? `Rendimento de ${money(valor)} registrado` : "Movimentação salva");
    },
  });
}

function textoMeta(b) {
  if (!(b.goal > 0)) return "";
  const falta = round2(b.goal - b.balance);
  let frase = falta <= 0 ? "Meta alcançada" : `Faltam ${money(falta)}`;
  if (falta > 0 && b.goal_date) {
    const agora = monthOf(today());
    let meses = 1;
    while (somarMes(agora, meses - 1) < b.goal_date && meses < 600) meses++;
    const ate = `${MESES[Number(b.goal_date.slice(5, 7)) - 1]} de ${b.goal_date.slice(0, 4)}`;
    frase += b.goal_date < agora ? `, o prazo era ${ate}` : `: guarde ${money(Math.ceil((falta / meses) * 100) / 100)} por mês até ${ate}`;
  }
  return `${progress(b.balance / b.goal, `${Math.min(100, Math.round((100 * b.balance) / b.goal))}% da meta de ${money(b.goal)}. ${frase}.`)}`;
}

// ---------- Telas ----------

async function telaExtrato(conta) {
  const id = conta.id;
  const [gastos, entradas, faturas, caixas, transf, ajustes] = await batch([
    ["SELECT id,spent_on AS data,description,category,amount FROM expenses WHERE wallet_id=?", [id]],
    ["SELECT id,received_on AS data,description,kind,amount FROM incomes WHERE wallet_id=?", [id]],
    ["SELECT p.id,p.paid_on AS data,p.amount,p.ref_month,p.card_id,c.name FROM card_payments p JOIN credit_cards c ON c.id=p.card_id WHERE p.wallet_id=?", [id]],
    [`SELECT e.id,e.entry_on AS data,e.kind,e.amount,b.name FROM box_entries e JOIN savings_boxes b ON b.id=e.box_id
      WHERE COALESCE(e.wallet_id,b.wallet_id)=? AND e.kind<>'yield'`, [id]],
    ["SELECT id,moved_on AS data,from_id,to_id,amount,note FROM transfers WHERE from_id=? OR to_id=?", [id, id]],
    ["SELECT id,adjusted_on AS data,amount,note FROM adjustments WHERE wallet_id=?", [id]],
  ]);
  const nome = (w) => contaPor(w)?.name || "conta arquivada";
  itensConta = [
    ...gastos.map((g) => ({ data: g.data, titulo: g.description, sub: g.category, valor: -g.amount, ic: "recibo", attrs: `data-act="editarGasto" data-id="${g.id}"` })),
    ...entradas.map((e) => ({ data: e.data, titulo: e.description || e.kind, sub: e.kind, valor: e.amount, ic: "entrada", attrs: `data-act="editarEntrada" data-id="${e.id}"` })),
    ...faturas.map((f) => ({ data: f.data, titulo: `Fatura ${f.name}`, sub: "Pagamento de cartão", valor: -f.amount, ic: "cartao", attrs: `data-act="verFatura" data-card="${f.card_id}" data-mes="${f.ref_month}"` })),
    ...caixas.map((c) => ({ data: c.data, titulo: c.name, sub: `${NOME_MOV[c.kind]} na caixinha`, valor: c.kind === "deposit" ? -c.amount : c.amount, ic: "cofre" })),
    ...transf.map((t) => ({ data: t.data, titulo: t.from_id === id ? `Para ${nome(t.to_id)}` : `De ${nome(t.from_id)}`, sub: t.note || "Transferência", valor: t.from_id === id ? -t.amount : t.amount, ic: "repetir", attrs: `data-act="excluirTransferencia" data-id="${t.id}"` })),
    ...ajustes.map((a) => ({ data: a.data, titulo: "Ajuste de saldo", sub: a.note || "Acerto com o banco", valor: a.amount, ic: "ajustes", attrs: `data-act="excluirAjuste" data-id="${a.id}"` })),
  ].sort((a, b) => b.data.localeCompare(a.data));

  return `
    <button class="btn small ghost voltar" data-act="fecharExtrato">${icone("esquerda")}Contas e caixinhas</button>
    <div class="card stack">
      <div class="card-head"><div class="card-title">${iconeConta(conta)}<span>${esc(conta.name)}</span></div>
        <button class="btn small ghost" data-act="editarConta" data-id="${id}">Editar</button></div>
      <strong class="big-value">${money(conta.current_balance)}</strong>
      <div class="row-gap"><button class="btn small" data-act="transferir" data-id="${id}">Transferir</button>
        <button class="btn small" data-act="ajustar" data-id="${id}">Ajustar saldo</button></div>
    </div>
    ${sectionTitle("Extrato")}
    <div class="list">${itensConta.map((i) => `
      <${i.attrs ? "button" : "div"} class="list-item" ${i.attrs || ""}>
        <span class="list-icon">${icone(i.ic)}</span>
        <span class="list-main"><strong>${esc(i.titulo)}</strong><small>${dataBR(i.data)}, ${esc(i.sub)}</small></span>
        <span class="list-end${i.valor > 0 ? " positivo" : ""}">${i.valor > 0 ? "+" : "−"}${money(Math.abs(i.valor))}</span></${i.attrs ? "button" : "div"}>`).join("")}
      <div class="list-item"><span class="list-icon">${icone("marcador")}</span>
        <span class="list-main"><strong>Saldo inicial</strong></span><span class="list-end">${money(conta.initial_balance)}</span></div>
    </div>
    <p class="hint">Movimentações de caixinha se editam no extrato das caixinhas.</p>`;
}

export async function telaContas(dados) {
  fin = dados;
  usarEntradas(dados);
  const aberta = state.conta && contaPor(state.conta);
  if (aberta) return telaExtrato(aberta);
  state.conta = null;
  extratoCaixas = await query(`SELECT e.id,e.box_id,e.entry_on,e.kind,e.amount,e.note,e.wallet_id,b.name AS box_name
    FROM box_entries e JOIN savings_boxes b ON b.id=e.box_id WHERE b.active=1 ORDER BY e.entry_on DESC,e.id DESC LIMIT 50`);
  const rendeuMes = soma(fin.boxes, "month_yield");

  return `
    <div class="stats three">
      ${stat("Patrimônio total", money(fin.nasContas + fin.nasCaixinhas))}
      ${stat("Nas contas", money(fin.nasContas))}
      ${stat("Nas caixinhas", money(fin.nasCaixinhas), rendeuMes > 0 ? `Rendeu ${money(rendeuMes)} no mês` : "")}
    </div>
    ${sectionTitle("Contas", `<span class="row-gap">${fin.wallets.length > 1 ? `<button class="btn small ghost" data-act="transferir">Transferir</button>` : ""}
      <button class="btn small ghost" data-act="novaConta">Nova conta</button></span>`)}
    ${fin.wallets.length ? `<div class="list">${fin.wallets.map((w) => `
      <button class="list-item" data-act="abrirExtrato" data-id="${w.id}">
        <span class="list-icon">${iconeConta(w)}</span>
        <span class="list-main"><strong>${esc(w.name)}</strong><small>${esc(w.kind)}</small></span>
        <span class="list-end${w.current_balance < -0.005 ? " negativo" : ""}">${money(w.current_balance)}</span></button>`).join("")}</div>
      <p class="hint">Toque numa conta para ver o extrato.</p>`
      : empty("banco", "Adicione sua primeira conta, por exemplo o Nubank.", `<button class="btn primary" data-act="novaConta">Adicionar conta</button>`)}
    ${fin.wallets.length ? `
      ${sectionTitle("Caixinhas", `<button class="btn small ghost" data-act="novaCaixinha">Nova caixinha</button>`)}
      ${fin.boxes.length ? `<div class="stack">${fin.boxes.map((b) => `
        <div class="card stack">
          <div class="card-head"><div class="card-title">${esc(b.name)} ${badge(b.wallet_name)}</div>
            <button class="icon-btn" data-act="editarCaixinha" data-id="${b.id}" aria-label="Editar caixinha">${icone("editar")}</button></div>
          <div class="spread"><strong class="big-value">${money(b.balance)}</strong>
            <button class="btn small" data-act="movimentar" data-id="${b.id}">Movimentar</button></div>
          ${b.total_yield > 0 ? `<span class="muted small">Rendeu ${money(b.month_yield)} neste mês e ${money(b.total_yield)} no total</span>` : ""}
          ${textoMeta(b)}
        </div>`).join("")}</div>
        ${sectionTitle("Extrato das caixinhas")}
        ${extratoCaixas.length ? `<div class="list">${extratoCaixas.map((r) => `
          <button class="list-item" data-act="editarMov" data-id="${r.id}">
            <span class="list-icon">${icone(ICONE_MOV[r.kind])}</span>
            <span class="list-main"><strong>${esc(r.box_name)}</strong><small>${esc(NOME_MOV[r.kind])}, ${dataBR(r.entry_on)}${r.note ? `, ${esc(r.note)}` : ""}</small></span>
            <span class="list-end">${r.kind === "withdraw" ? "−" : "+"}${money(r.amount)}</span></button>`).join("")}</div>`
          : `<p class="muted">Nenhuma movimentação ainda.</p>`}`
      : empty("cofre", "Nenhuma caixinha ainda. Crie uma para guardar dinheiro com um objetivo.", `<button class="btn primary" data-act="novaCaixinha">Criar caixinha</button>`)}` : ""}`;
}

async function excluirLinha(tabela, id, pergunta) {
  if (!(await confirmar(pergunta, { ok: "Excluir" }))) return;
  await query(`DELETE FROM ${tabela} WHERE id=?`, [Number(id)]);
  toast("Excluído");
  await app.refresh();
}

export const acoesContas = {
  novaConta: () => formConta(),
  editarConta: (el) => formConta(contaPor(el.dataset.id)),
  abrirExtrato(el) { state.conta = Number(el.dataset.id); window.scrollTo(0, 0); return app.refresh(); },
  fecharExtrato() { state.conta = null; return app.refresh(); },
  transferir: (el) => formTransferencia(el.dataset.id ? Number(el.dataset.id) : null),
  ajustar: (el) => formAjuste(contaPor(el.dataset.id)),
  excluirTransferencia: (el) => excluirLinha("transfers", el.dataset.id, "Excluir esta transferência? Os dois saldos voltam ao que eram."),
  excluirAjuste: (el) => excluirLinha("adjustments", el.dataset.id, "Excluir este ajuste de saldo?"),
  novaCaixinha: () => formCaixinha(),
  editarCaixinha: (el) => formCaixinha(fin.boxes.find((b) => b.id === Number(el.dataset.id))),
  movimentar: (el) => formMovimento({ caixaId: Number(el.dataset.id) }),
  editarMov: (el) => formMovimento({ mov: extratoCaixas.find((r) => r.id === Number(el.dataset.id)) }),
};
