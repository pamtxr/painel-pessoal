import { batch, query } from "../api.js";
import {
  categorias, chaveMeio, emojiDe, emAberto, opcoes, generateSubscriptions, invoiceDates, invoiceMonth, loadFinance, meiosPagamento, money, parseValor,
  porMes, proximaCobranca, round2,
} from "../db.js";
import { addMonths, dataBR, daysBetween, diaMes, MESES, nomeMes, today } from "../datas.js";
import {
  app, badge, confirmar, empty, esc, input, openSheet, progress, row2, sectionTitle, segTabs, select, stat, toast, valorInput,
} from "../ui.js";
import { icone } from "../icones.js";
import { desafiosAtuais, filtrar } from "../analise.js";
import { acoesAnalise, mudancasAnalise, telaAnalise } from "./fin_analise.js";
import { acoesDesafios, cartaoDesafio, telaDesafios } from "./fin_desafios.js";
import { acoesEntradas, telaEntradas } from "./fin_entradas.js";
import { acoesContas, telaContas } from "./fin_contas.js";

const refresh = () => app.refresh();

const ABAS = [["resumo", "Resumo"], ["gastos", "Gastos"], ["entradas", "Entradas"], ["analise", "Análise"], ["desafios", "Desafios"], ["contas", "Contas e caixinhas"], ["cartoes", "Cartões"], ["assinaturas", "Assinaturas"]];
/** Active categories, plus the one already saved on the item if it was archived. */
const comAtual = (atual) => (atual && !categorias().includes(atual) ? [...categorias(), atual] : categorias());
const iconeCategoria = (c) => emojiDe("expense_category", c, "caixa");

// Filtros que ficam guardados enquanto o app está aberto.
const state = { mesGastos: null, categoria: "", cartao: null, fatura: {} };
let fin = null; // último carregamento, usado pelas ações

const sum = (list, key = "amount") => list.reduce((s, x) => s + (x[key] || 0), 0);
const valorOk = (v) => (v > 0 ? null : "Digite um valor maior que zero.");
const nomeOk = (s, what) => (String(s || "").trim() ? null : `Digite o nome ${what}.`);

function monthNav(act, ym, label = nomeMes(ym), { canNext = true } = {}) {
  return `<div class="daynav card tight">
    <button class="icon-btn" data-act="${act}" data-step="-1" aria-label="Mês anterior">${icone("esquerda")}</button>
    <strong>${esc(label.charAt(0).toUpperCase() + label.slice(1))}</strong>
    <button class="icon-btn" data-act="${act}" data-step="1" aria-label="Mês seguinte"${canNext ? "" : " disabled"}>${icone("direita")}</button></div>`;
}

const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- Formulários ----------

/** "Pago com": tappable options with a card or bank icon (a native <select> can't draw icons). */
function campoPagamento(meios, atual, extra = null) {
  const opcao = ([k, m]) => `<label class="pay"><input type="radio" name="meio" value="${esc(k)}"${k === atual ? " checked" : ""}>
    <span>${icone(m.icone)}<em>${esc(m.label)}</em></span></label>`;
  const todos = [...Object.entries(meios), ...(extra ? [extra] : [])];
  const grupo = (titulo, itens) => (itens.length ? `<div class="pay-group"><small>${titulo}</small><div class="pay-grid">${itens.map(opcao).join("")}</div></div>` : "");
  return `<fieldset class="field"><legend class="field-label">Pago com</legend>
    ${grupo("Cartão de crédito (entra na fatura)", todos.filter(([, m]) => m.icone === "cartao"))}
    ${grupo("Débito, Pix ou dinheiro (sai do saldo)", todos.filter(([, m]) => m.icone !== "cartao"))}</fieldset>`;
}

