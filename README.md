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
| Todas lado a lado em colunas | `Ctrl+L` |
| Destaque: a conta atual grande e as outras ao lado | `Ctrl+K` |
| Focar uma conta (tela cheia no app) | `Ctrl+1` … `Ctrl+4` (pela posição na tela), clique no nome ou ⛶ no cabeçalho |
| Sair do foco | `Esc` |
| Zoom da conta | `Ctrl` `+` / `Ctrl` `-` / `Ctrl+0`, ou − 100% + no cabeçalho |
| Renomear conta | duplo clique no nome |
| Mais opções da conta (zoom, mover, cor, devtools) | botão direito no nome ou ⋯ no cabeçalho |
| Ligar/desligar conta (login continua salvo) | botão ⏻ |
| Recarregar a conta | `F5` ou ⟳ no cabeçalho |
| Atualizar o app | ícone de versão na barra (fica verde quando tem versão nova) |
| Economia de CPU/GPU | seletor ⚡/🍃/🔋 na barra |
| Relatório flutuante (CPU/RAM por conta, status) | 📊 na barra, ou clique no CPU/RAM |
| Configurações | ⚙ na barra ou `Ctrl+,` |

Cada conta tem um **cabeçalho** com a cor dela, o status, CPU/RAM, zoom e botões de recarregar, focar e mais opções.

As contas continuam rodando quando estão escondidas ou fora de foco.

### Configurações (⚙)
<p align="center"><img src="assets/configuracoes.png" alt="Configurações" width="620"></p>

