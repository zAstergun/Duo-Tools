# Duo Tools v2.0.0 — Extensão Chrome Manifest V3

Farm de XP · Modo Super · Resolver Exercícios · Botões no Mapa · Sequência Automática · Bot de Xadrez

![Duo Tools](images/readme1.png)

## Novidades da v2.0.0

- **♟️ Bot de Xadrez com Engine Própria (`ChessEngine.js`)**: joga automaticamente na sua vez contra o **Óscar (Bot)**, **Amigos** ou **Outros (PvP)** com 3 forças (`Rápido ~1300`, `Forte ~1650`, `Máximo ~1950`), **Auto-iniciar**, **Modo humano** (tempo aleatório respeitando o relógio da partida) e escolha automática na **Promoção de Peão**.
- **🚀 Sequência Automática v2**: opção **Finalizar seção** para concluir toda a unidade/seção atual, suporte a **Nível Titã**, abertura automática de baús e pulo inteligente de nós de áudio (Rádio).
- **🤖 Resolver Exercícios aprimorado**: suporte completo a desafios de pares de áudio, `orderTapComplete`, `tapComplete`, `tapCloze` e correções para React/canvas.
- **🎨 Interface renovada**: novos ícones SVG exclusivos por função, steppers escuros padronizados, **tooltips explicativos coloridos** ao passar o mouse em cada campo e suporte a **8 idiomas** (`pt-BR`, `en-US`, `es-ES`, `fr-FR`, `ru-RU`, `hi-IN`, `ar-SA`, `zh-CN`).

## Como instalar

1. Acesse a página de [Releases](https://github.com/zAstergun/Duo-Tools/releases) do projeto e baixe o arquivo oficial `Duo-Tools.zip` da última versão (**v2.0.0**).
2. Extraia (descompacte) o arquivo `.zip` baixado em uma pasta de fácil acesso no seu computador.
3. Abra o Chrome e navegue para `chrome://extensions`
4. Ative o **Modo desenvolvedor** (toggle no canto superior direito)
5. Clique em **"Carregar sem compactação"**
6. Selecione a pasta `Duo-Tools` que você acabou de extrair (⚠️ Atenção: selecione a pasta descompactada, e não o arquivo `.zip`).
7. Pronto! A extensão aparecerá com o ícone da coruja escura com detalhes em âmbar/laranja na sua barra de ferramentas.

## Funcionalidades

### ⚡ Farm de XP

![Farm de XP](images/farmxp.png)

- Define a meta em **XP desejado** e clica em **Iniciar**
- Barra de progresso em tempo real
- Toggle **Pontos bônus** habilita `enableBonusPoints` na API
- Funciona via chamadas diretas à API do Duolingo (sem precisar interagir com a UI)

### ♾️ Modo Super

![Modo Super](images/supermode.png)

- Toggle simples On/Off
- Intercepta e aplica patch nos chunks JS do Duolingo para ativar `hasPlus: true` e recursos premium
- Remove limitações de corações e anúncios

### 🤖 Resolver Exercício

![Resolver Exercício](images/solveexercise.png)

- **Botão "Resolver"**: resolve a questão atual sem avançar
- **Toggle superior**: quando ativado, resolve e pula em loop contínuo
- **Campo "Delay (ms)"**: controla o intervalo entre ações
- Hotkeys: `Ctrl+Enter` = resolver + pular, `Alt+Enter` = só resolver, `Alt+S` = pular fala

### 🗺️ Botões no Mapa

![Botões no Mapa](images/mapbutton.png)

- Toggle On/Off de fácil ativação
- Exibe botões clicáveis diretamente nos nós do mapa do Duolingo para concluir lições ou desafios rapidamente

### 🚀 Sequência Automática

![Sequência Automática](images/sequence.png)

- Resolve lições sucessivas na seção atual até bater a meta desejada ou finalizar toda a seção
- **Lições seguidas**: define a quantidade consecutiva de lições
- **Finalizar seção**: ignora o limite fixo e continua até o fim da seção atual
- **Nível Titã**: inclui desafios no nível Legendário/Titã
- **Iniciar agora**: inicia imediatamente o processo automatizado

### ♟️ Bot de Xadrez

![Bot de Xadrez](images/chessbot.png)

- Engine própria em JavaScript puro (`ChessEngine.js`) com Alpha-Beta, Quiescence Search, Tabela de Transposição Zobrist e livro de aberturas
- **Toggle "Auto"**: executa automaticamente o melhor lance na sua vez e permanece ativo entre partidas
- **Força**: `Rápido (~1300)`, `Forte (~1650)` ou `Máximo (~1950)`
- **Auto-iniciar + Seletor**: avança a tela pós-partida e inicia a próxima partida contra **Óscar (Bot)** ou **Outros**
- **Modo humano + Máx (s)**: espera um tempo aleatório antes de jogar para simular pensamento humano, acelerando automaticamente quando o relógio da partida estiver baixo
- **Botão "Melhor lance"**: calcula e executa um único lance sob demanda

### 🪟 Widget Flutuante In-Page

![Widget Flutuante](images/widget.png)

- Interface integrada diretamente na página do Duolingo (canto inferior direito)
- Tooltips explicativos coloridos ao passar o mouse em cada campo
- Suporte completo a 8 idiomas (`pt-BR`, `en-US`, `es-ES`, `fr-FR`, `ru-RU`, `hi-IN`, `ar-SA`, `zh-CN`)

## Estrutura do projeto

```text
Duo-Tools/
├── manifest.json              # MV3 (v2.0.0)
├── content-script.js          # Mundo isolado: bridge postMessage + storage
├── page-patch.js              # Mundo MAIN: intercepta e patcha chunks JS
│
├── background/
│   └── background.js          # Service worker: farm XP + relay de patches e mensagens
│
├── popup/
│   ├── popup.html             # UI do popup da extensão
│   ├── popup.css              # Estilos do popup
│   └── popup.js               # Controles do popup
│
├── widget/
│   ├── widget.html            # UI do widget flutuante injetado na página
│   ├── widget.css             # Estilos, steppers e tooltips temáticos
│   └── widget.js              # Lógica e sincronização do widget
│
├── i18n/
│   └── i18n.js                # Internacionalização em 8 idiomas (UI)
│
├── _locales/                  # Internacionalização nativa do manifest.json (8 idiomas)
│
├── content_scripts/
│   ├── ChessEngine.js         # Engine própria de Xadrez (Alpha-Beta + Quiescence)
│   ├── injected.js            # Execução no mundo da página (React + Xadrez + Sequência)
│   ├── DuolingoChallenge.js   # Resolvedor de todos os tipos de desafio
│   ├── DuolingoSkill.js       # State machine para concluir lições inteiras
│   ├── ReactUtils.js          # Utilitários para acessar React fiber
│   └── main.css               # CSS dos botões de skill no mapa
│
├── icons/                     # Ícones da extensão (16/32/48/128px)
└── images/                    # Ícones SVG das funções, assets e prints do README
```
