import streamlit as st
from db import connect, money, today, wallet_balances, box_balances


def render():
    mes = today().strftime("%Y-%m")
    with connect() as conn:
        carteiras = wallet_balances(conn)
        caixinhas = box_balances(conn, mes)

    nas_contas = sum(c["current_balance"] for c in carteiras)
    nas_caixinhas = sum(b["balance"] for b in caixinhas)
    a, b, c = st.columns(3)
    a.metric("Patrimônio total", money(nas_contas + nas_caixinhas))
    b.metric("Nas contas", money(nas_contas))
    c.metric("Nas caixinhas", money(nas_caixinhas), f'Rendeu {money(sum(x["month_yield"] for x in caixinhas))} no mês' if caixinhas else None)

    aba_contas, aba_caixinhas = st.tabs(["Contas", "Caixinhas"])

    with aba_contas:
        if carteiras:
            cols = st.columns(min(len(carteiras), 4))
            for i, carteira in enumerate(carteiras):
                with cols[i % len(cols)].container(border=True):
                    st.metric(carteira["name"], money(carteira["current_balance"]), carteira["kind"], delta_color="off")
        else:
            st.info("Adicione sua primeira conta para começar, por exemplo o Nubank.")
        with st.expander("Adicionar conta ou dinheiro em mãos"):
            with st.form("nova_carteira", clear_on_submit=True):
                nome_carteira = st.text_input("Nome", placeholder="Ex.: Nubank, Conta salário, Carteira")
                tipo_carteira = st.selectbox("Tipo", ["Conta bancária", "Dinheiro em mãos"])
                saldo_inicial = st.number_input("Saldo inicial (R$)", min_value=0.0, step=50.0, format="%.2f", help="Quanto havia nessa conta quando você começou a registrar os gastos.")
                if st.form_submit_button("Adicionar conta", width="stretch"):
                    if not nome_carteira.strip():
                        st.error("Digite um nome para a conta.")
                    else:
                        try:
                            with connect() as conn:
                                conn.execute("INSERT INTO wallets(name,kind,initial_balance) VALUES(?,?,?)", (nome_carteira.strip(), tipo_carteira, saldo_inicial))
                            st.rerun()
                        except Exception:
                            st.error("Já existe uma conta com esse nome.")
        if carteiras:
            with st.expander("Editar ou arquivar uma conta"):
                por_id = {c["id"]: c for c in carteiras}
                conta_id = st.selectbox("Conta", list(por_id), format_func=lambda i: por_id[i]["name"], key="editar_conta")
                alvo = por_id[conta_id]
                tipos_conta = ["Conta bancária", "Dinheiro em mãos"]
                with st.form(f"editar_conta_{conta_id}"):
                    novo_nome = st.text_input("Nome", value=alvo["name"])
                    novo_tipo = st.selectbox("Tipo", tipos_conta, index=tipos_conta.index(alvo["kind"]) if alvo["kind"] in tipos_conta else 0)
                    novo_saldo = st.number_input("Saldo inicial (R$)", min_value=0.0, step=50.0, format="%.2f", value=float(alvo["initial_balance"]))
                    if st.form_submit_button("Salvar alterações", width="stretch"):
                        if not novo_nome.strip():
                            st.error("Digite um nome para a conta.")
                        else:
                            try:
                                with connect() as conn:
                                    conn.execute("UPDATE wallets SET name=?,kind=?,initial_balance=? WHERE id=?", (novo_nome.strip(), novo_tipo, novo_saldo, conta_id))
                                st.rerun()
                            except Exception:
                                st.error("Já existe uma conta com esse nome.")
                if st.button("Arquivar esta conta", key=f"arquivar_conta_{conta_id}", help="Esconde a conta das listas. Os gastos dela continuam no histórico."):
                    with connect() as conn:
                        com_caixinhas = conn.execute("SELECT COUNT(*) FROM savings_boxes WHERE wallet_id=? AND active=1", (conta_id,)).fetchone()[0]
                        if not com_caixinhas:
                            conn.execute("UPDATE wallets SET active=0 WHERE id=?", (conta_id,))
                    if com_caixinhas:
                        st.error("Essa conta ainda tem caixinhas. Mova ou arquive as caixinhas primeiro.")
                    else:
                        st.rerun()

    with aba_caixinhas:
        if not carteiras:
            st.info("Crie uma conta na aba Contas antes de adicionar caixinhas.")
        else:
            cols_caixinhas = st.columns(3)
            for i, caixinha in enumerate(caixinhas):
                with cols_caixinhas[i % 3].container(border=True):
                    st.metric(f'{caixinha["name"]} · {caixinha["wallet_name"]}', money(caixinha["balance"]),
                              f'Rendeu {money(caixinha["month_yield"])} neste mês · {money(caixinha["total_yield"])} no total', delta_color="off")
                    if caixinha["goal"] > 0:
                        st.progress(min(caixinha["balance"] / caixinha["goal"], 1.0), text=f'Meta: {money(caixinha["goal"])}')

            with st.expander("Nova caixinha"):
                carteira_por_nome = {c["name"]: c["id"] for c in carteiras}
                with st.form("nova_caixinha", clear_on_submit=True):
                    nome_caixinha = st.text_input("Nome da caixinha", placeholder="Ex.: Reserva de emergência, Viagem")
                    conta_origem = st.selectbox("Conta", list(carteira_por_nome))
                    meta = st.number_input("Meta (R$, opcional)", min_value=0.0, step=100.0, format="%.2f")
                    if st.form_submit_button("Criar caixinha", width="stretch"):
                        if not nome_caixinha.strip():
                            st.error("Digite um nome para a caixinha.")
                        else:
                            try:
                                with connect() as conn:
                                    conn.execute("INSERT INTO savings_boxes(name,wallet_id,goal) VALUES(?,?,?)", (nome_caixinha.strip(), carteira_por_nome[conta_origem], meta))
                                st.rerun()
                            except Exception:
                                st.error("Já existe uma caixinha com esse nome.")

            if caixinhas:
                with st.expander("Editar ou arquivar uma caixinha"):
                    caixa_por_id = {b["id"]: b for b in caixinhas}
                    caixa_id = st.selectbox("Caixinha", list(caixa_por_id), format_func=lambda i: caixa_por_id[i]["name"], key="editar_caixinha")
                    alvo_caixa = caixa_por_id[caixa_id]
                    contas_ids = [c["id"] for c in carteiras]
                    nomes_contas = {c["id"]: c["name"] for c in carteiras}
                    with st.form(f"editar_caixinha_{caixa_id}"):
                        nome_novo = st.text_input("Nome", value=alvo_caixa["name"])
                        conta_nova = st.selectbox("Conta", contas_ids, index=contas_ids.index(alvo_caixa["wallet_id"]) if alvo_caixa["wallet_id"] in contas_ids else 0, format_func=lambda i: nomes_contas[i])
                        meta_nova = st.number_input("Meta (R$, 0 = sem meta)", min_value=0.0, step=100.0, format="%.2f", value=float(alvo_caixa["goal"]))
                        if st.form_submit_button("Salvar alterações", width="stretch"):
                            if not nome_novo.strip():
                                st.error("Digite um nome para a caixinha.")
                            else:
                                try:
                                    with connect() as conn:
                                        conn.execute("UPDATE savings_boxes SET name=?,wallet_id=?,goal=? WHERE id=?", (nome_novo.strip(), conta_nova, meta_nova, caixa_id))
                                    st.rerun()
                                except Exception:
                                    st.error("Já existe uma caixinha com esse nome.")
                    if st.button("Arquivar esta caixinha", key=f"arquivar_caixinha_{caixa_id}"):
                        if abs(alvo_caixa["balance"]) > 0.005:
                            st.error("Só dá para arquivar uma caixinha sem saldo. Faça um resgate do valor restante antes.")
                        else:
                            with connect() as conn:
                                conn.execute("UPDATE savings_boxes SET active=0 WHERE id=?", (caixa_id,))
                            st.rerun()

                st.subheader("Registrar movimentação")
                caixa_por_nome = {b["name"]: b for b in caixinhas}
                tipos = {"Depósito (conta → caixinha)": "deposit", "Resgate (caixinha → conta)": "withdraw", "Rendimento": "yield"}
                with st.form("nova_movimentacao", clear_on_submit=True):
                    caixa_escolhida = st.selectbox("Caixinha", list(caixa_por_nome))
                    tipo = st.selectbox("Tipo", list(tipos))
                    dia = st.date_input("Data", value=today())
                    valor = st.number_input("Valor (R$)", min_value=0.01, step=10.0, format="%.2f", help="Para rendimento, use o valor que o app do banco mostra.")
                    obs = st.text_input("Observação (opcional)")
                    if st.form_submit_button("Salvar movimentação", width="stretch"):
                        alvo = caixa_por_nome[caixa_escolhida]
                        if tipos[tipo] == "withdraw" and valor > alvo["balance"] + 0.005:
                            st.error(f'Essa caixinha só tem {money(alvo["balance"])}.')
                        else:
                            with connect() as conn:
                                conn.execute("INSERT INTO box_entries(box_id,entry_on,kind,amount,note) VALUES(?,?,?,?,?)", (alvo["id"], dia.isoformat(), tipos[tipo], valor, obs.strip()))
                            st.rerun()

                st.subheader("Extrato")
                with connect() as conn:
                    extrato = conn.execute("""SELECT e.id,e.entry_on,e.kind,e.amount,e.note,b.name AS box_name
                        FROM box_entries e JOIN savings_boxes b ON b.id=e.box_id
                        WHERE b.active=1 ORDER BY e.entry_on DESC,e.id DESC LIMIT 50""").fetchall()
                nomes_tipo = {"deposit": "Depósito", "withdraw": "Resgate", "yield": "Rendimento"}
                if extrato:
                    st.dataframe([{"Data": r["entry_on"], "Caixinha": r["box_name"], "Tipo": nomes_tipo[r["kind"]], "Valor": money(r["amount"]), "Observação": r["note"]} for r in extrato], hide_index=True, width="stretch")
                    with st.expander("Excluir uma movimentação"):
                        opcoes = {f'{r["entry_on"]} · {r["box_name"]} · {nomes_tipo[r["kind"]]} · {money(r["amount"])}': r["id"] for r in extrato}
                        escolhida = st.selectbox("Movimentação", list(opcoes))
                        if st.button("Excluir movimentação selecionada"):
                            with connect() as conn:
                                conn.execute("DELETE FROM box_entries WHERE id=?", (opcoes[escolhida],))
                            st.rerun()
                else:
                    st.info("Nenhuma movimentação ainda. Comece com um depósito.")
