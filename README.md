<p align="center">
  <img src=".github/readme/banner.png" width="100%" alt="Capivarii: seus jogos, seus amigos, um botão. Seis capas de jogos inventados com capivaras.">
</p>

<p align="center">
  <a href="https://github.com/LuccasHenrique1/Capivarii/releases/latest"><img src=".github/readme/btn-baixar.png" height="54" alt="Baixar"></a>
  &nbsp;
  <a href="https://cdn.jsdelivr.net/gh/LuccasHenrique1/Capivarii@v0.4.0/.github/readme/capivarii.mp4"><img src=".github/readme/btn-video.png" height="54" alt="Ver o vídeo"></a>
</p>

<p align="center">
  <strong>Português</strong> · <a href="README.en.md">English</a><br>
  <sub>Grátis · código aberto · Windows 10 e 11 · Linux · sem anúncios</sub>
</p>

O **Capivarii** junta os jogos dos seus emuladores numa tela só, com cara de videogame. E, quando a turma aparece, abre o mesmo jogo no PC de todo mundo.

## 👑 Squad: do "bora?" ao jogo aberto

<p align="center">
  <img src=".github/readme/squad.gif" width="840" alt="Dois amigos entram no squad, sugerem jogos, votam, e a contagem 3, 2, 1 abre o Capivara Kart">
</p>

1. **Chame** quem está online.
2. **Votem.** Cada pessoa sugere um jogo da própria biblioteca.
3. **Abram.** Quem está com a coroa aperta um botão, e o Capivarii conta 3, 2, 1.

Antes da contagem, ele confere se todos têm o jogo na mesma versão e prepara o emulador que faltar.