- **Contas:** nome, cor, zoom, endereço (qualquer jogo idle de navegador em `https://`), ordem na tela e quais extensões cada conta carrega.
- **Layout e aparência:** grade, colunas, linhas ou destaque; espaço entre as contas; cabeçalho em cada conta; barra compacta (só ícones); números dos atalhos; cor de destaque.
- **Extensões:** cole o link da Chrome Web Store para adicionar. O app procura primeiro no seu navegador e, se não achar, baixa da loja. Extensão que depende de recursos que o Electron não tem pode não funcionar.
- **Modo leve:** conta fora da tela desenha 1 quadro por segundo, sem animações e sem som, e continua farmando.
- **Sistema:** fechar a janela só esconde o app (fica na bandeja), impedir que o PC durma, abrir junto com o sistema e recarregar as contas de tempos em tempos (menos a que você está usando). Conta que para de vez volta sozinha em 5 s.
- **Avisos** (todos dizem qual conta foi), no computador, no Discord (webhook) e no celular pelo [ntfy](https://ntfy.sh):
  - **itens da hunt:** pokébolas, poções e revives que a automação do jogo usa, quando estão acabando e quando acabam (o limite de "acabando" é seu). Lido do estado que a extensão /hunt já recebe: o app não manda nada ao jogo;
  - time parado no Centro Pokémon (com a volta automática desligada) e conta 10 min sem hunt;
  - conta que para, trava, não carrega ou cai no login;
  - internet que caiu e voltou (e as contas que não carregaram são recarregadas).

  Para o ntfy: instale o app ntfy no celular, assine um tópico e coloque o mesmo nome em ⚙ → Avisos. No ntfy.sh qualquer um que souber o nome do tópico lê os avisos, então escolha um nome difícil de adivinhar (ou use um servidor seu com token).

### Bônus da Twitch e da Kick (📡)
O jogo dá horas de +XP, Capture Boost e Shiny Boost para quem resgata pontos do canal nas lives oficiais. O app:
- mostra no cabeçalho de cada conta os bônus ativos e quanto falta (ou "live no ar", que abre a live no navegador);
- mostra na barra quando tem live oficial no ar, com atalho para abrir;
- em ⚙ → Twitch e Kick, lista o vínculo e os bônus de cada conta;
- avisa (computador, Discord, ntfy) quando uma live oficial entra no ar (no celular, tocar no aviso abre a live) e quando um bônus está acabando ou acabou.

Quem assiste é você, no navegador ou no app da Twitch/Kick, logado na conta vinculada. O app **não** assiste live, não junta pontos e não resgata nada: assistir escondido ou com várias contas infla a audiência, é contra as regras da Twitch e da Kick, e o vínculo do jogo (uma conta por treinador) é para sempre.

### Celular (pela sua rede Tailscale)
Em ⚙ → Celular, ligue **Ver e controlar as contas pelo celular**. No celular, instale o [Tailscale](https://tailscale.com/download), entre com a mesma conta do PC e leia o QR code. A página mostra o print de cada conta (atualiza a cada 20 s), status, CPU/RAM, e tem botões de recarregar, ligar/desligar e trocar o modo de economia. Dá para adicionar à tela inicial e abrir como app.

Segurança: o app só escuta no IP do Tailscale do PC (nunca na rede local ou na internet), pede senha (com bloqueio após 5 erros em 10 min), aceita só o endereço do próprio PC e exige um cabeçalho próprio nas ações. O tráfego vai criptografado pelo Tailscale. Gerar outra senha desconecta todos os celulares. O código está em [`src/remote.js`](src/remote.js).

### Relatório flutuante (📊)
Janela pequena por cima das outras com o status de cada conta (jogando, login, parou…) e quanto cada uma usa de CPU e RAM, além do próprio app.

### Economia de desempenho
Um jogo idle não precisa redesenhar 60 vezes por segundo, e 4 contas a 60 FPS saturam uma placa de vídeo integrada. O seletor na barra escolhe:

| Modo | Conta em foco | Outras contas |
|---|---|---|
| ⚡ Normal | 60 FPS | 60 FPS |
| 🍃 Economia (padrão) | 30 FPS | 30 FPS, sem brilhos/estrelas em loop |
| 🔋 Máx. economia | 15 FPS, sem brilhos | 5 FPS, sem brilhos |

O jogo continua rodando igual: ele só desenha menos. Animações que terminam (transições, efeitos de uma vez) não são tocadas. Medido com 4 contas em grade num i5-1035G1 com Intel UHD: **Normal ~2,8 núcleos → Economia ~1,5 → Máx. economia ~1,3**. O código está em [`src/account-preload.js`](src/account-preload.js).

### Atualizações
O app procura versão nova nas [Releases](https://github.com/iiiiiuri/pokeidle-grid/releases) ao abrir e a cada 6 horas. Quando acha, o botão de versão fica verde: **⬆ Atualizar para vX** baixa, e **↻ Reiniciar e atualizar** troca o AppImage pela versão nova. Nada é baixado ou instalado sem o seu clique. (Funciona no AppImage; rodando do código, use `git pull`.)

> Não abra a mesma conta em dois lugares (no app e no navegador, ou em dois espaços): o jogo derruba a sessão mais antiga.
> O limite citado pela comunidade é de **4 contas por jogador**; confira as regras atuais do jogo.

## Transparência

Este projeto existe para ser fácil de conferir. Sem letra miúda:

**O que o app faz**
- Abre `https://pokeidle.io/app` (ou o endereço que você escolher) em até 4 áreas, cada uma com sua própria sessão do Chromium (cookies e login separados), guardadas em `~/.config/Pokeidle Grid/`.
- Extensões: copia do **seu próprio navegador** para `~/.config/Pokeidle Grid/extensions/`; se não achar, baixa da **Chrome Web Store** (o mesmo endereço que o Chrome usa, `clients2.google.com`), no máximo uma vez por dia para ver se há versão nova. Nenhuma extensão vem dentro do app. O código está em [`src/extensions.js`](src/extensions.js).
- Avisos no Discord: só se você colar um webhook seu. A mensagem diz só qual conta parou e por quê, e vai só para esse webhook. O código está em [`src/notify.js`](src/notify.js).
- Celular: desligado por padrão. Ligado, abre uma página só no IP do Tailscale do PC, protegida por senha, que só mostra prints, status e consumo das contas e aceita recarregar, ligar/desligar e trocar a economia.
- Para saber se a conta está no login, olha se a página mostra um campo de senha. Não lê o que está escrito nele.
- Abre links para fora do jogo no seu navegador padrão.
- Procura atualizações só nas Releases deste repositório no GitHub (usando o [electron-updater](https://www.electron.build/auto-update)). Baixa e instala apenas quando você clica, e confere o hash SHA-512 do arquivo antes de instalar. O código está em [`src/updater.js`](src/updater.js).
- No modo economia, limita o `requestAnimationFrame` da página e pausa animações CSS decorativas em loop. Não lê nem altera mais nada do jogo.
- Não disfarça o navegador: o user agent é o padrão do Electron, o mesmo em todas as partes da página.

**O que o app não faz**
- Não joga por você: nada de cliques automáticos, bots ou macros.
- Não lê, guarda nem envia sua senha. O login é a própria página do pokeidle.io.
- Não tem servidor próprio, telemetria, rastreamento nem anúncios. As únicas conexões próprias do app são: consulta de versão no GitHub, download de extensões da Chrome Web Store e, se você configurar, o webhook do Discord, o servidor do ntfy que você escolher e a página do celular (só na sua rede Tailscale). Os avisos de itens só leem o estado que a /hunt já recebe na página: nada é enviado ao jogo.
- Não pede nenhum pagamento. O botão **☕ Ajude o desenvolvedor** só abre o Buy Me a Coffee no seu navegador, e é opcional.

**Como conferir você mesmo**
- O código inteiro está em [`src/`](src), em arquivos pequenos e comentados. O ponto de partida é [`src/main.js`](src/main.js).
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
