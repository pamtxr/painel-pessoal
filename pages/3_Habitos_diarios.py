import streamlit as st
from auth import require_login
from datetime import date, timedelta
from db import connect, init_db, today

st.set_page_config(page_title="Hábitos diários | Meu painel", page_icon="✅", layout="wide")
require_login()
init_db()
st.title("✅ Hábitos diários")
st.caption("Pequenos passos, registrados um dia de cada vez.")
dia = st.date_input("Dia", value=today())
dia_iso = dia.isoformat()

with st.form("novo_habito", clear_on_submit=True):
    nome = st.text_input("Adicionar hábito", placeholder="Ex.: caminhar 20 minutos")
    add = st.form_submit_button("Adicionar hábito", use_container_width=True)
    if add:
        if not nome.strip():
            st.error("Digite o nome do hábito.")
        else:
            try:
                with connect() as conn:
                    conn.execute("INSERT INTO habits(name) VALUES(?)", (nome.strip(),))
                st.success("Hábito adicionado!")
                st.rerun()
            except Exception:
                st.error("Esse hábito já existe.")

with connect() as conn:
    habits = conn.execute("SELECT h.id,h.name,COALESCE(l.done,0) AS done FROM habits h LEFT JOIN habit_logs l ON l.habit_id=h.id AND l.logged_on=? WHERE h.active=1 ORDER BY h.id", (dia_iso,)).fetchall()

if habits:
    st.subheader(f"Acompanhamento de {dia.strftime('%d/%m/%Y')}")
    concluidos = 0
    for habit in habits:
        checked = st.checkbox(habit["name"], value=bool(habit["done"]), key=f'habit_{habit["id"]}_{dia_iso}')
        concluidos += int(checked)
        if checked != bool(habit["done"]):
            with connect() as conn:
                conn.execute("INSERT INTO habit_logs(habit_id,logged_on,done) VALUES(?,?,?) ON CONFLICT(habit_id,logged_on) DO UPDATE SET done=excluded.done", (habit["id"], dia_iso, int(checked)))
    st.progress(concluidos / len(habits), text=f"{concluidos} de {len(habits)} concluídos")
    with st.expander("Gerenciar hábitos"):
        remover = st.selectbox("Escolha um hábito para remover", [h["name"] for h in habits], key="remover_habito")
        if st.button("Remover hábito selecionado"):
            with connect() as conn:
                conn.execute("UPDATE habits SET active=0 WHERE name=?", (remover,))
            st.rerun()
else:
    st.info("Adicione seu primeiro hábito acima para começar.")

st.divider()
st.subheader("Últimos 7 dias")
datas = [(dia - timedelta(days=i)).isoformat() for i in reversed(range(7))]
with connect() as conn:
    total_habitos = conn.execute("SELECT COUNT(*) FROM habits WHERE active=1").fetchone()[0]
    if total_habitos:
        historico = []
        for data in datas:
            feitos = conn.execute("SELECT COUNT(*) FROM habit_logs l JOIN habits h ON h.id=l.habit_id WHERE l.logged_on=? AND l.done=1 AND h.active=1", (data,)).fetchone()[0]
            historico.append({"Dia": date.fromisoformat(data).strftime("%d/%m"), "Concluídos": feitos, "Hábitos ativos": total_habitos})
        st.dataframe(historico, hide_index=True, use_container_width=True)
