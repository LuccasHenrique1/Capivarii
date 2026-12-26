// Getting online without ever seeing Tailscale (docs/design-squad/SquadConvite.dc.html): the friend's first time, the
// owner's credential, and "Convidar amigo novo".
import type { OnlineView } from '../../../shared/onlineTypes.js';
import { registerTranslations, t } from '../i18n.js';
import { esc } from '../html.js';
import { sfx } from '../sfx.js';
import { toast } from '../toast.js';
import { openModal, type ModalHandle } from '../dialogs.js';
import { errText } from './OnlineUi.js';
import { connected, getOnline, mountLive, onlineApi } from './onlineStore.js';

registerTranslations({
  'pt-BR': {
    st_title: 'Preparando o online',
    st_install: 'Instalar o Tailscale',
    st_install_sub: 'Feito pelo app, sem janelas',
    st_install_dl: 'Baixando… {percent}%',
    st_installing: 'Instalando…',
    st_login: 'Entrar com a sua conta',
    st_login_sub: 'Google, Microsoft ou GitHub',
    st_login_wait: 'Termine no navegador e volte para cá',
    st_accept: 'Aceitar o convite de {name}',
    st_accept_none: 'Usar o convite de um amigo',
    st_accept_sub: 'O Capivarii abre a página: clique em Accept',
    st_accept_many: '{n} de {total} PCs aceitos',
    st_accept_member: 'Entre com a sua conta e clique em Accept',
    st_net: 'Ligar este PC à rede de {name}',
    st_net_sub: 'Automático quando você voltar para cá',
    st_squad: 'Entrar no squad',
    st_squad_sub: 'Pronto para jogar',
    st_only: 'É o único passo fora do app: abre o navegador, e o Capivarii continua sozinho. Ninguém precisa abrir o painel do Tailscale.',
    st_btn_install: 'Instalar',
    st_btn_accept: 'Abrir o convite',
    st_btn_again: 'Abrir de novo',
    st_btn_done: 'Já aceitei',
    st_btn_ready: 'Jogar',
    st_btn_start: 'Ligar o Tailscale',
    st_code: 'Cole aqui o código do convite',
    st_code_use: 'Usar convite',
    st_code_no: 'Sem convite? Peça o código para quem cuida da rede.',
    st_drop: 'Usar outro convite',
    st_firewall: 'Se o Windows perguntar sobre a rede, clique em "Permitir acesso". Sem isso seus amigos não veem você.',

    nf_title: 'Convidar amigo novo',
    nf_name: 'Nome do amigo',
    nf_member: 'Membro',
    nf_member_sub: 'Joga e pode hospedar · {n} de {max} vagas',
    nf_member_full: 'As {max} vagas estão ocupadas',
    nf_guest: 'Convidado',
    nf_guest_sub: 'Joga e pode liderar · sem limite',
    nf_make: 'Criar convite',
    nf_making: 'Criando…',
    nf_ready: 'Convite de {name} pronto',
    nf_ready_sub: 'Mande esta mensagem. O código vale para uma pessoa só.',
    nf_copy: 'Copiar convite',
    nf_copied: 'Convite copiado.',
    nf_message: 'Bora jogar no Capivarii!\n1. Baixe: {url}\n2. Abra o app, vá em Amigos e cole este código:\n{code}',
    nf_not_owner: 'Quem convida é quem cuida da rede. Se é você, cole a credencial uma vez e pronto.',
    nf_owner_btn: 'Eu cuido da rede',
    nf_have_code: 'Tenho um convite',

    ow_title: 'Cuidar da rede',
    ow_sub: 'Uma vez só: com esta credencial, o Capivarii cria os convites por você.',
    ow_1: 'Abra a página de chaves e entre com a conta dona da rede.',
    ow_2: 'Em "API access tokens", clique em "Generate access token". Em validade, deixe 90 dias.',
    ow_3: 'Copie o código que começa com tskey-api- e cole aqui.',
    ow_open: 'Abrir a página de chaves',
    ow_save: 'Salvar',
    ow_note: 'Fica criptografada neste PC pelo Windows. O Tailscale não deixa passar de 90 dias: depois, é só colar outra.',
    ow_done: 'Pronto. Agora você pode convidar.',

    'online_err_other-network': 'Essa credencial é de outra rede. Use a conta dona da rede deste PC.',
    'online_err_no-seat': 'As vagas de membro acabaram. Convide como convidado.',
    'online_err_bad-invite': 'Esse código não é um convite do Capivarii.',
  },
  en: {
    st_title: 'Getting online',
    st_install: 'Install Tailscale',
    st_install_sub: 'Done by the app, no windows',
    st_install_dl: 'Downloading… {percent}%',
    st_installing: 'Installing…',
    st_login: 'Sign in with your account',
    st_login_sub: 'Google, Microsoft or GitHub',
    st_login_wait: 'Finish in the browser and come back',
    st_accept: "Accept {name}'s invitation",
    st_accept_none: "Use a friend's invitation",
    st_accept_sub: 'Capivarii opens the page: click Accept',
    st_accept_many: '{n} of {total} PCs accepted',
    st_accept_member: 'Sign in with your account and click Accept',
    st_net: "Connect this PC to {name}'s network",
    st_net_sub: 'By itself when you come back here',
    st_squad: 'Join the squad',
    st_squad_sub: 'Ready to play',
    st_only: 'It is the only step outside the app: the browser opens, and Capivarii goes on by itself. Nobody needs the Tailscale panel.',
    st_btn_install: 'Install',
    st_btn_accept: 'Open the invitation',
    st_btn_again: 'Open again',
    st_btn_done: 'I accepted it',
    st_btn_ready: 'Play',
    st_btn_start: 'Turn Tailscale on',
    st_code: 'Paste the invitation code here',
    st_code_use: 'Use invitation',
    st_code_no: 'No invitation? Ask whoever runs the network for a code.',
    st_drop: 'Use another invitation',
    st_firewall: 'If Windows asks about the network, click "Allow access". Without it your friends cannot see you.',

    nf_title: 'Invite a new friend',
    nf_name: "Friend's name",
    nf_member: 'Member',
    nf_member_sub: 'Plays and can host · {n} of {max} places',
    nf_member_full: 'All {max} places are taken',
    nf_guest: 'Guest',
    nf_guest_sub: 'Plays and can lead · no limit',
    nf_make: 'Create invitation',
    nf_making: 'Creating…',
    nf_ready: "{name}'s invitation is ready",
    nf_ready_sub: 'Send this message. The code works for one person.',
    nf_copy: 'Copy invitation',
    nf_copied: 'Invitation copied.',
    nf_message: "Let's play on Capivarii!\n1. Download: {url}\n2. Open the app, go to Friends and paste this code:\n{code}",
    nf_not_owner: 'Whoever runs the network sends the invitations. If that is you, paste the credential once and you are set.',
    nf_owner_btn: 'I run the network',
    nf_have_code: 'I have an invitation',

    ow_title: 'Run the network',
    ow_sub: 'Just once: with this credential, Capivarii creates the invitations for you.',
    ow_1: 'Open the keys page and sign in with the account that owns the network.',
    ow_2: 'Under "API access tokens", click "Generate access token". Keep 90 days.',
    ow_3: 'Copy the code that starts with tskey-api- and paste it here.',
    ow_open: 'Open the keys page',
    ow_save: 'Save',
    ow_note: 'Windows keeps it encrypted on this PC. Tailscale allows 90 days at most: after that, paste a new one.',
    ow_done: 'Done. You can invite now.',

    'online_err_other-network': "That credential is from another network. Use the account that owns this PC's network.",
    'online_err_no-seat': 'No member places left. Invite as a guest.',
    'online_err_bad-invite': 'That code is not a Capivarii invitation.',
  },
});

