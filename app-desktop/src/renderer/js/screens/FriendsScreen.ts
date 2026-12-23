// Friends (docs/design-squad/Amigos.dc.html): everyone, what they are playing and the one thing to do with each.
import { toggleFloatingPanel } from '../components/FloatingPanel.js';
import type { FriendView, OnlineView } from '../../../shared/onlineTypes.js';
import { registerTranslations, getActiveLanguage, t, tCount } from '../i18n.js';
import { esc } from '../html.js';
import { sfx } from '../sfx.js';
import { store } from '../state.js';
import { icon } from '../home/icons.js';
import { errText, friendName } from '../online/OnlineUi.js';
import { toast } from '../toast.js';
import { connected, getOnline, mountLive, onlineApi } from '../online/onlineStore.js';
import { copyInvite, openNewFriend, openSetup } from '../online/setup.js';
import { getConsoleFriendlyName } from './LibraryScreen.js';
import { getSquad, isLeader, onSquad } from '../squad/store.js';
import { face } from '../squad/parts.js';
import { friendAct, friendState, type FriendAction } from '../squad/friends.js';
import { nav } from '../navigation.js';

registerTranslations({
  'pt-BR': {
    fr_title: 'Amigos',
    fr_count_one: '{count} amigo no Capivarii',
    fr_count_other: '{count} amigos no Capivarii',
    fr_members: 'Membros',
    fr_of: '{n} de {max}',
    fr_members_sub: 'Jogam e podem hospedar',
    fr_guests: 'Convidados',
    fr_guests_n: '{n} · sem limite',
    fr_guests_sub: 'Jogam e podem liderar, mas quem hospeda é um membro',
    fr_new: 'Convidar amigo novo',
    fr_home: 'Início',
    fr_online: 'Online',
    fr_offline_me: 'Fora do ar',
    fr_me_leader: 'Online · líder do squad',
    fr_me_squad: 'Online · no squad',
    fr_profile: 'Perfil',
    fr_search: 'Buscar amigo',
    fr_now: 'Online agora',
    fr_sent: 'Convites enviados',
    fr_off: 'Offline',
    fr_none_now: 'Ninguém com o Capivarii aberto agora.',
    fr_none: 'Nenhum amigo ainda. Mande um convite e ele aparece aqui.',
    fr_no_match: 'Nenhum amigo com esse nome.',
    fr_kind_member: 'MEMBRO',
    fr_kind_guest: 'CONVIDADO',
    fr_call: 'Chamar pro squad',
    fr_called: 'Chamado',
    fr_in: 'No squad',
    fr_ask: 'Pedir para entrar',
    fr_asked: 'Pedido enviado',
    fr_old: 'Desatualizado',
    fr_in_sub: 'No seu squad',
    fr_voted: 'Votou em {game}',
    fr_leads: 'Líder de outro squad',
    fr_squad_of: 'Squad de {name} · {n} de 8',
    fr_sent_at: 'Convite criado {when} · ainda não entrou',
    fr_copy: 'Copiar link de novo',
    fr_cancel: 'Cancelar convite',
    fr_seen: 'visto {when}',
    fr_never: 'nunca visto',
    fr_app_closed: 'Capivarii fechado',
    fr_setup_t: 'Falta pouco para jogar com os amigos',
    fr_setup_b: 'O Capivarii prepara tudo: você só entra com a sua conta uma vez.',
    fr_setup: 'Preparar o online',
  },
  en: {
    fr_title: 'Friends',
    fr_count_one: '{count} friend on Capivarii',
    fr_count_other: '{count} friends on Capivarii',
    fr_members: 'Members',
    fr_of: '{n} of {max}',
    fr_members_sub: 'They play and can host',
    fr_guests: 'Guests',
    fr_guests_n: '{n} · no limit',
    fr_guests_sub: 'They play and can lead, but a member hosts',
    fr_new: 'Invite a new friend',
    fr_home: 'Home',
    fr_online: 'Online',
    fr_offline_me: 'Offline',
    fr_me_leader: 'Online · squad leader',
    fr_me_squad: 'Online · in the squad',
    fr_profile: 'Profile',
    fr_search: 'Search friends',
    fr_now: 'Online now',
    fr_sent: 'Invitations sent',
    fr_off: 'Offline',
    fr_none_now: 'Nobody has Capivarii open right now.',
    fr_none: 'No friends yet. Send an invitation and they show up here.',
    fr_no_match: 'No friend with that name.',
    fr_kind_member: 'MEMBER',
    fr_kind_guest: 'GUEST',
    fr_call: 'Call to the squad',
    fr_called: 'Called',
    fr_in: 'In the squad',
    fr_ask: 'Ask to join',
    fr_asked: 'Request sent',
    fr_old: 'Outdated',
    fr_in_sub: 'In your squad',
    fr_voted: 'Voted for {game}',
    fr_leads: 'Leads another squad',
    fr_squad_of: "{name}'s squad · {n} of 8",
    fr_sent_at: 'Invitation created {when} · not in yet',
    fr_copy: 'Copy link again',
    fr_cancel: 'Cancel invitation',
    fr_seen: 'seen {when}',
    fr_never: 'never seen',
    fr_app_closed: 'Capivarii closed',
    fr_setup_t: 'Almost ready to play with friends',
    fr_setup_b: 'Capivarii gets everything ready: you only sign in once.',
    fr_setup: 'Get online',
  },
});

