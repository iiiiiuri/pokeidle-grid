<p align="center"><img src="assets/banner.svg" alt="Pokeidle Grid" width="720"></p>

<p align="center">
  <a href="https://github.com/iiiiiuri/pokeidle-grid/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/iiiiiuri/pokeidle-grid?label=download"></a>
  <a href="LICENSE"><img alt="Licença MIT" src="https://img.shields.io/badge/licen%C3%A7a-MIT-3a5bd9"></a>
  <img alt="Linux" src="https://img.shields.io/badge/Linux-AppImage-ffcb3d">
  <a href="https://buymeacoffee.com/iiiiiuri"><img alt="Buy Me a Coffee" src="https://img.shields.io/badge/%E2%98%95-ajude%20o%20desenvolvedor-ffdd00"></a>
</p>

Até **4 contas do [pokeidle.io](https://pokeidle.io)** numa janela só, no **Linux**, cada uma isolada e com login salvo, e com a extensão **/hunt for PokeIdle** funcionando em todas.

Os apps de "multi conta" da comunidade são quase todos só para Windows. Este é para Linux, e é aberto de ponta a ponta.

<p align="center"><img src="assets/toolbar.png" alt="Barra do Pokeidle Grid" width="900"></p>

## Download e instalação

1. Baixe o `pokeidle-grid-<versão>-x86_64.AppImage` em [Releases](https://github.com/iiiiiuri/pokeidle-grid/releases/latest).
2. Dê permissão e rode:
   ```bash
   chmod +x pokeidle-grid-*-x86_64.AppImage
   ./pokeidle-grid-*-x86_64.AppImage
   ```
3. Entre em cada conta uma vez. O login fica salvo.

Para usar o **/hunt**, instale a [/hunt for PokeIdle](https://chromewebstore.google.com/detail/hunt-for-pokeidle/mhnplloljgchpfpcpbhmcokmnefodjnh) no Chrome (ou Chromium, Brave, Vivaldi, Edge) e reabra o app.

## Como usar

| Ação | Atalho |
|---|---|
| Grade com todas as contas | `Ctrl+G` |
| Focar uma conta (tela cheia no app) | `Ctrl+1` … `Ctrl+4` ou clique no nome |
| Renomear conta | duplo clique no nome |
| Ligar/desligar conta (login continua salvo) | botão ⏻ |
| Recarregar a conta | `F5` ou botão direito → Recarregar |

As contas continuam rodando quando estão escondidas ou fora de foco.

> Não abra a mesma conta em dois lugares (no app e no navegador, ou em dois espaços): o jogo derruba a sessão mais antiga.
> O limite citado pela comunidade é de **4 contas por jogador**; confira as regras atuais do jogo.

## Transparência

Este projeto existe para ser fácil de conferir. Sem letra miúda:

**O que o app faz**
- Abre `https://pokeidle.io/app` em até 4 áreas, cada uma com sua própria sessão do Chromium (cookies e login separados), guardadas em `~/.config/Pokeidle Grid/`.
- Copia a extensão /hunt **do seu próprio navegador** para `~/.config/Pokeidle Grid/extensions/` e carrega em cada conta. A extensão não vem dentro do app e não é baixada da internet por ele.
- Abre links para fora do jogo no seu navegador padrão.
- Remove a palavra `Electron` do user agent, para o site tratar o app como um Chrome comum.

**O que o app não faz**
- Não joga por você: nada de cliques automáticos, bots ou macros.
- Não lê, guarda nem envia sua senha. O login é a própria página do pokeidle.io.
- Não tem servidor próprio, telemetria, rastreamento, anúncios ou atualização automática.
- Não pede nenhum pagamento. O botão **☕ Ajude o desenvolvedor** só abre o Buy Me a Coffee no seu navegador, e é opcional.

**Como conferir você mesmo**
- O código inteiro tem poucas centenas de linhas e está em [`src/`](src). O ponto de partida é [`src/main.js`](src/main.js).
- Os arquivos de Releases são compilados pelo [GitHub Actions](.github/workflows/release.yml) a partir do código desta versão, nunca no computador de ninguém.
- Confira o checksum:
  ```bash
  sha256sum -c SHA256SUMS.txt --ignore-missing
  ```
- Confira que o arquivo saiu deste repositório (precisa do [GitHub CLI](https://cli.github.com)):
  ```bash
  gh attestation verify pokeidle-grid-*-x86_64.AppImage --repo iiiiiuri/pokeidle-grid
  ```
- Ou compile você mesmo (veja abaixo).

## Compilar a partir do código

```bash
git clone https://github.com/iiiiiuri/pokeidle-grid.git
cd pokeidle-grid
npm ci
npm start          # roda direto do código
npm run dist       # gera dist/pokeidle-grid-<versão>-x86_64.AppImage
```

Diagnóstico: `POKEIDLE_GRID_SELFTEST=/tmp/st npm start` salva prints de cada conta e verifica se o /hunt carregou.

## Versões e releases

Tudo entra na `main` por Pull Request, com título no padrão [Conventional Commits](https://www.conventionalcommits.org/pt-br/) (`feat:`, `fix:`, `docs:`…).
O [release-please](https://github.com/googleapis/release-please) lê esses títulos, abre um PR de release com a versão nova e o [CHANGELOG](CHANGELOG.md); quando esse PR é mergeado, o GitHub Actions cria a tag, compila o AppImage e publica a release.

## Apoie

O app é e continua gratuito. Se ele te ajudou, um café ajuda a manter:
[**☕ buymeacoffee.com/iiiiiuri**](https://buymeacoffee.com/iiiiiuri)

## Aviso

Projeto de fã, não oficial. Não tem ligação com o pokeidle.io, com a Nintendo nem com a The Pokémon Company. A extensão /hunt for PokeIdle é de outro autor, e o crédito é dele. Licença [MIT](LICENSE).