const linux = navigator.userAgent.includes('Linux');
if (linux)
  registerTranslations({
    'pt-BR': {
      st_install_sub: 'Cole este comando num terminal. O app continua sozinho.',
      st_btn_install: 'Copiar comando',
      st_only: 'Entrar na conta é o único passo no navegador: o Capivarii continua sozinho. Ninguém precisa abrir o painel do Tailscale.',
      st_copied: 'Comando copiado. Cole num terminal.',
      ow_note: 'Fica no chaveiro do sistema, neste PC. O Tailscale não deixa passar de 90 dias: depois, é só colar outra.',
    },
    en: {
      st_install_sub: 'Paste this command in a terminal. The app goes on by itself.',
      st_btn_install: 'Copy command',
      st_only: 'Signing in is the only step in the browser: Capivarii goes on by itself. Nobody needs the Tailscale panel.',
      st_copied: 'Command copied. Paste it in a terminal.',
      ow_note: "It stays in this PC's system keyring. Tailscale allows 90 days at most: after that, paste a new one.",
    },
  });

const DOWNLOAD = 'https://github.com/LuccasHenrique1/Capivarii/releases/latest';
export const inviteMessage = (code: string) => t('nf_message', { url: DOWNLOAD, code });
export async function copyInvite(code: string) {
  await navigator.clipboard.writeText(inviteMessage(code));
  sfx.play('confirm');
  toast(t('nf_copied'), 'success', 2000);
}

