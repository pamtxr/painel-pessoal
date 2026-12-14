import { batch, query } from "../api.js";
import {
  categorias, chaveMeio, emojiDe, opcoes, generateSubscriptions, invoiceDates, invoiceMonth, loadFinance, meiosPagamento, money, parseValor,
} from "../db.js";
import { addMonths, dataBR, daysInMonth, diaMes, nomeMes, today, ymd } from "../datas.js";
import {
  app, badge, confirmar, empty, esc, input, openSheet, progress, row2, sectionTitle, segTabs, select, stat, toast, valorInput,
} from "../ui.js";

const refresh = () => app.refresh();

const ABAS = [["resumo", "Resumo"], ["gastos", "Gastos"], ["contas", "Contas e caixinhas"], ["cartoes", "Cartões"], ["assinaturas", "Assinaturas"]];
/** Active categories, plus the one already saved on the item if it was archived. */
const comAtual = (atual) => (atual && !categorias().includes(atual) ? [...categorias(), atual] : categorias());
const iconeCategoria = (c) => emojiDe("expense_category", c, "📦");
const TIPOS_CONTA = ["Conta bancária", "Dinheiro em mãos"];
const TIPOS_MOV = [["deposit", "Depósito (conta → caixinha)"], ["withdraw", "Resgate (caixinha → conta)"], ["yield", "Rendimento"]];
const NOME_MOV = { deposit: "Depósito", withdraw: "Resgate", yield: "Rendimento" };

// Filtros que ficam guardados enquanto o app está aberto.
const state = { mesGastos: null, categoria: "", cartao: null, fatura: {} };
let fin = null; // último carregamento, usado pelas ações

const sum = (list, key = "amount") => list.reduce((s, x) => s + (x[key] || 0), 0);
const valorOk = (v) => (v > 0 ? null : "Digite um valor maior que zero.");
const nomeOk = (s, what) => (String(s || "").trim() ? null : `Digite o nome ${what}.`);

function monthNav(act, ym, label = nomeMes(ym), { canNext = true } = {}) {
  return `<div class="daynav card tight">
    <button class="icon-btn" data-act="${act}" data-step="-1" aria-label="Mês anterior">◀</button>
    <strong>${esc(label.charAt(0).toUpperCase() + label.slice(1))}</strong>
    <button class="icon-btn" data-act="${act}" data-step="1" aria-label="Mês seguinte"${canNext ? "" : " disabled"}>▶</button></div>`;
}

function proximaCobranca(dia, hoje) {
  const y = Number(hoje.slice(0, 4)), m = Number(hoje.slice(5, 7));
  const este = ymd(y, m, Math.min(dia, daysInMonth(y, m)));
  if (este >= hoje) return este;
  const s = addMonths(ymd(y, m, 1), 1);
  const sy = Number(s.slice(0, 4)), sm = Number(s.slice(5, 7));
  return ymd(sy, sm, Math.min(dia, daysInMonth(sy, sm)));
}

// ---------- Formulários ----------

