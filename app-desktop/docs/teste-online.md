# Testar o online e o squad

Há dois jeitos: **sozinho**, com vários Capivarii no mesmo PC, e **de verdade**, com dois PCs.

## 1. Sozinho: vários Capivarii no mesmo PC

```powershell
npm run pack:dev
node scripts/duo.mjs lucas gui*
```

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

Testes automáticos: `npm run test:squad`, `test:invites`, `test:online`, `test:network`, `test:players` e `test:library`.

## 2. De verdade: dois PCs

Chamamos de **Dono** quem cuida da rede e de **Amigo** a outra pessoa.

### O que cada um precisa

- Windows 10 ou 11 com o Capivarii 0.4.0 ou mais novo. Os dois na mesma versão.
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

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| O amigo aparece como "Capivarii fechado" | O Capivarii dele está fechado, ou o Firewall do Windows bloqueou. |
| O amigo não aparece | Confira se ele clicou em **Accept** e se os dois estão **Online** no Início. |
| "Versão diferente" | Os dois precisam da mesma região e atualização do jogo. |
| "Feche o Eden antes" | O Capivarii precisa do emulador fechado para preencher a configuração. |
| O convite parou de funcionar | Cada código vale para uma pessoa só. Crie outro. |
| "A credencial venceu" | O Tailscale limita a 90 dias. Cole outra em Configurações › Online. |
