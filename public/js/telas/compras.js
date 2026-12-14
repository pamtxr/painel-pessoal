// Aba "Compras" da Maré: o que você quer comprar quando der, com preço estimado.
import { batch, query } from "../api.js";
import { categorias, loadFinance, meiosPagamento, money, parseValor } from "../db.js";
import { addMonths, dataBR, monthOf, nomeMes, today } from "../datas.js";
import { icone } from "../icones.js";
import { app, confirmar, empty, esc, input, openSheet, progress, row2, sectionTitle, select, textarea, toast, valorInput } from "../ui.js";

let itens = [];
let fin = null;

const porId = (el) => itens.find((c) => c.id === Number(el.dataset.id));
const mesAtual = () => monthOf(today());
const soma = (lista) => lista.reduce((s, c) => s + (c.price || 0), 0);
const caixaDe = (c) => fin.boxes.find((b) => b.id === c.box_id);
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Posso ver agora" plus the next twelve months (and the saved one, if it is already past). */
function opcoesDeMes(atual) {
  const meses = Array.from({ length: 12 }, (_, i) => monthOf(addMonths(`${mesAtual()}-01`, i + 1)));
  if (atual && !meses.includes(atual)) meses.unshift(atual);
  return [["", "Já posso ver"], ...meses.map((m) => [m, `A partir de ${nomeMes(m)}`])];
}

function linkSeguro(url) {
  const u = url.trim();
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}

const lerPreco = (texto) => (String(texto || "").trim() ? parseValor(texto) : 0);

// ---------- Formulários ----------

function formCompra(c = null) {
  openSheet({
    title: c ? "Editar" : "Quero comprar",
    submit: c ? "Salvar alterações" : "Adicionar à lista",
    body: `
      ${input({ name: "nome", label: "O quê?", value: c?.name, placeholder: "Ex.: tênis, air fryer", autofocus: !c })}
      ${row2(valorInput({ name: "preco", label: "Preço estimado (R$)", value: c?.price || "" }),
             select({ name: "mes", label: "Quando", options: opcoesDeMes(c?.from_month), value: c?.from_month || "" }))}
      ${input({ name: "link", label: "Link (opcional)", value: c?.link, inputmode: "url", placeholder: "https://…" })}
      ${textarea({ name: "obs", label: "Observação (opcional)", value: c?.note, placeholder: "Modelo, tamanho, onde viu…" })}
      ${c ? `<div class="sheet-section"><button type="button" class="btn danger-ghost" data-sheet-act="excluir">Tirar da lista</button></div>` : ""}`,
    actions: {
      async excluir() {
        if (!(await confirmar(`Tirar "${c.name}" da lista?${caixaDe(c) ? " A caixinha e o dinheiro continuam em Finanças." : ""}`, { ok: "Tirar" }))) return "Nada mudou.";
        await query("DELETE FROM wishes WHERE id=?", [c.id]);
        toast("Tirado da lista");
      },
    },
    async onSubmit(d) {
      const nome = d.nome.trim(), preco = lerPreco(d.preco);
      if (!nome) return "Escreva o que você quer comprar.";
      if (!(preco >= 0)) return "Preço inválido.";
      const campos = [nome, preco, d.mes, d.link.trim(), d.obs.trim()];
      if (c) await query("UPDATE wishes SET name=?,price=?,from_month=?,link=?,note=? WHERE id=?", [...campos, c.id]);
      else await query("INSERT INTO wishes(name,price,from_month,link,note,created_at) VALUES(?,?,?,?,?,?)", [...campos, today()]);
      toast("Salvo");
    },
  });
}

