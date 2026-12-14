// Listas que você mesma mantém: tipos de "Quero pesquisar" e categorias de gastos.
import { batch, query } from "../api.js";
import { carregarOpcoes, opcoes } from "../db.js";
import { icone, ICONES, nomeIcone, seletorIcone } from "../icones.js";
import { app, badge, confirmar, empty, esc, input, openSheet, segTabs, toast } from "../ui.js";

const LISTAS = {
  pesquisa: {
    list: "note_kind", aba: "Pesquisa", novo: "Novo tipo", nome: "tipo", iconePadrao: "marcador",
    ajuda: "Tipos do Acervo. Os com ícone de livro, filme, TV ou música vão para a Estante; os outros, para Curiosidades.",
    exemplo: "Ex.: Curso, Restaurante, Viagem",
    // [tabela, coluna] onde o nome fica gravado; renomear atualiza tudo.
    usos: [["notes", "kind"]],
  },
  categorias: {
    list: "expense_category", aba: "Gastos", novo: "Nova categoria", nome: "categoria", iconePadrao: "caixa",
    ajuda: "Aparecem ao lançar gastos e assinaturas, e no resumo do mês.",
    exemplo: "Ex.: Pets, Beleza, Presentes",
    usos: [["expenses", "category"], ["subscriptions", "category"]],
  },
  entradas: {
    list: "income_kind", aba: "Entradas", novo: "Novo tipo", nome: "tipo", iconePadrao: "entrada",
    ajuda: "Tipos de dinheiro que entra: salário, reembolso, Pix recebido, renda extra…",
    exemplo: "Ex.: Freela, Venda",
    usos: [["incomes", "kind"]],
  },
  tarefas: {
    list: "task_category", aba: "Tarefas", novo: "Nova categoria", nome: "categoria", iconePadrao: "marcador",
    ajuda: "Categorias das tarefas da Maré.",
    exemplo: "Ex.: Carro, Pets",
    usos: [["tasks", "category"]],
  },
  compromissos: {
    list: "event_kind", aba: "Calendário", novo: "Novo tipo", nome: "tipo", iconePadrao: "marcador",
    ajuda: "Tipos de compromisso do calendário. Os que usam o ícone de bolo são tratados como aniversário.",
    exemplo: "Ex.: Exame, Viagem, Reunião",
    usos: [["events", "kind"]],
  },
};
const ICONES_LISTA = Object.keys(ICONES).filter((n) => !["esquerda", "direita", "cima", "baixo", "fechar", "menos", "mais", "check", "sair", "voltar", "pausa", "tocar", "ajustes"].includes(n));

let atual = LISTAS.pesquisa;
let contagem = {};

async function contarUsos(cfg) {
  const results = await batch(cfg.usos.map(([t, c]) => [`SELECT ${c} AS label, COUNT(*) AS n FROM ${t} GROUP BY ${c}`]));
  const out = {};
  for (const rows of results) for (const r of rows) out[r.label] = (out[r.label] || 0) + r.n;
  return out;
}