function formGasto(gasto = null, meioInicial = "") {
  const meios = meiosPagamento(fin.wallets, fin.cards);
  if (!Object.keys(meios).length) return toast("Cadastre uma conta ou um cartão primeiro.", "error");
  const atual = gasto ? chaveMeio(gasto.wallet_id, gasto.card_id) : meios[meioInicial] ? meioInicial : "";
  // Sem pré-seleção num gasto novo: é fácil confundir a conta com o cartão do mesmo banco.
  const arquivado = gasto && !meios[atual] ? [atual, { label: `${gasto.source} (arquivado)`, icone: gasto.card_id ? "cartao" : "banco" }] : null;
  const ehCartao = atual.startsWith("cartao:");
  openSheet({
    title: gasto ? "Editar compra" : "Novo gasto",
    submit: gasto ? "Salvar alterações" : "Salvar gasto",
    body: `
      ${input({ name: "descricao", label: "O que você pagou?", value: gasto?.description, placeholder: "Ex.: mercado, almoço, ônibus", autofocus: !gasto, required: true })}
      ${row2(valorInput({ name: "valor", label: "Valor total (R$)", value: gasto?.purchase_total }),
             input({ name: "dia", label: "Data da compra", type: "date", value: gasto?.purchase_date || today() }))}
      ${campoPagamento(meios, atual, arquivado)}
      <div class="parcelas"${ehCartao ? "" : " hidden"}>${input({ name: "parcelas", label: "Parcelas", type: "number", min: 1, max: 48, value: gasto?.installments || 1, inputmode: "numeric",
        hint: "O total é dividido em parcelas iguais, uma por mês, cada uma na fatura certa." })}</div>
      ${select({ name: "categoria", label: "Categoria", options: comAtual(gasto?.category), value: gasto?.category || categorias()[0] })}
      ${input({ name: "obs", label: "Observação (opcional)", value: gasto?.note })}
      ${gasto ? `<div class="sheet-section">${gasto.installments > 1 ? `<p class="hint">Excluir apaga a compra inteira (${gasto.installments} parcelas, ${money(gasto.purchase_total)}).</p>` : ""}
        <button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir compra</button></div>` : ""}`,
    onReady(dlg) {
      dlg.addEventListener("change", (e) => {
        if (e.target.name === "meio") dlg.querySelector(".parcelas").hidden = !e.target.value.startsWith("cartao:");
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
      const erro = (!d.meio && "Escolha como você pagou: conta ou cartão.") || (!d.descricao.trim() && "Preencha o que você pagou.") || valorOk(valor) || (!d.dia && "Escolha a data.") || (!d.categoria && "Cadastre uma categoria em Cadastros (no topo da tela).");
      if (erro) return erro;
      const args = [d.dia, d.descricao.trim(), d.categoria, valor, d.obs.trim(), meio.wallet_id, meio.card_id, parcelas];
      if (gasto) await query("UPDATE expenses SET spent_on=?,description=?,category=?,amount=?,note=?,wallet_id=?,card_id=?,installments=? WHERE id=?", [...args, gasto.expense_id]);
      else await query("INSERT INTO expenses(spent_on,description,category,amount,note,wallet_id,card_id,installments) VALUES(?,?,?,?,?,?,?,?)", args);
      const fechamento = meio.card_id && fin.cards.find((c) => c.id === meio.card_id)?.closing_day;
      const mes = fechamento ? invoiceMonth(d.dia, fechamento) : d.dia.slice(0, 7);
      const novo = { month: mes, category: d.categoria, card_id: meio.card_id, wallet_id: meio.wallet_id, amount: valor };
      const depois = await loadFinance();
      const aviso = desafiosAtuais(depois).filter((s) => s.mes === mes && filtrar([novo], s.desafio.source, s.desafio.category).length)
        .map((s) => (s.resta >= 0 ? `Faltam ${money(s.resta)} em "${s.desafio.name}"` : `"${s.desafio.name}" passou ${money(-s.resta)}`));
      toast([fechamento ? `Salvo na fatura de ${nomeMes(mes)}` : "Salvo, saiu do saldo da conta", ...aviso].join(". "));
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
      toast("Cartão salvo");
    },
  });
}

function formAssinatura(sub = null) {
  const meios = meiosPagamento(fin.wallets, fin.cards);
  if (!Object.keys(meios).length) return toast("Cadastre uma conta ou um cartão antes.", "error");
  const atual = sub ? chaveMeio(sub.wallet_id, sub.card_id) : "";
  const removido = sub && !meios[atual] ? [atual, { label: "(removido)", icone: sub.card_id ? "cartao" : "banco" }] : null;
  const listaCategorias = comAtual(sub?.category);
  openSheet({
    title: sub ? sub.name : "Nova assinatura",
    submit: sub ? "Salvar alterações" : "Cadastrar assinatura",
    body: `
      ${input({ name: "nome", label: "Nome", value: sub?.name, placeholder: "Ex.: Globoplay, Claude", autofocus: !sub })}
      ${row2(valorInput({ name: "valor", label: "Valor cobrado (R$)", value: sub?.amount ?? "" }),
             select({ name: "periodo", label: "Cobrança", options: [["month", "Todo mês"], ["year", "Uma vez por ano"]], value: sub?.period || "month" }))}
      ${row2(input({ name: "dia", label: "Dia da cobrança", type: "number", min: 1, max: 31, inputmode: "numeric", value: sub?.day ?? Number(today().slice(8)) }),
             `<div class="mes-anual"${sub?.period === "year" ? "" : " hidden"}>${select({ name: "mes", label: "Mês", options: MESES.map((m, i) => [i + 1, maiuscula(m)]), value: sub?.month || Number(today().slice(5, 7)) })}</div>`)}
      ${campoPagamento(meios, atual, removido)}
      ${select({ name: "categoria", label: "Categoria", options: listaCategorias, value: sub?.category || (categorias().includes("Assinaturas") ? "Assinaturas" : categorias()[0]) })}
      ${sub ? `<p class="hint">O novo valor vale para as próximas cobranças. As já lançadas continuam como estavam.</p>`
            : input({ name: "inicio", label: "Começou em", type: "date", value: today(), hint: "As cobranças são lançadas nos gastos a partir dessa data." })}
      ${sub ? `<div class="sheet-section row-gap">
        ${sub.active ? `<button type="button" class="btn" data-sheet-act="pausar">${icone("pausa")} Pausar</button>` : `<button type="button" class="btn" data-sheet-act="reativar">${icone("tocar")} Reativar</button>`}
        <button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir</button></div>` : ""}`,
    onReady(dlg) {
      dlg.addEventListener("change", (e) => {
        if (e.target.name === "periodo") dlg.querySelector(".mes-anual").hidden = e.target.value !== "year";
      });
    },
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
      const erro = (!d.meio && "Escolha como você paga: conta ou cartão.") || nomeOk(d.nome, "da assinatura") || valorOk(valor) || (!(dia >= 1 && dia <= 31) && "O dia precisa estar entre 1 e 31.") || (!d.categoria && "Cadastre uma categoria em Cadastros (no topo da tela).");
      if (erro) return erro;
      const args = [d.nome.trim(), valor, d.categoria, meio.card_id, meio.wallet_id, dia, d.periodo, d.periodo === "year" ? Number(d.mes) : 0];
      if (sub) await query("UPDATE subscriptions SET name=?,amount=?,category=?,card_id=?,wallet_id=?,day=?,period=?,month=? WHERE id=?", [...args, sub.id]);
      else {
        await query("INSERT INTO subscriptions(name,amount,category,card_id,wallet_id,day,period,month,start_on) VALUES(?,?,?,?,?,?,?,?,?)", [...args, d.inicio || today()]);
        await generateSubscriptions();
      }
      toast("Assinatura salva");
    },
  });
}

function formPagarFatura(card, mes, total) {
  // O valor vem preenchido com o que está lançado, mas pode ser o do app do banco.
  const contas = fin.wallets.map((w) => [w.id, `${w.name} · ${money(w.current_balance)}`]);
  if (!contas.length) return toast("Cadastre uma conta para pagar a fatura.", "error");
  openSheet({
    title: `Pagar fatura de ${nomeMes(mes)}`,
    submit: "Registrar pagamento",
    body: `
      <p>${esc(card.name)}. Lançado no painel: <strong>${money(total)}</strong></p>
      ${valorInput({ name: "valor", label: "Valor pago (R$)", value: total || "", hint: "Se a fatura do banco for diferente, coloque o valor dela. É o que sai do saldo." })}
      ${select({ name: "conta", label: "Pagar com a conta", options: contas, value: fin.wallets.some((w) => w.id === card.wallet_id) ? card.wallet_id : contas[0][0] })}
      ${input({ name: "dia", label: "Data do pagamento", type: "date", value: today() })}
      <label class="check-line quitar" hidden><input type="checkbox" name="quitar"><span>Quitar a fatura mesmo pagando menos (desconto ou estorno)</span></label>`,
    onReady(dlg) {
      const campo = dlg.querySelector("[name=valor]");
      const conferir = () => { dlg.querySelector(".quitar").hidden = !(parseValor(campo.value) < total - 0.005); };
      campo.addEventListener("input", conferir);
      conferir();
    },
    async onSubmit(d) {
      const valor = parseValor(d.valor);
      if (!(valor > 0)) return "Digite o valor pago.";
      const desconto = d.quitar && valor < total ? round2(total - valor) : 0;
      await query("INSERT INTO card_payments(card_id,ref_month,paid_on,amount,wallet_id,discount) VALUES(?,?,?,?,?,?)", [card.id, mes, d.dia || today(), valor, Number(d.conta), desconto]);
      state.fatura[card.id] = mes; // continua mostrando a fatura que acabou de ser paga
      toast("Fatura paga");
    },
  });
}

// ---------- Seções ----------

function telaResumo() {
  const hoje = today();
  const doMes = fin.entries.filter((e) => e.month === fin.mes);
  const assin = fin.subs.filter((s) => s.active);
  const assinMes = assin.reduce((t, s) => t + porMes(s), 0);
  const rendeu = sum(fin.boxes, "month_yield");
  const vencimentos = fin.usage
    .flatMap(({ card, invoices }) => Object.entries(invoices).filter(([, inv]) => !inv.paid).map(([month, inv]) => ({ card, month, inv })))
    .sort((a, b) => (a.inv.due < b.inv.due ? -1 : 1)).slice(0, 6);

  const porCategoria = {};
  for (const e of doMes) porCategoria[e.category] = (porCategoria[e.category] || 0) + e.amount;
  const totalMes = sum(doMes);
  const ordenadas = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);
  const maior = ordenadas[0]?.[1] || 1;

  const entrouNoMes = sum(fin.incomes.filter((i) => i.received_on.slice(0, 7) === fin.mes));
  const desafios = desafiosAtuais(fin).filter((s) => s.status !== "futuro");

  return `
    ${desafios.map((s) => cartaoDesafio(fin, s, { compacto: true })).join("")}
    <div class="stats">
      ${stat("Patrimônio (contas + caixinhas)", money(fin.nasContas + fin.nasCaixinhas), `Depois de pagar todas as faturas: ${money(fin.nasContas + fin.nasCaixinhas - fin.faturasAbertas)}`, "hero")}
      ${stat("Nas contas", money(fin.nasContas))}
      ${stat("Nas caixinhas", money(fin.nasCaixinhas), fin.boxes.length ? `Rendeu ${money(rendeu)} no mês` : "")}
      ${stat("Gastos no mês", money(totalMes), "Parcelas contam no mês em que vencem")}
      ${stat("Gastos hoje", money(sum(fin.entries.filter((e) => e.date === hoje))))}
      ${stat("Entradas no mês", money(entrouNoMes))}
      ${stat(entrouNoMes - totalMes >= 0 ? "Sobra do mês" : "Falta no mês", money(Math.abs(entrouNoMes - totalMes)))}
      ${stat("Faturas em aberto", money(fin.faturasAbertas), "Inclui parcelas futuras")}
      ${stat("Assinaturas", `${money(assinMes)}/mês`, `${assin.length} ativa(s)`)}
    </div>
    ${vencimentos.length ? `${sectionTitle("Próximos vencimentos")}
      <div class="list">${vencimentos.map(({ card, month, inv }) => `
        <a class="list-item" href="#/financas/cartoes" data-act="verFatura" data-card="${card.id}" data-mes="${month}">
          <span class="list-icon">${icone("cartao")}</span>
          <span class="list-main"><strong>${esc(card.name)} · ${esc(nomeMes(month))}</strong>
            <small>Vence em ${dataBR(inv.due)}${hoje > inv.closing ? " · já fechada" : ` · fecha em ${dataBR(inv.closing)}`}</small></span>
          <span class="list-end">${money(inv.total)}</span></a>`).join("")}</div>` : ""}
    ${sectionTitle(`Gastos de ${nomeMes(fin.mes)} por categoria`)}
    <div class="card">${ordenadas.length ? `<div class="bars">${ordenadas.map(([cat, v]) => `
      <div class="bar-row" title="${esc(cat)}: ${money(v)} (${Math.round((100 * v) / totalMes)}%)">
        <span>${icone(iconeCategoria(cat))}${esc(cat)}</span>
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
          <span class="list-icon">${icone(iconeCategoria(e.category))}</span>
          <span class="list-main"><strong>${esc(e.description)}</strong>
            <small>${icone(e.card_id ? "cartao" : "banco", "ic-inline")}${esc([e.source, e.installment && `parcela ${e.installment}`, e.category, e.note].filter(Boolean).join(" · "))}</small></span>
          <span class="list-end">${money(e.amount)}</span></button>`).join("")}`).join("")}</div>`
      : empty("recibo", "Nenhum gasto encontrado neste mês.", `<button class="btn primary" data-act="novoGasto">Adicionar gasto</button>`)}
    <p class="hint">Toque numa compra para editar ou excluir. Compras no cartão aparecem no mês da fatura.</p>`;
}

function telaCartoes() {
  const hoje = today();
  if (!fin.usage.length) {
    return empty("cartao", "Cadastre seu primeiro cartão. As compras no cartão só saem do saldo da conta quando você paga a fatura.",
      `<button class="btn primary" data-act="novoCartao">Cadastrar cartão</button>`);
  }
  const atual = fin.usage.find((u) => u.card.id === state.cartao) || fin.usage[0];
  state.cartao = atual.card.id;
  const { card, invoices, used } = atual;
  const aberta = invoiceMonth(hoje, card.closing_day);
  const fechada = addMonths(`${aberta}-01`, -1).slice(0, 7); // a última que fechou
  const meses = [...new Set([...Object.keys(invoices), fechada, aberta, addMonths(`${aberta}-01`, 1).slice(0, 7)])].sort();
  // Uma fatura fechada e não paga é o que precisa de ação: a aba abre nela.
  const pendente = meses.find((m) => m < aberta && invoices[m] && !invoices[m].paid && invoices[m].total > 0);
  const mes = meses.includes(state.fatura[card.id]) ? state.fatura[card.id] : pendente || aberta;
  const idx = meses.indexOf(mes);
  const inv = invoices[mes];
  const { closing, due } = invoiceDates(mes, card.closing_day, card.due_day);
  const total = inv ? inv.total : 0;
  const pago = inv?.paid;
  const situacao = pago ? badge("Paga", "green") : hoje > closing ? badge("Fechada", "warn") : mes === aberta ? badge("Aberta", "blue") : badge("Futura");
  const contaPaga = pago && (fin.wallets.find((w) => w.id === pago.wallet_id)?.name || "conta arquivada");
  const falta = pago ? emAberto(inv) : 0;
  const faltamDias = daysBetween(hoje, closing);
  const quando = pago ? `Paga em ${dataBR(pago.paid_on)} com ${esc(contaPaga)}: ${money(pago.amount)}${pago.discount ? `, ${money(pago.discount)} de desconto` : ""}`
    : hoje > closing ? `${due < hoje ? "Venceu" : "Vence"} em ${dataBR(due)}`
    : `${mes !== aberta ? `Fecha em ${diaMes(closing)}` : faltamDias === 0 ? "Fecha hoje" : `Fecha em ${faltamDias} dia${faltamDias > 1 ? "s" : ""}`} · vence em ${diaMes(due)}`;
  const seta = (destino, lado, rotulo) => `<button class="icon-btn" data-act="mudarFatura" data-mes="${destino || ""}" aria-label="${rotulo}"${destino ? "" : " disabled"}>${icone(lado)}</button>`;
  const disponivel = round2(card.credit_limit - used);

  return `
    ${fin.usage.length > 1 ? `<div class="chips">${fin.usage.map(({ card: c }) =>
      `<button class="chip${c.id === card.id ? " on" : ""}" data-act="escolherCartao" data-id="${c.id}">${icone("cartao")} ${esc(c.name)}</button>`).join("")}</div>` : ""}
    <div class="card stack">
      <div class="card-head"><div class="card-title">${icone("cartao")} ${esc(card.name)}</div>
        <button class="btn small ghost" data-act="editarCartao" data-id="${card.id}">Editar</button></div>
      ${card.credit_limit > 0
        ? progress(used / card.credit_limit, disponivel < 0 ? `Passou ${money(-disponivel)} do limite de ${money(card.credit_limit)}` : `Disponível ${money(disponivel)} de ${money(card.credit_limit)}`)
        : `<span class="muted small">Em aberto: ${money(used)}</span>`}
    </div>
    <div class="card stack">
      <div class="daynav">${seta(meses[idx - 1], "esquerda", "Fatura anterior")}
        <strong>${maiuscula(MESES[Number(mes.slice(5, 7)) - 1])} ${mes.slice(0, 4)}</strong>
        ${seta(meses[idx + 1], "direita", "Fatura seguinte")}</div>
      <div class="spread"><strong class="big-value">${money(total)}</strong>${situacao}</div>
      <div class="muted small">${quando}</div>
      ${falta > 0.005 ? `<div class="notice spread"><span>Ainda constam ${money(falta)} em aberto.</span>
        <button class="btn small" data-act="quitarFatura" data-mes="${mes}">Quitar</button></div>` : ""}
      ${pago ? `<button class="btn small ghost" data-act="desfazerPagamento" data-mes="${mes}">Desfazer pagamento</button>`
        : hoje > closing ? `<button class="btn primary block" data-act="pagarFatura" data-mes="${mes}">${total > 0 ? `Pagar ${money(total)}` : "Registrar pagamento"}</button>` : ""}
    </div>
    ${inv?.items.length ? `<div class="list">${[...inv.items].sort((a, b) => (a.purchase_date < b.purchase_date ? 1 : -1)).map((e) => `
      <button class="list-item" data-act="editarGasto" data-id="${e.expense_id}" data-k="${e.installment}">
        <span class="list-icon">${icone(iconeCategoria(e.category))}</span>
        <span class="list-main"><strong>${esc(e.description)}</strong><small>${dataBR(e.purchase_date)}${e.installment ? ` · parcela ${e.installment}` : ""} · ${esc(e.category)}</small></span>
        <span class="list-end">${money(e.amount)}</span></button>`).join("")}</div>`
      : `<p class="muted">Nenhuma compra nessa fatura.</p>`}
    <button class="btn small ghost" data-act="novoCartao">Novo cartão</button>`;
}

function telaAssinaturas() {
  if (!fin.subs.length) {
    return empty("repetir", "Nenhuma assinatura ainda. Cadastre o que você paga todo mês ou todo ano: a cobrança entra sozinha nos gastos.",
      `<button class="btn primary" data-act="novaAssinatura">Cadastrar assinatura</button>`);
  }
  const meios = meiosPagamento(fin.wallets, fin.cards);
  const ativas = fin.subs.filter((s) => s.active).map((s) => ({ s, proxima: proximaCobranca(s) })).sort((a, b) => String(a.proxima).localeCompare(String(b.proxima)));
  const pausadas = fin.subs.filter((s) => !s.active);
  const mensal = ativas.reduce((t, { s }) => t + porMes(s), 0);
  const linha = (s, quando) => `
    <button class="list-item" data-act="editarAssinatura" data-id="${s.id}">
      <span class="list-icon">${icone(s.active ? "repetir" : "pausa")}</span>
      <span class="list-main"><strong>${esc(s.name)}</strong>
        <small>${icone(s.card_id ? "cartao" : "banco", "ic-inline")}${esc(meios[chaveMeio(s.wallet_id, s.card_id)]?.label || "(removido)")}${quando ? ` · ${quando}` : ""}</small></span>
      <span class="list-end">${money(s.amount)}${s.period === "year" ? "<small>por ano</small>" : ""}</span></button>`;

  return `
    ${ativas.length ? `<p class="muted"><strong class="num">${money(mensal)}</strong> por mês · <strong class="num">${money(12 * mensal)}</strong> por ano</p>` : ""}
    <div class="list">
      ${ativas.map(({ s, proxima }) => linha(s, proxima ? diaMes(proxima) : "")).join("")}
      ${pausadas.length ? `<div class="list-group-title">Pausadas</div>${pausadas.map((s) => linha(s, "")).join("")}` : ""}
    </div>`;
}

const TELAS = { resumo: telaResumo, gastos: telaGastos, entradas: () => telaEntradas(fin), analise: () => telaAnalise(fin), desafios: () => telaDesafios(fin), contas: () => telaContas(fin), cartoes: telaCartoes, assinaturas: telaAssinaturas };

export default {
  title: "Finanças",

  async render(sub) {
    const aba = TELAS[sub] ? sub : "resumo";
    fin = await loadFinance();
    const FABS = { assinaturas: ["Nova assinatura", "novaAssinatura"], entradas: ["Nova entrada", "novaEntrada"], desafios: ["Novo desafio", "novoDesafio"] };
    const [label, act] = FABS[aba] || ["Novo gasto", "novoGasto"];
    const fab = { label, act };
    return { html: segTabs("financas", ABAS, aba) + (await TELAS[aba]()), fab };
  },

  actions: {
    ...acoesAnalise,
    ...acoesDesafios,
    ...acoesEntradas,
    ...acoesContas,
    novoGasto() {
      // Aberto a partir da aba Cartões, o gasto já vem no cartão que está na tela.
      formGasto(null, location.hash.endsWith("/cartoes") && state.cartao ? `cartao:${state.cartao}` : "");
    },
    editarGasto(el) {
      const e = fin.entries.find((x) => x.expense_id === Number(el.dataset.id));
      if (e) formGasto(e);
    },
    mesGastos(el) {
      state.mesGastos = addMonths(`${state.mesGastos || fin.mes}-01`, Number(el.dataset.step)).slice(0, 7);
      return refresh();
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
      formPagarFatura(u.card, el.dataset.mes, u.invoices[el.dataset.mes]?.total || 0);
    },
    async quitarFatura(el) {
      const inv = fin.usage.find((x) => x.card.id === state.cartao).invoices[el.dataset.mes];
      const falta = emAberto(inv);
      if (!(await confirmar(`Dar ${money(falta)} como quitado? Não sai dinheiro de nenhuma conta.`, { ok: "Quitar", danger: false }))) return;
      await query("UPDATE card_payments SET discount=discount+? WHERE card_id=? AND ref_month=?", [falta, state.cartao, el.dataset.mes]);
      toast("Fatura quitada");
      await refresh();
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
    ...mudancasAnalise,
    categoria(el) { state.categoria = el.value; return refresh(); },
  },
};
