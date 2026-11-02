import streamlit as st
from auth import require_login
from db import connect, init_db, money, today, wallet_balances

st.set_page_config(page_title="Gastos | Meu painel", page_icon="💸", layout="wide")
require_login()
init_db()
st.title("💸 Gastos")
st.caption("Organize suas contas e registre de onde saiu cada gasto.")

with connect() as conn:
    carteiras = wallet_balances(conn)

if carteiras:
    cols = st.columns(min(len(carteiras), 3))
    for i, carteira in enumerate(carteiras):
        cols[i % len(cols)].metric(carteira["name"], money(carteira["current_balance"]))
else:
    st.info("Adicione sua primeira conta na página **Bancos** para começar a registrar gastos.")

st.divider()
st.subheader("Adicionar gasto")
if not carteiras:
    st.caption("Depois de adicionar uma conta em Bancos, você poderá registrar gastos nela.")
else:
    carteira_por_nome = {f'{c["name"]} · {c["kind"]}': c["id"] for c in carteiras}
    with st.form("novo_gasto", clear_on_submit=True):
        dia = st.date_input("Data", value=today())
        carteira_escolhida = st.selectbox("Conta ou carteira", list(carteira_por_nome))
        descricao = st.text_input("O que você pagou?", placeholder="Ex.: mercado, almoço, ônibus")
        categoria = st.selectbox("Categoria", ["Alimentação", "Transporte", "Moradia", "Saúde", "Lazer", "Contas", "Compras", "Educação", "Outros"])
        valor = st.number_input("Valor (R$)", min_value=0.01, step=1.0, format="%.2f")
        observacao = st.text_input("Observação (opcional)")
        enviar = st.form_submit_button("Salvar gasto", use_container_width=True)
        if enviar:
            if not descricao.strip():
                st.error("Preencha o que você pagou.")
            else:
                with connect() as conn:
                    conn.execute("INSERT INTO expenses(spent_on,description,category,amount,note,wallet_id) VALUES(?,?,?,?,?,?)", (dia.isoformat(), descricao.strip(), categoria, valor, observacao.strip(), carteira_por_nome[carteira_escolhida]))
                st.success("Gasto registrado!")
                st.rerun()

st.divider()
st.subheader("Histórico")
col1, col2 = st.columns(2)
mes = col1.text_input("Filtrar por mês (AAAA-MM)", value=today().strftime("%Y-%m"), max_chars=7)
categorias = ["Todas", "Alimentação", "Transporte", "Moradia", "Saúde", "Lazer", "Contas", "Compras", "Educação", "Outros"]
cat = col2.selectbox("Categoria", categorias)
with connect() as conn:
    rows = conn.execute("""SELECT e.*,w.name AS wallet_name FROM expenses e
        LEFT JOIN wallets w ON w.id=e.wallet_id
        WHERE substr(e.spent_on,1,7)=? AND (?='Todas' OR e.category=?)
        ORDER BY e.spent_on DESC,e.id DESC""", (mes, cat, cat)).fetchall()
    total = conn.execute("SELECT COALESCE(SUM(amount),0) FROM expenses WHERE substr(spent_on,1,7)=? AND (?='Todas' OR category=?)", (mes, cat, cat)).fetchone()[0]
st.metric("Total do filtro", money(total))
if rows:
    st.dataframe([{"Data": r["spent_on"], "Descrição": r["description"], "Carteira": r["wallet_name"] or "Sem carteira", "Categoria": r["category"], "Valor": money(r["amount"]), "Observação": r["note"]} for r in rows], hide_index=True, use_container_width=True)
    with st.expander("Excluir um registro"):
        options = {f'{r["spent_on"]} · {r["description"]} · {money(r["amount"])}': r["id"] for r in rows}
        selected = st.selectbox("Gasto", list(options))
        if st.button("Excluir gasto selecionado"):
            with connect() as conn:
                conn.execute("DELETE FROM expenses WHERE id=?", (options[selected],))
            st.rerun()
else:
    st.info("Nenhum gasto encontrado para esse filtro.")
