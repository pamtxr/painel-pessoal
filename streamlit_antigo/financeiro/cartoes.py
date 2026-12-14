import streamlit as st
from datetime import date
from db import add_months, card_usage, connect, expense_entries, invoice_dates, invoice_month, money, today, wallet_balances
from financeiro.comum import data_br, nome_mes


def render():
    hoje = today()
    with connect() as conn:
        carteiras = wallet_balances(conn)
        uso = card_usage(conn, expense_entries(conn))
    nomes_contas = {c["id"]: c["name"] for c in carteiras}
    por_id = {c["id"]: (c, faturas, usado) for c, faturas, usado in uso}

    if not uso:
        st.info("Cadastre seu primeiro cartão abaixo. As compras no cartão só saem do saldo do banco quando você paga a fatura.")
    else:
        card_id = st.selectbox("Cartão", list(por_id), format_func=lambda i: por_id[i][0]["name"], key="cartao_escolhido")
        cartao, faturas, usado = por_id[card_id]
        limite = cartao["credit_limit"]
        a, b, c = st.columns(3)
        a.metric("Limite", money(limite))
        b.metric("Em aberto (todas as faturas)", money(usado))
        c.metric("Disponível", money(limite - usado))
        if limite > 0:
            st.progress(min(max(usado / limite, 0.0), 1.0), text=f"{usado / limite:.0%} do limite usado")

        aberta = invoice_month(hoje, cartao["closing_day"])
        proxima = add_months(date(int(aberta[:4]), int(aberta[5:]), 1), 1).strftime("%Y-%m")
        meses = sorted(set(faturas) | {aberta, proxima}, reverse=True)
        mes_fatura = st.selectbox("Fatura", meses, index=meses.index(aberta), format_func=nome_mes, key=f"fatura_{card_id}",
                                  help="A fatura é identificada pelo mês em que fecha.")
        fatura = faturas.get(mes_fatura)
        fecha, vence = invoice_dates(mes_fatura, cartao["closing_day"], cartao["due_day"])
        total = fatura["total"] if fatura else 0.0
        pagamento = fatura["paid"] if fatura else None
        if pagamento:
            situacao = f'✅ Paga em {data_br(pagamento["paid_on"])}'
        elif hoje > fecha:
            situacao = "🔒 Fechada"
        else:
            situacao = "🟢 Aberta"
        m1, m2, m3, m4 = st.columns(4)
        m1.metric("Total da fatura", money(total))
        m2.metric("Fecha em", data_br(fecha.isoformat()))
        m3.metric("Vence em", data_br(vence.isoformat()))
        m4.metric("Situação", situacao)

        if fatura and fatura["items"]:
            st.dataframe([{"Compra": data_br(e["purchase_date"]), "Descrição": e["description"], "Parcela": e["installment"],
                           "Categoria": e["category"], "Valor": money(e["amount"])} for e in sorted(fatura["items"], key=lambda e: e["purchase_date"], reverse=True)],
                         hide_index=True, width="stretch")
        else:
            st.caption("Nenhuma compra nessa fatura.")

        if pagamento:
            conta_paga = nomes_contas.get(pagamento["wallet_id"], "conta removida")
            st.caption(f'Paga com {conta_paga}: {money(pagamento["amount"])}.')
            if total - pagamento["amount"] > 0.005:
                st.warning(f'Entraram compras nessa fatura depois do pagamento: faltam {money(total - pagamento["amount"])}. '
                           'Desfaça o pagamento e pague de novo com o total.')
            if st.button("Desfazer pagamento", key=f"desfazer_{card_id}_{mes_fatura}"):
                with connect() as conn:
                    conn.execute("DELETE FROM card_payments WHERE card_id=? AND ref_month=?", (card_id, mes_fatura))
                st.rerun()
        elif total > 0:
            with st.expander("Pagar fatura", expanded=hoje > fecha):
                if hoje <= fecha:
                    st.caption("A fatura ainda está aberta. Você poderá pagá-la depois do fechamento.")
                elif not carteiras:
                    st.info("Cadastre uma conta para pagar a fatura.")
                else:
                    contas_ids = list(nomes_contas)
                    padrao = contas_ids.index(cartao["wallet_id"]) if cartao["wallet_id"] in contas_ids else 0
                    conta = st.selectbox("Pagar com a conta", contas_ids, index=padrao, format_func=nomes_contas.get, key=f"pagar_conta_{card_id}_{mes_fatura}")
                    quando = st.date_input("Data do pagamento", value=hoje, key=f"pagar_data_{card_id}_{mes_fatura}")
                    if st.button(f"Pagar {money(total)}", key=f"pagar_{card_id}_{mes_fatura}", type="primary"):
                        with connect() as conn:
                            conn.execute("INSERT INTO card_payments(card_id,ref_month,paid_on,amount,wallet_id) VALUES(?,?,?,?,?)",
                                         (card_id, mes_fatura, quando.isoformat(), total, conta))
                        st.rerun()

    st.divider()
    with st.expander("Novo cartão", expanded=not uso):
        if not carteiras:
            st.info("Cadastre uma conta antes: é dela que sai o pagamento da fatura.")
        else:
            contas_ids = list(nomes_contas)
            with st.form("novo_cartao", clear_on_submit=True):
                nome = st.text_input("Nome do cartão", placeholder="Ex.: Nubank, Inter", key="novo_cartao_nome")
                limite = st.number_input("Limite (R$)", min_value=0.0, step=100.0, format="%.2f", key="novo_cartao_limite")
                c1, c2 = st.columns(2)
                fechamento = c1.number_input("Dia do fechamento", min_value=1, max_value=31, step=1, value=1, key="novo_cartao_fechamento",
                                             help="Compras feitas até esse dia entram na fatura que fecha neste mês.")
                vencimento = c2.number_input("Dia do vencimento", min_value=1, max_value=31, step=1, value=10, key="novo_cartao_vencimento")
                conta = st.selectbox("Conta que paga a fatura", contas_ids, format_func=nomes_contas.get, key="novo_cartao_conta")
                if st.form_submit_button("Cadastrar cartão", width="stretch"):
                    if not nome.strip():
                        st.error("Digite o nome do cartão.")
                    else:
                        try:
                            with connect() as conn:
                                conn.execute("INSERT INTO credit_cards(name,credit_limit,closing_day,due_day,wallet_id) VALUES(?,?,?,?,?)",
                                             (nome.strip(), limite, int(fechamento), int(vencimento), conta))
                            st.rerun()
                        except Exception:
                            st.error("Já existe um cartão com esse nome.")

    if uso:
        with st.expander("Editar ou arquivar um cartão"):
            alvo_id = st.selectbox("Cartão", list(por_id), format_func=lambda i: por_id[i][0]["name"], key="cartao_editar")
            alvo, _, usado_alvo = por_id[alvo_id]
            contas_ids = list(nomes_contas)
            with st.form(f"editar_cartao_{alvo_id}"):
                nome = st.text_input("Nome do cartão", value=alvo["name"])
                limite = st.number_input("Limite (R$)", min_value=0.0, step=100.0, format="%.2f", value=float(alvo["credit_limit"]))
                c1, c2 = st.columns(2)
                fechamento = c1.number_input("Dia do fechamento", min_value=1, max_value=31, step=1, value=int(alvo["closing_day"]),
                                             help="Mudar o fechamento muda a fatura das compras já registradas.")
                vencimento = c2.number_input("Dia do vencimento", min_value=1, max_value=31, step=1, value=int(alvo["due_day"]))
                conta = st.selectbox("Conta que paga a fatura", contas_ids, format_func=nomes_contas.get,
                                     index=contas_ids.index(alvo["wallet_id"]) if alvo["wallet_id"] in contas_ids else 0)
                if st.form_submit_button("Salvar alterações", width="stretch"):
                    if not nome.strip():
                        st.error("Digite o nome do cartão.")
                    else:
                        try:
                            with connect() as conn:
                                conn.execute("UPDATE credit_cards SET name=?,credit_limit=?,closing_day=?,due_day=?,wallet_id=? WHERE id=?",
                                             (nome.strip(), limite, int(fechamento), int(vencimento), conta, alvo_id))
                            st.rerun()
                        except Exception:
                            st.error("Já existe um cartão com esse nome.")
            if st.button("Arquivar este cartão", key=f"arquivar_cartao_{alvo_id}", help="Só é possível sem faturas em aberto. O histórico de compras é mantido."):
                if usado_alvo > 0.005:
                    st.error(f"Esse cartão ainda tem {money(usado_alvo)} em faturas em aberto. Pague ou exclua as compras antes.")
                else:
                    with connect() as conn:
                        conn.execute("UPDATE credit_cards SET active=0 WHERE id=?", (alvo_id,))
                    st.rerun()
