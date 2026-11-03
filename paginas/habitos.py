import calendar
import math
import streamlit as st
from datetime import date, timedelta
from db import connect, today

st.title("✅ Hábitos diários")
st.caption("Cadastre seus hábitos com a frequência e a meta de cada um, e acompanhe o dia, a semana e o mês.")

st.markdown("""<style>
.ph-strip{display:flex;gap:6px;margin:4px 0 14px}
.ph-day{flex:1;min-width:0;text-align:center;font-size:.75rem}
.ph-day .box{margin-top:4px;border:2px solid rgba(128,128,128,.35);border-radius:12px;padding:8px 0 0;font-weight:600;font-size:.8rem;overflow:hidden}
.ph-day.today .box{border-color:#22c55e}
.ph-day.today .lbl{color:#22c55e;font-weight:700}
.ph-day.future{opacity:.45}
.ph-day .bar{height:4px;background:rgba(128,128,128,.25);margin-top:8px}
.ph-day .bar i{display:block;height:100%;background:#22c55e}
.ph-cal{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;max-width:560px}
.ph-cal .h{text-align:center;font-size:.75rem;opacity:.7}
.ph-cal .c{aspect-ratio:1;border-radius:10px;border:1px solid rgba(128,128,128,.25);display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:.85rem;line-height:1.15}
.ph-cal .c small{font-size:.65rem;opacity:.85}
.ph-cal .c.blank{border:none}
.ph-cal .c.done{background:rgba(34,197,94,.85);color:#fff;border-color:transparent;font-weight:600}
.ph-cal .c.today{outline:2px solid #22c55e;outline-offset:1px}
.ph-cal .c.future{opacity:.4}
</style>""", unsafe_allow_html=True)

EMOJIS = ["✅", "📖", "💧", "🏃", "🧘", "🧴", "💪", "🥗", "😴", "🧹", "💊", "🚶", "🎧", "✍️", "🦷", "🌞",
          "🧠", "🎨", "🐶", "🪥", "🍎", "☕", "🛏️", "💰", "📵", "🧺", "🌱", "🚿"]
UNIDADES = ["", "L", "ml", "copos", "min", "h", "páginas", "km", "passos", "vezes"]
TAGS_PADRAO = ["Saúde", "Fitness", "Social", "Trabalho", "Manhã", "Estudo", "Casa", "Bem-estar"]
FREQUENCIAS = {"day": "Todo dia", "week": "Vezes por semana", "month": "Vezes por mês"}
MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
DIAS_ABREV = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]

with connect() as conn:
    tags_usadas = {r[0] for r in conn.execute("SELECT DISTINCT tag FROM habits WHERE tag<>''")}
TAGS = [""] + sorted(set(TAGS_PADRAO) | tags_usadas)


def nome_mes(ano_mes):
    return f"{MESES[int(ano_mes[5:7]) - 1]} de {ano_mes[:4]}"


def sem_medida(unidade):
    return unidade or "Sem medida (feito / não feito)"


def sem_etiqueta(tag):
    return tag or "Sem etiqueta"


def rotulo_frequencia(h):
    if h["freq_type"] == "week":
        return f'{h["freq_count"]}x por semana'
    if h["freq_type"] == "month":
        return f'{h["freq_count"]}x por mês'
    return "Todo dia"


def rotulo_meta(h):
    return f'{h["target"]:g} {h["unit"]}' if h["unit"] else "Feito / não feito"


def sequencia(datas, dia):
    # Today still being open does not break the streak.
    d = dia if dia.isoformat() in datas else dia - timedelta(days=1)
    total = 0
    while d.isoformat() in datas:
        total += 1
        d -= timedelta(days=1)
    return total


def registrar(conn, habit_id, data_iso, feito, quantidade):
    conn.execute("INSERT INTO habit_logs(habit_id,logged_on,done,amount) VALUES(?,?,?,?) ON CONFLICT(habit_id,logged_on) DO UPDATE SET done=excluded.done,amount=excluded.amount",
                 (habit_id, data_iso, int(feito), quantidade))


