import streamlit as st
from financeiro import assinaturas, cartoes, contas, gastos, resumo

st.title("💰 Finanças")
st.caption("Gastos, receitas, orçamento e objetivos financeiros.")

aba_resumo, aba_gastos, aba_contas, aba_cartoes, aba_assinaturas = st.tabs(["Resumo", "Gastos", "Contas e caixinhas", "Cartões", "Assinaturas"])
with aba_resumo:
    resumo.render()
with aba_gastos:
    gastos.render()
with aba_contas:
    contas.render()
with aba_cartoes:
    cartoes.render()
with aba_assinaturas:
    assinaturas.render()
