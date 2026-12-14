import hmac
import streamlit as st


def require_login():
    """Ask for the password from secrets ([auth] password). No password configured = open (local use)."""
    try:
        password = st.secrets["auth"]["password"]
    except Exception:
        return
    if not password or st.session_state.get("autenticado"):
        return
    st.title("🔒 Meu painel")
    with st.form("login"):
        tentativa = st.text_input("Senha", type="password")
        if st.form_submit_button("Entrar", use_container_width=True):
            if hmac.compare_digest(tentativa.encode(), password.encode()):
                st.session_state["autenticado"] = True
                st.rerun()
            st.error("Senha incorreta.")
    st.stop()
