// Peças de interface reaproveitadas pelas telas.
import { icone } from "./icones.js";

/** Filled in by app.js: re-renders the current screen keeping the scroll position. */
export const app = { refresh: async () => {} };

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const attrs = (o = {}) =>
  Object.entries(o).filter(([, v]) => v !== false && v != null).map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`)).join("");

export const fmtNum = (v) => (Math.round(v * 100) / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 });

// ---------- Avisos ----------
export function toast(message, kind = "") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.setAttribute("role", "status");
  el.textContent = message;
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 300); }, kind === "error" ? 4500 : Math.min(2000 + message.length * 35, 6000));
}

// ---------- Folha (formulário que sobe de baixo) ----------
/**
 * opts: title, body (html), submit (label), onSubmit(data, formData) -> string (error) | anything (closes),
 * actions: {name: async () => ...} for buttons with data-sheet-act inside the body (closes after),
 * onReady(dialog) to wire extra behaviour.
 */
export function openSheet({ title, body, submit = "Salvar", onSubmit, actions = {}, onReady }) {
  const dlg = document.createElement("dialog");
  dlg.className = "sheet";
  dlg.innerHTML = `<form novalidate>
    <header class="sheet-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Fechar">${icone("fechar")}</button></header>
    <div class="sheet-body">${body}</div>
    <p class="form-error" role="alert" hidden></p>
    ${onSubmit ? `<footer class="sheet-foot"><button class="btn primary block" type="submit">${esc(submit)}</button></footer>` : ""}
  </form>`;
  document.body.append(dlg);
  const form = dlg.querySelector("form");
  const errorEl = dlg.querySelector(".form-error");
  const showError = (msg) => { errorEl.textContent = msg; errorEl.hidden = false; };

  const busy = async (fn, button) => {
    errorEl.hidden = true;
    dlg.querySelectorAll("button").forEach((b) => (b.disabled = true));
    if (button) button.classList.add("loading");
    try {
      const result = await fn();
      if (typeof result === "string") showError(result);
      else { dlg.close(); await app.refresh(); }
    } catch (e) {
      showError(e.message || String(e));
    } finally {
      dlg.querySelectorAll("button").forEach((b) => (b.disabled = false));
      if (button) button.classList.remove("loading");
    }
  };

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    busy(() => onSubmit(Object.fromEntries(fd), fd), form.querySelector("[type=submit]"));
  });
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg || e.target.closest("[data-close]")) return dlg.close();
    const act = e.target.closest("[data-sheet-act]");
    if (act && actions[act.dataset.sheetAct]) busy(() => actions[act.dataset.sheetAct](act), act);
  });
  dlg.addEventListener("close", () => setTimeout(() => dlg.remove(), 50));
  onReady?.(dlg);
  dlg.showModal();
  const first = dlg.querySelector("[autofocus]");
  if (first && matchMedia("(pointer: fine)").matches) first.focus();
  return dlg;
}

export function confirmar(message, { ok = "Confirmar", danger = true } = {}) {
  return new Promise((resolve) => {
    let answer = false;
    const dlg = document.createElement("dialog");
    dlg.className = "sheet confirm";
    dlg.innerHTML = `<div class="sheet-body"><p>${esc(message)}</p></div>
      <footer class="sheet-foot row-gap"><button class="btn" data-no>Cancelar</button>
      <button class="btn ${danger ? "danger" : "primary"}" data-yes>${esc(ok)}</button></footer>`;
    document.body.append(dlg);
    dlg.addEventListener("click", (e) => {
      if (e.target.closest("[data-yes]")) { answer = true; dlg.close(); }
      else if (e.target.closest("[data-no]") || e.target === dlg) dlg.close();
    });
    dlg.addEventListener("close", () => { dlg.remove(); resolve(answer); });
    dlg.showModal();
  });
}

// ---------- Campos de formulário ----------
export const field = (label, control, hint = "") =>
  `<label class="field"><span class="field-label">${esc(label)}</span>${control}${hint ? `<small class="hint">${esc(hint)}</small>` : ""}</label>`;

export const input = ({ name, label, value = "", type = "text", hint, ...rest }) =>
  field(label, `<input name="${name}" type="${type}" value="${esc(value)}"${attrs(rest)}>`, hint);

export const valorInput = ({ name, label, value, hint, ...rest }) =>
  input({ name, label, hint, type: "text", inputmode: "decimal", placeholder: "0,00", value: value == null || value === "" ? "" : fmtNum(value), autocomplete: "off", ...rest });

export const textarea = ({ name, label, value = "", hint, ...rest }) =>
  field(label, `<textarea name="${name}" rows="3"${attrs(rest)}>${esc(value)}</textarea>`, hint);

/** options: [[value, label, group?], ...] or plain strings. */
export const select = ({ name, label, options, value, hint, ...rest }) => {
  let grupo = "";
  const html = options.map((o) => {
    const [v, l, g = ""] = Array.isArray(o) ? o : [o, o];
    const abre = g === grupo ? "" : `${grupo ? "</optgroup>" : ""}${g ? `<optgroup label="${esc(g)}">` : ""}`;
    grupo = g;
    return `${abre}<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(l)}</option>`;
  }).join("");
  return field(label, `<select name="${name}"${attrs(rest)}>${html}${grupo ? "</optgroup>" : ""}</select>`, hint);
};

/** Text input that suggests options but also accepts new ones. */
export const comboInput = ({ name, label, value = "", options, hint, ...rest }) => {
  const id = `dl-${name}-${Math.random().toString(36).slice(2, 7)}`;
  return field(label, `<input name="${name}" list="${id}" value="${esc(value)}" autocomplete="off"${attrs(rest)}>
    <datalist id="${id}">${options.filter(Boolean).map((o) => `<option value="${esc(o)}">`).join("")}</datalist>`, hint);
};

export const row2 = (...fields) => `<div class="grid2">${fields.join("")}</div>`;

// ---------- Blocos de tela ----------
export const stat = (label, value, sub = "", extra = "") =>
  `<div class="stat ${extra}"><span class="stat-label">${esc(label)}</span><strong class="stat-value">${esc(value)}</strong>${sub ? `<span class="stat-sub">${esc(sub)}</span>` : ""}</div>`;

export const progress = (frac, text = "") =>
  `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(Math.min(Math.max(frac, 0), 1) * 100)}">
    <div class="progress-track"><i style="width:${(Math.min(Math.max(frac, 0), 1) * 100).toFixed(1)}%"></i></div>${text ? `<span>${esc(text)}</span>` : ""}</div>`;

export const empty = (icon, text, button = "") => `<div class="empty">${icone(icon)}<p>${esc(text)}</p>${button}</div>`;

/** Sub-navigation chips. items: [[key, label]]. Each links to `${base}/${key}`. */
export const segTabs = (base, items, active) =>
  `<nav class="seg" aria-label="Seções">${items.map(([k, l]) =>
    `<a href="#/${base}/${k}" class="seg-item${k === active ? " active" : ""}"${k === active ? ' aria-current="page"' : ""}>${esc(l)}</a>`).join("")}</nav>`;

export const sectionTitle = (text, right = "") => `<div class="section-title"><h3>${esc(text)}</h3>${right}</div>`;

export const badge = (text, kind = "") => `<span class="badge ${kind}">${esc(text)}</span>`;