const button = (act: string, text: string, cls = '') => `<button class="sq-btn ${cls}" data-act="${act}">${esc(text)}</button>`;

// ------------------------------------------------------------------ first time

function setupHtml(v: OnlineView | null, another: boolean): string {
  const stage = v?.tailscale.stage || 'checking';
  const ts = v?.tailscale;
  const join = v?.join || null;
  const member = join?.kind === 'member';
  const on = connected(v);
  const installed = !['checking', 'not-installed', 'downloading', 'installing'].includes(stage) && !(stage === 'error' && ts?.errorCode?.startsWith('install'));
  const friends = !another && !!v?.friends.some((f) => !f.mine);
  const accepted = join ? join.done : friends;
  const loginSub = stage === 'logging-in' ? t('st_login_wait') : on && ts?.account ? ts.account : t('st_login_sub');
  const steps: { title: string; sub: string; done: boolean }[] = [
    { title: t('st_install'), sub: stage === 'downloading' ? t('st_install_dl', { percent: ts?.progress ?? 0 }) : stage === 'installing' ? t('st_installing') : installed && linux ? 'OK' : t('st_install_sub'), done: installed },
    ...(member
      ? [
          { title: t('st_accept', { name: join!.from }), sub: t('st_accept_member'), done: join!.done || stage === 'logging-in' },
          { title: t('st_net', { name: join!.from }), sub: stage === 'logging-in' ? t('st_login_wait') : t('st_net_sub'), done: join!.done },
        ]
      : [
          { title: t('st_login'), sub: loginSub, done: on },
          { title: join ? t('st_accept', { name: join.from }) : t('st_accept_none'), sub: join && join.links > 1 ? t('st_accept_many', { n: join.accepted, total: join.links }) : t('st_accept_sub'), done: on && accepted },
        ]),
    { title: t('st_squad'), sub: t('st_squad_sub'), done: on && accepted },
  ];
  const current = steps.findIndex((s) => !s.done);
  const list = steps
    .map((s, i) => `<div class="st-step ${s.done ? 'done' : i === current ? 'now' : ''}"><span>${s.done ? '✓' : i + 1}</span><div><strong>${esc(s.title)}</strong><small>${esc(s.sub)}</small></div></div>`)
    .join('');

  let actions = '';
  if (!installed && ts?.command) actions = button('copy-command', t('st_btn_install'), 'sky');
  else if (!installed) actions = ['downloading', 'installing', 'checking'].includes(stage) ? '' : button('install', t('st_btn_install'), 'sky');
  else if (current < 0) actions = button('ready', t('st_btn_ready'), 'main');
  else if (stage === 'daemon-down') actions = button('start', t('st_btn_start'), 'sky');
  else if (stage === 'logging-in') actions = button('login-again', t('st_btn_again'));
  else if (member) actions = join!.opened ? `${button('accept', t('st_btn_again'))}${button('accepted', t('st_btn_done'), 'sky')}` : button('accept', t('st_btn_accept'), 'sky');
  else if (!on) actions = button('login', t('st_login'), 'sky');
  else if (join) actions = button('accept', t(join.opened ? 'st_btn_again' : 'st_btn_accept'), 'sky');
  // From the first moment: the message that comes with the code says to paste it here, and a member who pastes it
  // first signs in only once.
  const askCode = !join && !(on && accepted) && stage !== 'logging-in';
  const err = ts?.errorCode ? `<p class="st-err">${esc(t(`ts_err_${ts.errorCode}`) === `ts_err_${ts.errorCode}` ? t('ol_wiz_error') : t(`ts_err_${ts.errorCode}`))}</p>` : '';
  return `<h2 class="sq-h">${esc(t('st_title'))}</h2>${list}${err}
    ${!installed && ts?.command ? `<pre class="nf-msg selectable">${esc(ts.command)}</pre>` : ''}
    ${stage === 'downloading' ? `<div class="sq-bar"><span style="width:${ts?.progress ?? 0}%"></span></div>` : ''}
    ${
      askCode
        ? `<div class="st-code"><input class="cloud-input" id="stCode" placeholder="${esc(t('st_code'))}" aria-label="${esc(t('st_code'))}" spellcheck="false" autocomplete="off">${button('use', t('st_code_use'), 'main')}</div>
           ${on ? `<small>${esc(t('st_code_no'))}</small>` : ''}`
        : ''
    }
    ${actions ? `<div class="sq-row st-actions">${actions}</div>` : ''}
    ${v?.firewallNoticePending && !linux ? `<small>${esc(t('st_firewall'))}</small>` : ''}
    ${current >= 0 ? `<small>${esc(t('st_only'))}</small>` : ''}
    ${join && !join.done ? button('drop', t('st_drop'), 'ghost') : ''}`;
}