def cabecalho_habito(h):
    with st.container(horizontal=True, vertical_alignment="center"):
        st.markdown(f'**{h["emoji"]} {h["name"]}**')
        if h["tag"]:
            st.badge(h["tag"], color="green")


def campos_habito(h=None):
    """Form fields shared by the register and edit forms. Returns the entered values."""
    emojis = EMOJIS if h is None or h["emoji"] in EMOJIS else EMOJIS + [h["emoji"]]
    unidades = UNIDADES if h is None or h["unit"] in UNIDADES else UNIDADES + [h["unit"]]
    tags = TAGS if h is None or h["tag"] in TAGS else TAGS + [h["tag"]]
    c1, c2 = st.columns([1, 3])
    emoji = c1.selectbox("Emoji", emojis, index=emojis.index(h["emoji"]) if h else 0, accept_new_options=True, help="Escolha um da lista ou digite/cole qualquer emoji.")
    nome = c2.text_input("Nome do hábito", value=h["name"] if h else "", placeholder="Ex.: leitura, beber água, limpeza de pele")
    tag = st.selectbox("Etiqueta", tags, index=tags.index(h["tag"]) if h else 0, accept_new_options=True, format_func=sem_etiqueta, help="Para agrupar e filtrar: saúde, fitness, social... Escolha uma da lista ou digite outra.")
    c3, c4 = st.columns(2)
    chaves = list(FREQUENCIAS)
    freq_type = c3.selectbox("Frequência", chaves, index=chaves.index(h["freq_type"]) if h else 0, format_func=FREQUENCIAS.get)
    freq_count = c4.number_input("Quantas vezes (semana ou mês)", min_value=1, max_value=31, step=1, value=int(h["freq_count"]) if h else 1, help="Só vale para 'por semana' e 'por mês'. Em 'Todo dia' é ignorado.")
    c5, c6 = st.columns(2)
    unit = c5.selectbox("Unidade", unidades, index=unidades.index(h["unit"]) if h else 0, accept_new_options=True, format_func=sem_medida, help="Escolha uma da lista ou digite outra. Sem medida, o hábito é só marcar como feito.")
    target = c6.number_input("Meta por dia em que fizer", min_value=0.1, step=0.5, format="%g", value=float(h["target"]) if h else 1.0, help="Ex.: 2 para 2 litros de água. Ignorada quando não há unidade.")
    return (emoji or "✅").strip(), nome.strip(), (tag or "").strip(), freq_type, int(freq_count), (unit or "").strip(), float(target)


def validar(nome, freq_type, freq_count):
    if not nome:
        return "Digite o nome do hábito."
    if freq_type == "week" and freq_count > 7:
        return "Por semana, o máximo é 7 vezes."
    return None


aba_registro, aba_semana, aba_mes, aba_cadastro = st.tabs(["Registro", "Semana", "Mês", "Cadastro"])

