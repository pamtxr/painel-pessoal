import streamlit as st
from auth import require_login
from db import connect, init_db, money, today, wallet_balances, box_balances

st.set_page_config(page_title="Meu painel", page_icon="🌿", layout="wide")
require_login()
init_db()

st.title("🌿 Meu painel pessoal")
st.write("Um espaço simples para acompanhar seu dinheiro e seus hábitos, no computador ou no celular.")
hoje = today().isoformat()
mes = today().strftime("%Y-%m")
with connect() as conn:
    gastos_mes = conn.execute("SELECT COALESCE(SUM(amount),0) FROM expenses WHERE substr(spent_on,1,7)=?", (mes,)).fetchone()[0]
    gastos_hoje = conn.execute("SELECT COALESCE(SUM(amount),0) FROM expenses WHERE spent_on=?", (hoje,)).fetchone()[0]
    habitos = conn.execute("SELECT COUNT(*) FROM habits WHERE active=1").fetchone()[0]
    concluidos = conn.execute("SELECT COUNT(*) FROM habit_logs WHERE logged_on=? AND done=1", (hoje,)).fetchone()[0]
    nas_contas = sum(c["current_balance"] for c in wallet_balances(conn))
    caixinhas = box_balances(conn, mes)
    pendentes = conn.execute("SELECT COUNT(*) FROM notes WHERE done=0").fetchone()[0]

st.subheader("Seu resumo de hoje")
a, b, c = st.columns(3)
a.metric("Gastos neste mês", money(gastos_mes))
b.metric("Gastos hoje", money(gastos_hoje))
c.metric("Hábitos concluídos", f"{concluidos} / {habitos}")
d, e, f = st.columns(3)
d.metric("Nas contas", money(nas_contas))
e.metric("Nas caixinhas", money(sum(x["balance"] for x in caixinhas)))
f.metric("Rendimento no mês", money(sum(x["month_yield"] for x in caixinhas)))
st.divider()
st.markdown("### Por onde começar")
st.markdown(
    "- Abra **Gastos** para registrar uma compra ou conferir seu histórico.\n"
    "- Abra **Bancos** para ver suas contas e caixinhas e lançar o rendimento do mês.\n"
    "- Abra **Hábitos diários** para marcar o que você fez hoje e acompanhar sua sequência.\n"
    f"- Abra **Pesquisar depois** para anotar o que você quer ver com calma ({pendentes} pendente(s))."
)
st.caption("Seus dados ficam guardados no arquivo local painel.db.")
