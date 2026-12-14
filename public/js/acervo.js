// O que a Estante e as Curiosidades compartilham: as prateleiras, o seletor de lados e o progresso.
import { query } from "./api.js";
import { emojiDe, opcoesAtivas } from "./db.js";
import { daysBetween, diaMes, today } from "./datas.js";
import { nomeIcone } from "./icones.js";
import { input, openSheet, row2, toast } from "./ui.js";

// A prateleira vem do ícone do tipo (Cadastros), para renomear um tipo não perder os itens.
export const PRATELEIRAS = {
  livros: { icone: "livro", aba: "Livros", um: "Um", nome: "livro", nomes: "livros", quem: "Autor", quero: "Quero ler", fazendo: "Lendo", feito: "Lidos", novo: "Adicionar um livro…", meta: true },
  filmes: { icone: "filme", aba: "Filmes", um: "Um", nome: "filme", nomes: "filmes", quem: "Diretor", quero: "Quero ver", fazendo: "Vendo", feito: "Vistos", novo: "Adicionar um filme…", meta: true },
  series: { icone: "tv", aba: "Séries", um: "Uma", nome: "série", nomes: "séries", quem: "Onde assistir", quero: "Quero ver", fazendo: "Vendo", feito: "Vistas", novo: "Adicionar uma série…", meta: true },
  musica: { icone: "musica", aba: "Música", um: "Um", nome: "artista ou álbum", nomes: "artistas e álbuns", quem: "Artista", quero: "Quero ouvir", fazendo: "", feito: "Ouvidos", novo: "Artista ou álbum…", meta: false },
};

/** "livros", "filmes"… or null when the type is a curiosity. */
export function prateleiraDe(tipo) {
  const ic = nomeIcone(emojiDe("note_kind", tipo), "marcador");
  return Object.keys(PRATELEIRAS).find((k) => PRATELEIRAS[k].icone === ic) || null;
}

/** The type used when adding to a shelf, and the one for a new curiosity. */
export const tipoDaPrateleira = (k) => opcoesAtivas("note_kind").find((t) => prateleiraDe(t) === k);
export const tipoCuriosidade = () => opcoesAtivas("note_kind").find((t) => !prateleiraDe(t)) || "Pesquisa";

export const lados = (atual) => `<nav class="lados" aria-label="Lados do acervo">${[["estante", "Estante"], ["pesquisar", "Curiosidades"], ["axe", "Axé"]]
  .map(([k, l]) => `<a href="#/${k}"${k === atual ? ' class="on" aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;

/** "pág. 120 de 680 · 12 por dia até 31/01" or "Temporada 2, episódio 5"; "" when nothing was set. */
export function textoProgresso(n, hoje = today()) {
  const k = prateleiraDe(n.kind);
  if (k === "series") return n.season || n.episode ? `Temporada ${n.season || 1}, episódio ${n.episode || 0}` : "";
  if (k !== "livros" || !(n.page || n.pages)) return "";
  let texto = n.pages ? `pág. ${n.page} de ${n.pages}` : `pág. ${n.page}`;
  const falta = n.pages - n.page;
  if (!n.done && n.finish_by && falta > 0) {
    texto += n.finish_by < hoje ? `, o prazo era ${diaMes(n.finish_by)}`
      : ` · ${Math.ceil(falta / (daysBetween(hoje, n.finish_by) + 1))} por dia até ${diaMes(n.finish_by)}`;
  }
  return texto;
}

export const temProgresso = (n) => ["livros", "series"].includes(prateleiraDe(n.kind));

const inteiro = (v) => Math.max(0, parseInt(v, 10) || 0);

export function formProgresso(n) {
  const serie = prateleiraDe(n.kind) === "series";
  openSheet({
    title: n.title,
    submit: "Salvar",
    body: serie
      ? row2(input({ name: "temporada", label: "Temporada", type: "number", min: 1, inputmode: "numeric", value: n.season || 1 }),
             input({ name: "episodio", label: "Último episódio visto", type: "number", min: 0, inputmode: "numeric", value: n.episode || 0 }))
      : `${row2(input({ name: "pagina", label: "Estou na página", type: "number", min: 0, inputmode: "numeric", value: n.page || "" }),
                input({ name: "total", label: "Total de páginas", type: "number", min: 0, inputmode: "numeric", value: n.pages || "" }))}
         ${input({ name: "ate", label: "Quero terminar até (opcional)", type: "date", value: n.finish_by || "", hint: "Mostra quantas páginas ler por dia." })}`,
    async onSubmit(d) {
      if (serie) await query("UPDATE notes SET season=?,episode=?,started=1 WHERE id=?", [inteiro(d.temporada) || 1, inteiro(d.episodio), n.id]);
      else {
        const pagina = inteiro(d.pagina), total = inteiro(d.total);
        if (total && pagina > total) return "A página atual é maior que o total.";
        await query("UPDATE notes SET page=?,pages=?,finish_by=?,started=1 WHERE id=?", [pagina, total, d.ate || "", n.id]);
      }
      toast("Salvo");
    },
  });
}