with aba_registro:
    dia = st.date_input("Dia", value=today())
    dia_iso = dia.isoformat()
    with connect() as conn:
        habits = conn.execute("""SELECT h.id,h.name,h.emoji,h.tag,h.freq_type,h.freq_count,h.target,h.unit,
            COALESCE(l.done,0) AS done,l.amount
            FROM habits h LEFT JOIN habit_logs l ON l.habit_id=h.id AND l.logged_on=?
            WHERE h.active=1 ORDER BY h.id""", (dia_iso,)).fetchall()
        feitos = conn.execute("SELECT habit_id,logged_on FROM habit_logs WHERE done=1 AND logged_on<=?", (dia_iso,)).fetchall()
    datas_por_habito = {}
    for habit_id, data in feitos:
        datas_por_habito.setdefault(habit_id, set()).add(data)

    if not habits:
        st.info("Nenhum hábito ainda. Cadastre o primeiro na aba **Cadastro**.")
    else:
        resumo = st.empty()
        inicio_semana = dia - timedelta(days=dia.weekday())
        semana = {(inicio_semana + timedelta(days=i)).isoformat() for i in range(7)}
        concluidos = devidos = 0
        for h in habits:
            # The key follows what is stored, so changes made in other tabs refresh this widget.
            chave = f'habit_{h["id"]}_{dia_iso}_{h["amount"]}_{h["done"]}'
            with st.container(border=True):
                cabecalho_habito(h)
                st.caption(f'{rotulo_frequencia(h)} · {rotulo_meta(h)}')
                if h["unit"]:
                    passo = 0.5 if h["target"] < 5 else 1.0
                    quantidade = st.number_input(f'Quanto você fez ({h["unit"]})', min_value=0.0, step=passo, format="%g", value=float(h["amount"] or 0), key=chave)
                    feito = quantidade >= h["target"]
                    mudou = quantidade != float(h["amount"] or 0)
                else:
                    feito = st.checkbox("Feito", value=bool(h["done"]), key=chave)
                    quantidade = 1.0 if feito else 0.0
                    mudou = feito != bool(h["done"])
                if mudou:
                    with connect() as conn:
                        registrar(conn, h["id"], dia_iso, feito, quantidade)
                datas = datas_por_habito.setdefault(h["id"], set())
                if feito:
                    datas.add(dia_iso)
                else:
                    datas.discard(dia_iso)

                if h["unit"]:
                    st.progress(min(quantidade / h["target"], 1.0), text=f'{quantidade:g} de {h["target"]:g} {h["unit"]}')
                if h["freq_type"] == "day":
                    seguidos = sequencia(datas, dia)
                    if seguidos:
                        st.caption(f'🔥 {seguidos} dia(s) seguidos')
                    meta_cumprida = True
                else:
                    if h["freq_type"] == "week":
                        feitas, periodo = len(datas & semana), "nesta semana"
                    else:
                        feitas, periodo = sum(1 for d in datas if d[:7] == dia_iso[:7]), "neste mês"
                    st.progress(min(feitas / h["freq_count"], 1.0), text=f'{feitas} de {h["freq_count"]} {periodo}')
                    meta_cumprida = feitas >= h["freq_count"]
            concluidos += int(feito)
            devidos += int(h["freq_type"] == "day" or feito or not meta_cumprida)
        resumo.progress(min(concluidos / devidos, 1.0) if devidos else 1.0, text=f"{concluidos} de {devidos} de hoje")

