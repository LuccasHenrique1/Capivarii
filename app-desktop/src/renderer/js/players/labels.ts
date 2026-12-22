// The seven player labels (docs/design-squad/Etiquetas): on covers, on the Information sheet and in the squad's vote.
import type { RomItem } from '../../../main/library/scanner.js';
import { capabilityOf, correctionChoices, type PlayerLabel, type PlayersInfo } from '../../../shared/players.js';
import { store } from '../state.js';
import { esc } from '../html.js';
import { t, registerTranslations } from '../i18n.js';
import { sfx } from '../sfx.js';
import { toast } from '../toast.js';

registerTranslations({
  'pt-BR': {
    pl_title: 'JOGADORES',
    pl_cap: 'ONLINE PELO CAPIVARII',
    pl_cap_n: 'ATÉ {n} · ONLINE PELO CAPIVARII',
    pl_cap_short: 'ONLINE',
    pl_cap_short_n: 'ATÉ {n} · ONLINE',
    pl_wifi: 'WI-FI ORIGINAL',
    pl_wifi_n: 'WI-FI ORIGINAL · ATÉ {n}',
    pl_wifi_short: 'WI-FI',
    pl_wifi_short_n: 'WI-FI · ATÉ {n}',
    pl_adhoc: 'AD HOC · SALA LOCAL',
    pl_adhoc_n: 'AD HOC · SALA LOCAL · ATÉ {n}',
    pl_adhoc_short: 'AD HOC',
    pl_adhoc_short_n: 'AD HOC · ATÉ {n}',
    pl_parsec: 'LOCAL · SÓ PELO PARSEC',
    pl_parsec_n: '{n} LOCAIS · SÓ PELO PARSEC',
    pl_parsec_short: 'LOCAL · PARSEC',
    pl_parsec_short_n: '{n} LOCAIS · PARSEC',
    pl_stream: 'LOCAL · PELA TELA DO HOST',
    pl_stream_n: 'ATÉ {n} · PELA TELA DO HOST',
    pl_stream_short: 'TELA DO HOST',
    pl_stream_short_n: 'ATÉ {n} · TELA DO HOST',
    pl_about_stream: 'Só o host abre o jogo, e os outros jogam na tela dele pela Steam. Dá para jogar com o squad, e só o host precisa ter o jogo.',
    pl_fix_stream: 'Pela tela do host',
    pl_solo: '1 JOGADOR',
    pl_unknown: 'NÃO SABEMOS',
    pl_about_cap: 'O emulador mantém todo mundo junto pela rede. Dá para jogar com o squad.',
    pl_about_wifi: 'O jogo tinha online próprio. Dá para jogar com o squad.',
    pl_about_wifi_no: 'O jogo tinha online próprio, mas os servidores dele não ficam na rede do squad. Não dá para jogar com o squad.',
    pl_about_adhoc: 'O "jogar perto" do console virando online. Dá para jogar com o squad.',
    pl_about_parsec: 'Tem multiplayer, mas o {emulator} não joga online. Só compartilhando a tela pelo Parsec.',
    pl_about_solo: 'Não dá para jogar com o squad.',
    pl_about_unknown: 'Nenhuma fonte diz quantas pessoas jogam. Se você souber, corrija aqui embaixo.',
    pl_src_db: 'Fonte: base de dados de jogos ({name}).',
    pl_src_curated: 'Fonte: lista do Capivarii.',
    pl_src_manual: 'Fonte: correção sua.',
    pl_src_group: 'Fonte: correção de {name}.',
    pl_fix: 'Está errado? Corrigir',
    pl_fix_solo: '1 jogador',
    pl_fix_cap: 'Online pelo Capivarii',
    pl_fix_wifi: 'Wi-Fi original',
    pl_fix_adhoc: 'Ad hoc / sala local',
    pl_fix_parsec: 'Multiplayer só pelo Parsec',
    pl_fix_max: 'Até quantas pessoas?',
    pl_fix_people: 'até {n}',
    pl_fix_any: 'não sei',
    pl_fix_share: 'Mandar a correção para o grupo',
    pl_fix_auto: 'Voltar para o automático',
    pl_fix_saved: 'Etiqueta corrigida.',
    pl_fix_saved_sent: 'Etiqueta corrigida e enviada para o squad.',
    pl_fix_saved_alone: 'Etiqueta corrigida. Você não está em um squad, então ela ficou só neste PC.',
    pl_fix_reset: 'Etiqueta automática de volta.',
  },
  en: {
    pl_title: 'PLAYERS',
    pl_cap: 'ONLINE THROUGH CAPIVARII',
    pl_cap_n: 'UP TO {n} · ONLINE THROUGH CAPIVARII',
    pl_cap_short: 'ONLINE',
    pl_cap_short_n: 'UP TO {n} · ONLINE',
    pl_wifi: 'ORIGINAL WI-FI',
    pl_wifi_n: 'ORIGINAL WI-FI · UP TO {n}',
    pl_wifi_short: 'WI-FI',
    pl_wifi_short_n: 'WI-FI · UP TO {n}',
    pl_adhoc: 'AD HOC · LOCAL ROOM',
    pl_adhoc_n: 'AD HOC · LOCAL ROOM · UP TO {n}',
    pl_adhoc_short: 'AD HOC',
    pl_adhoc_short_n: 'AD HOC · UP TO {n}',
    pl_parsec: 'LOCAL · PARSEC ONLY',
    pl_parsec_n: '{n} LOCAL · PARSEC ONLY',
    pl_parsec_short: 'LOCAL · PARSEC',
    pl_parsec_short_n: '{n} LOCAL · PARSEC',
    pl_stream: "LOCAL · ON THE HOST'S SCREEN",
    pl_stream_n: "UP TO {n} · ON THE HOST'S SCREEN",
    pl_stream_short: "HOST'S SCREEN",
    pl_stream_short_n: "UP TO {n} · HOST'S SCREEN",
    pl_about_stream: 'Only the host opens the game, and the others play on its screen through Steam. The squad can play it, and only the host needs the game.',
    pl_fix_stream: "On the host's screen",
    pl_solo: '1 PLAYER',
    pl_unknown: 'NOT SURE',
    pl_about_cap: 'The emulator keeps everyone in sync over the network. The squad can play it.',
    pl_about_wifi: 'The game had its own online mode. The squad can play it.',
    pl_about_wifi_no: "The game had its own online mode, but its servers are not on the squad's network. The squad cannot play it.",
    pl_about_adhoc: "The console's \"play nearby\" turned into online. The squad can play it.",
    pl_about_parsec: '{emulator} has no online play. The multiplayer only works by sharing the screen with Parsec.',
    pl_about_solo: 'The squad cannot play it.',
    pl_about_unknown: 'No source says how many people play it. If you know, fix it below.',
    pl_src_db: 'Source: games database ({name}).',
    pl_src_curated: "Source: Capivarii's list.",
    pl_src_manual: 'Source: your correction.',
    pl_src_group: "Source: {name}'s correction.",
    pl_fix: 'Wrong? Fix it',
    pl_fix_solo: '1 player',
    pl_fix_cap: 'Online through Capivarii',
    pl_fix_wifi: 'Original Wi-Fi',
    pl_fix_adhoc: 'Ad hoc / local room',
    pl_fix_parsec: 'Multiplayer through Parsec only',
    pl_fix_max: 'Up to how many people?',
    pl_fix_people: 'up to {n}',
    pl_fix_any: 'not sure',
    pl_fix_share: 'Send the fix to the group',
    pl_fix_auto: 'Back to automatic',
    pl_fix_saved: 'Label fixed.',
    pl_fix_saved_sent: 'Label fixed and sent to the squad.',
    pl_fix_saved_alone: 'Label fixed. You are not in a squad, so it stayed on this PC.',
    pl_fix_reset: 'Automatic label is back.',
  },
});