export async function useCode(text: string): Promise<boolean> {
  const res = await onlineApi().useInvite(text);
  if (!res?.ok) toast(errText(res?.code || 'unexpected'), 'error', 4000);
  else sfx.play('confirm');
  return !!res?.ok;
}

let setupModal: ModalHandle | null = null;

/** `another`: already online with friends, but here to use one more invitation. */
export function openSetup(another = false) {
  if (setupModal) return;
  let off = () => {};
  const modal = openModal(`<div class="st"></div>`, {
    width: 460,
    label: t('st_title'),
    onClose: () => {
      off();
      setupModal = null;
    },
  });
  setupModal = modal;
  modal.window.classList.add('sq-dialog');
  const host = modal.window.querySelector<HTMLElement>('.st')!;
  let last = '';
  off = mountLive(host, (v) => {
    const html = setupHtml(v, another);
    if (html === last) return;
    last = html;
    const typed = host.querySelector<HTMLInputElement>('#stCode')?.value || '';
    const had = document.activeElement?.id === 'stCode';
    host.innerHTML = html;
    const input = host.querySelector<HTMLInputElement>('#stCode');
    if (input && typed) input.value = typed;
    if (input && had) input.focus();
  });
  const api = onlineApi();
  host.addEventListener('click', async (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (!a) return;
    sfx.synth('enter');
    let res: any = null;
    if (a === 'install') res = await api.installTailscale();
    else if (a === 'copy-command') {
      await navigator.clipboard.writeText(getOnline()?.tailscale.command || '');
      toast(t('st_copied'), 'success', 3000);
    } else if (a === 'start') res = await api.openTailscaleApp();
    else if (a === 'login') res = await api.login();
    else if (a === 'login-again') api.openLoginAgain();
    else if (a === 'accept') res = await api.openInvite();
    else if (a === 'accepted') res = connected(getOnline()) ? await api.joinOtherNetwork() : await api.login();
    else if (a === 'drop') await api.dropInvite();
    else if (a === 'use') await useCode(host.querySelector<HTMLInputElement>('#stCode')?.value || '');
    else if (a === 'ready') {
      await api.dropInvite();
      await api.dismissFirewallNotice();
      modal.close();
    }
    if (res && !res.ok && res.code) {
      const key = `ts_err_${res.code}`;
      toast(t(key) === key ? errText(res.code) : t(key), 'error');
    }
  });
}

// ------------------------------------------------------------------ the owner

export function openOwner(then?: () => void) {
  const modal = openModal(
    `<h2 class="sq-h">${esc(t('ow_title'))}</h2><p>${esc(t('ow_sub'))}</p>
     ${[1, 2, 3].map((n) => `<div class="st-step"><span>${n}</span><div>${esc(t(`ow_${n}`))}</div></div>`).join('')}
     <button class="sq-btn sky" data-act="open" data-autofocus>${esc(t('ow_open'))}</button>
     <div class="st-code"><input type="password" class="cloud-input" id="owKey" placeholder="tskey-api-…" aria-label="tskey-api" autocomplete="off" spellcheck="false" maxlength="200">
     <button class="sq-btn main" data-act="save">${esc(t('ow_save'))}</button></div><small>${esc(t('ow_note'))}</small>`,
    { width: 480, label: t('ow_title') }
  );
  modal.window.classList.add('sq-dialog');
  const input = modal.window.querySelector<HTMLInputElement>('#owKey')!;
  const save = modal.window.querySelector<HTMLButtonElement>('[data-act="save"]')!;
  modal.window.querySelector('[data-act="open"]')!.addEventListener('click', () => onlineApi().openAdmin('keys'));
  const go = async () => {
    const value = input.value.trim();
    if (!value) return;
    input.value = '';
    save.disabled = true;
    const res = await onlineApi().saveCredential(value);
    save.disabled = false;
    if (!res?.ok) return void toast(errText(res?.code || 'api', res?.detail), 'error');
    sfx.play('confirm');
    toast(t('ow_done'), 'success', 3000);
    modal.close();
    then?.();
  };
  save.addEventListener('click', go);
  input.addEventListener('keydown', (e) => e.key === 'Enter' && void go());
}