with aba_semana:
    hoje = today()
    st.session_state.setdefault("semana_offset", 0)

    def mudar_semana(delta):
        st.session_state["semana_offset"] = min(0, st.session_state["semana_offset"] + delta)

    deslocamento = st.session_state["semana_offset"]
    inicio = hoje - timedelta(days=hoje.weekday()) + timedelta(weeks=deslocamento)
    dias_semana = [inicio + timedelta(days=i) for i in range(7)]
    fim = dias_semana[-1]
    with st.container(horizontal=True, vertical_alignment="center"):
        st.button("◀", key="semana_anterior", on_click=mudar_semana, args=(-1,))
        st.markdown(f"**{inicio:%d/%m} a {fim:%d/%m}**" + (" · esta semana" if deslocamento == 0 else ""))
        st.button("▶", key="semana_seguinte", on_click=mudar_semana, args=(1,), disabled=deslocamento >= 0)

    with connect() as conn:
        habitos_semana = conn.execute("""SELECT id,name,emoji,tag,freq_type,freq_count,target,unit,created_at FROM habits
            WHERE active=1 OR id IN (SELECT habit_id FROM habit_logs WHERE done=1 AND logged_on BETWEEN ? AND ?)
            ORDER BY id""", (inicio.isoformat(), fim.isoformat())).fetchall()
        registros_semana = conn.execute("SELECT habit_id,logged_on FROM habit_logs WHERE done=1 AND logged_on<=?", (fim.isoformat(),)).fetchall()
    datas_feitas = {}
    for habit_id, data in registros_semana:
        datas_feitas.setdefault(habit_id, set()).add(data)

    if not habitos_semana:
        st.info("Nenhum hábito ainda. Cadastre o primeiro na aba **Cadastro**.")
    else:
        etiquetas = sorted({h["tag"] for h in habitos_semana if h["tag"]})
        filtro = st.pills("Etiquetas", etiquetas, selection_mode="multi", key="filtro_etiquetas", label_visibility="collapsed") if etiquetas else []
        visiveis = [h for h in habitos_semana if not filtro or h["tag"] in filtro]

        faixa = []
        for i, d in enumerate(dias_semana):
            iso = d.isoformat()
            futuro = d > hoje
            devidos_dia = [h for h in visiveis if (h["freq_type"] == "day" and h["created_at"] <= iso) or iso in datas_feitas.get(h["id"], ())]
            feitos_dia = sum(1 for h in devidos_dia if iso in datas_feitas.get(h["id"], ()))
            texto = "–" if futuro else f"{feitos_dia}/{len(devidos_dia)}"
            largura = 0 if futuro or not devidos_dia else round(100 * feitos_dia / len(devidos_dia))
            classes = "ph-day" + (" today" if d == hoje else "") + (" future" if futuro else "")
            rotulo_dia = "Hoje" if d == hoje else DIAS_ABREV[i]
            faixa.append(f'<div class="{classes}"><div class="lbl">{rotulo_dia}</div><div class="box">{texto}<div class="bar"><i style="width:{largura}%"></i></div></div></div>')
        st.markdown(f'<div class="ph-strip">{"".join(faixa)}</div>', unsafe_allow_html=True)

        mudancas = []
        for h in visiveis:
            datas = datas_feitas.get(h["id"], set())
            feitos_sem = [i for i, d in enumerate(dias_semana) if d.isoformat() in datas]
            abertos = [i for i, d in enumerate(dias_semana) if d <= hoje]
            referencia = min(hoje, fim)
            with st.container(border=True):
                cabecalho_habito(h)
                if h["freq_type"] == "day":
                    status = f'{len(feitos_sem)}/7 nesta semana'
                    seguidos = sequencia(datas, referencia)
                    if seguidos:
                        status = f'🔥 {seguidos} dia(s) seguidos · ' + status
                elif h["freq_type"] == "week":
                    status = f'{len(feitos_sem)}/{h["freq_count"]} nesta semana'
                else:
                    no_mes = sum(1 for d in datas if d[:7] == referencia.isoformat()[:7])
                    status = f'{no_mes}/{h["freq_count"]} no mês · {len(feitos_sem)} nesta semana'
                if h["unit"]:
                    status += f' · marcar = {h["target"]:g} {h["unit"]}'
                st.caption(status)
                # Key follows what is stored so changes made elsewhere refresh the pills.
                chave = f'sem_{h["id"]}_{inicio.isoformat()}_{"".join(map(str, feitos_sem))}'
                escolhidos = st.pills("Dias", abertos, selection_mode="multi", default=[i for i in feitos_sem if i in abertos],
                                      format_func=lambda i: DIAS_ABREV[i], key=chave, label_visibility="collapsed")
                novos, antigos = set(escolhidos or []), {i for i in feitos_sem if i in abertos}
                for i in novos - antigos:
                    mudancas.append((h["id"], dias_semana[i].isoformat(), True, h["target"] if h["unit"] else 1.0))
                for i in antigos - novos:
                    mudancas.append((h["id"], dias_semana[i].isoformat(), False, 0.0))
        if mudancas:
            with connect() as conn:
                for mudanca in mudancas:
                    registrar(conn, *mudanca)
            st.rerun()

