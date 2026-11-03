import streamlit as st
from db import connect, today

st.title("🔎 Quero pesquisar")
st.caption("Assuntos para pesquisar com calma e indicações de livros, filmes, músicas e mais. O que você conclui vai para o histórico.")

TIPOS = {"Pesquisa": "🔎", "Livro": "📚", "Filme": "🎬", "Série": "📺", "Música": "🎵", "Podcast": "🎙️", "Jogo": "🎮", "Outro": "📌"}


def rotulo_tipo(tipo):
    return f'{TIPOS.get(tipo, "📌")} {tipo}'


def link_seguro(url):
    url = url.strip()
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    return url.replace(" ", "%20").replace(")", "%29")


def campos_nota(n=None, chave=""):
    """Fields shared by the add and edit forms. Returns the entered values."""
    tipos = list(TIPOS)
    tipo = st.selectbox("Tipo", tipos, index=tipos.index(n["kind"]) if n and n["kind"] in tipos else 0, format_func=rotulo_tipo, key=f"tipo{chave}")
    titulo = st.text_input("Título ou assunto", value=n["title"] if n else "", placeholder="Ex.: como funciona o CDB, Duna, Interestelar", key=f"titulo{chave}")
    quem = st.text_input("Autor, diretor ou quem indicou (opcional)", value=n["who"] if n else "", key=f"quem{chave}")
    link = st.text_input("Link (opcional)", value=n["url"] if n else "", key=f"link{chave}")
    tags = st.text_input("Etiquetas (opcional)", value=n["tags"] if n else "", placeholder="finanças, estudo, fim de semana", key=f"tags{chave}")
    detalhes = st.text_area("Detalhes (opcional)", value=n["body"] if n else "", key=f"detalhes{chave}")
    return tipo, titulo.strip(), quem.strip(), link.strip(), tags.strip(), detalhes.strip()


with st.expander("➕ Adicionar"):
    with st.form("nova_nota", clear_on_submit=True):
        tipo, titulo, quem, link, tags, detalhes = campos_nota()
        if st.form_submit_button("Salvar", width="stretch"):
            if not titulo:
                st.error("Digite o título ou assunto.")
            else:
                with connect() as conn:
                    conn.execute("INSERT INTO notes(kind,title,who,url,tags,body) VALUES(?,?,?,?,?,?)", (tipo, titulo, quem, link, tags, detalhes))
                st.rerun()

filtro_tipos = st.pills("Tipo", list(TIPOS), selection_mode="multi", format_func=rotulo_tipo, key="filtro_tipos", label_visibility="collapsed")
busca = st.text_input("Buscar", placeholder="título, autor, etiqueta ou texto").strip().lower()

with connect() as conn:
    notas = conn.execute("SELECT * FROM notes ORDER BY id DESC").fetchall()
notas = [n for n in notas
         if (not filtro_tipos or n["kind"] in filtro_tipos)
         and (not busca or busca in f'{n["title"]} {n["who"]} {n["tags"]} {n["body"]} {n["observation"]}'.lower())]
pendentes = [n for n in notas if not n["done"]]
historico = sorted((n for n in notas if n["done"]), key=lambda n: (n["done_on"] or n["created_at"], n["id"]), reverse=True)


def cartao(n):
    id_ = n["id"]
    concluido = bool(n["done"])
    with st.container(border=True):
        with st.container(horizontal=True, vertical_alignment="center"):
            st.markdown(f'**{n["title"]}**')
            st.badge(rotulo_tipo(n["kind"]), color="blue")
        if n["who"]:
            st.caption(f'por {n["who"]}')
        if n["url"]:
            st.markdown(f'[🔗 abrir link]({link_seguro(n["url"])})')
        if n["body"]:
            st.write(n["body"])
        if n["tags"]:
            st.caption("🏷️ " + n["tags"])
        if concluido:
            estrelas = "⭐" * (n["rating"] or 0)
            st.caption(f'✔ Concluído em {n["done_on"] or n["created_at"]}' + (f' · {estrelas}' if estrelas else ""))
            if n["observation"]:
                st.markdown(f'**Observação:** {n["observation"]}')
        else:
            st.caption(f'Anotado em {n["created_at"]}')

        acao = None
        with st.container(horizontal=True):
            if concluido:
                if st.button("↩ Reabrir", key=f"reabrir_{id_}"):
                    acao = ("UPDATE notes SET done=0 WHERE id=?", (id_,))
            else:
                with st.popover("✔ Concluir"):
                    obs = st.text_area("Observação (o que aprendeu ou o que achou)", key=f"obs_{id_}")
                    nota = st.feedback("stars", key=f"nota_{id_}")
                    dia = st.date_input("Data", value=today(), key=f"dia_{id_}")
                    if st.button("Mover para o histórico", key=f"concluir_{id_}", type="primary"):
                        acao = ("UPDATE notes SET done=1,done_on=?,observation=?,rating=? WHERE id=?",
                                (dia.isoformat(), obs.strip(), None if nota is None else nota + 1, id_))
            with st.popover("✏️ Editar"):
                tipo_n, titulo_n, quem_n, link_n, tags_n, detalhes_n = campos_nota(n, chave=f"_{id_}")
                obs_n, nota_n = n["observation"], n["rating"]
                if concluido:
                    obs_n = st.text_area("Observação", value=n["observation"], key=f"obs_ed_{id_}").strip()
                    nota_n = st.feedback("stars", default=(n["rating"] - 1) if n["rating"] else None, key=f"nota_ed_{id_}")
                    nota_n = None if nota_n is None else nota_n + 1
                if st.button("Salvar alterações", key=f"salvar_{id_}", type="primary"):
                    if not titulo_n:
                        st.error("Digite o título ou assunto.")
                    else:
                        acao = ("UPDATE notes SET kind=?,title=?,who=?,url=?,tags=?,body=?,observation=?,rating=? WHERE id=?",
                                (tipo_n, titulo_n, quem_n, link_n, tags_n, detalhes_n, obs_n, nota_n, id_))
            with st.popover("🗑 Excluir"):
                st.write("Excluir de vez? Isso não pode ser desfeito.")
                if st.button("Sim, excluir", key=f"excluir_{id_}"):
                    acao = ("DELETE FROM notes WHERE id=?", (id_,))
        if acao:
            with connect() as conn:
                conn.execute(*acao)
            st.rerun()


aba_pendentes, aba_historico = st.tabs([f"Pendentes ({len(pendentes)})", f"Histórico ({len(historico)})"])
with aba_pendentes:
    if not pendentes:
        st.info("Nada pendente. Use **Adicionar** para anotar algo.")
    for n in pendentes:
        cartao(n)
with aba_historico:
    if not historico:
        st.info("Quando você concluir um item, ele aparece aqui.")
    for n in historico:
        cartao(n)
