# Testar o online e o squad

Há dois jeitos: **sozinho**, com vários Capivarii no mesmo PC, e **de verdade**, com dois PCs.

## 1. Sozinho: vários Capivarii no mesmo PC

```powershell
npm run pack:dev
node scripts/duo.mjs lucas gui*
```

No Linux os comandos são os mesmos.

Abre duas janelas: `lucas` é **membro** e `gui*` é **convidado** (o asterisco marca convidado). Dá para abrir mais, por exemplo `node scripts/duo.mjs lucas carol gui*`.

Cada janela tem a própria pasta de dados, o próprio `APPDATA` e o próprio endereço de rede (`127.0.47.x`), tudo dentro de `.duo/`. A sua biblioteca, o seu perfil e a sua conta do Tailscale não são tocados.

O modo imita as regras do Tailscale: ninguém consegue abrir conexão com um convidado, e convidados não se veem. Ele só existe no build de desenvolvimento; o código some dos builds de release.

O que conferir:

1. No Início de `lucas`, clique em **+** e chame `gui`. O convite aparece na outra janela. Aceite.
2. Sugira um jogo de cada lado e vote. Os votos aparecem nas duas janelas.
3. Passe a coroa para `gui`. O texto vira "Gui lidera · hospedado por Lucas".
4. Abra o mais votado. A contagem 3-2-1 aparece nas duas janelas, e **Cancelar** funciona nas duas.
5. Com o jogo aberto, `Ctrl+Shift+Home` mostra **Sair com todos** (só para quem lidera) e **Sair sozinho**.

O que esse modo **não** prova: o Tailscale de verdade, o Firewall do Windows, os convites da API e a conexão entre dois emuladores.

### Wii U, com uma Steam de mentira

O modo também simula a Steam e os convites. A Steam do seu PC não é tocada.

```powershell
node scripts/duo.mjs lucas gui* carol
```

Em `lucas`, sugira o Mario Kart 8 e abra. Aceite o preparo, espere a contagem e veja os convites chegando nas outras janelas. `carol` não tem Steam. Para ver o convite manual e o plano B, abra com `--rpw=methods-missing`.

Testes automáticos: `npm run test:squad`, `test:steam`, `test:invites`, `test:online`, `test:network`, `test:players` e `test:library`.

## 2. De verdade: dois PCs

Chamamos de **Dono** quem cuida da rede e de **Amigo** a outra pessoa.

### O que cada um precisa

- Windows 10 ou 11 com o Capivarii 0.4.0 publicado no GitHub. Builds de teste antigos da 0.4.0, sem Wii U, não entram no mesmo squad.
- A própria cópia do jogo, na mesma versão e atualização. O Capivarii não fornece jogos, chaves nem firmware.
- Uma conta Google, Microsoft ou GitHub **própria**. Nunca usem a mesma.

### Dono, uma vez só

1. Em **Amigos**, siga **Preparar o online**: o app instala o Tailscale e abre o navegador para você entrar.
2. Em **Configurações › Online › Dono da rede**, clique em **Configurar** e siga os três passos.
   **Esperado:** aparece a data de validade da credencial. Se ela for de outra rede, o app recusa e avisa.
3. Em **Amigos**, clique em **Convidar amigo novo**, ponha o nome, escolha membro ou convidado e copie a mensagem.
   **Esperado:** o nome aparece em **Convites enviados**.

### Amigo, uma vez só

1. Abra o Capivarii, vá em **Amigos** e clique em **Preparar o online**.
2. Cole o código e siga os passos. No navegador, entre com a sua conta e clique em **Accept**.
   **Esperado:** ao voltar para o app, ele continua sozinho, e o Dono aparece em **Amigos** em alguns segundos.
3. Se o Windows perguntar sobre a rede, clique em **Permitir acesso**.

Repita com o outro tipo de convite, se puder: **membro** e **convidado** seguem caminhos diferentes.

### Jogar

Comece pelo Mario Kart 8 Deluxe no Eden, que abre com menos cliques.

1. O Dono chama o Amigo pelo **+** do Início. O Amigo aceita.
2. O Dono sugere o jogo e clica em **Abrir o mais votado**.
   **Esperado:** contagem nos dois PCs, e o jogo abre nos dois.
