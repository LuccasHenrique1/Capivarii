# Teste online real: Mario Kart 8 Deluxe no Eden, 2 PCs

Roteiro para conferir o online do Capivarii com duas pessoas de verdade. Chamamos de **Anfitrião** quem abre a sala e de **Convidado** quem entra.

O Capivarii não tem servidor próprio e não fala com os servidores do Emufii. Tudo passa pelo Tailscale, direto entre os dois PCs.

## O que cada um precisa

- Windows 10 ou 11, com o Capivarii instalado.
- O **Eden** instalado. Configure o caminho em Configurações › Emuladores se ele não for achado sozinho. O jogo, as chaves e o firmware são de cada um; o Capivarii não fornece nada disso.
- A **mesma versão** do Mario Kart 8 Deluxe (e da atualização) nos dois PCs. Com versões diferentes o modo local sem fio não acha a sala.
- O **mesmo build do Eden** nos dois PCs. O servidor de sala recusa versões diferentes.
- Uma conta do Tailscale **para cada pessoa**. Nunca usem a mesma conta.

## 1. Tailscale nos dois PCs

1. Abra o Capivarii e clique na pílula **Online** (canto de baixo, à esquerda). Ou vá em Configurações › Online.
2. Se aparecer "O Tailscale não está instalado neste PC", clique em **Instalar o Tailscale** e depois em **Instalar**.
   - O Capivarii baixa o instalador oficial de `pkgs.tailscale.com`.
   - Ele confere a assinatura (precisa ser da Tailscale Inc.). Se a assinatura falhar, nada é instalado.
   - O Windows pede permissão de administrador (UAC). Aceite.
3. Clique em **Entrar no Tailscale**. O navegador abre: entre com a **sua** conta. Ao terminar, o Capivarii mostra **Conectado** sozinho, com o IP `100.x.y.z`.
4. Se o Windows perguntar se o Capivarii pode usar a rede, clique em **Permitir acesso**.

**Esperado:** a pílula mostra "Capivarii online". Com o Tailscale já instalado e logado, isso aparece sozinho ao abrir o app.

## 2. Pôr os dois na mesma rede

Escolha **um** dos modos:

- **Rede Capivarias**: os dois na mesma rede (tailnet). Serve para qualquer emulador.
- **Sala aberta**: o Anfitrião compartilha só o PC dele. O Convidado não vira usuário da rede. Serve para Eden, Azahar e Dolphin.

### Pelo Capivarii (com credencial da API)

1. **Anfitrião**: no painel do Tailscale, em Settings › Keys, crie um **API access token**. Cole em Configurações › Online › Credencial e clique em **Salvar**. O Capivarii mostra a data em que o token expira.
2. **Anfitrião**: clique em **Convidar amigo**, escolha o modo e clique em **Gerar link de convite**. Copie o link.
3. **Convidado**: abra o link e aceite com a conta **dele**.

### Sem credencial

Clique em **Convidar amigo**. O Capivarii mostra os passos para fazer o convite no painel do Tailscale:

- Rede Capivarias: em Users, use **Invite users**.
- Sala aberta: em Machines, abra o menu "…" deste PC e use **Share**.

**Esperado:** em **Amigos**, cada um vê o outro em "No Capivarii", com o nome e "No menu".

No modo Sala aberta, o Anfitrião só vê o Convidado depois que o Capivarii do Convidado fizer a primeira consulta, o que leva poucos segundos. Ele aparece com a etiqueta "Convidado".

## 3. Testar a sala antes de jogar (Anfitrião)

1. Abra Configurações › Online › **Testar minha sala**.
2. **Esperado:** o teste mostra estes itens com ✓:
   - Tailscale conectado (com o IP);
   - servidor de presença respondendo em `100.x.y.z:47860`;
   - sala de teste aberta;
   - a sala respondeu em `100.x.y.z:24872` (UDP).

   Esse teste roda dentro do próprio PC, então não prova que o Firewall do Windows deixa o amigo entrar. Isso é conferido no passo 4.

Se o teste disser que o Eden não traz o servidor de sala, o Capivarii usa o caminho manual: Multiplayer › Criar sala, com os valores mostrados para copiar.

