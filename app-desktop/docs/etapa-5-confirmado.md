# Etapa 5: o que foi confirmado, e o que muda por causa disso

Conferido em dezembro de 2026, na documentação e no código-fonte dos projetos.

## Tailscale

| Pergunta | Resposta | Onde |
|---|---|---|
| Quantas pessoas cabem no plano grátis? | 6 usuários, aparelhos à vontade, uso não comercial | tailscale.com/pricing |
| Compartilhar uma máquina gasta vaga? | Não | tailscale.com/kb/1084/sharing |
| A máquina compartilhada abre conexão com o convidado? | Não: ela fica em quarentena e só responde | kb/1084 |
| O convidado vê o mesmo IP que os membros? | Nem sempre. Por isso o squad nunca manda IP: cada PC usa o IP que ele mesmo vê | kb/1084 |
| O link de compartilhamento vence? | Em 30 dias, se ninguém usar. Pode ser de uso único ou reutilizável | API, device-invites |
| Uma credencial **OAuth** cria convites? | **Não.** Convite de usuário precisa de uma chave de uma pessoa, e convite de máquina não aceita token de OAuth | API, user-invites e device-invites |
| O app do amigo aceita o convite sozinho? | **Não.** Aceitar pela API pede uma chave da conta do amigo | API, device-invites/accept |

O que muda em relação ao pedido:

- A credencial do dono é um **token de acesso pessoal** (`tskey-api-…`), que vence em até 90 dias. O app avisa antes.
- O amigo clica em **Aceitar** no navegador. O app abre a página, percebe que deu certo e continua sozinho.

## Emuladores

| Emulador | Online | Abre já conectado? | Convidado joga? | Salva ao sair |
|---|---|---|---|---|
| Eden (Switch) | Sala no PC do host, criada pelo Capivarii | Com o `eden-cli`, sim. Só com o `eden.exe`, falta um clique: ele ignora `-m` | Sim | Não tem save state: "Salve no jogo antes de sair" |
| Dolphin (GC/Wii) | Netplay | Falta um clique: não há parâmetro de netplay, mas o endereço vai preenchido | Sim | Save state |
| Azahar (3DS) | Sala | Falta um clique: `--multiplayer` ainda não existe na janela | Sim | Save state |
| PPSSPP (PSP) | Ad hoc, com o servidor no PC do host | Sim | **Não**: os jogadores falam direto entre si, e a 1.20.4 não traz servidor de retransmissão | **Recusa** save state com a rede ligada: "Salve no jogo antes de sair" |
| melonDS (DS) | LAN | Falta um clique: só pelo menu | Só host + 1 convidado: os jogadores também falam entre si | Save state |
| PCSX2 (PS2) | **Nenhum** no oficial | — | — | Save state ao fechar |
| mGBA (GBA) | Nenhum pela rede | — | — | Save state |

## No Linux

Testado em 26/12/2026, no CachyOS com Hyprland 0.57 (Wayland), com homebrew.

- **Os emuladores rodam pelo X11/XWayland** (`QT_QPA_PLATFORM=xcb` e parecidos). É o que permite ao app fechar a janela, apertar as teclas de salvar e ouvir o atalho, sem instalar nada. O Azahar nem abre jogos no Wayland puro.
- **Salvar ao sair:** funciona no Dolphin, melonDS, mGBA e Azahar. No XWayland, o Shift e o Ctrl simulados não chegam aos programas; o app os declara pela extensão XKB e desfaz em seguida. O PCSX2 não foi testado (precisa de BIOS), então o app pede para salvar no jogo.
- **Ctrl+Shift+Home:** no Wayland o atalho global do Electron não registrou. O app escuta pelo XWayland, onde o jogo está. Só vale com o emulador na frente.
- **Vir para a frente:** no Hyprland, pedir o foco não basta, mas uma janela que acaba de aparecer recebe. Por isso o app se esconde e reaparece, em vez de minimizar (minimizar e mostrar de novo derruba o Electron 33 no Wayland).

## De onde vêm os números de jogadores

| Console | Fonte | Licença | Como |
|---|---|---|---|
| Wii, GameCube, DS, 3DS | GameTDB | Uso livre em projetos; site precisa de permissão | Baixado no PC do usuário, guardado por 30 dias |
| PS2, GBA | libretro-database | CC BY-SA 4.0 | Vai no app |
| Switch | titledb, confirmado pelo Wikidata | MIT / CC0 | Vai no app |
| PSP | Wikidata (tem ou não multiplayer) e uma lista nossa com os tamanhos | CC0 / AGPL | Vai no app |

O ScreenScraper ficou de fora: exige cadastro de cada pessoa.

**O "1" que não quer dizer 1.** O titledb diz "1 jogador" para Monster Hunter Rise, e o GameTDB diz "1" para Pokémon
Ultra Sun. É só o valor de quem não preencheu. No Switch, no DS e no 3DS, a etiqueta "1 JOGADOR" só aparece quando o
Wikidata concorda. Sem isso, "NÃO SABEMOS".

**O número é o do modo que o squad abre.** Mario Kart Wii mostra 4 (netplay), não 12 (o Wi-Fi antigo).

**Switch.** O titledb conta pessoas no mesmo console, não a rede sem fio. Os jogos com sala local vêm de uma lista
nossa, `src/main/players/curated.json`. É pequena de propósito; o resto fica "NÃO SABEMOS" até alguém corrigir.
