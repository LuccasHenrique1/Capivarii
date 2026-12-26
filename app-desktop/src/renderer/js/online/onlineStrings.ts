// Strings for Capivarii online (Tailscale). Registered into the main i18n tables at startup.
import { registerTranslations } from '../i18n.js';

const ptBR: Record<string, string> = {
  // Rail pill and status
  ol_pill_online: 'Capivarii online',
  ol_pill_friends_one: '{count} amigo online',
  ol_pill_friends_other: '{count} amigos online',
  ol_pill_no_friends: 'Nenhum amigo online',
  ol_pill_offline: 'Tailscale não conectado',
  ol_pill_checking: 'Verificando o Tailscale…',
  ol_pill_tooltip_on: 'Conectado ao Tailscale. Clique para ver os amigos.',
  ol_pill_tooltip_off: 'Clique para conectar ao Tailscale',
  ol_presence_online: 'Online no Capivarii',
  ol_profile_sub: 'O que seus amigos veem',
  ol_profile_hint: 'Seus amigos do Tailscale veem este nome e esta foto, e o jogo que você está jogando (dá para esconder o jogo em Configurações › Online).',
  ol_settings_nav: 'Online',

  // Wizard
  ol_net_title: 'Trocar de rede do Tailscale',
  ol_net_body: 'Você e seus amigos só se veem quando os PCs estão na mesma rede. Este PC usa uma rede por vez.',
  ol_net_current: 'em uso',
  ol_net_use: 'Usar esta',
  ol_net_other_title: 'Entrar na rede de um amigo',
  ol_net_other_body: 'Aceite primeiro o convite dele. Depois entre com a SUA conta e, quando a página pedir, escolha a rede (tailnet) do seu amigo. A rede atual continua salva aqui.',
  ol_net_other_btn: 'Entrar em outra rede',
  ol_net_moved: 'Agora você está na rede {name}.',
  ol_net_same: 'Você continuou na rede {name}. Tente de novo e escolha a rede do seu amigo na página do Tailscale.',
  ts_err_busy: 'Espere a ação anterior terminar.',
  'ts_err_in-room': 'Saia da sala antes de trocar de rede.',
  ts_err_network: 'Não consegui trocar de rede. Tente de novo.',
  ol_wiz_error: 'Algo deu errado com o Tailscale.',

  // Tailscale error codes
  ts_err_status: 'Não consegui ler o estado do Tailscale.',
  ts_err_login: 'O login no Tailscale não começou.',
  'ts_err_install-download': 'Não consegui baixar o instalador do Tailscale.',
  'ts_err_install-signature': 'A assinatura do instalador não confere com a Tailscale Inc. Por segurança, nada foi instalado.',
  'ts_err_install-uac-cancelled': 'A permissão de administrador foi negada, então o Tailscale não foi instalado.',
  'ts_err_install-msi': 'O instalador do Tailscale falhou.',
  'ts_err_install-platform': 'A instalação automática só existe no Windows.',
  'ts_err_daemon-down': 'O serviço do Tailscale não está rodando.',
  'ts_err_root-canceled': 'A permissão de administrador não foi dada, então nada mudou.',
  'ts_err_root-no-window': 'Este sistema não abriu a janela de senha. Num terminal: sudo systemctl enable --now tailscaled && sudo tailscale set --operator=$USER',
  'ts_err_root-failed': 'O sistema recusou o comando do Tailscale.',
  'ts_err_machine-auth': 'Este PC precisa ser aprovado no painel do Tailscale.',

  // Modes

  // Friends
  auto_eden_room_prefilled: 'Preencheu o "Criar sala" do Eden (nome {name}, porta {port}, não listada).',

  // Sessions

  // Host / join

  // Room steps (from the main process)
  auto_room_started: 'Abriu a sala do Eden em {ip}:{port} (privada, só sua rede vê).',
  auto_eden_prefilled: 'Preencheu o "Conectar diretamente" do Eden com {ip}:{port} e o apelido {nick}.',
  auto_eden_cli_join: 'Abriu {title} no eden-cli já entrando na sala.',
  auto_game_launched: 'Abriu {title}.',
  auto_ppsspp: 'Configurou o ad hoc do PPSSPP para o servidor {ip}.',
  step_eden_create_room: 'Esta versão do Eden não traz o servidor de sala. No Eden: Multiplayer › Criar sala, confira os valores abaixo (já vêm preenchidos), deixe o tipo como Não listada e clique em Hospedar sala.',
  step_eden_direct_connect_host: 'No Eden: Multiplayer › Conectar diretamente › Conectar. Os campos já estão preenchidos com a sua sala.',
  step_eden_direct_connect_guest: 'No Eden: Multiplayer › Conectar diretamente › Conectar. Os campos já estão preenchidos com a sala do anfitrião.',
  step_same_version: 'Use a mesma versão do jogo (e de atualização) do anfitrião, senão o modo local sem fio não encontra a sala.',
  step_ppsspp: 'No jogo, entre no modo multijogador ad hoc normalmente.',
  step_azahar_host: "No Azahar: Multiplayer › Criar sala. Já está tudo preenchido: só clique em Hospedar sala.",
  step_azahar_guest: "No Azahar: Multiplayer › Conectar diretamente à sala. Já está tudo preenchido: só clique em Conectar.",
  step_dolphin_host: "No Dolphin: Ferramentas › Iniciar NetPlay › Hospedar. A porta e a conexão já estão preenchidas: só escolha o jogo e clique em Hospedar.",
  step_dolphin_guest: "No Dolphin: Ferramentas › Iniciar NetPlay › Conectar. O IP e a porta já estão preenchidos: só clique em Conectar.",
  step_melonds_host: 'No melonDS: Multiplayer › Hospedar jogo LAN, depois abra o jogo.',
  step_melonds_guest: 'No melonDS: Multiplayer › Entrar em jogo LAN, digite o IP abaixo, depois abra o jogo.',
  copy_ip: 'IP',
  copy_port: 'Porta',
  copy_nickname: 'Apelido',
  copy_room_name: 'Nome da sala',
  ol_copy: 'Copiar',
  ol_copied: 'Copiado',

  // Errors from host/join
  'online_err_console-unsupported': 'Este console não tem online no Capivarii.',
  'online_err_sala-unsupported': 'Este emulador não funciona em Sala aberta. Use a Rede Capivarias.',
  'online_err_rom-missing': 'O arquivo do jogo não foi encontrado.',
  'online_err_not-connected': 'Conecte o Tailscale primeiro.',
  'online_err_eden-not-found': 'Não encontrei o Eden. Instale o Eden ou escolha o eden.exe em Configurações › Emuladores.',
  'online_err_eden-open': 'Feche o Eden antes: o Capivarii precisa preencher a configuração de multiplayer e abrir o jogo.',
  'online_err_room-start-failed': 'O servidor de sala do Eden não abriu.',
  'online_err_launch-failed': 'Não consegui abrir o jogo.',
  'online_err_room-gone': 'Essa sala não está mais aberta.',
  'online_err_wrong-console': 'O jogo escolhido é de outro console.',
  'online_err_busy': 'Espere a ação anterior terminar.',
  'online_err_unexpected': 'Algo deu errado.',
  'online_err_bad-request': 'Pedido inválido.',
  'online_err_reboot-required': 'O Tailscale foi instalado. Reinicie o Windows para terminar.',
  'online_err_no-credential': 'Salve uma credencial da API do Tailscale primeiro.',
  online_err_invalid: 'Isso não parece um token da API do Tailscale (tskey-api-…).',
  online_err_rejected: 'O Tailscale recusou essa credencial.',
  online_err_expired: 'Essa credencial expirou ou foi revogada.',
  online_err_network: 'Não consegui falar com a API do Tailscale.',
  online_err_api: 'A API do Tailscale respondeu com erro.',
  online_err_encryption: 'A criptografia do Windows (safeStorage) não está disponível neste PC.',
  'online_err_no-device': 'Este PC ainda não está numa rede do Tailscale.',

  // Invites & credential
  ol_cred_remove: 'Remover',
  ol_cred_removed: 'Credencial removida.',

  // Test room
  test_tailscale: 'Tailscale conectado ({ip})',
  test_presence: 'Servidor de presença responde em {ip}:47860 ({ms} ms)',
  test_eden_missing: 'Eden não encontrado (instale ou escolha o eden.exe em Emuladores)',
  test_room_unsupported: 'Esta versão do Eden não inclui o servidor de sala (eden-room ou --room)',
  test_room_started: 'Sala de teste aberta em {ip}:{port}',
  test_room_reused: 'Usando a sala que você já está hospedando em {ip}:{port}',
  test_room_failed: 'A sala de teste não abriu',
  test_room_answered: 'A sala respondeu em {ip}:{port} (UDP) em {ms} ms',
  test_room_silent: 'A sala não respondeu em {ip}:{port}',
  test_firewall_note: 'Este teste roda dentro do seu PC. Se um amigo não conseguir entrar, confira se o Windows permitiu o Eden e o Capivarii no Firewall.',

  // Eden option
  ol_privacy_title: 'Privacidade',
};