const UNKNOWN: PlayersInfo = { label: 'unknown', max: null, squad: false, source: null };
const SOURCE_NAME: Record<string, string> = { gametdb: 'GameTDB', libretro: 'libretro', titledb: 'titledb', wikidata: 'Wikidata' };

export function labelText(info: PlayersInfo | null | undefined, short = false): string {
  const { label, max } = info || UNKNOWN;
  const sized = max && max > 1 && label !== 'solo' && label !== 'unknown';
  const key = `pl_${label}${short && label !== 'solo' && label !== 'unknown' ? '_short' : ''}${sized ? '_n' : ''}`;
  return t(key, sized ? { n: max } : undefined);
}

export function aboutText(info: PlayersInfo | null | undefined, console: string): string {
  const { label, squad } = info || UNKNOWN;
  return t(label === 'wifi' && !squad ? 'pl_about_wifi_no' : `pl_about_${label}`, { emulator: capabilityOf(console).emulator });
}

export function playerPill(info: PlayersInfo | null | undefined, short = false): string {
  return `<span class="pl-pill ${info?.label || 'unknown'}">${esc(labelText(info, short))}</span>`;
}

function sourceText(info: PlayersInfo | null | undefined): string {
  if (!info?.source) return '';
  if (info.source === 'manual') return t('pl_src_manual');
  if (info.source === 'group') return t('pl_src_group', { name: info.by || '?' });
  if (info.source === 'curated') return t('pl_src_curated');
  return t('pl_src_db', { name: SOURCE_NAME[info.source] || info.source });
}