with aba_mes:
    hoje = today()
    with connect() as conn:
        primeiro = conn.execute("SELECT MIN(d) FROM (SELECT MIN(created_at) AS d FROM habits UNION ALL SELECT MIN(logged_on) FROM habit_logs)").fetchone()[0] or hoje.isoformat()
    ano, mes_n = int(primeiro[:4]), int(primeiro[5:7])
    meses = []
    while (ano, mes_n) <= (hoje.year, hoje.month):
        meses.append(f"{ano:04d}-{mes_n:02d}")
        ano, mes_n = (ano + 1, 1) if mes_n == 12 else (ano, mes_n + 1)
    ano_mes = st.selectbox("Mês", meses[::-1], format_func=nome_mes)
    ano_sel, mes_sel = int(ano_mes[:4]), int(ano_mes[5:])
    total_dias = calendar.monthrange(ano_sel, mes_sel)[1]
    inicio_mes = date(ano_sel, mes_sel, 1)
    ultimo_dia = min(date(ano_sel, mes_sel, total_dias), hoje)

    with connect() as conn:
        habitos_mes = conn.execute("""SELECT id,name,emoji,tag,freq_type,freq_count,target,unit,created_at FROM habits
            WHERE active=1 OR id IN (SELECT habit_id FROM habit_logs WHERE done=1 AND substr(logged_on,1,7)=?)
            ORDER BY id""", (ano_mes,)).fetchall()
        registros = conn.execute("SELECT habit_id,logged_on,done,amount FROM habit_logs WHERE substr(logged_on,1,7)=?", (ano_mes,)).fetchall()
    dias_feitos, quantidades, dias_com_quantidade = {}, {}, {}
    for habit_id, data, feito, quantidade in registros:
        if feito:
            dias_feitos.setdefault(habit_id, set()).add(int(data[8:10]))
        if quantidade:
            quantidades[habit_id] = quantidades.get(habit_id, 0.0) + float(quantidade)
            dias_com_quantidade[habit_id] = dias_com_quantidade.get(habit_id, 0) + 1

    if not habitos_mes:
        st.info("Nenhum hábito ainda. Cadastre o primeiro na aba **Cadastro**.")
    else:
        resumos = []
        for h in habitos_mes:
            feitos = dias_feitos.get(h["id"], set())
            # Days before the habit existed (or before its first record) do not count against it.
            comeco = min([date.fromisoformat(h["created_at"])] + [date(ano_sel, mes_sel, d) for d in feitos])
            elegiveis = max((ultimo_dia - max(inicio_mes, comeco)).days + 1, 0)
            if h["freq_type"] == "day":
                esperado = elegiveis
            elif h["freq_type"] == "month":
                esperado = h["freq_count"]
            else:
                esperado = math.ceil(h["freq_count"] * elegiveis / 7)
            resumos.append((h, feitos, esperado))

        cumpridos = sum(1 for _, feitos, esperado in resumos if esperado and len(feitos) >= esperado)
        dias_com_registro = set().union(*(feitos for _, feitos, _ in resumos))
        a, b, c = st.columns(3)
        a.metric("Metas cumpridas", f"{cumpridos} de {len(resumos)}")
        b.metric("Registros no mês", sum(len(feitos) for _, feitos, _ in resumos))
        c.metric("Dias com registro", len(dias_com_registro))

        st.subheader("Calendário")
        opcoes = ["todos"] + [h["id"] for h in habitos_mes]
        por_id_mes = {h["id"]: h for h in habitos_mes}
        escolha = st.selectbox("Mostrar", opcoes, format_func=lambda i: "Todos os hábitos" if i == "todos" else f'{por_id_mes[i]["emoji"]} {por_id_mes[i]["name"]}')
        celulas = [f'<div class="h">{nome}</div>' for nome in DIAS_ABREV]
        for semana_do_mes in calendar.monthcalendar(ano_sel, mes_sel):
            for d in semana_do_mes:
                if d == 0:
                    celulas.append('<div class="c blank"></div>')
                    continue
                data = date(ano_sel, mes_sel, d)
                iso = data.isoformat()
                classes = "c" + (" today" if data == hoje else "") + (" future" if data > hoje else "")
                estilo, detalhe = "", ""
                if escolha == "todos":
                    devidos_dia = [h for h in habitos_mes if (h["freq_type"] == "day" and h["created_at"] <= iso) or d in dias_feitos.get(h["id"], ())]
                    feitos_dia = sum(1 for h in devidos_dia if d in dias_feitos.get(h["id"], ()))
                    if data <= hoje and devidos_dia:
                        detalhe = f"<small>{feitos_dia}/{len(devidos_dia)}</small>"
                        if feitos_dia:
                            estilo = f' style="background:rgba(34,197,94,{0.2 + 0.7 * feitos_dia / len(devidos_dia):.2f})"'
                elif d in dias_feitos.get(escolha, ()):
                    classes += " done"
                    detalhe = "<small>✓</small>"
                celulas.append(f'<div class="{classes}"{estilo}>{d}{detalhe}</div>')
        st.markdown(f'<div class="ph-cal">{"".join(celulas)}</div>', unsafe_allow_html=True)

        st.subheader("Por hábito")
        colunas = st.columns(3)
        for i, (h, feitos, esperado) in enumerate(resumos):
            with colunas[i % 3].container(border=True):
                cabecalho_habito(h)
                st.caption(f'{rotulo_frequencia(h)} · {rotulo_meta(h)}')
                if esperado:
                    st.progress(min(len(feitos) / esperado, 1.0), text=f'{len(feitos)} de {esperado}')
                else:
                    st.caption(f'{len(feitos)} registro(s)')
                if h["unit"]:
                    total = quantidades.get(h["id"], 0.0)
                    media = total / dias_com_quantidade[h["id"]] if dias_com_quantidade.get(h["id"]) else 0.0
                    st.caption(f'Total: {total:g} {h["unit"]} · média de {media:.1f} {h["unit"]} por dia com registro')

