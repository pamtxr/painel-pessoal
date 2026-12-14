# Meu painel

Painel pessoal (finanças, hábitos e coisas para pesquisar) que roda no navegador do computador e do celular.
Os dados ficam no banco Turso; o site fica no Netlify.

```
public/                    o site (HTML, CSS e JavaScript, sem etapa de build)
netlify/functions/sql.mjs  ponte segura entre o site e o Turso (guarda o token e confere a senha)
netlify.toml               configuração do Netlify
servidor_local.py          para testar no computador, com um arquivo SQLite
streamlit_antigo/          a versão anterior em Streamlit (não é publicada)
```

## Publicar no Netlify (uma vez só)

1. Envie o projeto para o GitHub (`git push`).
2. No Netlify: **Add new project → Import an existing project → GitHub** e escolha `painel-pessoal`.
   As configurações vêm do `netlify.toml`: deixe o *build command* vazio e o *publish directory* como `public`.
3. Em **Project configuration → Environment variables**, crie:
   | Variável | Valor |
   |---|---|
   | `TURSO_URL` | o `url` do Turso (começa com `libsql://`) |
   | `TURSO_AUTH_TOKEN` | o `auth_token` do Turso |
   | `APP_PASSWORD` | a senha que você vai digitar para entrar no painel |
4. Em **Deploys**, clique em **Trigger deploy** (as variáveis só valem depois de um novo deploy).
5. Abra o endereço `https://….netlify.app` no computador e no celular. A senha fica lembrada em cada aparelho
   até você tocar em **Sair** (ícone no canto superior direito).

Depois disso, cada `git push` na branch `main` publica a nova versão sozinho.

## Testar no computador

```
python servidor_local.py              # usa painel.db, sem senha → http://localhost:8000
```

Para não mexer nos dados de verdade, teste com uma cópia: `python servidor_local.py copia.db`.