export function ago(ms: number): string {
  const f = new Intl.RelativeTimeFormat(getActiveLanguage(), { numeric: 'auto' });
  const min = Math.round((ms - Date.now()) / 60000);
  if (min > -60) return f.format(Math.min(0, min), 'minute');
  if (min > -60 * 24) return f.format(Math.round(min / 60), 'hour');
  const days = Math.round(min / 1440);
  if (days > -7) return f.format(days, 'day');
  if (days > -30) return f.format(Math.round(days / 7), 'week');
  return f.format(Math.round(days / 30), 'month');
}

let query = '';

function aside(v: OnlineView | null): string {
  const me = store.get().profile;
  const on = connected(v);
  const friends = (v?.friends || []).filter((f) => !f.mine);
  const guests = friends.filter((f) => f.guest).length;
  const team = v?.team || { members: 0, limit: 6 };
  const s = getSquad()?.state;
  const state = !on ? t('fr_offline_me') : s && s.members.length > 1 ? t(isLeader() ? 'fr_me_leader' : 'fr_me_squad') : t('fr_online');
  return `<div class="fr-head"><strong>${esc(t('fr_title'))}</strong><span>${esc(tCount('fr_count', friends.length))}</span></div>
    <div class="fr-seats">
      <div><strong>${esc(t('fr_members'))}</strong><span>${esc(t('fr_of', { n: team.members, max: team.limit }))}</span></div>
      <div class="fr-bar"><span style="width:${Math.min(100, (team.members / team.limit) * 100)}%"></span></div>
      <small>${esc(t('fr_members_sub'))}</small>
      <div><strong>${esc(t('fr_guests'))}</strong><span>${esc(t('fr_guests_n', { n: guests }))}</span></div>
      <small>${esc(t('fr_guests_sub'))}</small>
    </div>
    <button class="fr-go main" data-fr="new">${icon('users', 24)}<span>${esc(t('fr_new'))}</span><kbd>X</kbd></button>
    <button class="fr-go" data-fr="home">${icon('home', 24)}<span>${esc(t('fr_home'))}</span><kbd>B</kbd></button>
    <div class="fr-gap"></div>
    <div class="fr-me">${face(me.name || '?', 40, { picture: me.avatarDataUrl })}<div><strong>${esc(me.name || '')}</strong><span class="${on ? 'on' : ''}">● ${esc(state)}</span></div>
      <button data-fr="profile">${esc(t('fr_profile'))}</button></div>`;
}

function card(f: FriendView): string {
  const v = getSquad();
  const st = friendState(f, v);
  const doc = f.presence!;
  let status = st.status;
  let sub = '';
  if (st.action === 'in') {
    status = t('fr_in_sub');
    const voted = v?.state?.suggestions.find((g) => g.votes.includes(doc.id!));
    if (voted) sub = t('fr_voted', { game: voted.game.title });
  } else if (st.action === 'ask' || st.action === 'asked') {
    if (doc.squad!.leads) status = t('fr_leads') + (doc.game && doc.status === 'playing' ? ` · ${doc.game.title}` : '');
    sub = t('fr_squad_of', { name: doc.squad!.leader, n: doc.squad!.count });
  } else if (doc.status === 'playing' && doc.game) sub = getConsoleFriendlyName(doc.game.console);
  const member = !f.guest;
  const cls = { call: 'main', ask: 'sky', called: 'off', asked: 'off', in: 'off', old: 'off' }[st.action];
  return `<div class="fr-card">${face(friendName(f), 56, { picture: doc.avatar, dot: true })}
    <div class="fr-info"><div><strong>${esc(friendName(f))}</strong><em class="${member ? 'member' : ''}">${esc(t(member ? 'fr_kind_member' : 'fr_kind_guest'))}</em></div>
      <span>${esc(status)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
    <button class="sq-btn small ${cls}" data-fr="do" data-id="${esc(f.id)}" data-do="${st.action}" ${cls === 'off' ? 'disabled' : ''}>${esc(t(`fr_${st.action}`))}</button></div>`;
}

const wave = (cls: string, title: string, n: number) => `<div class="fr-wave ${cls}">${esc(title)} · ${n}</div>`;

