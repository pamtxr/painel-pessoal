import { AuthError, auth, batch } from "./api.js";
import { generateSubscriptions, initDb } from "./db.js";
import { today } from "./datas.js";
import { app, confirmar, esc, toast } from "./ui.js";
import inicio from "./telas/inicio.js";
import meudia from "./telas/meudia.js";
import financas from "./telas/financas.js";
import habitos from "./telas/habitos.js";
import pesquisar from "./telas/pesquisar.js";
import estante from "./telas/estante.js";
import norte from "./telas/norte.js";
import axe from "./telas/axe.js";
import cadastros from "./telas/cadastros.js";
import calendario from "./telas/calendario.js";
import { icone } from "./icones.js";

const TELAS = { inicio, meudia, estante, norte, axe, financas, habitos, calendario, pesquisar, cadastros };
const view = document.getElementById("view");
const titleEl = document.getElementById("title");
const fab = document.getElementById("fab");
let current = null;
let ready = false;

function route() {
  const [name, sub] = location.hash.replace(/^#\/?/, "").split("/");
  return { name: TELAS[name] ? name : "inicio", sub: sub || "" };
}

async function render({ keepScroll = false } = {}) {
  if (!ready) return;
  const { name, sub } = route();
  const tela = TELAS[name];
  current = tela;
  // Estante, Curiosidades e Axé são os lados do Acervo.
  const area = ["estante", "pesquisar", "axe"].includes(name) ? "acervo" : name;
  document.querySelectorAll(".tabbar a").forEach((a) => a.classList.toggle("active", a.dataset.tela === area));
  document.getElementById("config").classList.toggle("active", name === "cadastros");
  document.getElementById("agenda").classList.toggle("active", name === "calendario");
  document.querySelectorAll(".tabbar a").forEach((a) => (a.dataset.tela === area ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  titleEl.textContent = tela.title;
  document.title = `${tela.title} · Meu painel`;
  const scroll = window.scrollY;
  if (!keepScroll) view.classList.add("loading");
  try {
    const out = await tela.render(sub);
    if (current !== tela) return; // the user moved on meanwhile
    const { html, fab: fabSpec } = typeof out === "string" ? { html: out } : out;
    view.innerHTML = html;
    fab.hidden = !fabSpec;
    if (fabSpec) { fab.dataset.act = fabSpec.act; fab.setAttribute("aria-label", fabSpec.label); fab.title = fabSpec.label; }
    window.scrollTo(0, keepScroll ? scroll : 0);
    const seg = view.querySelector(".seg"), ativa = seg?.querySelector(".active");
    if (ativa) seg.scrollLeft = ativa.offsetLeft - (seg.clientWidth - ativa.offsetWidth) / 2;
  } catch (e) {
    if (e instanceof AuthError) return showLogin(e.message);
    view.innerHTML = `<div class="empty">${icone("alerta")}<p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Tentar de novo</button></div>`;
  } finally {
    view.classList.remove("loading");
  }
}

app.refresh = () => render({ keepScroll: true });

async function handle(kind, e) {
  const el = e.target.closest(`[data-${kind}]`);
  if (!el || !current) return;
  const fn = current[kind === "act" ? "actions" : "changes"]?.[el.dataset[kind]];
  if (!fn) return;
  if (kind === "act") e.preventDefault();
  try {
    await fn(el, e);
  } catch (err) {
    if (err instanceof AuthError) showLogin(err.message);
    else toast(err.message, "error");
  }
}
document.addEventListener("click", (e) => { if (!e.target.closest("dialog")) handle("act", e); });
document.addEventListener("change", (e) => { if (!e.target.closest("dialog")) handle("change", e); });
document.addEventListener("input", (e) => { if (e.target.matches("[data-input]") && current?.inputs) current.inputs[e.target.dataset.input]?.(e.target); });
// Formulários de uma linha na própria tela (anotar rápido).
document.addEventListener("submit", async (e) => {
  const form = e.target.closest("form[data-submit]");
  if (!form) return;
  e.preventDefault();
  const button = form.querySelector("[type=submit]");
  if (button.disabled) return;
  button.disabled = true;
  try {
    await current?.submits?.[form.dataset.submit]?.(form, e.submitter);
  } catch (err) {
    if (err instanceof AuthError) showLogin(err.message);
    else toast(err.message, "error");
  } finally {
    button.disabled = false;
  }
});
window.addEventListener("hashchange", () => render());

document.getElementById("sair").addEventListener("click", async () => {
  if (await confirmar("Sair deste aparelho? Vai precisar digitar a senha de novo.", { ok: "Sair" })) {
    auth.clear();
    location.reload();
  }
});

// ---------- Login e preparação ----------
function showLogin(message = "") {
  ready = false;
  document.body.classList.add("locked");
  const box = document.getElementById("login");
  box.hidden = false;
  box.querySelector(".form-error").textContent = message;
  box.querySelector(".form-error").hidden = !message;
  box.querySelector("input").focus();
}

async function start(password) {
  await batch([], password); // confere a senha
  auth.set(password);
  await initDb();
  const key = "assinaturas_geradas";
  if (localStorage.getItem(key) !== today()) {
    await generateSubscriptions();
    localStorage.setItem(key, today());
  }
  ready = true;
  document.body.classList.remove("locked");
  document.getElementById("login").hidden = true;
  await render();
}

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = e.target.querySelector("button");
  button.disabled = true;
  try {
    await start(e.target.senha.value);
  } catch (err) {
    showLogin(err.message);
  } finally {
    button.disabled = false;
  }
});

start(auth.get()).catch((e) => (e instanceof AuthError ? showLogin(auth.get() ? e.message : "") : showLogin(e.message)));