Prefere assistir? O [vídeo do Capivarii](https://cdn.jsdelivr.net/gh/LuccasHenrique1/Capivarii@v0.4.0/.github/readme/capivarii.mp4) mostra tudo em movimento.

<p align="center">
  <img src=".github/readme/pcs.gif" width="100%" alt="Três telas do Capivarii, lado a lado, mostram a contagem e abrem o mesmo jogo juntas">
  <br><sub>Quem lidera, um membro e um convidado, ao mesmo tempo.</sub>
</p>

**Hora de parar?** O botão Home do controle, ou <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Home</kbd>, oferece sair com todos ou sozinho. Onde o emulador tem save state, o jogo é salvo antes de fechar.

## 📦 A caixinha abre de verdade

<p align="center">
  <img src=".github/readme/box.gif" width="760" alt="A caixa 3D do jogo se abre, mostra o disco e gira com o mouse">
</p>

Gire a caixa, veja o disco ou o cartucho e clique nele para jogar. Dá para usar controle, teclado ou mouse.

## 📺 Wii U: uma pessoa abre, todo mundo joga

No Wii U, só quem hospeda precisa ter o jogo. O Capivarii abre o Cemu pela Steam, e os amigos entram na tela dele pelo Remote Play Together, cada um com o próprio controle.

1. **Quem hospeda** abre o jogo mais votado. Na primeira vez, o app pede para preparar a Steam.
2. **Os amigos** clicam em **Abrir convite**. Sem conta na Steam, dá para entrar pelo app Steam Link.

## 🏷️ Cada jogo diz com quantos você joga

<p align="center">
  <img src=".github/readme/biblioteca.png" width="840" alt="Biblioteca com etiquetas como Até 8 online e Ad hoc até 4">
</p>

A etiqueta mostra o que funciona pelo Capivarii, não o que a caixa promete. Se ninguém sabe, ela diz **NÃO SABEMOS**. Você pode corrigir e mandar a correção para o squad.

## 👥 Sua turma num lugar só

<p align="center">
  <img src=".github/readme/amigos.png" width="840" alt="Tela de Amigos com quem está online, convites enviados e vagas da rede">
</p>

Veja quem está online, o que está jogando e chame com um clique. A conexão usa o [Tailscale](https://tailscale.com), que o Capivarii instala e configura para você. No Linux, ele mostra o comando para instalar.

## 🎮 O que dá para jogar

| Console | Emulador | Com os amigos |
| --- | --- | --- |
| Switch | Eden | ✅ Sala, até 8 |
| Nintendo 3DS | Azahar | ✅ Sala, até 8 |
| GameCube e Wii | Dolphin | ✅ Netplay, até 4 |
| Nintendo DS | melonDS | ✅ Rede local, até 8 membros, ou anfitrião + 1 convidado |
| PSP | PPSSPP | ✅ Ad hoc, até 8 membros |
| Wii U | Cemu | ✅ Na tela do host, pela Steam, até 4 |
| PlayStation 2 | PCSX2 | Só neste PC |
| Game Boy Advance | mGBA | Só neste PC |

O limite real é o do jogo. A etiqueta de cada um mostra o número.

> [!NOTE]
> O squad e o Wii U são novidades da 0.4.0. O squad foi testado com várias cópias do app num PC só, e o teste entre dois PCs ainda está começando. O Wii U com os amigos é experimental: no Linux, a Steam de verdade já abriu o jogo pelo app, mas o convite a um amigo ainda não foi testado. A versão para Linux também é nova. Se algo falhar, [conte o que aconteceu](https://github.com/LuccasHenrique1/Capivarii/issues).

<details>
<summary><strong>Bom saber antes de marcar com a turma</strong></summary>

- **Cada pessoa precisa da própria cópia do jogo**, na mesma versão. No Wii U, só quem hospeda.
- **O Wii U usa a Steam de quem hospeda** e um programa livre de terceiros, o [RemotePlayWhatever](https://github.com/Casual-Gamer8001/RemotePlayWhatever). O Capivarii pede antes de baixar. Os amigos entram pela Steam ou pelo app Steam Link.
- **Ainda falta um clique** dentro do Eden, do Dolphin, do Azahar e do melonDS para conectar. O Início mostra onde, com os campos já preenchidos.
- **O Eden e o Cemu não têm save state**, e o PPSSPP não salva assim enquanto está conectado. O Capivarii avisa para você salvar no próprio jogo.
- **Convidados não jogam PSP**, porque os PCs precisam falar direto entre si.
- **O PS2 não tem online** no PCSX2 oficial.
- **Dolphin entre Linux e Windows:** o app baixa versões diferentes em cada sistema, e o netplay costuma exigir a mesma. Combinem uma e escolham o arquivo em **Configurações › Emuladores**.

</details>

## 💾 Instalar

### Windows

1. Abra a [página da versão mais recente](https://github.com/LuccasHenrique1/Capivarii/releases/latest) e baixe **um** arquivo:
   - **Setup**: instala no PC, com atalhos.
   - **Portable**: abre direto, sem instalar.
2. Se aparecer **"O Windows protegeu o computador"**, clique em **Mais informações → Executar assim mesmo**. O aviso existe porque o app não tem assinatura digital.
3. Escolha a pasta dos seus jogos. Eles ficam onde estão.

### Linux

Para PCs de 64 bits (x86-64). Na [mesma página](https://github.com/LuccasHenrique1/Capivarii/releases/latest), baixe **um** arquivo:

- **AppImage**: abre em qualquer distribuição e se atualiza sozinho. Dê permissão e abra:

  ```bash
  chmod +x Capivarii-*.AppImage
  ./Capivarii-*.AppImage
  ```

- **.deb**: para Debian, Ubuntu e derivados.
- **.tar.gz**: extraia e abra o `capivarii`.

Se o AppImage reclamar de **FUSE**, instale o `libfuse2` (no Ubuntu 24.04 ou mais novo, `libfuse2t64`) ou use o `.deb`.

<details>
<summary><strong>Bom saber no Linux</strong></summary>

- **Wayland:** os emuladores abrem pelo XWayland, que já vem na maioria dos sistemas. É por ele que o app salva, fecha o jogo e ouve o <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Home</kbd>.
- **Chaveiro:** o convite e o token da rede ficam no chaveiro do sistema (gnome-keyring ou KWallet). Sem um deles, o app não consegue guardá-los.
- **Seus controles ficam como estão:** o app só configura um emulador que ainda não tem configuração.
- **Steam em Flatpak não serve** para o Wii U com os amigos. Use a da distribuição.

</details>

> [!IMPORTANT]
> O Capivarii **não inclui jogos, BIOS nem chaves**, e não mostra onde baixar. Use só cópias que você tem o direito de usar.

## 🤝 Jogar com os amigos pela primeira vez

**Uma pessoa cuida da rede, uma vez só:**

1. Vá em **Configurações › Online › Dono da rede** e siga os passos.
2. Em **Amigos**, clique em **Convidar amigo novo** e mande a mensagem.

**Quem recebeu o convite:**

1. Instale o Capivarii e cole o código.
2. Entre com a sua conta e clique em **Accept** nas páginas que o app abrir.

<p align="center">
  <img src=".github/readme/setup.png" width="840" alt="Tela Preparando o online, com quatro passos: instalar o Tailscale, entrar com a conta, usar o convite e entrar no squad">
</p>

| | Membro | Convidado |
| --- | --- | --- |
| Quantos cabem | 6 no plano grátis do Tailscale | Sem limite |
| Joga e vota | ✅ | ✅ |
| Lidera o squad | ✅ | ✅ |
| Hospeda o jogo | ✅ | Um membro hospeda |

O token de quem cuida da rede vence em até 90 dias. O Capivarii avisa antes e o guarda protegido pelo sistema.

## ⌨️ Atalhos

| Ação | Teclado |
| --- | --- |
| Buscar | <kbd>Ctrl</kbd>+<kbd>F</kbd> ou <kbd>/</kbd> |
| Configurações | <kbd>Ctrl</kbd>+<kbd>,</kbd> |
| Atualizar a biblioteca | <kbd>F5</kbd> |
| Voltar | <kbd>Esc</kbd> |
| Sair do jogo com o squad | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Home</kbd> |

## 🛠️ Para quem programa

Electron e TypeScript, com Node 20 ou mais novo:

```powershell
git clone https://github.com/LuccasHenrique1/Capivarii.git
cd Capivarii/app-desktop
npm ci
npm start
```

- [Como o app é organizado e testado](app-desktop/README.md)
- [Como o squad conversa entre os PCs](app-desktop/docs/protocolo-squad.md)
- [Testar o online com várias cópias num PC só](app-desktop/docs/teste-online.md)

Achou um problema ou teve uma ideia? [Abra uma issue](https://github.com/LuccasHenrique1/Capivarii/issues).

## 🧡 Créditos

O Capivarii nasceu do **[Emufii](https://github.com/jojodogm-ctrl/emufii)**, de jojodogm-ctrl e colaboradores, e da versão desktop de **[Noobiez16](https://github.com/Noobiez16)**. É um projeto separado, sem ligação com a equipe do Emufii.

<details>
<summary><strong>Dados, modelos 3D e fontes</strong></summary>

- **Número de jogadores:** GameTDB, libretro-database (CC BY-SA 4.0), titledb (MIT) e Wikidata (CC0). [Detalhes](licenses/PLAYERS-DATA.txt).
- **Modelos 3D:** colaboradores do Emufii, Grab3D (CC0), satchii_ (CC BY 4.0), Cutlass Digital (CC BY 4.0), HippoStance (CC BY 4.0) e jmsaltzman (CC0). A caixa de DS usa como referência fotos de Multicherry (CC BY-SA 4.0). [Créditos completos](android-3.0/project/shared/physical-media/assets/LICENSES.md).
- **Letra:** [Rounded M+](licenses/ROUNDED-MPLUS-OFL.txt) (OFL 1.1).
- **Código Android do Emufii:** continua neste repositório, com os [avisos originais](NOTICE.md).

</details>

**Licença:** [GNU AGPL-3.0](LICENSE).

<sub>Os jogos e as capas das imagens são inventados e foram desenhados para esta página. As cenas do squad foram gravadas em modo de teste, com três cópias do app num só PC. Nomes de consoles e emuladores pertencem aos seus donos e aparecem só para dizer o que é compatível.</sub>