const en: Record<string, string> = {
  ol_pill_online: 'Capivarii online',
  ol_pill_friends_one: '{count} friend online',
  ol_pill_friends_other: '{count} friends online',
  ol_pill_no_friends: 'No friends online',
  ol_pill_offline: 'Tailscale not connected',
  ol_pill_checking: 'Checking Tailscale…',
  ol_pill_tooltip_on: 'Connected to Tailscale. Click to see your friends.',
  ol_pill_tooltip_off: 'Click to connect to Tailscale',
  ol_presence_online: 'Online on Capivarii',
  ol_profile_sub: 'What your friends see',
  ol_profile_hint: 'Your Tailscale friends see this name and photo, and the game you are playing (you can hide the game in Settings › Online).',
  ol_settings_nav: 'Online',

  ol_net_title: 'Switch Tailscale network',
  ol_net_body: 'You and your friends only see each other when your PCs are on the same network. This PC uses one network at a time.',
  ol_net_current: 'in use',
  ol_net_use: 'Use this one',
  ol_net_other_title: "Join a friend's network",
  ol_net_other_body: "Accept their invite first. Then sign in with YOUR account and, when the page asks, pick your friend's network (tailnet). The current network stays saved here.",
  ol_net_other_btn: 'Join another network',
  ol_net_moved: 'You are now on the network {name}.',
  ol_net_same: "You are still on the network {name}. Try again and pick your friend's network on the Tailscale page.",
  ts_err_busy: 'Wait for the previous action to finish.',
  'ts_err_in-room': 'Leave the room before switching networks.',
  ts_err_network: 'Could not switch networks. Try again.',
  ol_wiz_error: 'Something went wrong with Tailscale.',

  ts_err_status: 'Could not read the Tailscale state.',
  ts_err_login: 'The Tailscale sign-in did not start.',
  'ts_err_install-download': 'Could not download the Tailscale installer.',
  'ts_err_install-signature': 'The installer signature does not match Tailscale Inc. For safety, nothing was installed.',
  'ts_err_install-uac-cancelled': 'Administrator permission was denied, so Tailscale was not installed.',
  'ts_err_install-msi': 'The Tailscale installer failed.',
  'ts_err_install-platform': 'Automatic install is only available on Windows.',
  'ts_err_daemon-down': 'The Tailscale service is not running.',
  'ts_err_root-canceled': 'Administrator permission was not given, so nothing changed.',
  'ts_err_root-no-window': 'This system did not open its password window. In a terminal: sudo systemctl enable --now tailscaled && sudo tailscale set --operator=$USER',
  'ts_err_root-failed': 'The system refused the Tailscale command.',
  'ts_err_machine-auth': 'This PC needs approval in the Tailscale admin console.',


  auto_eden_room_prefilled: 'Filled in Eden\'s "Create Room" (name {name}, port {port}, unlisted).',



  auto_room_started: 'Opened the Eden room on {ip}:{port} (private, only your network sees it).',
  auto_eden_prefilled: 'Prefilled Eden\'s "Direct Connect" with {ip}:{port} and the nickname {nick}.',
  auto_eden_cli_join: 'Opened {title} in eden-cli, joining the room.',
  auto_game_launched: 'Opened {title}.',
  auto_ppsspp: "Pointed PPSSPP's ad hoc server at {ip}.",
  step_eden_create_room: 'This Eden build has no room server. In Eden: Multiplayer › Create Room, check the values below (already filled in), keep the type as Unlisted and click Host Room.',
  step_eden_direct_connect_host: 'In Eden: Multiplayer › Direct Connect › Connect. The fields are already filled with your room.',
  step_eden_direct_connect_guest: "In Eden: Multiplayer › Direct Connect › Connect. The fields are already filled with the host's room.",
  step_same_version: 'Use the same game version (and update) as the host, or local wireless play will not find the room.',
  step_ppsspp: 'In the game, enter ad hoc multiplayer as usual.',
  step_azahar_host: "In Azahar: Multiplayer › Create Room. Everything is filled in: just click Host Room.",
  step_azahar_guest: "In Azahar: Multiplayer › Direct Connect to Room. Everything is filled in: just click Connect.",
  step_dolphin_host: "In Dolphin: Tools › Start NetPlay › Host. The port and connection are already filled in: just pick the game and click Host.",
  step_dolphin_guest: "In Dolphin: Tools › Start NetPlay › Connect. The IP and port are already filled in: just click Connect.",
  step_melonds_host: 'In melonDS: Multiplayer › Host LAN game, then open the game.',
  step_melonds_guest: 'In melonDS: Multiplayer › Join LAN game, type the IP below, then open the game.',
  copy_ip: 'IP',
  copy_port: 'Port',
  copy_nickname: 'Nickname',
  copy_room_name: 'Room name',
  ol_copy: 'Copy',
  ol_copied: 'Copied',

  'online_err_console-unsupported': 'This console has no online play in Capivarii.',
  'online_err_sala-unsupported': 'This emulator does not work in an Open room. Use the Capivarias Network.',
  'online_err_rom-missing': 'The game file was not found.',
  'online_err_not-connected': 'Connect Tailscale first.',
  'online_err_eden-not-found': 'Eden was not found. Install Eden or pick eden.exe in Settings › Emulators.',
  'online_err_eden-open': 'Close Eden first: Capivarii needs to fill in the multiplayer settings and start the game.',
  'online_err_room-start-failed': "Eden's room server did not start.",
  'online_err_launch-failed': 'Could not start the game.',
  'online_err_room-gone': 'That room is no longer open.',
  'online_err_wrong-console': 'The chosen game is for another console.',
  'online_err_busy': 'Wait for the previous action to finish.',
  'online_err_unexpected': 'Something went wrong.',
  'online_err_bad-request': 'Invalid request.',
  'online_err_reboot-required': 'Tailscale was installed. Restart Windows to finish.',
  'online_err_no-credential': 'Save a Tailscale API credential first.',
  online_err_invalid: 'That does not look like a Tailscale API token (tskey-api-…).',
  online_err_rejected: 'Tailscale rejected this credential.',
  online_err_expired: 'This credential is expired or revoked.',
  online_err_network: 'Could not reach the Tailscale API.',
  online_err_api: 'The Tailscale API returned an error.',
  online_err_encryption: 'Windows encryption (safeStorage) is not available on this PC.',
  'online_err_no-device': 'This PC is not in a Tailscale network yet.',

  ol_cred_remove: 'Remove',
  ol_cred_removed: 'Credential removed.',

  test_tailscale: 'Tailscale connected ({ip})',
  test_presence: 'Presence server answers on {ip}:47860 ({ms} ms)',
  test_eden_missing: 'Eden not found (install it or pick eden.exe in Emulators)',
  test_room_unsupported: 'This Eden build has no room server (eden-room or --room)',
  test_room_started: 'Test room open on {ip}:{port}',
  test_room_reused: 'Using the room you are already hosting on {ip}:{port}',
  test_room_failed: 'The test room did not start',
  test_room_answered: 'The room answered on {ip}:{port} (UDP) in {ms} ms',
  test_room_silent: 'The room did not answer on {ip}:{port}',
  test_firewall_note: 'This test runs inside your PC. If a friend cannot join, check that Windows Firewall allowed Eden and Capivarii.',

  ol_privacy_title: 'Privacy',
};

registerTranslations({ 'pt-BR': ptBR, en });

if (navigator.userAgent.includes('Linux'))
  registerTranslations({
    'pt-BR': {
      'online_err_eden-not-found': 'Não encontrei o Eden. Baixe ou escolha o Eden em Configurações › Emuladores.',
      online_err_encryption: 'Não encontrei o chaveiro do sistema. Instale e ligue o gnome-keyring ou o KWallet para guardar a credencial.',
      test_eden_missing: 'Eden não encontrado (baixe ou escolha o Eden em Emuladores)',
      test_firewall_note: 'Este teste roda dentro do seu PC. Se um amigo não conseguir entrar, confira se o firewall aceita conexões pela interface tailscale0.',
    },
    en: {
      'online_err_eden-not-found': 'Eden was not found. Download or pick Eden in Settings › Emulators.',
      online_err_encryption: 'No system keyring was found. Install and start gnome-keyring or KWallet to keep the credential.',
      test_eden_missing: 'Eden not found (download it or pick it in Emulators)',
      test_firewall_note: 'This test runs inside your PC. If a friend cannot join, check that the firewall accepts connections on the tailscale0 interface.',
    },
  });
