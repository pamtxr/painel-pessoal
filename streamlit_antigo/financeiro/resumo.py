import streamlit as st
from db import box_balances, card_usage, connect, expense_entries, money, today, wallet_balances
from financeiro.comum import data_br, nome_mes


def render():
    hoje = today()
    mes = hoje.strftime("%Y-%m")
    with connect() as conn:
        carteiras = wallet_balances(conn)
        caixinhas = box_balances(conn, mes)
        entradas = expense_entries(conn)
        uso = card_usage(conn, entradas)
        assinaturas = conn.execute("SELECT amount FROM subscriptions WHERE active=1").fetchall()

    nas_contas = sum(c["current_balance"] for c in carteiras)
    nas_caixinhas = sum(b["balance"] for b in caixinhas)
    faturas_abertas = sum(usado for _, _, usado in uso)
    do_mes = [e for e in entradas if e["month"] == mes]

    a, b, c = st.columns(3)
    a.metric("Nas contas", money(nas_contas))
    b.metric("Nas caixinhas", money(nas_caixinhas), f'Rendeu {money(sum(x["month_yield"] for x in caixinhas))} no mês' if caixinhas else None, delta_color="off")
    c.metric("Faturas em aberto", money(faturas_abertas), help="Tudo que já foi comprado no cartão e ainda não foi pago, inclusive parcelas futuras.")
    d, e, f = st.columns(3)
    d.metric("Gastos no mês", money(sum(x["amount"] for x in do_mes)), help="Parcelas contam no mês em que vencem.")
    e.metric("Gastos hoje", money(sum(x["amount"] for x in entradas if x["date"] == hoje.isoformat())))
    f.metric("Assinaturas por mês", money(sum(x["amount"] for x in assinaturas)))
    st.caption(f"Patrimônio (contas + caixinhas): {money(nas_contas + nas_caixinhas)} · Depois de pagar todas as faturas: {money(nas_contas + nas_caixinhas - faturas_abertas)}")

    vencimentos = sorted(((inv["due"], card, month, inv) for card, faturas, _ in uso for month, inv in faturas.items() if not inv["paid"]), key=lambda t: t[0])
    if vencimentos:
        st.subheader("Próximos vencimentos")
        for due, card, month, inv in vencimentos[:6]:
            with st.container(border=True):
                st.markdown(f'💳 **{card["name"]}** · fatura de {nome_mes(month)}: **{money(inv["total"])}**')
                st.caption(f'Vence em {data_br(due.isoformat())}' + (' · já fechada' if hoje > inv["closing"] else f' · fecha em {data_br(inv["closing"].isoformat())}'))

    if do_mes:
        st.subheader("Gastos do mês por categoria")
        por_categoria = {}
        for x in do_mes:
            por_categoria[x["category"]] = por_categoria.get(x["category"], 0.0) + x["amount"]
        total = sum(por_categoria.values())
        st.dataframe([{"Categoria": k, "Valor": money(v), "Parte": f"{v / total:.0%}"} for k, v in sorted(por_categoria.items(), key=lambda kv: -kv[1])],
                     hide_index=True, width="stretch")
