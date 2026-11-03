import streamlit as st
from db import CATEGORIAS, connect, expense_entries, money, today, wallet_balances
from financeiro.comum import data_br, meios_pagamento


def render():
    with connect() as conn:
        carteiras = wallet_balances(conn)
        cartoes = conn.execute("SELECT id,name FROM credit_cards WHERE active=1 ORDER BY id").fetchall()
        entradas = expense_entries(conn)
    meios = meios_pagamento(carteiras, cartoes)

    st.subheader("Adicionar gasto")
    if not meios:
        st.info("Adicione uma conta ou um cartão para começar a registrar gastos.")
    else:
        with st.form("novo_gasto", clear_on_submit=True):
            dia = st.date_input("Data da compra", value=today(), key="gasto_dia")
            meio = st.selectbox("Pago com", list(meios), format_func=lambda k: meios[k][0], key="gasto_meio")
            descricao = st.text_input("O que você pagou?", placeholder="Ex.: mercado, almoço, ônibus", key="gasto_descricao")
            categoria = st.selectbox("Categoria", CATEGORIAS, key="gasto_categoria")
            valor = st.number_input("Valor total (R$)", min_value=0.01, step=1.0, format="%.2f", key="gasto_valor")
            parcelas = st.number_input("Parcelas (só no cartão)", min_value=1, max_value=48, step=1, value=1, key="gasto_parcelas",
                                       help="O valor total é dividido em parcelas iguais, uma por mês, cada uma na fatura certa.")
            observacao = st.text_input("Observação (opcional)", key="gasto_obs")
            if st.form_submit_button("Salvar gasto", width="stretch"):
                _, wallet_id, card_id = meios[meio]
                if not descricao.strip():
                    st.error("Preencha o que você pagou.")
                elif parcelas > 1 and not card_id:
                    st.error("Parcelamento só vale para compras no cartão.")
                else:
                    with connect() as conn:
                        conn.execute("INSERT INTO expenses(spent_on,description,category,amount,note,wallet_id,card_id,installments) VALUES(?,?,?,?,?,?,?,?)",
                                     (dia.isoformat(), descricao.strip(), categoria, valor, observacao.strip(), wallet_id, card_id, int(parcelas)))
                    st.rerun()

    st.divider()
    st.subheader("Histórico")
    col1, col2 = st.columns(2)
    mes = col1.text_input("Filtrar por mês (AAAA-MM)", value=today().strftime("%Y-%m"), max_chars=7, key="gasto_filtro_mes",
                          help="Cada parcela conta no mês em que ela vence.")
    cat = col2.selectbox("Categoria", ["Todas"] + CATEGORIAS, key="gasto_filtro_categoria")
    lista = [e for e in entradas if e["month"] == mes and (cat == "Todas" or e["category"] == cat)]
    st.metric("Total do filtro", money(sum(e["amount"] for e in lista)))
    if lista:
        st.dataframe([{"Data": data_br(e["date"]), "Descrição": e["description"], "Parcela": e["installment"], "Pago com": e["source"],
                       "Categoria": e["category"], "Valor": money(e["amount"]), "Observação": e["note"]} for e in lista],
                     hide_index=True, width="stretch")
        with st.expander("Excluir uma compra"):
            opcoes = {f'{data_br(e["date"])} · {e["description"]} {e["installment"]} · {money(e["amount"])}': e for e in lista}
            escolhida = st.selectbox("Compra", list(opcoes), key="gasto_excluir")
            alvo = opcoes[escolhida]
            if alvo["installments"] > 1:
                st.caption(f'Isso exclui a compra inteira ({alvo["installments"]} parcelas, {money(alvo["purchase_total"])}), não só esta parcela.')
            if st.button("Excluir compra selecionada", key="gasto_excluir_botao"):
                with connect() as conn:
                    conn.execute("DELETE FROM expenses WHERE id=?", (alvo["expense_id"],))
                st.rerun()
    else:
        st.info("Nenhum gasto encontrado para esse filtro.")
