# Capivarii (desktop)

Capivarii é um front-end de emuladores para Windows e Linux, com o squad para jogar com os amigos. Em português do Brasil e inglês.

**Capivarii é baseado no [Emufii](https://github.com/jojodogm-ctrl/emufii), de jojodogm-ctrl e colaboradores, e na versão desktop de [Noobiez16](https://github.com/Noobiez16).**

- Código-fonte: <https://github.com/LuccasHenrique1/Capivarii>
- Licença: [GNU AGPL-3.0](../LICENSE). Os avisos do Emufii ficam em [`../NOTICE.md`](../NOTICE.md) e as licenças de terceiros em [`../licenses/`](../licenses/).
- Modelos 3D da estante (caixas e consoles): créditos e licenças em [`android-3.0/project/shared/physical-media/assets/LICENSES.md`](../android-3.0/project/shared/physical-media/assets/LICENSES.md) (CC BY 4.0, CC BY-SA 4.0 e CC0). O app instalado leva esses textos em `resources/licenses/3d-models/` e mostra tudo em **Configurações › Sobre**.

O Capivarii não inclui jogos, BIOS, chaves nem capas. Use apenas cópias que você tem o direito de usar.

Para saber o que o app faz, com imagens, veja o [README principal](../README.md).

## Onde fica cada coisa

| Pasta | O que tem |
| --- | --- |
| `src/main` | Processo principal: biblioteca, emuladores, rede e squad |
| `src/renderer` | As telas |
| `src/shared` | Regras usadas nos dois lados, como o estado do squad, os convites e as etiquetas |
| `scripts` | Build, testes e o modo de teste com várias cópias |
| `docs` | [Protocolo do squad](docs/protocolo-squad.md), [teste do online](docs/teste-online.md) e o que foi confirmado na documentação ([etapa 5](docs/etapa-5-confirmado.md), [etapa 6](docs/etapa-6-confirmado.md)) |

Os dados do usuário ficam em `%APPDATA%\Capivarii` e os emuladores baixados em `%LOCALAPPDATA%\Capivarii\emulators`. No Linux, em `~/.config/Capivarii` e `~/.config/capivarii/emulators`. O app não fala com os servidores do Emufii: o online é direto entre os PCs, pelo Tailscale.

## Testes

```powershell
npm run test:squad
npm run test:steam
npm run test:online
npm run test:network
npm run test:library
npm run test:players
npm run test:invites
npm run test:linux
```

Para abrir várias cópias num PC só, com rede e jogos simulados, siga [docs/teste-online.md](docs/teste-online.md).

## Build

Requer Node 20+ e npm. A estante 3D é compilada a partir do código compartilhado em `android-3.0/project/shared/physical-media`:

```powershell
npm ci
npm run build:stage   # gera src/renderer/vendor/emufii-stage.js e copia as licenças dos modelos
npm run dist:win      # instalador NSIS e .exe portátil em release/
npm run dist:linux    # AppImage, .deb e .tar.gz (x64) em release/
```

Com o Node 26, o `npm ci` pode terminar sem extrair o Electron 33 e sem avisar. Se o `npm start` disser "Electron failed to install correctly", use o Node 20 ou 22.

`npm run build` e `npm run dist:win` rodam `build:stage` sozinhos quando o arquivo da estante não existe. O ícone (um "C" escuro num quadrado caramelo com orelhinhas) é gerado por `node scripts/make-icons.mjs`.

## Teclado e mouse

| Ação | Atalho |
| --- | --- |
| Buscar na biblioteca | `Ctrl+F` ou `/` |
| Configurações | `Ctrl+,` |
| Reescanear pastas | `F5` |
| Voltar / fechar | `Esc`, `Alt+←` ou o botão voltar do mouse |
| Navegar entre jogos | Setas |
| Abrir o jogo em foco | `Enter` |
| Renomear / ocultar | `F2` / `Del` |
| Menu do jogo | Clique direito, `Shift+F10` ou a tecla de menu |

Arraste arquivos ou pastas de jogos para qualquer lugar da janela para adicioná-los.
