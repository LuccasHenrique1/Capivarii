import { store } from '../state.js';
import { mountPanelPage, PanelPage } from '../components/FloatingPanel.js';
import { esc } from '../html.js';
import { t } from '../i18n.js';

const COPY: Record<PanelPage, { title: string; subtitle: string }> = {
  sessions: { title: 'page_sessions_title', subtitle: 'page_sessions_sub' },
  friends: { title: 'page_friends_title', subtitle: 'page_friends_sub' },
};

export function renderPanelPage(container: HTMLElement, page: PanelPage) {
  const session = store.get().activeSession;
  container.innerHTML = `
    <div class="page panel-page">
      <header class="page-header">
        <div class="page-title-block">
          <h1 class="page-title">${t(COPY[page].title)}</h1>
          <span class="page-subtitle">${t(COPY[page].subtitle)}</span>
        </div>
        ${
          page === 'sessions' && session
            ? `<button class="btn-primary plate-button" id="btnResumeSession">${esc(t('back_to_session', { code: session.code === 'ONLINE' ? t('back_to_your_game') : session.code }))}</button>`
            : ''
        }
      </header>
      <div class="page-scroll">
        <div class="page-body ${page}-body" id="panelPageBody"></div>
      </div>
    </div>
  `;
  container.querySelector('#btnResumeSession')?.addEventListener('click', () => store.navigate('session'));
  return mountPanelPage(container.querySelector<HTMLElement>('#panelPageBody')!, page);
}
