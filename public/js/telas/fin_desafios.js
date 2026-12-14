import { desafiosAtuais, historico, mesAtual, periodo, sequencia, somarMes } from "../analise.js";
import { query } from "../api.js";
import { carregarOpcoes, categorias, money, opcoes, parseValor } from "../db.js";
import { diaMes, nomeMes } from "../datas.js";
import { icone } from "../icones.js";
import { badge, confirmar, empty, esc, input, openSheet, progress, sectionTitle, select, toast, valorInput } from "../ui.js";
import { iconeCategoria, maiuscula, opcoesOrigem, rotuloOrigem } from "./fin_comum.js";

let fin = null;
const NOVA = "__nova";
const STATUS = { ritmo: ["No ritmo", "green"], atencao: ["Atenção", "warn"], estourou: ["Estourou", "red"], cumprido: ["Cumprido", "green"], futuro: ["Ainda não começou", ""] };

function alvo(dados, d) {
  return [d.category, rotuloOrigem(dados, d.source)].filter(Boolean).join(" no ") || "Todos os gastos";
}

export function cartaoDesafio(dados, s, { compacto = false } = {}) {
  const d = s.desafio;
  const [rotulo, cor] = STATUS[s.status];
  const fatura = d.source.startsWith("cartao:");
  const ultimo = s.diasRestantes === 1;
  const frase = s.status === "estourou" ? `Passou <strong>${money(-s.resta)}</strong> do limite`
    : s.status === "futuro" ? `Começa em ${diaMes(s.inicio)}`
    : ultimo ? `Último dia: ainda pode gastar <strong>${money(s.resta)}</strong>`
    : `Pode gastar <strong>${money(s.porDia)}</strong> por dia`;
  const seguidos = sequencia(dados, d);
  return `<div class="card stack desafio ${s.status}">
    <div class="card-head">
      <div class="card-title">${icone(d.category ? iconeCategoria(d.category) : d.source.startsWith("cartao:") ? "cartao" : d.source ? "banco" : "moeda")}<span>${esc(d.name)}</span></div>
      ${badge(rotulo, cor)}
    </div>
    <div class="spread"><span><strong class="big-value">${money(s.gasto)}</strong> <span class="muted">de ${money(d.limit_amount)}</span></span></div>
    ${progress(s.gasto / d.limit_amount)}
    <div class="desafio-numeros">
      <span><small>${s.resta >= 0 ? "Saldo do desafio" : "Acima"}</small>${money(Math.abs(s.resta))}</span>
      <span><small>${s.diasRestantes === 1 ? "Dia restante" : "Dias restantes"}</small>${s.diasRestantes}</span>
    </div>
    <p class="small">${frase}.</p>
    ${compacto ? "" : `<p class="hint">${esc(alvo(dados, d))}. ${fatura ? `Fatura de ${nomeMes(s.mes)}, de ${diaMes(s.inicio)} a ${diaMes(s.fim)}` : maiuscula(nomeMes(s.mes))}.
      ${s.comprometido > 0 ? `${money(s.comprometido)} já eram parcelas e assinaturas.` : ""}
      ${s.reembolso > 0 ? `${money(s.reembolso)} de reembolso já abatidos.` : ""}
      ${d.repeat ? "Repete todo mês." : ""}${seguidos > 1 ? ` ${seguidos} meses seguidos cumpridos.` : ""}</p>
      <button class="btn small" data-act="editarDesafio" data-id="${d.id}">Editar</button>`}
  </div>`;
}

export function telaDesafios(dados) {
  fin = dados;
  const atuais = desafiosAtuais(fin);
  const passados = historico(fin).slice(0, 24);
  return `
    ${atuais.length ? atuais.map((s) => cartaoDesafio(fin, s)).join("")
      : empty("chama", "Crie um desafio: um limite para um cartão, uma conta ou um tipo de gasto, como os rolês com os amigos.", `<button class="btn primary" data-act="novoDesafio">Criar desafio</button>`)}
    ${passados.length ? `${sectionTitle("Histórico")}<div class="list">${passados.map((s) => `
      <button class="list-item" data-act="editarDesafio" data-id="${s.desafio.id}">
        <span class="list-icon ${s.status === "cumprido" ? "tom-salvia" : "tom-rosa"}">${icone(s.status === "cumprido" ? "check" : "fechar")}</span>
        <span class="list-main"><strong>${esc(s.desafio.name)}</strong><small>${maiuscula(nomeMes(s.mes))}, ${s.status === "cumprido" ? "cumprido" : "estourou"}</small></span>
        <span class="list-end">${money(s.gasto)}<small>de ${money(s.desafio.limit_amount)}</small></span></button>`).join("")}</div>` : ""}`;
}

