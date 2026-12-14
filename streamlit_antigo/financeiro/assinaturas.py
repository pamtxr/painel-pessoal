import calendar
import streamlit as st
from datetime import date
from db import CATEGORIAS, add_months, connect, generate_subscriptions, money, today, wallet_balances
from financeiro.comum import chave_meio, data_br, meios_pagamento


def proxima_cobranca(dia, hoje):
    this_month = hoje.replace(day=min(dia, calendar.monthrange(hoje.year, hoje.month)[1]))
    if this_month >= hoje:
        return this_month
    seguinte = add_months(hoje.replace(day=1), 1)
    return seguinte.replace(day=min(dia, calendar.monthrange(seguinte.year, seguinte.month)[1]))


def render():
    hoje = today()
    with connect() as conn:
        carteiras = wallet_balances(conn)
        cartoes = conn.execute("SELECT id,name FROM credit_cards WHERE active=1 ORDER BY id").fetchall()
        assinaturas = conn.execute("SELECT * FROM subscriptions ORDER BY active DESC,id").fetchall()
    meios = meios_pagamento(carteiras, cartoes)

    ativas = [a for a in assinaturas if a["active"]]
    c1, c2 = st.columns(2)
    c1.metric("Por mês", money(sum(a["amount"] for a in ativas)), f"{len(ativas)} assinatura(s) ativa(s)", delta_color="off")
    c2.metric("Por ano", money(12 * sum(a["amount"] for a in ativas)))

    if assinaturas:
        st.dataframe([{"Assinatura": a["name"], "Valor": money(a["amount"]), "Dia": a["day"],
                       "Pago com": meios.get(chave_meio(a["wallet_id"], a["card_id"]), ("(removido)",))[0],
                       "Próxima cobrança": data_br(proxima_cobranca(a["day"], hoje).isoformat()) if a["active"] else "—",
                       "Situação": "Ativa" if a["active"] else "Pausada"} for a in assinaturas], hide_index=True, width="stretch")
    else:
        st.info("Nenhuma assinatura ainda. Cadastre as que você paga todo mês (streaming, apps, etc.).")

    st.caption("Todo mês a cobrança entra sozinha nos gastos e, no caso do cartão, na fatura certa.")
    with st.expander("Nova assinatura", expanded=not assinaturas):
        if not meios:
            st.info("Cadastre uma conta ou um cartão antes.")
        else:
            with st.form("nova_assinatura", clear_on_submit=True):
                nome = st.text_input("Nome", placeholder="Ex.: Globoplay, Claude", key="assin_nome")
                valor = st.number_input("Valor mensal (R$)", min_value=0.01, step=1.0, format="%.2f", key="assin_valor")
                meio = st.selectbox("Pago com", list(meios), format_func=lambda k: meios[k][0], key="assin_meio")
                categoria = st.selectbox("Categoria", CATEGORIAS, index=CATEGORIAS.index("Assinaturas"), key="assin_categoria")
                dia_cobranca = st.number_input("Dia da cobrança", min_value=1, max_value=31, step=1, value=hoje.day, key="assin_dia",
                                               help="Em meses mais curtos, a cobrança vai para o último dia do mês.")
                inicio = st.date_input("Começou em", value=hoje, key="assin_inicio",
                                       help="As cobranças são geradas a partir dessa data.")
                if st.form_submit_button("Cadastrar assinatura", width="stretch"):
                    if not nome.strip():
                        st.error("Digite o nome da assinatura.")
                    else:
                        _, wallet_id, card_id = meios[meio]
                        try:
                            with connect() as conn:
                                conn.execute("INSERT INTO subscriptions(name,amount,category,card_id,wallet_id,day,start_on) VALUES(?,?,?,?,?,?,?)",
                                             (nome.strip(), valor, categoria, card_id, wallet_id, int(dia_cobranca), inicio.isoformat()))
                                generate_subscriptions(conn)
                            st.rerun()
                        except Exception:
                            st.error("Já existe uma assinatura com esse nome.")

    if assinaturas:
        with st.expander("Editar, pausar ou excluir"):
            por_id = {a["id"]: a for a in assinaturas}
            alvo_id = st.selectbox("Assinatura", list(por_id), format_func=lambda i: por_id[i]["name"] + ("" if por_id[i]["active"] else " (pausada)"), key="assin_editar")
            alvo = por_id[alvo_id]
            chaves = list(meios)
            atual = chave_meio(alvo["wallet_id"], alvo["card_id"])
            with st.form(f"editar_assinatura_{alvo_id}"):
                nome = st.text_input("Nome", value=alvo["name"])
                valor = st.number_input("Valor mensal (R$)", min_value=0.01, step=1.0, format="%.2f", value=float(alvo["amount"]),
                                        help="Vale para as próximas cobranças. As já lançadas continuam como estavam.")
                if chaves:
                    meio = st.selectbox("Pago com", chaves, index=chaves.index(atual) if atual in chaves else 0, format_func=lambda k: meios[k][0])
                categorias = CATEGORIAS if alvo["category"] in CATEGORIAS else CATEGORIAS + [alvo["category"]]
                categoria = st.selectbox("Categoria", categorias, index=categorias.index(alvo["category"]))
                dia_cobranca = st.number_input("Dia da cobrança", min_value=1, max_value=31, step=1, value=int(alvo["day"]))
                if st.form_submit_button("Salvar alterações", width="stretch"):
                    if not nome.strip() or not chaves:
                        st.error("Preencha o nome e tenha ao menos uma conta ou cartão cadastrado.")
                    else:
                        _, wallet_id, card_id = meios[meio]
                        try:
                            with connect() as conn:
                                conn.execute("UPDATE subscriptions SET name=?,amount=?,category=?,card_id=?,wallet_id=?,day=? WHERE id=?",
                                             (nome.strip(), valor, categoria, card_id, wallet_id, int(dia_cobranca), alvo_id))
                            st.rerun()
                        except Exception:
                            st.error("Já existe uma assinatura com esse nome.")
            with st.container(horizontal=True):
                if alvo["active"]:
                    if st.button("⏸ Pausar", key=f"pausar_{alvo_id}", help="Para de gerar cobranças novas."):
                        with connect() as conn:
                            conn.execute("UPDATE subscriptions SET active=0 WHERE id=?", (alvo_id,))
                        st.rerun()
                elif st.button("▶ Reativar", key=f"reativar_{alvo_id}", help="Volta a gerar cobranças a partir de hoje."):
                    with connect() as conn:
                        conn.execute("UPDATE subscriptions SET active=1,start_on=? WHERE id=?", (hoje.isoformat(), alvo_id))
                        generate_subscriptions(conn)
                    st.rerun()
                with st.popover("🗑 Excluir"):
                    st.write("Excluir a assinatura? As cobranças já lançadas nos gastos continuam lá.")
                    if st.button("Sim, excluir", key=f"excluir_assin_{alvo_id}"):
                        with connect() as conn:
                            conn.execute("DELETE FROM subscriptions WHERE id=?", (alvo_id,))
                            conn.execute("UPDATE expenses SET subscription_id=NULL WHERE subscription_id=?", (alvo_id,))
                        st.rerun()