## 4. Jogar

### Anfitrião

1. Na Biblioteca, abra **Mario Kart 8 Deluxe** e clique em **Hospedar**.
2. Escolha o modo e clique em **Abrir sala**. O Eden precisa estar **fechado** antes disso.
3. O Capivarii faz sozinho:
   - abre a sala do Eden no IP do Tailscale (porta 24872 UDP, sala privada);
   - preenche o "Conectar diretamente" do Eden;
   - abre o jogo.
4. No Eden, clique em **Multiplayer › Conectar diretamente › Conectar**. Os campos já vêm preenchidos.
5. Se o Windows perguntar sobre o Eden na rede, clique em **Permitir acesso**.

### Convidado

1. Em **Amigos** ou **Sessões**, a sala do Anfitrião aparece com "Sala no ar". Clique em **Entrar**. O Eden precisa estar fechado.
2. O Capivarii acha o seu Mario Kart 8 Deluxe pelo ID do jogo (ou pelo nome). Se não achar, ele pede o arquivo.
3. O Capivarii preenche o "Conectar diretamente" com o IP do Anfitrião e abre o jogo.
4. No Eden, clique em **Multiplayer › Conectar diretamente › Conectar**.

Se a opção experimental "Entrar na sala automaticamente (eden-cli)" estiver ligada e o seu Eden trouxer o `eden-cli.exe`, o Capivarii abre o eden-cli já dentro da sala. Nesse caso não há o passo 4.

### No jogo

1. Os dois entram em **Jogo local sem fio** (Wireless Play / Local Play) no Mario Kart.
2. Um cria o grupo e o outro entra.

**Esperado:**

- em **Sessões**, o Anfitrião vê a lista "Na sala" com os dois nomes;
- o Convidado vê "Você está na sala de …";
- a corrida começa com os dois.

## 5. Sair

- **Convidado**: em Sessões, clique em **Sair**. O Eden fecha e a sala some da tela dele.
- **Anfitrião**: clique em **Encerrar sala**. O servidor de sala para e a sala some dos amigos em alguns segundos.

## 6. Conferências de segurança

- Em outro PC da mesma rede local (sem Tailscale), abra `http://<IP-da-rede-local-do-Anfitrião>:47860/capivarii/v1/presence`. **Esperado:** não conecta. O servidor de presença só escuta no IP `100.x` do Tailscale.
- Nenhuma conexão para `emufii.xyz` ou `emufii.eu` deve aparecer em lugar nenhum.
- A credencial da API nunca aparece na tela depois de salva. Ela fica criptografada em `%APPDATA%\Capivarii\tailscale-api-credential.json`.

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| "O serviço do Tailscale não está rodando" | Clique em **Abrir o Tailscale** ou reinicie o PC. |
| O amigo aparece como "Tailscale online, Capivarii fechado" | O Capivarii dele está fechado, ou o Firewall bloqueou o Capivarii. Permita o Capivarii nas redes do Windows. |
| O Convidado não entra na sala | Confira no Anfitrião se o Firewall permitiu o Eden. Rode **Testar minha sala**. Confira se os dois usam o mesmo build do Eden. |
| "Feche o Eden antes" | O Capivarii precisa do Eden fechado para preencher a configuração e abrir o jogo. |
| A sala do Eden abre, mas o Mario Kart não acha o grupo | Usem a mesma versão do jogo e da atualização. |
| A credencial parou de funcionar | Tokens da API do Tailscale expiram (de 1 a 90 dias). Crie outro e salve de novo. |

## Para desenvolvedores: amigo falso

O build de desenvolvimento tem um amigo falso que tem presença, um jogo e uma sala aberta.

```powershell
npm run pack:dev
$env:CAPIVARII_FAKE_PEER = '1'
$env:CAPIVARII_USER_DATA = "$env:TEMP\capivarii-dev"
.\release-dev\win-unpacked\Capivarii.exe
```

Nos builds de release (`npm run dist:win`) o modo falso não existe. O código é removido na compilação (`__CAPIVARII_DEV__ = false`), e a variável de ambiente não tem efeito.

Para testar a trava do servidor de presença e o editor de configuração do Eden, rode `npm run test:online`.
