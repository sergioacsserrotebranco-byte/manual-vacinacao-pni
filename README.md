# Manual Interativo de Registro e Cobertura Vacinal — PNI / RNDS (Pacote Netlify)

## Estrutura do pacote
- `index.html` — Manual completo (Nomenclaturas V4, Regras de Entrada E5, Cobertura 04/09/2026, Glossário das 16 estratégias, Importador `.xlsx` e Sistema de Notas Técnicas).
- `netlify.toml` — Configuração de publicação e pasta de funções do Netlify.
- `netlify/functions/sync-nts.js` — Função serverless sem dependências externas que consulta as páginas oficiais de Notas Técnicas em `https://www.gov.br/saude/` e devolve o índice atualizado para o botão **Sincronizar agora**.

## Como publicar no Netlify (com a função de sincronização ativa)
> **Importante:** o modo *Netlify Drop* (arrastar a pasta no site) publica apenas arquivos estáticos e **não** ativa `netlify/functions/`. Para testar o botão de sincronização em 1 clique, use uma das duas opções abaixo:

### Opção 1 — Via GitHub (mais simples)
1. Crie um repositório no GitHub e suba os arquivos desta pasta (`index.html`, `netlify.toml` e `netlify/functions/sync-nts.js`).
2. No painel do Netlify, clique em **Add new site → Import an existing project → GitHub** e selecione o repositório.
3. Deixe o *Build command* em branco e o *Publish directory* como `.` (já definido no `netlify.toml`) e clique em **Deploy**.

### Opção 2 — Via Netlify CLI (no computador)
```bash
npm install -g netlify-cli
netlify login
netlify deploy --prod
```

## Como testar após publicar
1. Abra `https://<seu-site>.netlify.app/.netlify/functions/sync-nts` no navegador para ver o diagnóstico JSON direto do `gov.br` (incluindo o código HTTP de cada URL).
2. No manual, clique em **Atualizar NTs → Sincronizar agora**.
3. Caso o firewall do `gov.br` bloqueie requisições de servidor (HTTP 403), o botão **Importar HTML salvo do gov.br (Ctrl+S)** continua disponível na mesma janela como fallback imediato, além da busca ao vivo que funciona sempre.
