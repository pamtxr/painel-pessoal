import streamlit as st
from auth import require_login
from db import connect, init_db

st.set_page_config(page_title="Pesquisar depois | Meu painel", page_icon="🔎", layout="wide")
require_login()
init_db()
st.title("🔎 Pesquisar depois")
st.caption("Anote o que quer ver com calma mais tarde: links, ideias, dúvidas.")

with st.form("nova_nota", clear_on_submit=True):
    titulo = st.text_input("O que você quer pesquisar?", placeholder="Ex.: como funciona o CDB")
    link = st.text_input("Link (opcional)")
    tags = st.text_input("Etiquetas (opcional)", placeholder="finanças, estudo, compras")
    texto = st.text_area("Anotações (opcional)")
    if st.form_submit_button("Salvar", use_container_width=True):
        if not titulo.strip():
            st.error("Digite o assunto.")
        else:
            with connect() as conn:
                conn.execute("INSERT INTO notes(title,url,body,tags) VALUES(?,?,?,?)", (titulo.strip(), link.strip(), texto.strip(), tags.strip()))
            st.rerun()

st.divider()
col1, col2 = st.columns(2)
status = col1.selectbox("Mostrar", ["Pendentes", "Já pesquisados", "Todos"])
busca = col2.text_input("Buscar", placeholder="título, etiqueta ou texto").strip().lower()

with connect() as conn:
    notas = conn.execute("SELECT * FROM notes ORDER BY done, id DESC").fetchall()

filtro_done = {"Pendentes": 0, "Já pesquisados": 1}.get(status)
notas = [n for n in notas
         if (filtro_done is None or n["done"] == filtro_done)
         and (not busca or busca in f'{n["title"]} {n["tags"]} {n["body"]}'.lower())]

if not notas:
    st.info("Nada por aqui ainda.")
for nota in notas:
    with st.container(border=True):
        st.markdown(f'**{"~~" + nota["title"] + "~~" if nota["done"] else nota["title"]}**')
        if nota["url"]:
            st.markdown(f'[{nota["url"]}]({nota["url"]})')
        if nota["body"]:
            st.write(nota["body"])
        if nota["tags"]:
            st.caption("🏷️ " + nota["tags"])
        b1, b2 = st.columns(2)
        if b1.button("Reabrir" if nota["done"] else "Marcar como pesquisado", key=f'done_{nota["id"]}', use_container_width=True):
            with connect() as conn:
                conn.execute("UPDATE notes SET done=? WHERE id=?", (0 if nota["done"] else 1, nota["id"]))
            st.rerun()
        if b2.button("Excluir", key=f'del_{nota["id"]}', use_container_width=True):
            with connect() as conn:
                conn.execute("DELETE FROM notes WHERE id=?", (nota["id"],))
            st.rerun()
