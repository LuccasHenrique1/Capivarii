# Capivarii (desktop)

Capivarii é um front-end de emuladores para Windows (e Linux/macOS), com biblioteca em estante 3D, em português do Brasil.

**Capivarii é baseado no [Emufii](https://github.com/jojodogm-ctrl/emufii), de jojodogm-ctrl e colaboradores, e na versão desktop de [Noobiez16](https://github.com/Noobiez16).**

- Código-fonte: <https://github.com/LuccasHenrique1/Capivarii>
- Licença: [GNU AGPL-3.0](../LICENSE). Os avisos do Emufii ficam em [`../NOTICE.md`](../NOTICE.md) e as licenças de terceiros em [`../licenses/`](../licenses/).
- Modelos 3D da estante (caixas e consoles): créditos e licenças em [`android-3.0/project/shared/physical-media/assets/LICENSES.md`](../android-3.0/project/shared/physical-media/assets/LICENSES.md) (CC BY 4.0, CC BY-SA 4.0 e CC0). O app instalado leva esses textos em `resources/licenses/3d-models/` e mostra tudo em **Configurações › Sobre**.

O Capivarii não inclui jogos, BIOS, chaves nem capas. Use apenas cópias que você tem o direito de usar.

## Estado da etapa 1

- Biblioteca com a estante 3D da versão 3.0 do Emufii, capas reais e navegação por setas, roda do mouse e arrastar; Enter abre o jogo.
- Jogar localmente: o botão **Jogar** abre o jogo no emulador (Eden, Ryujinx, Dolphin, melonDS, Azahar, PPSSPP, PCSX2).
- O online do Emufii está desligado: o app não fala com `emufii.xyz` nem `emufii.eu`. A tela mostra "Online chega em breve". O código online fica atrás de `ONLINE_ENABLED` em [`src/shared/online.ts`](src/shared/online.ts), para a etapa 2 trocar o backend.
- Tema escuro por padrão, com botão de claro/escuro na barra de título.
- Interface em português do Brasil, com inglês em Configurações › Geral.
- Dados em `%APPDATA%\Capivarii`, emuladores baixados em `%LOCALAPPDATA%\Capivarii\emulators`; não se mistura com uma instalação do Emufii.

## Build

Requer Node 20+ e npm. A estante 3D é compilada a partir do código compartilhado em `android-3.0/project/shared/physical-media`:

```powershell
npm ci
npm run build:stage   # gera src/renderer/vendor/emufii-stage.js e copia as licenças dos modelos
npm run dist:win      # instalador NSIS e .exe portátil em release/
```

`npm run build` e `npm run dist:win` rodam `build:stage` sozinhos quando o arquivo da estante não existe. O ícone (um "C" escuro num quadrado caramelo com orelhinhas) é gerado por `node scripts/make-icons.mjs`.

## Teclado e mouse

| Ação | Atalho |
| --- | --- |
| Buscar na biblioteca | `Ctrl+F` ou `/` |
| Configurações | `Ctrl+,` |
| Grade / estante 3D / lista | `Ctrl+1` / `Ctrl+2` / `Ctrl+3` |
| Reescanear pastas | `F5` |
| Voltar / fechar | `Esc`, `Alt+←` ou o botão voltar do mouse |
| Navegar entre jogos | Setas, roda do mouse, arrastar |
| Abrir o jogo em foco | `Enter` |
| Renomear / ocultar | `F2` / `Del` |
| Menu do jogo | Clique direito, `Shift+F10` ou a tecla de menu |

Arraste arquivos ou pastas de jogos para qualquer lugar da janela para adicioná-los.