/** Saving up reuses the savings boxes of the finance page. */
function formJuntar(c) {
  if (!fin.wallets.length) return toast("Cadastre uma conta em Finanças primeiro.", "error");
  openSheet({
    title: `Juntar para: ${c.name}`,
    submit: "Criar caixinha",
    body: `
      <p>Cria uma caixinha com meta de <strong>${money(c.price)}</strong> em Finanças. Você guarda dinheiro nela por lá.</p>
      ${select({ name: "conta", label: "Em qual conta?", options: fin.wallets.map((w) => [w.id, w.name]) })}
      ${input({ name: "prazo", label: "Quero ter o valor até (opcional)", type: "month", value: c.from_month || "", hint: "Finanças mostra quanto guardar por mês." })}`,
    async onSubmit(d) {
      if (d.prazo && !/^\d{4}-\d{2}$/.test(d.prazo)) return "Escreva o prazo como ano-mês, por exemplo 2027-06.";
      const [existe] = await query("SELECT id,active FROM savings_boxes WHERE lower(name)=lower(?)", [c.name]);
      if (existe && !existe.active) return "Há uma caixinha arquivada com esse nome. Mude o nome do item.";
      const id = existe?.id
        || (await query("INSERT INTO savings_boxes(name,wallet_id,goal,goal_date) VALUES(?,?,?,?)", [c.name, Number(d.conta), c.price, d.prazo || ""])).lastId;
      await query("UPDATE wishes SET box_id=? WHERE id=?", [id, c.id]);
      toast(existe ? "Ligado à caixinha que já existia" : "Caixinha criada");
    },
  });
}

function formComprei(c) {
  const meios = Object.entries(meiosPagamento(fin.wallets, fin.cards));
  const opcoes = [["", "Não lançar nos gastos"],
    ...meios.filter(([, m]) => m.icone === "cartao").map(([k, m]) => [k, m.label, "Cartão de crédito"]),
    ...meios.filter(([, m]) => m.icone !== "cartao").map(([k, m]) => [k, m.label, "Débito, Pix ou dinheiro"])];
  const caixa = caixaDe(c);
  openSheet({
    title: `Comprei: ${c.name}`,
    submit: "Marcar como comprado",
    body: `
      ${row2(valorInput({ name: "valor", label: "Quanto pagou (R$)", value: c.price || "" }), input({ name: "dia", label: "Data", type: "date", value: today() }))}
      ${select({ name: "meio", label: "Lançar nos gastos com", options: opcoes })}
      ${row2(select({ name: "categoria", label: "Categoria", options: categorias(), value: categorias().includes("Compras") ? "Compras" : categorias()[0] }),
             input({ name: "parcelas", label: "Parcelas (cartão)", type: "number", min: 1, max: 48, inputmode: "numeric", value: 1 }))}
      ${caixa && caixa.balance > 0 ? `<p class="hint">A caixinha "${esc(caixa.name)}" tem ${money(caixa.balance)}. Se for usar, faça o resgate em Finanças.</p>` : ""}`,
    async onSubmit(d) {
      const valor = lerPreco(d.valor), dia = d.dia || today();
      if (!(valor >= 0)) return "Valor inválido.";
      const meio = d.meio ? Object.fromEntries(meios)[d.meio] : null;
      if (meio && !(valor > 0)) return "Informe quanto pagou para lançar nos gastos.";
      const comandos = [["UPDATE wishes SET bought_on=?,paid=? WHERE id=?", [dia, valor, c.id]]];
      if (meio) {
        const parcelas = meio.card_id ? Math.max(1, Math.min(48, parseInt(d.parcelas, 10) || 1)) : 1;
        comandos.push(["INSERT INTO expenses(spent_on,description,category,amount,note,wallet_id,card_id,installments) VALUES(?,?,?,?,?,?,?,?)",
          [dia, c.name, d.categoria, valor, "Da lista de compras", meio.wallet_id, meio.card_id, parcelas]]);
      }
      await batch(comandos);
      toast(meio ? "Comprado e lançado nos gastos" : "Comprado");
    },
  });
}

// ---------- Tela ----------