with aba_cadastro:
    st.subheader("Novo hábito")
    with st.form("novo_habito", clear_on_submit=True):
        emoji, nome, tag, freq_type, freq_count, unit, target = campos_habito()
        if st.form_submit_button("Cadastrar hábito", width="stretch"):
            erro = validar(nome, freq_type, freq_count)
            if erro:
                st.error(erro)
            else:
                try:
                    with connect() as conn:
                        conn.execute("INSERT INTO habits(name,emoji,tag,freq_type,freq_count,target,unit) VALUES(?,?,?,?,?,?,?)",
                                     (nome, emoji, tag, freq_type, 1 if freq_type == "day" else freq_count, target if unit else 1.0, unit))
                    st.rerun()
                except Exception:
                    st.error("Esse hábito já existe.")

    with connect() as conn:
        todos = conn.execute("SELECT id,name,emoji,tag,freq_type,freq_count,target,unit FROM habits WHERE active=1 ORDER BY id").fetchall()
    if todos:
        st.subheader("Meus hábitos")
        st.dataframe([{"": h["emoji"], "Hábito": h["name"], "Etiqueta": h["tag"], "Frequência": rotulo_frequencia(h), "Meta": rotulo_meta(h)} for h in todos], hide_index=True, width="stretch")
        with st.expander("Editar ou arquivar um hábito"):
            por_id = {h["id"]: h for h in todos}
            habito_id = st.selectbox("Hábito", list(por_id), format_func=lambda i: f'{por_id[i]["emoji"]} {por_id[i]["name"]}', key="editar_habito")
            alvo = por_id[habito_id]
            with st.form(f"editar_habito_{habito_id}"):
                emoji, nome, tag, freq_type, freq_count, unit, target = campos_habito(alvo)
                if st.form_submit_button("Salvar alterações", width="stretch"):
                    erro = validar(nome, freq_type, freq_count)
                    if erro:
                        st.error(erro)
                    else:
                        try:
                            with connect() as conn:
                                conn.execute("UPDATE habits SET name=?,emoji=?,tag=?,freq_type=?,freq_count=?,target=?,unit=? WHERE id=?",
                                             (nome, emoji, tag, freq_type, 1 if freq_type == "day" else freq_count, target if unit else 1.0, unit, habito_id))
                            st.rerun()
                        except Exception:
                            st.error("Já existe um hábito com esse nome.")
            if st.button("Arquivar este hábito", key=f"arquivar_habito_{habito_id}", help="Esconde o hábito. O histórico dele é mantido."):
                with connect() as conn:
                    conn.execute("UPDATE habits SET active=0 WHERE id=?", (habito_id,))
                st.rerun()
