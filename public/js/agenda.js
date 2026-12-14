// Regras do calendário: repetição de compromissos e aniversários.
import { query } from "./api.js";
import { addDays, addMonths, daysBetween } from "./datas.js";
import { emojiDe } from "./db.js";
import { nomeIcone } from "./icones.js";

export const SEM_ANO = "1904"; // aniversário em que não se sabe o ano de nascimento

export const REPETICOES = [["none", "Não repete"], ["weekly", "Toda semana"], ["biweekly", "A cada 2 semanas"],
  ["monthly", "Todo mês"], ["yearly", "Todo ano"]];
export const rotuloRepeticao = (r) => REPETICOES.find(([k]) => k === r)?.[1] || "";

const TOM = { bolo: "rosa", estetoscopio: "azul", conversa: "salvia", agenda: "musgo" };
export const iconeTipo = (kind) => nomeIcone(emojiDe("event_kind", kind, "marcador"));
export const tomTipo = (kind) => TOM[iconeTipo(kind)] || "areia";

export const carregarEventos = () => query("SELECT * FROM events ORDER BY starts_on, at_time");

/** Dates (within from..to, both inclusive) on which the event happens. */
export function datasDoEvento(ev, from, to) {
  const fim = ev.until_on && ev.until_on < to ? ev.until_on : to;
  const pular = new Set((ev.skips || "").split(",").filter(Boolean));
  const out = [];
  if (ev.repeat === "none") {
    if (ev.starts_on >= from && ev.starts_on <= to) out.push(ev.starts_on);
  } else {
    let k;
    let data;
    if (ev.repeat === "weekly" || ev.repeat === "biweekly") {
      const passo = ev.repeat === "weekly" ? 7 : 14;
      k = Math.max(0, Math.ceil(daysBetween(ev.starts_on, from) / passo));
      data = (i) => addDays(ev.starts_on, i * passo);
    } else {
      const passo = ev.repeat === "monthly" ? 1 : 12;
      const meses = (Number(from.slice(0, 4)) - Number(ev.starts_on.slice(0, 4))) * 12 + Number(from.slice(5, 7)) - Number(ev.starts_on.slice(5, 7));
      k = Math.max(0, Math.floor(meses / passo));
      data = (i) => addMonths(ev.starts_on, i * passo);
    }
    for (let d = data(k); d <= fim; d = data(++k)) if (d >= from) out.push(d);
  }
  return out.filter((d) => !pular.has(d));
}

/** All occurrences in the range, in chronological order: [{ev, data}]. */
export function ocorrencias(eventos, from, to) {
  return eventos
    .flatMap((ev) => datasDoEvento(ev, from, to).map((data) => ({ ev, data })))
    .sort((a, b) => (a.data + (a.ev.at_time || "99")).localeCompare(b.data + (b.ev.at_time || "99")));
}

/** Age turned on that date, or null when it doesn't apply. */
export function idade(ev, data) {
  if (ev.repeat !== "yearly" || tomTipo(ev.kind) !== "rosa" || ev.starts_on.startsWith(SEM_ANO)) return null;
  const anos = Number(data.slice(0, 4)) - Number(ev.starts_on.slice(0, 4));
  return anos > 0 ? anos : null;
}