function formDesafio(d = null) {
  const atual = categorias();
  const listaCategorias = [["", "Qualquer categoria"], ...[...new Set([...atual, ...(d?.category ? [d.category] : [])])].map((c) => [c, c]), [NOVA, "Criar categoria nova…"]];
  const origens = opcoesOrigem(fin).map(([v, l, g]) => [v, v ? l : "Qualquer forma de pagamento", g]);
  const mesDe = (origem) => mesAtual(fin, origem);
  const rotuloMes = (origem, mes) => {
    if (!origem.startsWith("cartao:")) return maiuscula(nomeMes(mes));
    const p = periodo(fin, origem, mes);
    return `Fatura de ${nomeMes(mes).split(" ")[0]} (${diaMes(p.inicio)} a ${diaMes(p.fim)})`;
  };
  const meses = (origem) => [...new Set([...(d ? [d.month] : []), mesDe(origem), somarMes(mesDe(origem), 1), somarMes(mesDe(origem), 2)])].sort();

  openSheet({
    title: d ? "Editar desafio" : "Novo desafio",
    submit: d ? "Salvar alterações" : "Começar desafio",
    body: `
      ${input({ name: "nome", label: "Nome do desafio", value: d?.name, placeholder: "Ex.: Rolês com os amigos", autofocus: !d })}
      ${valorInput({ name: "limite", label: "Quero gastar no máximo (R$)", value: d?.limit_amount ?? "" })}
      ${select({ name: "categoria", label: "Tipo de gasto", options: listaCategorias, value: d?.category || "" })}
      <div class="nova" hidden>${input({ name: "novaCategoria", label: "Nome da categoria nova", placeholder: "Ex.: Rolês", hint: "Ela passa a aparecer ao lançar um gasto." })}</div>
      ${select({ name: "origem", label: "Pago com", options: origens, value: d?.source || "" })}
      ${select({ name: "mes", label: d?.repeat ? "Começou em" : "Vale para", options: meses(d?.source || "").map((m) => [m, rotuloMes(d?.source || "", m)]), value: d?.month || mesDe("") })}
      <label class="check-line"><input type="checkbox" name="repete"${d?.repeat ? " checked" : ""}> Repetir todo mês</label>
      <p class="hint">Compras no cartão contam na fatura, e de uma compra parcelada conta só a parcela do mês.</p>
      ${d ? `<div class="sheet-section row-gap">
        ${d.repeat && !d.end_month ? `<button type="button" class="btn" data-sheet-act="encerrar">Encerrar neste mês</button>` : ""}
        <button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir</button></div>` : ""}`,
    onReady(dlg) {
      const $ = (n) => dlg.querySelector(`[name=${n}]`);
      $("categoria").addEventListener("change", () => { dlg.querySelector(".nova").hidden = $("categoria").value !== NOVA; });
      $("origem").addEventListener("change", () => {
        const origem = $("origem").value;
        $("mes").innerHTML = meses(origem).map((m) => `<option value="${m}"${m === mesDe(origem) ? " selected" : ""}>${esc(rotuloMes(origem, m))}</option>`).join("");
      });
    },
    actions: {
      async encerrar() {
        await query("UPDATE challenges SET end_month=? WHERE id=?", [mesDe(d.source), d.id]);
        toast("O desafio termina neste mês");
      },
      async excluir() {
        if (!(await confirmar(`Excluir o desafio "${d.name}" e o histórico dele?`, { ok: "Excluir" }))) return "Nada foi excluído.";
        await query("UPDATE incomes SET challenge_id=NULL, challenge_month='' WHERE challenge_id=?", [d.id]);
        await query("DELETE FROM challenges WHERE id=?", [d.id]);
        toast("Desafio excluído");
      },
    },
    async onSubmit(v) {
      const limite = parseValor(v.limite);
      let categoria = v.categoria === NOVA ? v.novaCategoria.trim().replace(/\s+/g, " ") : v.categoria;
      if (v.categoria === NOVA && !categoria) return "Digite o nome da categoria nova.";
      if (!(limite > 0)) return "Digite um limite maior que zero.";
      const nome = v.nome.trim() || categoria || rotuloOrigem(fin, v.origem) || "Gastos do mês";
      if (v.categoria === NOVA) {
        const existente = opcoes("expense_category").find((o) => o.label.toLowerCase() === categoria.toLowerCase());
        if (existente) categoria = existente.label;
        else await query("INSERT INTO options(list,label,emoji,position) VALUES('expense_category',?,'festa',(SELECT COALESCE(MAX(position),0)+1 FROM options WHERE list='expense_category'))", [categoria]);
      }
      const args = [nome, limite, v.origem, categoria, v.mes, v.repete ? 1 : 0];
      if (d) await query("UPDATE challenges SET name=?,limit_amount=?,source=?,category=?,month=?,repeat=?,end_month='' WHERE id=?", [...args, d.id]);
      else await query("INSERT INTO challenges(name,limit_amount,source,category,month,repeat) VALUES(?,?,?,?,?,?)", args);
      if (v.categoria === NOVA) await carregarOpcoes();
      toast(d ? "Desafio atualizado" : "Desafio criado");
    },
  });
}

export const acoesDesafios = {
  novoDesafio: () => formDesafio(),
  editarDesafio: (el) => formDesafio(fin.challenges.find((d) => d.id === Number(el.dataset.id))),
};
