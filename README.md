# Pokeidle Grid (Linux)

Até 4 contas do pokeidle.io numa janela só, cada uma com sessão isolada e login salvo, com a extensão **/hunt for PokeIdle** carregada em todas. Não joga por você.

## Uso
- **Grade 2×2**: `Ctrl+G` · **Focar uma conta**: `Ctrl+1` … `Ctrl+4` (ou clique no nome)
- **Renomear conta**: duplo clique no nome · **⏻** liga/desliga a conta (o login fica salvo)
- **F5** recarrega a conta em foco · botão direito numa conta: recarregar, voltar ao jogo, DevTools
- As contas continuam rodando quando estão escondidas (modo foco) ou fora de foco.

## /hunt
Na abertura o app procura o /hunt instalado no Chrome/Chromium/Brave/Vivaldi/Edge e copia a versão mais nova para `~/.config/Pokeidle Grid/extensions`. Para atualizar, atualize no Chrome e reabra o app. Outra extensão descompactada colocada nessa pasta também é carregada.

## Desenvolvimento
```bash
npm install
npm start                # roda direto do código
npm run dist             # gera dist/Pokeidle Grid-<versão>.AppImage
POKEIDLE_GRID_SELFTEST=/tmp/st npm start   # prints + verifica o /hunt em cada conta
```
Dados (logins, config): `~/.config/Pokeidle Grid/`.
