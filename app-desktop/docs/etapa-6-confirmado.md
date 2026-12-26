# Etapa 6: o que foi confirmado, e o que muda por causa disso

Conferido em dezembro de 2026, na documentação e no código-fonte dos projetos. O que só um teste com a Steam de verdade pode provar está no fim.

## Cemu

| Pergunta | Resposta | Onde |
|---|---|---|
| Versão e licença | 2.6, MPL-2.0. O app baixa do GitHub oficial | [cemu-project/Cemu](https://github.com/cemu-project/Cemu/releases/tag/v2.6) |
| Abre direto no jogo, em tela cheia? | Sim: `Cemu.exe -f -g <arquivo>` | [LaunchSettings.cpp](https://github.com/cemu-project/Cemu/blob/v2.6/src/config/LaunchSettings.cpp) |
| Onde ficam os dados? | Na pasta `portable`, se ela existir ao lado do programa. O Capivarii cria essa pasta no Cemu que ele baixa | [CemuApp.cpp](https://github.com/cemu-project/Cemu/blob/v2.6/src/gui/CemuApp.cpp) |
| E sem `settings.xml`? | Abre a janela "Getting Started" e espera um clique. Por isso o app grava o arquivo antes | CemuApp.cpp |
| Tem save state? | **Não.** O pedido e a tentativa continuam abertos | [issue #898](https://github.com/cemu-project/Cemu/issues/898), [PR #953](https://github.com/cemu-project/Cemu/pull/953) |
| E se a placa não tiver Vulkan? | O Cemu volta sozinho para OpenGL | [ActiveSettings.cpp](https://github.com/cemu-project/Cemu/blob/v2.6/src/config/ActiveSettings.cpp) |
| `.wux` e `.wud` abrem sempre? | Só com a chave do disco, que a própria pessoa extrai (`keys.txt`). `.wua` e pasta não precisam | código do Cemu |

Testado neste PC, com o Cemu baixado pelo app numa pasta isolada: um `.wua` de verdade abriu em tela cheia, a 60 FPS, em Vulkan, e fechou pelo Capivarii.

## Online do Cemu (Pretendo)

O online exige `otp.bin`, `seeprom.bin` e os arquivos da conta, extraídos de um Wii U real ([Pretendo](https://pretendo.network/docs/install/cemu), [guia do Cemu](https://cemu.cfw.guide/online-play)). O Capivarii **não configura** o Pretendo.

## Jogos e capas

- `.wua` é um [ZArchive](https://github.com/Exzap/ZArchive). O app lê o Title ID e o código do produto de dentro dele, e também das pastas com `code/*.rpx`.
- Em `.wux`, `.wud` e `.iso`, o Title ID fica na parte cifrada do disco. O que dá para ler sem chave é o código do produto (`WUP-P-AMKE`), que basta para a capa e a etiqueta.
- Capas: [GameTDB](https://www.gametdb.com/WiiU), pelo código.
- Jogadores: o `<input players>` do GameTDB. Mario Kart 8 = 4 no mesmo aparelho. "1" é só o valor padrão de lá, então não vira etiqueta.

## Remote Play Together

| Pergunta | Resposta | Onde |
|---|---|---|
| Funciona em qualquer jogo? | Oficialmente, só nos jogos com multiplayer local em que o desenvolvedor deixou ligado | [Steamworks](https://partner.steamgames.com/doc/features/remoteplay) |
| Amigo sem conta na Steam entra? | Sim, por link, com o app Steam Link | [gHacks](https://www.ghacks.net/2021/02/26/steams-remote-play-now-functions-without-a-steam-account/) |
| E pelo Shift+Tab, num atalho de fora da Steam? | A opção pode nem aparecer. Por isso o Parsec é o plano B | Steamworks |

## RemotePlayWhatever

**O repositório do pedido não serve hoje.** O [m4dEngi/RemotePlayWhatever](https://github.com/m4dEngi/RemotePlayWhatever) (MIT) avisa no README que não funciona na Steam atual: os convidados só assistem ([#279](https://github.com/m4dEngi/RemotePlayWhatever/issues/279), [#285](https://github.com/m4dEngi/RemotePlayWhatever/issues/285)). A correção está no [PR #289](https://github.com/m4dEngi/RemotePlayWhatever/pull/289), que não foi aceito.

O app usa um fork: **[Casual-Gamer8001/RemotePlayWhatever](https://github.com/Casual-Gamer8001/RemotePlayWhatever)**.

| Pergunta | Resposta |
|---|---|
| (a) Licença | MIT, daria para levar junto. Mesmo assim, o app **baixa à parte**, só depois do "sim" de quem hospeda |
| (b) Funciona na Steam atual? | Segundo o README do fork, sim. **Não testamos** com a Steam de verdade |
| (c) Linha de comando | `--serve`: comandos pela entrada padrão, eventos em JSON pela saída |
| (d) Convite por link | Sim. Cada link vale para **uma** pessoa |

- O app só aceita o arquivo `build-144`, com SHA-256 `e6875bdff69265d65183055a62f2b2ba02d21a4d94e0253d535e97e5ac10b87b`. Outro arquivo é recusado antes de ir para o disco.
- O programa não tem assinatura digital, e é mantido por uma pessoa só. O app diz isso antes de baixar.
- Em jogos de fora da Steam, os convidados veem a **tela inteira** do host quando o jogo não está na frente. O app avisa.

## Atalho de fora da Steam

- Arquivo: `<Steam>\userdata\<conta>\config\shortcuts.vdf`, em [VDF binário](https://developer.valvesoftware.com/wiki/Add_Non-Steam_Game). A pasta da conta é o SteamID64 menos 76561197960265728.
- **A Steam precisa estar fechada** para mudar o arquivo ([SteamTinkerLaunch](https://github.com/sonic2kk/steamtinkerlaunch/wiki/Add-Non-Steam-Game)). O app pede, fecha e abre de novo.
- O `appid` do atalho é um número de 32 bits com o bit mais alto ligado. Para abrir: `steam://rungameid/<(appid << 32) | 0x02000000>` ([referência](https://gist.github.com/sonic2kk/9bf61220ce6650db6cc3eddf5a7bc493)).
- Todos os jogos de Wii U entram de uma vez, para a Steam fechar uma vez só. Os atalhos que já existiam ficam iguais, e uma cópia do arquivo antigo fica em `shortcuts.vdf.capivarii-backup`.

## No Linux

| Pergunta | Resposta |
|---|---|
| Quem está logado na Steam? | Não há Registro. O fim de `logs/connection_log.txt` diz `[Logged On, …] [U:1:<conta>]`, e só vale o que veio depois de `~/.steam/steam.pid` |
| A Steam está rodando um jogo? | Ela abre todos com `reaper SteamLaunch AppId=<número>` |
| RemotePlayWhatever | O mesmo `build-144`, em AppImage, SHA-256 `e8d1326ce7770a77539f67efe8f26f76c772d3fd05535aa97fd078322cf7744e` |
| Opções do atalho | Passam por um shell: `GDK_BACKEND=x11 %command% -f -g '<arquivo>'` |
| Controles no Cemu | Não há XInput. O Cemu acha cada um pelo GUID do SDL, que leva um CRC do nome. A Steam chama os dela de `Microsoft X-Box 360 pad 0`, `1`… (28de:11ff) |
| Steam em Flatpak | Não funciona: o RemotePlayWhatever não alcança ela |

Os controles deste PC só viram controles da Steam se o Steam Input estiver ligado para eles. Se não, o primeiro que ela cria já é o do primeiro amigo. O app olha isso logo depois de abrir o jogo, antes dos convites. Se a ordem dos jogadores estiver errada, corrige, reabre o jogo uma vez e lembra.

Testado com a Steam de verdade em 26/12/2026, no CachyOS: ela aceitou o atalho, abriu o Cemu com a sobreposição, o RemotePlayWhatever enxergou o jogo, e ele fechou pelo Capivarii. Com controles virtuais, o GUID calculado é igual ao do SDL. Falta um amigo de verdade: o convite, e o nome do controle dele.

## Parsec (plano B)

O app só mostra as instruções e o endereço do site, [parsec.app](https://parsec.app/downloads). Ele não baixa nem instala nada.

## O que ainda precisa de um teste de verdade

- A Steam aceitar o atalho e abrir o Cemu por ele.
- O fork convidar, e o controle do amigo mover o jogador 2.
- O convite por link num PC ou celular sem conta na Steam.

Roteiro: [teste-online.md](teste-online.md#3-wii-u-pelo-modo-steam).