// ------------------------------------------------------------------ "Convidar amigo novo"

export function openNewFriend() {
  const v = getOnline();
  if (!connected(v)) return openSetup();
  if (!v!.credential.saved) {
    const modal = openModal(`<h2 class="sq-h">${esc(t('nf_title'))}</h2><p>${esc(t('nf_not_owner'))}</p><div class="sq-row"><button class="sq-btn" data-act="no" data-autofocus>${esc(t('nf_have_code'))}</button><button class="sq-btn main" data-act="own">${esc(t('nf_owner_btn'))}</button></div>`, { width: 440, label: t('nf_title') });
    modal.window.classList.add('sq-dialog');
    modal.window.querySelector('[data-act="no"]')!.addEventListener('click', () => {
      modal.close();
      openSetup(true);
    });
    modal.window.querySelector('[data-act="own"]')!.addEventListener('click', () => {
      modal.close();
      openOwner(openNewFriend);
    });
    return;
  }
  const { members, pending, limit } = v!.team;
  const full = members + pending >= limit;
  let kind: 'member' | 'guest' = full ? 'guest' : 'member';
  const modal = openModal(`<div class="st"></div>`, { width: 480, label: t('nf_title') });
  modal.window.classList.add('sq-dialog');
  const host = modal.window.querySelector<HTMLElement>('.st')!;
  const pick = (k: 'member' | 'guest', title: string, sub: string, off = false) =>
    `<button class="nf-kind ${kind === k ? 'on' : ''}" role="radio" aria-checked="${kind === k}" data-kind="${k}" ${off ? 'disabled' : ''}><strong>${esc(title)}</strong><span>${esc(sub)}</span></button>`;
  host.innerHTML = `<h2 class="sq-h">${esc(t('nf_title'))}</h2>
    <input class="cloud-input" id="nfName" maxlength="32" placeholder="${esc(t('nf_name'))}" aria-label="${esc(t('nf_name'))}" data-autofocus>
    <div class="nf-kinds" role="radiogroup">${pick('member', t('nf_member'), full ? t('nf_member_full', { max: limit }) : t('nf_member_sub', { n: members + pending, max: limit }), full)}${pick('guest', t('nf_guest'), t('nf_guest_sub'))}</div>
    <button class="sq-btn main" data-act="make">${esc(t('nf_make'))}</button>`;
  host.addEventListener('click', async (e) => {
    const el = e.target as HTMLElement;
    const k = el.closest<HTMLElement>('[data-kind]')?.dataset.kind;
    if (k) {
      kind = k as typeof kind;
      host.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) => {
        b.classList.toggle('on', b.dataset.kind === kind);
        b.setAttribute('aria-checked', String(b.dataset.kind === kind));
      });
      return;
    }
    const make = el.closest<HTMLButtonElement>('[data-act="make"]');
    if (!make) return;
    const name = host.querySelector<HTMLInputElement>('#nfName')!.value.trim() || t('nf_guest');
    make.disabled = true;
    make.textContent = t('nf_making');
    const res = await onlineApi().createInvite(name, kind);
    if (!res?.ok) {
      make.disabled = false;
      make.textContent = t('nf_make');
      return void toast(errText(res?.code || 'api', res?.detail), 'error');
    }
    sfx.play('confirm');
    host.innerHTML = `<h2 class="sq-h">${esc(t('nf_ready', { name }))}</h2><p>${esc(t('nf_ready_sub'))}</p><pre class="nf-msg selectable">${esc(inviteMessage(res.code))}</pre><button class="sq-btn main" data-copy-invite>${esc(t('nf_copy'))}</button>`;
    host.querySelector<HTMLElement>('[data-copy-invite]')!.addEventListener('click', () => copyInvite(res.code));
    host.querySelector<HTMLElement>('[data-copy-invite]')!.focus();
  });
}