function formGasto(gasto = null) {
  const meios = meiosPagamento(fin.wallets, fin.cards);
  if (!Object.keys(meios).length) return toast("Cadastre uma conta ou um cartão primeiro.", "error");
  const atual = gasto ? chaveMeio(gasto.wallet_id, gasto.card_id) : Object.keys(meios)[0];
  const opcoesMeio = Object.entries(meios).map(([k, m]) => [k, m.label]);
  if (gasto && !meios[atual]) opcoesMeio.push([atual, `${gasto.source} (arquivado)`]);
  const ehCartao = atual.startsWith("cartao:");
  openSheet({
    title: gasto ? "Editar compra" : "Novo gasto",
    submit: gasto ? "Salvar alterações" : "Salvar gasto",
    body: `
      ${input({ name: "descricao", label: "O que você pagou?", value: gasto?.description, placeholder: "Ex.: mercado, almoço, ônibus", autofocus: !gasto, required: true })}
      ${row2(valorInput({ name: "valor", label: "Valor total (R$)", value: gasto?.purchase_total }),
             input({ name: "dia", label: "Data da compra", type: "date", value: gasto?.purchase_date || today() }))}
      ${select({ name: "meio", label: "Pago com", options: opcoesMeio, value: atual })}
      <div class="parcelas"${ehCartao ? "" : " hidden"}>${input({ name: "parcelas", label: "Parcelas", type: "number", min: 1, max: 48, value: gasto?.installments || 1, inputmode: "numeric",
        hint: "O total é dividido em parcelas iguais, uma por mês, cada uma na fatura certa." })}</div>
      ${select({ name: "categoria", label: "Categoria", options: comAtual(gasto?.category), value: gasto?.category || categorias()[0] })}
      ${input({ name: "obs", label: "Observação (opcional)", value: gasto?.note })}
      ${gasto ? `<div class="sheet-section">${gasto.installments > 1 ? `<p class="hint">Excluir apaga a compra inteira (${gasto.installments} parcelas, ${money(gasto.purchase_total)}).</p>` : ""}
        <button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir compra</button></div>` : ""}`,
    onReady(dlg) {
      dlg.querySelector("[name=meio]").addEventListener("change", (e) => {
        dlg.querySelector(".parcelas").hidden = !e.target.value.startsWith("cartao:");
      });
    },
    actions: {
      async excluir() {
        if (!(await confirmar("Excluir esta compra de vez?", { ok: "Excluir" }))) return "Nada foi excluído.";
        await query("DELETE FROM expenses WHERE id=?", [gasto.expense_id]);
        toast("Compra excluída");
      },
    },
    async onSubmit(d) {
      const valor = parseValor(d.valor);
      const meio = meios[d.meio] || { wallet_id: gasto?.wallet_id, card_id: gasto?.card_id };
      const parcelas = meio.card_id ? Math.max(1, Math.min(48, parseInt(d.parcelas, 10) || 1)) : 1;
      const erro = (!d.descricao.trim() && "Preencha o que você pagou.") || valorOk(valor) || (!d.dia && "Escolha a data.") || (!d.categoria && "Cadastre uma categoria em Cadastros (⚙️ no topo).");
      if (erro) return erro;
      const args = [d.dia, d.descricao.trim(), d.categoria, valor, d.obs.trim(), meio.wallet_id, meio.card_id, parcelas];
      if (gasto) await query("UPDATE expenses SET spent_on=?,description=?,category=?,amount=?,note=?,wallet_id=?,card_id=?,installments=? WHERE id=?", [...args, gasto.expense_id]);
      else await query("INSERT INTO expenses(spent_on,description,category,amount,note,wallet_id,card_id,installments) VALUES(?,?,?,?,?,?,?,?)", args);
      toast(gasto ? "Compra atualizada" : "Gasto salvo ✓");
    },
  });
}

function formConta(conta = null) {
  openSheet({
    title: conta ? "Editar conta" : "Nova conta",
    submit: conta ? "Salvar alterações" : "Adicionar conta",
    body: `
      ${input({ name: "nome", label: "Nome", value: conta?.name, placeholder: "Ex.: Nubank, Conta salário, Carteira", autofocus: !conta })}
      ${select({ name: "tipo", label: "Tipo", options: TIPOS_CONTA, value: conta?.kind })}
      ${valorInput({ name: "saldo", label: "Saldo inicial (R$)", value: conta ? conta.initial_balance : "", hint: "Quanto havia nessa conta quando você começou a registrar os gastos." })}
      ${conta ? `<div class="sheet-section"><p class="hint">Arquivar esconde a conta. Os gastos dela continuam no histórico.</p>
        <button type="button" class="btn danger-ghost" data-sheet-act="arquivar">Arquivar conta</button></div>` : ""}`,
    actions: {
      async arquivar() {
        const [{ n }] = await query("SELECT COUNT(*) AS n FROM savings_boxes WHERE wallet_id=? AND active=1", [conta.id]);
        if (n) return "Essa conta ainda tem caixinhas. Mova ou arquive as caixinhas primeiro.";
        if (!(await confirmar(`Arquivar a conta ${conta.name}?`, { ok: "Arquivar" }))) return "Nada mudou.";
        await query("UPDATE wallets SET active=0 WHERE id=?", [conta.id]);
        toast("Conta arquivada");
      },
    },
    async onSubmit(d) {
      const saldo = d.saldo.trim() ? parseValor(d.saldo) : 0;
      const erro = nomeOk(d.nome, "da conta") || (Number.isNaN(saldo) && "Saldo inválido.");
      if (erro) return erro;
      if (conta) await query("UPDATE wallets SET name=?,kind=?,initial_balance=? WHERE id=?", [d.nome.trim(), d.tipo, saldo, conta.id]);
      else await query("INSERT INTO wallets(name,kind,initial_balance) VALUES(?,?,?)", [d.nome.trim(), d.tipo, saldo]);
      toast("Conta salva ✓");
    },
  });
}

