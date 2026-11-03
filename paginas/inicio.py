import streamlit as st
from db import card_usage, connect, expense_entries, money, today, wallet_balances

hoje = today()
with connect() as conn:
    entradas = expense_entries(conn)
    nas_contas = sum(c["current_balance"] for c in wallet_balances(conn))
    faturas_abertas = sum(usado for _, _, usado in card_usage(conn, entradas))
    habitos = conn.execute("SELECT COUNT(*) FROM habits WHERE active=1 AND (freq_type='day' OR id IN (SELECT habit_id FROM habit_logs WHERE logged_on=? AND done=1))", (hoje.isoformat(),)).fetchone()[0]
    concluidos = conn.execute("SELECT COUNT(*) FROM habit_logs WHERE logged_on=? AND done=1", (hoje.isoformat(),)).fetchone()[0]
    pendentes = conn.execute("SELECT COUNT(*) FROM notes WHERE done=0").fetchone()[0]

st.title("🌿 Meu painel pessoal")
st.write("Um espaço simples para acompanhar seu dinheiro, seus hábitos e o que você quer descobrir.")

st.subheader("Seu resumo de hoje")
a, b, c = st.columns(3)
a.metric("Gastos neste mês", money(sum(e["amount"] for e in entradas if e["month"] == hoje.strftime("%Y-%m"))))
b.metric("Gastos hoje", money(sum(e["amount"] for e in entradas if e["date"] == hoje.isoformat())))
c.metric("Hábitos concluídos", f"{concluidos} / {habitos}")
d, e, f = st.columns(3)
d.metric("Nas contas", money(nas_contas))
e.metric("Faturas em aberto", money(faturas_abertas))
f.metric("Para pesquisar", pendentes)

st.divider()
st.subheader("Seu espaço")
for caminho, titulo, icone, descricao in [
    ("paginas/financas.py", "Finanças", "💰", "Gastos, contas, cartões, assinaturas e caixinhas."),
    ("paginas/habitos.py", "Hábitos", "✅", "Rotina, consistência e acompanhamento."),
    ("paginas/pesquisar.py", "Quero pesquisar", "🔎", "Assuntos, ideias e curiosidades para explorar depois."),
]:
    with st.container(border=True):
        st.page_link(caminho, label=f"**{titulo}**", icon=icone)
        st.caption(descricao)
st.caption("Seus dados ficam guardados no banco configurado em .streamlit/secrets.toml (ou no arquivo local painel.db).")
