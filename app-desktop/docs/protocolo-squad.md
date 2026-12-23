# Protocolo do squad (v3)

O squad usa o mesmo servidor da presença, na porta `47860`, que só escuta no IP do Tailscale. Código: `src/main/squad/`.

A versão 3 é a da 0.4.0 publicada e já inclui os jogos na tela do host. Os endereços continuam em `/v2/`, mas as mensagens levam `v: 3`, e quem tem outra versão não entra: o app pede para atualizar.

## Quem abre conexão com quem

No Tailscale, uma máquina **compartilhada** não consegue abrir conexão com quem a recebeu. Por isso, toda conexão é aberta pelo **cliente** e vai até o PC de um **membro**. Um convidado nunca recebe conexão, e dois convidados nunca se falam.

- `GET /capivarii/v2/stream`: o cliente abre e deixa aberta. O servidor manda uma mensagem JSON por linha.
- `POST /capivarii/v2/squad`: o cliente manda um pedido e recebe `{ ok, code? }`.

Quem fala é identificado pelo `whois` do Tailscale, nunca pelo que a mensagem diz.

## Quem manda

Cada squad tem uma **autoridade**: o PC de um membro que guarda o estado. Ela aplica os pedidos, um por vez, e manda o estado inteiro para todos a cada mudança. Líder e autoridade podem ser pessoas diferentes: um convidado pode liderar um squad guardado no PC de um membro.

Se a autoridade sair ou cair, o próximo membro da lista assume com o último estado que recebeu. Sem nenhum membro, o squad acaba.

## Mensagens

Do servidor para o cliente: `ping`, `invite`, `uninvite`, `snapshot` (o estado inteiro), `over` (acabou, e por quê), `label` (correção de etiqueta).

Do cliente para o servidor: `presence`, `create` (convidado sem squad chama um membro) e `cmd`, com um destes comandos:

| Comando | O que faz | Quem pode |
|---|---|---|
| `invite` | Chama alguém. Vale 2 minutos | Quem está no squad |
| `accept` / `decline` | Responde ao convite | Quem foi chamado |
| `ask` / `answer` | Pede para entrar / responde ao pedido | Amigo / líder |
| `leave` | Sai | Qualquer um |
| `leader-transfer` | Passa a coroa | Líder |
| `suggest` / `unsuggest` | Põe ou tira um jogo da votação | Quem sugeriu; o líder também tira |
| `vote` | Vota ou tira o voto | Qualquer um |
| `game-check` | Diz quais jogos da votação a pessoa tem, a versão e o emulador | Cada um, sobre si |
| `countdown-start` | Começa a contagem, com ou sem alguém | Líder |
| `countdown-cancel` | Cancela | Qualquer um |
| `launch-ready` / `launch-failed` | O anfitrião diz que a sala abriu, ou que falhou | Anfitrião |
| `stream` | Conta os convites da Steam: links, enviados e quem entrou | Anfitrião, em jogos na tela dele |
| `out` | Saiu do jogo, continua no squad | Cada um |
| `exit-all` | Todos salvam e voltam ao Início | Líder |
| `label-correction` | Manda a etiqueta corrigida para o grupo | Qualquer um |

## Uma partida

`waiting` (falta baixar emulador) → `countdown` (3, 2, 1) → `launching` (o anfitrião abre a sala, os outros entram) → `playing` → `closing` (todos salvando) → fim.

O **anfitrião** é escolhido pela autoridade: o líder, se for membro; senão, um membro que todos alcançam e que tem o jogo.

### Na tela do host (Wii U)

Só o anfitrião abre o jogo, e só ele precisa ter o jogo, o emulador e a Steam. Ele é sempre um membro. Em `waiting`, o PC dele prepara o emulador e depois a Steam. Os outros passam direto para `playing` e esperam o convite.

- `game-check` diz também se o PC consegue hospedar: `none` (sem Steam), `setup` (falta preparar) ou `ready`.
- O número da conta da Steam, para quem ligou no Perfil, vai só para o squad.
- Se o anfitrião fecha o jogo ou cai, a partida acaba para todos.

## Limites de segurança

- Tudo que chega passa por `parseUp`, `parseDown`, `parseCommand` ou `parseState` (`wire.ts`): campo desconhecido ou grande demais é descartado.
- Nenhuma mensagem leva caminho de arquivo, link de jogo ou comando para executar. A única exceção é o convite da Steam: só passa um link `https://s.team/`, e ele só abre com um clique. Cada PC abre a **própria** cópia do jogo.
- Um pedido tem no máximo 96 KB; uma linha, 512 KB.