function formCaixinha(caixa = null) {
  if (!fin.wallets.length) return toast("Crie uma conta antes de adicionar caixinhas.", "error");
  const contas = fin.wallets.map((w) => [w.id, w.name]);
  openSheet({
    title: caixa ? "Editar caixinha" : "Nova caixinha",
    submit: caixa ? "Salvar alterações" : "Criar caixinha",
    body: `
      ${input({ name: "nome", label: "Nome da caixinha", value: caixa?.name, placeholder: "Ex.: Reserva de emergência, Viagem", autofocus: !caixa })}
      ${select({ name: "conta", label: "Conta", options: contas, value: caixa?.wallet_id })}
      ${valorInput({ name: "meta", label: "Meta (R$, opcional)", value: caixa?.goal || "" })}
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
      const meta = d.meta.trim() ? parseValor(d.meta) : 0;
      const erro = nomeOk(d.nome, "da caixinha") || ((Number.isNaN(meta) || meta < 0) && "Meta inválida.");
      if (erro) return erro;
      if (caixa) await query("UPDATE savings_boxes SET name=?,wallet_id=?,goal=? WHERE id=?", [d.nome.trim(), Number(d.conta), meta, caixa.id]);
      else await query("INSERT INTO savings_boxes(name,wallet_id,goal) VALUES(?,?,?)", [d.nome.trim(), Number(d.conta), meta]);
      toast("Caixinha salva ✓");
    },
  });
}

function formMovimento(caixaId = null) {
  if (!fin.boxes.length) return toast("Crie uma caixinha primeiro.", "error");
  openSheet({
    title: "Movimentar caixinha",
    submit: "Salvar movimentação",
    body: `
      ${select({ name: "caixa", label: "Caixinha", options: fin.boxes.map((b) => [b.id, `${b.name} · ${money(b.balance)}`]), value: caixaId })}
      ${select({ name: "tipo", label: "Tipo", options: TIPOS_MOV })}
      ${row2(valorInput({ name: "valor", label: "Valor (R$)", autofocus: true }), input({ name: "dia", label: "Data", type: "date", value: today() }))}
      ${input({ name: "obs", label: "Observação (opcional)", hint: "Para rendimento, use o valor que o app do banco mostra." })}`,
    async onSubmit(d) {
      const valor = parseValor(d.valor);
      const caixa = fin.boxes.find((b) => b.id === Number(d.caixa));
      const erro = valorOk(valor) || (d.tipo === "withdraw" && valor > caixa.balance + 0.005 && `Essa caixinha só tem ${money(caixa.balance)}.`);
      if (erro) return erro;
      await query("INSERT INTO box_entries(box_id,entry_on,kind,amount,note) VALUES(?,?,?,?,?)", [caixa.id, d.dia || today(), d.tipo, valor, d.obs.trim()]);
      toast("Movimentação salva ✓");
    },
  });
}

function formCartao(cartao = null, usado = 0) {
  if (!fin.wallets.length) return toast("Cadastre uma conta antes: é dela que sai o pagamento da fatura.", "error");
  openSheet({
    title: cartao ? "Editar cartão" : "Novo cartão",
    submit: cartao ? "Salvar alterações" : "Cadastrar cartão",
    body: `
      ${input({ name: "nome", label: "Nome do cartão", value: cartao?.name, placeholder: "Ex.: Nubank, Inter", autofocus: !cartao })}
      ${valorInput({ name: "limite", label: "Limite (R$)", value: cartao?.credit_limit ?? "" })}
      ${row2(input({ name: "fecha", label: "Dia do fechamento", type: "number", min: 1, max: 31, inputmode: "numeric", value: cartao?.closing_day ?? 1 }),
             input({ name: "vence", label: "Dia do vencimento", type: "number", min: 1, max: 31, inputmode: "numeric", value: cartao?.due_day ?? 10 }))}
      <p class="hint">Compras feitas até o dia do fechamento entram na fatura que fecha naquele mês.${cartao ? " Mudar o fechamento muda a fatura das compras já registradas." : ""}</p>
      ${select({ name: "conta", label: "Conta que paga a fatura", options: fin.wallets.map((w) => [w.id, w.name]), value: cartao?.wallet_id })}
      ${cartao ? `<div class="sheet-section"><p class="hint">Só dá para arquivar sem faturas em aberto. O histórico é mantido.</p>
        <button type="button" class="btn danger-ghost" data-sheet-act="arquivar">Arquivar cartão</button></div>` : ""}`,
    actions: {
      async arquivar() {
        if (usado > 0.005) return `Esse cartão ainda tem ${money(usado)} em faturas em aberto. Pague ou exclua as compras antes.`;
        await query("UPDATE credit_cards SET active=0 WHERE id=?", [cartao.id]);
        state.cartao = null;
        toast("Cartão arquivado");
      },
    },
    async onSubmit(d) {
      const limite = d.limite.trim() ? parseValor(d.limite) : 0;
      const fecha = parseInt(d.fecha, 10), vence = parseInt(d.vence, 10);
      const dia = (n) => n >= 1 && n <= 31;
      const erro = nomeOk(d.nome, "do cartão") || ((Number.isNaN(limite) || limite < 0) && "Limite inválido.") || ((!dia(fecha) || !dia(vence)) && "Os dias precisam estar entre 1 e 31.");
      if (erro) return erro;
      const args = [d.nome.trim(), limite, fecha, vence, Number(d.conta)];
      if (cartao) await query("UPDATE credit_cards SET name=?,credit_limit=?,closing_day=?,due_day=?,wallet_id=? WHERE id=?", [...args, cartao.id]);
      else state.cartao = (await query("INSERT INTO credit_cards(name,credit_limit,closing_day,due_day,wallet_id) VALUES(?,?,?,?,?)", args)).lastId;
      toast("Cartão salvo ✓");
    },
  });
}

function formAssinatura(sub = null) {
  const meios = meiosPagamento(fin.wallets, fin.cards);
  if (!Object.keys(meios).length) return toast("Cadastre uma conta ou um cartão antes.", "error");
  const atual = sub ? chaveMeio(sub.wallet_id, sub.card_id) : Object.keys(meios)[0];
  const opcoes = Object.entries(meios).map(([k, m]) => [k, m.label]);
  if (sub && !meios[atual]) opcoes.push([atual, "(removido)"]);
  const listaCategorias = comAtual(sub?.category);
  openSheet({
    title: sub ? sub.name : "Nova assinatura",
    submit: sub ? "Salvar alterações" : "Cadastrar assinatura",
    body: `
      ${input({ name: "nome", label: "Nome", value: sub?.name, placeholder: "Ex.: Globoplay, Claude", autofocus: !sub })}
      ${row2(valorInput({ name: "valor", label: "Valor mensal (R$)", value: sub?.amount ?? "" }),
             input({ name: "dia", label: "Dia da cobrança", type: "number", min: 1, max: 31, inputmode: "numeric", value: sub?.day ?? Number(today().slice(8)) }))}
      ${select({ name: "meio", label: "Pago com", options: opcoes, value: atual })}
      ${select({ name: "categoria", label: "Categoria", options: listaCategorias, value: sub?.category || (categorias().includes("Assinaturas") ? "Assinaturas" : categorias()[0]) })}
      ${sub ? `<p class="hint">O novo valor vale para as próximas cobranças. As já lançadas continuam como estavam.</p>`
            : input({ name: "inicio", label: "Começou em", type: "date", value: today(), hint: "As cobranças são lançadas nos gastos a partir dessa data." })}
      ${sub ? `<div class="sheet-section row-gap">
        ${sub.active ? `<button type="button" class="btn" data-sheet-act="pausar">⏸ Pausar</button>` : `<button type="button" class="btn" data-sheet-act="reativar">▶ Reativar</button>`}
        <button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir</button></div>` : ""}`,
    actions: {
      async pausar() { await query("UPDATE subscriptions SET active=0 WHERE id=?", [sub.id]); toast("Assinatura pausada"); },
      async reativar() {
        await query("UPDATE subscriptions SET active=1,start_on=? WHERE id=?", [today(), sub.id]);
        await generateSubscriptions();
        toast("Assinatura reativada");
      },
      async excluir() {
        if (!(await confirmar("Excluir a assinatura? As cobranças já lançadas nos gastos continuam lá.", { ok: "Excluir" }))) return "Nada foi excluído.";
        await batch([["DELETE FROM subscriptions WHERE id=?", [sub.id]], ["UPDATE expenses SET subscription_id=NULL WHERE subscription_id=?", [sub.id]]]);
        toast("Assinatura excluída");
      },
    },
    async onSubmit(d) {
      const valor = parseValor(d.valor), dia = parseInt(d.dia, 10);
      const meio = meios[d.meio] || { wallet_id: sub?.wallet_id, card_id: sub?.card_id };
      const erro = nomeOk(d.nome, "da assinatura") || valorOk(valor) || (!(dia >= 1 && dia <= 31) && "O dia precisa estar entre 1 e 31.") || (!d.categoria && "Cadastre uma categoria em Cadastros (⚙️ no topo).");
      if (erro) return erro;
      const args = [d.nome.trim(), valor, d.categoria, meio.card_id, meio.wallet_id, dia];
      if (sub) await query("UPDATE subscriptions SET name=?,amount=?,category=?,card_id=?,wallet_id=?,day=? WHERE id=?", [...args, sub.id]);
      else {
        await query("INSERT INTO subscriptions(name,amount,category,card_id,wallet_id,day,start_on) VALUES(?,?,?,?,?,?,?)", [...args, d.inicio || today()]);
        await generateSubscriptions();
      }
      toast("Assinatura salva ✓");
    },
  });
}

function formPagarFatura(card, mes, total) {
  const contas = fin.wallets.map((w) => [w.id, `${w.name} · ${money(w.current_balance)}`]);
  if (!contas.length) return toast("Cadastre uma conta para pagar a fatura.", "error");
  openSheet({
    title: `Pagar fatura de ${nomeMes(mes)}`,
    submit: `Pagar ${money(total)}`,
    body: `
      <p>${esc(card.name)} · <strong>${money(total)}</strong></p>
      ${select({ name: "conta", label: "Pagar com a conta", options: contas, value: fin.wallets.some((w) => w.id === card.wallet_id) ? card.wallet_id : contas[0][0] })}
      ${input({ name: "dia", label: "Data do pagamento", type: "date", value: today() })}`,
    async onSubmit(d) {
      await query("INSERT INTO card_payments(card_id,ref_month,paid_on,amount,wallet_id) VALUES(?,?,?,?,?)", [card.id, mes, d.dia || today(), total, Number(d.conta)]);
      toast("Fatura paga ✓");
    },
  });
}

// ---------- Seções ----------

function telaResumo() {
  const hoje = today();
  const doMes = fin.entries.filter((e) => e.month === fin.mes);
  const assin = fin.subs.filter((s) => s.active);
  const rendeu = sum(fin.boxes, "month_yield");
  const vencimentos = fin.usage
    .flatMap(({ card, invoices }) => Object.entries(invoices).filter(([, inv]) => !inv.paid).map(([month, inv]) => ({ card, month, inv })))
    .sort((a, b) => (a.inv.due < b.inv.due ? -1 : 1)).slice(0, 6);

  const porCategoria = {};
  for (const e of doMes) porCategoria[e.category] = (porCategoria[e.category] || 0) + e.amount;
  const totalMes = sum(doMes);
  const ordenadas = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);
  const maior = ordenadas[0]?.[1] || 1;

  return `
    <div class="stats">
      ${stat("Patrimônio (contas + caixinhas)", money(fin.nasContas + fin.nasCaixinhas), `Depois de pagar todas as faturas: ${money(fin.nasContas + fin.nasCaixinhas - fin.faturasAbertas)}`, "hero")}
      ${stat("Nas contas", money(fin.nasContas))}
      ${stat("Nas caixinhas", money(fin.nasCaixinhas), fin.boxes.length ? `Rendeu ${money(rendeu)} no mês` : "")}
      ${stat("Gastos no mês", money(totalMes), "Parcelas contam no mês em que vencem")}
      ${stat("Gastos hoje", money(sum(fin.entries.filter((e) => e.date === hoje))))}
      ${stat("Faturas em aberto", money(fin.faturasAbertas), "Inclui parcelas futuras")}
      ${stat("Assinaturas", `${money(sum(assin))}/mês`, `${assin.length} ativa(s)`)}
    </div>
    ${vencimentos.length ? `${sectionTitle("Próximos vencimentos")}
      <div class="list">${vencimentos.map(({ card, month, inv }) => `
        <a class="list-item" href="#/financas/cartoes" data-act="verFatura" data-card="${card.id}" data-mes="${month}">
          <span class="list-icon">💳</span>
          <span class="list-main"><strong>${esc(card.name)} · ${esc(nomeMes(month))}</strong>
            <small>Vence em ${dataBR(inv.due)}${hoje > inv.closing ? " · já fechada" : ` · fecha em ${dataBR(inv.closing)}`}</small></span>
          <span class="list-end">${money(inv.total)}</span></a>`).join("")}</div>` : ""}
    ${sectionTitle(`Gastos de ${nomeMes(fin.mes)} por categoria`)}
    <div class="card">${ordenadas.length ? `<div class="bars">${ordenadas.map(([cat, v]) => `
      <div class="bar-row" title="${esc(cat)}: ${money(v)} (${Math.round((100 * v) / totalMes)}%)">
        <span>${iconeCategoria(cat)} ${esc(cat)}</span>
        <span class="bar-val">${money(v)}<small>${Math.round((100 * v) / totalMes)}%</small></span>
        <div class="bar-track"><i style="width:${((100 * v) / maior).toFixed(1)}%"></i></div></div>`).join("")}</div>`
      : `<p class="muted">Nenhum gasto neste mês ainda.</p>`}</div>`;
}

function telaGastos() {
  const mes = state.mesGastos || fin.mes;
  const lista = fin.entries.filter((e) => e.month === mes && (!state.categoria || e.category === state.categoria));
  const porDia = {};
  for (const e of lista) (porDia[e.date] ||= []).push(e);
  const semana = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");

  return `
    ${monthNav("mesGastos", mes)}
    <div class="spread">
      <select data-change="categoria" aria-label="Categoria" style="width:auto;flex:1;max-width:240px">
        ${[["", "Todas as categorias"], ...opcoes("expense_category").map((o) => [o.label, o.active ? o.label : `${o.label} (arquivada)`])].map(([v, l]) => `<option value="${esc(v)}"${v === state.categoria ? " selected" : ""}>${esc(l)}</option>`).join("")}
      </select>
      <div style="text-align:right"><div class="muted small">Total</div><strong class="num" style="font-size:1.15rem">${money(sum(lista))}</strong></div>
    </div>
    ${lista.length ? `<div class="list">${Object.entries(porDia).map(([dia, itens]) => `
      <div class="list-group-title spread"><span>${diaMes(dia)} · ${semana(dia)}</span><span class="num">${money(sum(itens))}</span></div>
      ${itens.map((e) => `
        <button class="list-item" data-act="editarGasto" data-id="${e.expense_id}" data-k="${e.installment}">
          <span class="list-icon">${iconeCategoria(e.category)}</span>
          <span class="list-main"><strong>${esc(e.description)}</strong>
            <small>${esc([e.source, e.installment && `parcela ${e.installment}`, e.category, e.note].filter(Boolean).join(" · "))}</small></span>
          <span class="list-end">${money(e.amount)}</span></button>`).join("")}`).join("")}</div>`
      : empty("🧾", "Nenhum gasto encontrado neste mês.", `<button class="btn primary" data-act="novoGasto">Adicionar gasto</button>`)}
    <p class="hint">Toque numa compra para editar ou excluir. Cada parcela aparece no mês em que vence.</p>`;
}

function telaContas() {
  const extratoTipo = { deposit: "⬆️", withdraw: "⬇️", yield: "📈" };
  const extrato = !fin.extrato.length ? `<p class="muted">Nenhuma movimentação ainda. Comece com um depósito.</p>`
    : `<div class="list">${fin.extrato.map((r) => `
      <button class="list-item" data-act="excluirMov" data-id="${r.id}">
        <span class="list-icon">${extratoTipo[r.kind]}</span>
        <span class="list-main"><strong>${esc(NOME_MOV[r.kind])} · ${esc(r.box_name)}</strong><small>${dataBR(r.entry_on)}${r.note ? ` · ${esc(r.note)}` : ""}</small></span>
        <span class="list-end">${r.kind === "withdraw" ? "−" : "+"}${money(r.amount)}</span></button>`).join("")}</div>
      <p class="hint">Toque numa movimentação para excluí-la.</p>`;
  return `
    <div class="stats three">
      ${stat("Patrimônio total", money(fin.nasContas + fin.nasCaixinhas))}
      ${stat("Nas contas", money(fin.nasContas))}
      ${stat("Nas caixinhas", money(fin.nasCaixinhas), fin.boxes.length ? `Rendeu ${money(sum(fin.boxes, "month_yield"))} no mês` : "")}
    </div>
    ${sectionTitle("Contas", `<button class="btn small ghost" data-act="novaConta">+ Nova conta</button>`)}
    ${fin.wallets.length ? `<div class="list">${fin.wallets.map((w) => `
      <button class="list-item" data-act="editarConta" data-id="${w.id}">
        <span class="list-icon">${w.kind === "Dinheiro em mãos" ? "💵" : "🏦"}</span>
        <span class="list-main"><strong>${esc(w.name)}</strong><small>${esc(w.kind)}</small></span>
        <span class="list-end">${money(w.current_balance)}</span></button>`).join("")}</div>`
      : empty("🏦", "Adicione sua primeira conta, por exemplo o Nubank.", `<button class="btn primary" data-act="novaConta">Adicionar conta</button>`)}
    ${fin.wallets.length ? `
      ${sectionTitle("Caixinhas", `<button class="btn small ghost" data-act="novaCaixinha">+ Nova caixinha</button>`)}
      ${fin.boxes.length ? `<div class="stack">${fin.boxes.map((b) => `
        <div class="card stack">
          <div class="card-head"><div class="card-title">${esc(b.name)} ${badge(b.wallet_name)}</div>
            <button class="icon-btn" data-act="editarCaixinha" data-id="${b.id}" aria-label="Editar caixinha">✏️</button></div>
          <div class="spread"><strong class="num" style="font-size:1.35rem">${money(b.balance)}</strong>
            <button class="btn small" data-act="movimentar" data-id="${b.id}">Movimentar</button></div>
          <span class="muted small">Rendeu ${money(b.month_yield)} neste mês · ${money(b.total_yield)} no total</span>
          ${b.goal > 0 ? progress(b.balance / b.goal, `${Math.round((100 * b.balance) / b.goal)}% da meta de ${money(b.goal)}`) : ""}
        </div>`).join("")}</div>
        ${sectionTitle("Extrato das caixinhas")}
        ${extrato}`
      : empty("🐷", "Nenhuma caixinha ainda. Crie uma para guardar dinheiro com um objetivo.", `<button class="btn primary" data-act="novaCaixinha">Criar caixinha</button>`)}` : ""}`;
}

function telaCartoes() {
  const hoje = today();
  if (!fin.usage.length) {
    return empty("💳", "Cadastre seu primeiro cartão. As compras no cartão só saem do saldo da conta quando você paga a fatura.",
      `<button class="btn primary" data-act="novoCartao">Cadastrar cartão</button>`);
  }
  const atual = fin.usage.find((u) => u.card.id === state.cartao) || fin.usage[0];
  state.cartao = atual.card.id;
  const { card, invoices, used } = atual;
  const aberta = invoiceMonth(hoje, card.closing_day);
  const meses = [...new Set([...Object.keys(invoices), aberta, addMonths(`${aberta}-01`, 1).slice(0, 7)])].sort();
  const mes = meses.includes(state.fatura[card.id]) ? state.fatura[card.id] : aberta;
  const idx = meses.indexOf(mes);
  const inv = invoices[mes];
  const { closing, due } = invoiceDates(mes, card.closing_day, card.due_day);
  const total = inv ? inv.total : 0;
  const pago = inv?.paid;
  const situacao = pago ? badge(`✓ Paga em ${dataBR(pago.paid_on)}`, "green") : hoje > closing ? badge("Fechada", "warn") : badge("Aberta", "blue");
  const contaPaga = pago && (fin.wallets.find((w) => w.id === pago.wallet_id)?.name || "conta arquivada");

  return `
    ${fin.usage.length > 1 ? `<div class="chips">${fin.usage.map(({ card: c }) =>
      `<button class="chip${c.id === card.id ? " on" : ""}" data-act="escolherCartao" data-id="${c.id}">💳 ${esc(c.name)}</button>`).join("")}</div>` : ""}
    <div class="card stack">
      <div class="card-head"><div class="card-title">💳 ${esc(card.name)}</div>
        <button class="btn small ghost" data-act="editarCartao" data-id="${card.id}">Editar</button></div>
      <div class="stats three">${stat("Limite", money(card.credit_limit))}${stat("Em aberto", money(used))}${stat("Disponível", money(card.credit_limit - used))}</div>
      ${card.credit_limit > 0 ? progress(used / card.credit_limit, `${Math.round((100 * used) / card.credit_limit)}% do limite usado`) : ""}
    </div>
    <div class="daynav card tight">
      <button class="icon-btn" data-act="mudarFatura" data-mes="${meses[idx - 1] || ""}" aria-label="Fatura anterior"${idx > 0 ? "" : " disabled"}>◀</button>
      <strong>Fatura de ${esc(nomeMes(mes))}</strong>
      <button class="icon-btn" data-act="mudarFatura" data-mes="${meses[idx + 1] || ""}" aria-label="Fatura seguinte"${idx < meses.length - 1 ? "" : " disabled"}>▶</button>
    </div>
    <div class="card stack">
      <div class="spread"><div><div class="muted small">Total da fatura</div><strong class="num" style="font-size:1.6rem">${money(total)}</strong></div>${situacao}</div>
      <div class="muted small">Fecha em ${dataBR(closing)} · vence em ${dataBR(due)}</div>
      ${pago ? `<div class="muted small">Paga com ${esc(contaPaga)}: ${money(pago.amount)}.</div>
        ${total - pago.amount > 0.005 ? `<div class="notice">Entraram compras nessa fatura depois do pagamento: faltam ${money(total - pago.amount)}. Desfaça o pagamento e pague de novo com o total.</div>` : ""}
        <button class="btn" data-act="desfazerPagamento" data-mes="${mes}">Desfazer pagamento</button>`
      : total > 0 ? (hoje > closing
        ? `<button class="btn primary block" data-act="pagarFatura" data-mes="${mes}">Pagar ${money(total)}</button>`
        : `<p class="hint">A fatura ainda está aberta. Você poderá pagá-la depois do fechamento.</p>`) : ""}
    </div>
    ${inv?.items.length ? `<div class="list">${[...inv.items].sort((a, b) => (a.purchase_date < b.purchase_date ? 1 : -1)).map((e) => `
      <button class="list-item" data-act="editarGasto" data-id="${e.expense_id}" data-k="${e.installment}">
        <span class="list-icon">${iconeCategoria(e.category)}</span>
        <span class="list-main"><strong>${esc(e.description)}</strong><small>${dataBR(e.purchase_date)}${e.installment ? ` · parcela ${e.installment}` : ""} · ${esc(e.category)}</small></span>
        <span class="list-end">${money(e.amount)}</span></button>`).join("")}</div>`
      : `<p class="muted">Nenhuma compra nessa fatura.</p>`}
    <button class="btn" data-act="novoCartao">+ Novo cartão</button>`;
}

function telaAssinaturas() {
  const hoje = today();
  const meios = meiosPagamento(fin.wallets, fin.cards);
  const ativas = fin.subs.filter((s) => s.active);
  return `
    <div class="stats">${stat("Por mês", money(sum(ativas)), `${ativas.length} assinatura(s) ativa(s)`)}${stat("Por ano", money(12 * sum(ativas)))}</div>
    ${fin.subs.length ? `<div class="list">${fin.subs.map((s) => `
      <button class="list-item" data-act="editarAssinatura" data-id="${s.id}"${s.active ? "" : ' style="opacity:.6"'}>
        <span class="list-icon">🔁</span>
        <span class="list-main"><strong>${esc(s.name)}</strong>
          <small>${esc(meios[chaveMeio(s.wallet_id, s.card_id)]?.label || "(removido)")} · ${s.active ? `próxima em ${dataBR(proximaCobranca(s.day, hoje))}` : "pausada"}</small></span>
        <span class="list-end">${money(s.amount)}<small>dia ${s.day}</small></span></button>`).join("")}</div>`
      : empty("🔁", "Nenhuma assinatura ainda. Cadastre as que você paga todo mês (streaming, apps…).", `<button class="btn primary" data-act="novaAssinatura">Cadastrar assinatura</button>`)}
    <p class="hint">Todo mês a cobrança entra sozinha nos gastos e, no cartão, na fatura certa.</p>`;
}

const TELAS = { resumo: telaResumo, gastos: telaGastos, contas: telaContas, cartoes: telaCartoes, assinaturas: telaAssinaturas };

export default {
  title: "Finanças",

  async render(sub) {
    const aba = TELAS[sub] ? sub : "resumo";
    fin = await loadFinance();
    if (aba === "contas") {
      fin.extrato = await query(`SELECT e.id,e.entry_on,e.kind,e.amount,e.note,b.name AS box_name
        FROM box_entries e JOIN savings_boxes b ON b.id=e.box_id WHERE b.active=1 ORDER BY e.entry_on DESC,e.id DESC LIMIT 50`);
    }
    const fab = aba === "assinaturas" ? { label: "Nova assinatura", act: "novaAssinatura" } : { label: "Novo gasto", act: "novoGasto" };
    return { html: segTabs("financas", ABAS, aba) + TELAS[aba](), fab };
  },

  actions: {
    novoGasto: () => formGasto(),
    editarGasto(el) {
      const e = fin.entries.find((x) => x.expense_id === Number(el.dataset.id));
      if (e) formGasto(e);
    },
    mesGastos(el) {
      state.mesGastos = addMonths(`${state.mesGastos || fin.mes}-01`, Number(el.dataset.step)).slice(0, 7);
      return refresh();
    },
    novaConta: () => formConta(),
    editarConta: (el) => formConta(fin.wallets.find((w) => w.id === Number(el.dataset.id))),
    novaCaixinha: () => formCaixinha(),
    editarCaixinha: (el) => formCaixinha(fin.boxes.find((b) => b.id === Number(el.dataset.id))),
    movimentar: (el) => formMovimento(Number(el.dataset.id)),
    async excluirMov(el) {
      const r = fin.extrato.find((x) => x.id === Number(el.dataset.id));
      if (!(await confirmar(`Excluir ${NOME_MOV[r.kind].toLowerCase()} de ${money(r.amount)} em ${r.box_name}?`, { ok: "Excluir" }))) return;
      await query("DELETE FROM box_entries WHERE id=?", [r.id]);
      toast("Movimentação excluída");
      await refresh();
    },
    novoCartao: () => formCartao(),
    editarCartao(el) {
      const u = fin.usage.find((x) => x.card.id === Number(el.dataset.id));
      formCartao(u.card, u.used);
    },
    escolherCartao(el) { state.cartao = Number(el.dataset.id); return refresh(); },
    mudarFatura(el) {
      if (el.dataset.mes) state.fatura[state.cartao] = el.dataset.mes;
      return refresh();
    },
    verFatura(el) {
      state.cartao = Number(el.dataset.card);
      state.fatura[state.cartao] = el.dataset.mes;
      location.hash = "#/financas/cartoes";
    },
    pagarFatura(el) {
      const u = fin.usage.find((x) => x.card.id === state.cartao);
      formPagarFatura(u.card, el.dataset.mes, u.invoices[el.dataset.mes].total);
    },
    async desfazerPagamento(el) {
      if (!(await confirmar("Desfazer o pagamento desta fatura? O valor volta para a conta.", { ok: "Desfazer" }))) return;
      await query("DELETE FROM card_payments WHERE card_id=? AND ref_month=?", [state.cartao, el.dataset.mes]);
      toast("Pagamento desfeito");
      await refresh();
    },
    novaAssinatura: () => formAssinatura(),
    editarAssinatura: (el) => formAssinatura(fin.subs.find((s) => s.id === Number(el.dataset.id))),
  },

  changes: {
    categoria(el) { state.categoria = el.value; return refresh(); },
  },
};
