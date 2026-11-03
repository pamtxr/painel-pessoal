import streamlit as st
from auth import require_login
from db import connect, generate_subscriptions, init_db, today

st.set_page_config(page_title="Meu painel", page_icon="🌿", layout="wide")
require_login()
init_db()

# Monthly subscriptions become expenses on their charge day; once per day per session is enough.
if st.session_state.get("assinaturas_geradas") != today().isoformat():
    with connect() as conn:
        generate_subscriptions(conn)
    st.session_state["assinaturas_geradas"] = today().isoformat()

pagina = st.navigation({
    "Meu espaço pessoal": [
        st.Page("paginas/inicio.py", title="Início", icon="🌿", default=True),
        st.Page("paginas/financas.py", title="Finanças", icon="💰"),
        st.Page("paginas/habitos.py", title="Hábitos", icon="✅"),
        st.Page("paginas/pesquisar.py", title="Quero pesquisar", icon="🔎"),
    ]
})
pagina.run()