function body(v: OnlineView | null): string {
  const all = (v?.friends || []).filter((f) => !f.mine);
  const setup = !connected(v) && !v?.fakePeer;
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const match = (name: string) => plain(name).includes(plain(query.trim()));
  const found = all.filter((f) => match(friendName(f)));
  const on = found.filter((f) => f.presence);
  const off = found.filter((f) => !f.presence).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  const sent = (v?.sent || []).filter((s) => match(s.name));
  if (setup && !all.length) {
    return `<section class="fr-setup"><h2>${esc(t('fr_setup_t'))}</h2><p>${esc(t('fr_setup_b'))}</p><button class="sq-btn main" data-fr="setup">${esc(t('fr_setup'))}</button></section>`;
  }
  return `${setup ? `<section class="fr-setup small"><div><strong>${esc(t('fr_setup_t'))}</strong><p>${esc(t('fr_setup_b'))}</p></div><button class="sq-btn main" data-fr="setup">${esc(t('fr_setup'))}</button></section>` : ''}
    <section>${wave('ok', t('fr_now'), on.length)}${on.length ? `<div class="fr-grid">${on.map(card).join('')}</div>` : `<p class="sq-sub">${esc(t(query.trim() && all.length ? 'fr_no_match' : all.length ? 'fr_none_now' : 'fr_none'))}</p>${all.length || setup ? '' : `<button class="sq-btn main" data-fr="code" style="align-self:flex-start">${esc(t('nf_have_code'))}</button>`}`}</section>
    ${
      sent.length
        ? `<section>${wave('sky', t('fr_sent'), sent.length)}<div class="fr-grid">${sent
            .map(
              (s) => `<div class="fr-card"><span class="fr-ghost">${esc(s.name.slice(0, 2).toUpperCase())}</span>
                <div class="fr-info"><strong>${esc(s.name)}</strong><small>${esc(t('fr_sent_at', { when: ago(s.at) }))}</small></div>
                <button class="sq-btn small" data-fr="copy" data-id="${esc(s.id)}">${esc(t('fr_copy'))}</button>
                <button class="sq-x" data-fr="cancel" data-id="${esc(s.id)}" title="${esc(t('fr_cancel'))}" aria-label="${esc(t('fr_cancel'))}">${icon('x', 16)}</button></div>`
            )
            .join('')}</div></section>`
        : ''
    }
    ${
      off.length
        ? `<section>${wave('gray', t('fr_off'), off.length)}<div class="fr-off">${off
            .map((f) => `<span><i>${esc(friendName(f).slice(0, 2).toUpperCase())}</i>${esc(friendName(f))} · ${esc(f.tailscaleOnline ? t('fr_app_closed') : f.lastSeen ? t('fr_seen', { when: ago(f.lastSeen) }) : t('fr_never'))}</span>`)
            .join('')}</div></section>`
        : ''
    }`;
}

export function renderFriendsScreen(container: HTMLElement): () => void {
  query = '';
  container.innerHTML = `<div class="fr"><aside class="fr-side"></aside><main class="fr-main">
    <label class="fr-search">${icon('search', 18)}<input id="frSearch" type="search" placeholder="${esc(t('fr_search'))}" aria-label="${esc(t('fr_search'))}" spellcheck="false"></label>
    <div class="fr-body"></div></main></div>`;
  const side = container.querySelector<HTMLElement>('.fr-side')!;
  const main = container.querySelector<HTMLElement>('.fr-body')!;
  const last = new Map<HTMLElement, string>();
  const put = (host: HTMLElement, html: string) => {
    if (last.get(host) === html) return;
    last.set(host, html);
    const a = document.activeElement as HTMLElement | null;
    const key = a && host.contains(a) ? `[data-fr="${a.dataset.fr}"]${a.dataset.id ? `[data-id="${CSS.escape(a.dataset.id)}"]` : ''}` : null;
    host.innerHTML = html;
    if (key) host.querySelector<HTMLElement>(key)?.focus({ preventScroll: true });
  };
  const draw = () => {
    const v = getOnline();
    put(side, aside(v));
    put(main, body(v));
  };
  const goNew = () => {
    sfx.synth('popUp');
    openNewFriend();
  };
  container.onclick = async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-fr]');
    if (!b) return;
    const v = getOnline();
    switch (b.dataset.fr) {
      case 'new':
        return goNew();
      case 'home':
        sfx.synth('back');
        return store.navigate('home');
      case 'profile':
        sfx.play('click');
        return toggleFloatingPanel('profile');
      case 'setup':
        sfx.synth('popUp');
        return openSetup();
      case 'code':
        sfx.synth('popUp');
        return openSetup(true);
      case 'copy': {
        const s = v?.sent.find((x) => x.id === b.dataset.id);
        if (s) await copyInvite(s.code);
        return;
      }
      case 'cancel':
        sfx.synth('back');
        return void onlineApi()
          .cancelInvite(b.dataset.id)
          .then((res: any) => res?.ok || toast(errText(res?.code || 'api', res?.detail), 'error'));
      case 'do': {
        const f = v?.friends.find((x) => x.id === b.dataset.id);
        if (f) await friendAct(f, b.dataset.do as FriendAction);
      }
    }
  };
  container.querySelector<HTMLInputElement>('#frSearch')!.addEventListener('input', (e) => {
    query = (e.target as HTMLInputElement).value;
    draw();
  });
  const offs = [
    mountLive(container, draw),
    onSquad(draw),
    nav.addPadHook((b) => {
      if (b !== 'X' || document.querySelector('.modal-backdrop')) return false;
      goNew();
      return true;
    }),
  ];
  void onlineApi().refreshTeam?.();
  return () => {
    offs.forEach((off) => off());
    container.onclick = null;
  };
}