const sizes = [2, 3, 4, 5, 6, 8, 10, 12, 16];

/** The "JOGADORES" block of the Information sheet, with its correction form. */
export function playersBlock(rom: RomItem): string {
  const info = rom.players || UNKNOWN;
  const choices = correctionChoices(rom.console);
  const picked: PlayerLabel = choices.includes(info.label) ? info.label : choices[0];
  const corrected = info.source === 'manual' || info.source === 'group';
  return `
    <h4>${esc(t('pl_title'))}</h4>
    ${playerPill(info)}
    <p class="pl-about">${esc(`${sourceText(info)} ${aboutText(info, rom.console)}`.trim())}</p>
    <label class="pl-fix-label" for="plFix">${esc(t('pl_fix'))}</label>
    <div class="pl-fix-row">
      <select id="plFix">${choices.map((c) => `<option value="${c}" ${c === picked ? 'selected' : ''}>${esc(t(`pl_fix_${c}`))}</option>`).join('')}</select>
      <select id="plFixMax" aria-label="${esc(t('pl_fix_max'))}" title="${esc(t('pl_fix_max'))}" ${picked === 'solo' ? 'hidden' : ''}>
        <option value="">${esc(t('pl_fix_any'))}</option>
        ${sizes.map((n) => `<option value="${n}" ${info.max === n ? 'selected' : ''}>${esc(t('pl_fix_people', { n }))}</option>`).join('')}
      </select>
    </div>
    <label class="pl-share"><input type="checkbox" id="plShare" checked>${esc(t('pl_fix_share'))}</label>
    <div class="pl-fix-actions">
      <button class="btn-primary plate-button" data-pl="save">${esc(t('save'))}</button>
      ${corrected ? `<button class="btn-secondary plate-button" data-pl="auto">${esc(t('pl_fix_auto'))}</button>` : ''}
    </div>`;
}

export function bindPlayersBlock(host: HTMLElement, rom: () => RomItem | null) {
  const max = () => host.querySelector<HTMLSelectElement>('#plFixMax');
  host.addEventListener('change', (e) => {
    const el = e.target as HTMLSelectElement;
    if (el.id === 'plFix' && max()) max()!.hidden = el.value === 'solo';
  });
  host.addEventListener('click', async (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-pl]')?.dataset.pl;
    const now = rom();
    if (!act || !now) return;
    const label = host.querySelector<HTMLSelectElement>('#plFix')!.value;
    const share = act === 'save' && !!host.querySelector<HTMLInputElement>('#plShare')?.checked;
    const correction = act === 'save' ? { label, max: Number(max()?.value) || null } : null;
    const res = await (window as any).emufii.players.correct(now.filePath, correction, share);
    if (!res?.ok) return;
    sfx.synth('enter');
    toast(t(act === 'auto' ? 'pl_fix_reset' : !share ? 'pl_fix_saved' : res.sent ? 'pl_fix_saved_sent' : 'pl_fix_saved_alone'), 'success', 3500);
  });
}

/** New labels from the main process (a database finished downloading, a correction): the library follows. */
export function initPlayerLabels() {
  (window as any).emufii.players?.onUpdate((labels: Record<string, PlayersInfo>) => {
    let changed = false;
    const roms = store.get().roms.map((r) => {
      const players = labels[r.filePath];
      if (!players || JSON.stringify(players) === JSON.stringify(r.players)) return r;
      changed = true;
      return { ...r, players };
    });
    if (changed) store.set({ roms });
  });
}