3. Se o emulador pedir um clique, o Início mostra qual. Os campos já vêm preenchidos.
4. No jogo, entrem no modo local sem fio.
5. Teste **Sair com todos** e **Sair sozinho**.
6. Passe a coroa para o Amigo e abra outro jogo. Se ele for convidado, quem hospeda continua sendo o Dono.

Depois, repita com Dolphin, Azahar, melonDS e PPSSPP, se tiverem os jogos.

### Conferências de segurança

- Em um PC da mesma casa **sem** Tailscale, abra `http://<IP-local-do-Dono>:47860/capivarii/v1/presence`. **Esperado:** não conecta.
- A credencial não aparece na tela depois de salva.

## 3. Wii U pelo Modo Steam

Você e um amigo, com Mario Kart 8. Só o seu PC roda o jogo.

### Antes

- **Você (host):** a Steam instalada e com a conta aberta, o Mario Kart 8 na biblioteca do Capivarii e um controle. Você precisa ser **membro** da rede.
- **Amigo:** só o Capivarii 0.4.0, um controle, e a Steam ou o app [Steam Link](https://store.steampowered.com/remoteplay). Ele não precisa do jogo nem do Cemu.
- Opcional: cada um abre **Amigos › Perfil › Conta da Steam** e clica em **Ligar**. Se vocês também forem amigos na Steam, o convite chega no chat dela.
- Feche janelas com coisas pessoais: o amigo vê a sua tela inteira quando o jogo não está na frente.

### Teste

1. Chame o amigo para o squad e sugira o Mario Kart 8.
   **Esperado:** a etiqueta diz **ATÉ 4 · PELA TELA DO HOST**. Para o amigo aparece "Você vai jogar pela tela de…".
2. Clique em **Abrir o mais votado**. Na primeira vez, o Capivarii pede para preparar a Steam. Leia e clique em **Preparar e abrir**.
   **Esperado:** a Steam fecha e abre de novo, e os seus jogos de Wii U aparecem na biblioteca dela.
3. Depois do 3, 2, 1, o Mario Kart 8 abre em tela cheia no seu PC.
4. No PC do amigo aparece **Entre pela Steam no convite de…**. Ele clica em **Abrir convite**.
   **Esperado:** a sua tela aparece para ele, e o Início dos dois diz que ele entrou.
5. No jogo, escolha o multiplayer local.
   **Esperado:** o controle do amigo é o jogador 2. Se ele só assiste, anote: é o defeito que a Steam nova causava.
6. O amigo clica em **Sair do jogo › Sair sozinho**.
   **Esperado:** só ele sai, e o seu jogo continua.
7. Abra de novo e, com o amigo dentro, use **Sair com todos**.
   **Esperado:** o app lembra de salvar no jogo, porque o Cemu não tem save state. Depois o Cemu fecha, a transmissão acaba e os dois voltam ao Início.
8. Repita com o amigo usando o Steam Link, sem conta na Steam.

### Se não funcionar

- Nenhum convite chegou: siga o passo a passo que aparece no seu Início (Shift+Tab › Remote Play Together).
- A opção não aparece no Shift+Tab: clique em **Plano B: Parsec**.
- A lista de atalhos da Steam ficou estranha: feche a Steam e troque `shortcuts.vdf` pela cópia `shortcuts.vdf.capivarii-backup`, na mesma pasta.
- Ao contar o problema, diga em que passo parou e o que apareceu na tela.

## Tailscale no Linux

- O Capivarii não instala o Tailscale: ele mostra o comando da distribuição, e continua sozinho depois.
- Só o root, ou o usuário indicado com `sudo tailscale set --operator=$USER`, pode entrar na conta e trocar de rede. Se faltar, o app pede pela janela de senha do sistema (polkit).
- Essa permissão é de cada conta, e `tailscale login` começa mudando para uma conta vazia, sem ela. Por isso o primeiro login usa `tailscale up --operator`, e entrar em outra rede roda como root.

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| O amigo aparece como "Capivarii fechado" | O Capivarii dele está fechado, ou o Firewall do Windows bloqueou. |
| O amigo não aparece | Confira se ele clicou em **Accept** e se os dois estão **Online** no Início. |
| "Versão diferente" | Os dois precisam da mesma região e atualização do jogo. |
| "Feche o Eden antes" | O Capivarii precisa do emulador fechado para preencher a configuração. |
| O convite parou de funcionar | Cada código vale para uma pessoa só. Crie outro. |
| "A credencial venceu" | O Tailscale limita a 90 dias. Cole outra em Configurações › Online. |