function cartao(c) {
  const caixa = caixaDe(c);
  const detalhes = [c.from_month > mesAtual() && maiuscula(nomeMes(c.from_month)), c.note].filter(Boolean).join(" · ");
  return `<div class="list-item tarefa compra">
    <button class="list-main plain-btn" data-act="editarCompra" data-id="${c.id}"><strong>${esc(c.name)}</strong>
      ${detalhes ? `<small>${esc(detalhes)}</small>` : ""}</button>
    <span class="list-end">${c.price ? money(c.price) : `<span class="muted small">sem preço</span>`}</span></div>
    ${caixa ? `<a class="guardado" href="#/financas/contas">${progress(c.price ? caixa.balance / c.price : 0, `${money(caixa.balance)} guardados na caixinha`)}</a>` : ""}
    <div class="ficou-acoes compra-acoes">
      <button class="btn small" data-act="comprei" data-id="${c.id}">${icone("check")}Comprei</button>
      ${!caixa && c.price ? `<button class="btn small ghost" data-act="juntar" data-id="${c.id}">${icone("cofre")}Juntar</button>` : ""}
      ${c.link ? `<a class="btn small ghost" href="${esc(linkSeguro(c.link))}" target="_blank" rel="noopener noreferrer">${icone("link")}Link</a>` : ""}</div>`;
}

export async function telaCompras() {
  [fin, itens] = await Promise.all([loadFinance(), query("SELECT * FROM wishes ORDER BY from_month, id DESC")]);
  const abertos = itens.filter((c) => !c.bought_on);
  const agora = abertos.filter((c) => c.from_month <= mesAtual());
  const depois = abertos.filter((c) => c.from_month > mesAtual());
  const comprados = itens.filter((c) => c.bought_on).sort((a, b) => b.bought_on.localeCompare(a.bought_on));
  const grupo = (titulo, lista) => (lista.length
    ? `${sectionTitle(titulo, soma(lista) ? `<span class="muted small num">${money(soma(lista))}</span>` : "")}<div class="list">${lista.map(cartao).join("")}</div>` : "");

  return `
    <form class="quick compra-rapida" data-submit="compra">
      <input name="nome" placeholder="Quero comprar…" aria-label="O que quer comprar" autocomplete="off">
      <input name="preco" class="preco" placeholder="R$" aria-label="Preço estimado" inputmode="decimal" autocomplete="off">
      <button class="btn primary" type="submit" aria-label="Adicionar">${icone("mais")}</button></form>
    ${grupo("Já posso ver", agora)}
    ${grupo("Para depois", depois)}
    ${abertos.length ? "" : empty("sacola", "Sua lista está vazia. Anote o que quer comprar quando der.")}
    ${comprados.length ? `<details class="mais"><summary>Comprados (${comprados.length})</summary><div class="list">${comprados.map((c) => `
      <div class="list-item"><span class="list-main"><strong>${esc(c.name)}</strong><small>${dataBR(c.bought_on)}</small></span>
        <span class="list-end">${c.paid ? money(c.paid) : ""}</span>
        <button class="icon-btn" data-act="voltarCompra" data-id="${c.id}" aria-label="Voltar ${esc(c.name)} para a lista">${icone("voltar")}</button></div>`).join("")}</div></details>` : ""}`;
}

export async function adicionarCompra(form) {
  const nome = form.elements.nome.value.trim();
  if (!nome) return;
  const preco = lerPreco(form.elements.preco.value);
  if (!(preco >= 0)) return toast("Preço inválido.", "error");
  await query("INSERT INTO wishes(name,price,created_at) VALUES(?,?,?)", [nome, preco, today()]);
  form.reset();
  toast("Na lista");
  await app.refresh();
}

export const acoesCompras = {
  novaCompra: () => formCompra(),
  editarCompra: (el) => formCompra(porId(el)),
  juntar: (el) => formJuntar(porId(el)),
  comprei: (el) => formComprei(porId(el)),
  async voltarCompra(el) {
    await query("UPDATE wishes SET bought_on='',paid=0 WHERE id=?", [porId(el).id]);
    toast("De volta à lista. Se lançou nos gastos, o gasto continua lá.");
    await app.refresh();
  },
};
