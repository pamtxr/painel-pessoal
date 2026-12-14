// Peças usadas por mais de uma aba de Finanças.
import { emojiDe, money } from "../db.js";
import { MESES, nomeMes } from "../datas.js";
import { icone } from "../icones.js";
import { esc } from "../ui.js";

export const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const nomeCurto = (mes) => MESES[Number(mes.slice(5, 7)) - 1].slice(0, 3);
export const iconeCategoria = (c) => emojiDe("expense_category", c, "caixa");

export const navMes = (act, mes) => `<div class="daynav card tight">
  <button class="icon-btn" data-act="${act}" data-step="-1" aria-label="Mês anterior">${icone("esquerda")}</button>
  <strong>${esc(maiuscula(nomeMes(mes)))}</strong>
  <button class="icon-btn" data-act="${act}" data-step="1" aria-label="Mês seguinte">${icone("direita")}</button></div>`;

/** Options of the "Tudo / cartão / conta" filter. */
export const opcoesOrigem = (fin) => [["", "Tudo"],
  ...fin.cards.map((c) => [`cartao:${c.id}`, c.name, "Cartões"]),
  ...fin.wallets.map((w) => [`conta:${w.id}`, w.name, "Contas"])];

export const rotuloOrigem = (fin, origem) => {
  const achado = opcoesOrigem(fin).find(([v]) => v === origem);
  if (!achado) return "(removido)";
  return !origem ? "" : origem.startsWith("cartao:") ? `Cartão ${achado[1]}` : `Conta ${achado[1]}`;
};

export const barras = (itens, total) => {
  const maior = Math.max(...itens.map((i) => i.valor), 1);
  return `<div class="bars">${itens.map((i) => `
    <div class="bar-row">
      <span>${i.icone ? icone(i.icone) : ""}${esc(i.nome)}</span>
      <span class="bar-val">${money(i.valor)}${total ? `<small>${Math.round((100 * i.valor) / total)}%</small>` : ""}</span>
      <div class="bar-track"><i style="width:${((100 * i.valor) / maior).toFixed(1)}%"></i></div>
      ${i.nota ? `<small class="bar-note">${esc(i.nota)}</small>` : ""}</div>`).join("")}</div>`;
};
