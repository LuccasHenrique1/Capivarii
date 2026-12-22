import { t } from '../i18n.js';
import { store } from '../state.js';
import { sfx } from '../sfx.js';
import { mountLive } from '../online/onlineStore.js';
import pkg from '../../../../package.json' with { type: 'json' };

export function renderSplashScreen(container: HTMLElement) {
  container.innerHTML = `
    <div class="splash-view">
      <div class="splash-logo" aria-hidden="true"><span>C</span></div>
      <h1 class="splash-name">Capivarii</h1>
      <p class="splash-status" id="splashStatus"></p>
      <div class="signal-pips" role="progressbar" aria-label="${t('loading')}">
        <span class="signal-pip"></span>
        <span class="signal-pip"></span>
        <span class="signal-pip"></span>
        <span class="signal-pip"></span>
        <span class="signal-pip"></span>
      </div>
      <p class="splash-hint">${t('splash_hint')}</p>
      <span class="splash-version">v${(pkg as any).version}</span>
    </div>
  `;

  let hasAdvanced = false;
  const advance = () => {
    if (hasAdvanced) return;
    hasAdvanced = true;
    sfx.play('confirm');
    // The splash is not a place to come back to.
    store.set({ currentScreen: 'home', screenHistory: [] });
  };

  const autoTimer = setTimeout(advance, 2600);
  container.querySelector('.splash-view')?.addEventListener('click', advance);
  const onKey = () => advance();
  window.addEventListener('keydown', onKey);

  // Any controller button enters too; one already held when the app opened does not count.
  const padPressed = () => [...(navigator.getGamepads?.() || [])].some((p) => p?.buttons.some((b) => b.pressed));
  let held = padPressed();
  const padTimer = setInterval(() => {
    const now = padPressed();
    if (now && !held) advance();
    held = now;
  }, 40);

  const status = container.querySelector<HTMLElement>('#splashStatus')!;
  const offLive = mountLive(status, (view) => {
    const stage = view?.tailscale.stage;
    status.textContent = t(!stage ? 'splash_connecting' : stage === 'connected' ? 'splash_connected' : 'splash_offline');
  });

  return () => {
    offLive();
    clearInterval(padTimer);
    clearTimeout(autoTimer);
    window.removeEventListener('keydown', onKey);
  };
}