function form(item = null) {
  const cfg = atual;
  const usos = item ? contagem[item.label] || 0 : 0;
  openSheet({
    title: item ? `Editar ${cfg.nome}` : cfg.novo,
    submit: item ? "Salvar alterações" : "Adicionar",
    body: `
      ${input({ name: "nome", label: "Nome", value: item?.label, placeholder: cfg.exemplo, autofocus: !item })}
      ${seletorIcone(ICONES_LISTA, nomeIcone(item?.emoji, cfg.iconePadrao))}
      ${item && usos ? `<p class="hint">Usado em ${usos} registro(s). Ao renomear, todos eles passam a usar o novo nome.</p>` : ""}
      ${item ? `<div class="sheet-section row-gap">
        ${item.active ? `<button type="button" class="btn" data-sheet-act="arquivar">Arquivar</button>` : `<button type="button" class="btn" data-sheet-act="reativar">Reativar</button>`}
        <button type="button" class="btn danger-ghost" data-sheet-act="excluir">Excluir</button></div>
        <p class="hint">Arquivar tira da lista de opções, mas mantém o que já foi registrado com ele.</p>` : ""}`,
    actions: {
      async arquivar() {
        await query("UPDATE options SET active=0 WHERE id=?", [item.id]);
        toast("Arquivado");
      },
      async reativar() {
        await query("UPDATE options SET active=1 WHERE id=?", [item.id]);
        toast("Reativado");
      },
      async excluir() {
        if (usos) return `Não dá para excluir: está em uso em ${usos} registro(s). Use Arquivar.`;
        if (!(await confirmar(`Excluir "${item.label}"?`, { ok: "Excluir" }))) return "Nada foi excluído.";
        await query("DELETE FROM options WHERE id=?", [item.id]);
        toast("Excluído");
      },
    },
    async onSubmit(d) {
      const nome = d.nome.trim().replace(/\s+/g, " ");
      const emoji = d.icone || cfg.iconePadrao;
      if (!nome) return "Digite o nome.";
      const repetido = opcoes(cfg.list).find((o) => o.label.toLowerCase() === nome.toLowerCase() && o.id !== item?.id);
      if (repetido) return `Já existe "${repetido.label}"${repetido.active ? "" : " (arquivado; reative em vez de criar de novo)"}.`;
      if (item) {
        await batch([
          ["UPDATE options SET label=?,emoji=? WHERE id=?", [nome, emoji, item.id]],
          ...(nome !== item.label ? cfg.usos.map(([t, c]) => [`UPDATE ${t} SET ${c}=? WHERE ${c}=?`, [nome, item.label]]) : []),
        ]);
      } else {
        await query("INSERT INTO options(list,label,emoji,position) VALUES(?,?,?,(SELECT COALESCE(MAX(position),0)+1 FROM options WHERE list=?))",
          [cfg.list, nome, emoji, cfg.list]);
      }
      toast(item ? "Salvo" : "Adicionado");
    },
  });
}

async function mover(item, passo) {
  const lista = opcoes(atual.list);
  const i = lista.findIndex((o) => o.id === item.id);
  const outro = lista[i + passo];
  if (!outro) return;
  // Renumera a lista inteira trocando os dois de lugar, para a ordem ficar estável.
  const nova = [...lista];
  [nova[i], nova[i + passo]] = [nova[i + passo], nova[i]];
  await batch(nova.map((o, pos) => ["UPDATE options SET position=? WHERE id=?", [pos, o.id]]));
  await app.refresh();
}

export default {
  title: "Cadastros",

  async render(sub) {
    const chave = LISTAS[sub] ? sub : "pesquisa";
    atual = LISTAS[chave];
    const [, usos] = await Promise.all([carregarOpcoes(), contarUsos(atual)]);
    contagem = usos;
    const itens = opcoes(atual.list);
    const lista = itens.length ? `<div class="list">${itens.map((o, i) => `
      <div class="list-item"${o.active ? "" : ' style="opacity:.6"'}>
        <span class="list-icon">${icone(o.emoji, "", atual.iconePadrao)}</span>
        <button class="list-main plain-btn" data-act="editar" data-id="${o.id}">
          <strong>${esc(o.label)} ${o.active ? "" : badge("arquivado")}</strong>
          <small>${contagem[o.label] ? `${contagem[o.label]} registro(s)` : "sem uso"}</small></button>
        <button class="icon-btn" data-act="subir" data-id="${o.id}" aria-label="Subir ${esc(o.label)}"${i === 0 ? " disabled" : ""}>${icone("cima")}</button>
        <button class="icon-btn" data-act="descer" data-id="${o.id}" aria-label="Descer ${esc(o.label)}"${i === itens.length - 1 ? " disabled" : ""}>${icone("baixo")}</button>
      </div>`).join("")}</div>`
      : empty("caixa", "Lista vazia.", `<button class="btn primary" data-act="novo">${esc(atual.novo)}</button>`);
    return {
      fab: { label: atual.novo, act: "novo" },
      html: `${segTabs("cadastros", Object.entries(LISTAS).map(([k, c]) => [k, c.aba]), chave)}
        <p class="muted small">${esc(atual.ajuda)} Toque num item para editar. As setas mudam a ordem.</p>
        ${lista}`,
    };
  },

  actions: {
    novo: () => form(),
    editar: (el) => form(opcoes(atual.list).find((o) => o.id === Number(el.dataset.id))),
    subir: (el) => mover(opcoes(atual.list).find((o) => o.id === Number(el.dataset.id)), -1),
    descer: (el) => mover(opcoes(atual.list).find((o) => o.id === Number(el.dataset.id)), 1),
  },
};
