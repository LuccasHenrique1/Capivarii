// Capivarii's additions to the box viewer of Emufii 3.0 (shared/physical-media/src/inspect.html).
// scripts/build-stage.mjs copies the viewer into src/renderer/vendor/box/ and links this file after launch.js in
// that COPY only: android-3.0/ is never changed, so the viewer stays in step with upstream.
//
// What it adds, all through postMessage (the viewer runs in an iframe, the app never reaches into it):
//   command 'reveal' {shown, ms}  fades the page in or out. open() in host mode hides the page until the host says
//                                 so, and the upstream protocol only offers reveal() as a direct call.
//   event   'tap'                 a short press on the box without dragging (< 6 px, < 350 ms): "take the game out".
//   event   'key' {key}           keys pressed while the viewer has focus (after a drag), so Esc / Enter / arrows /
//                                 + still reach the app.
// The look (transparent page, no header) lives in capivarii-bridge.css.
(() => {
  'use strict';
  if (window.parent === window) return;
  let token = null;
  const post = (event, detail) =>
    window.parent.postMessage({ type: 'emufii-inspect-event', token, event, ...(detail || {}) }, '*');

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    const m = e.data;
    if (!m || m.type !== 'emufii-inspect' || typeof m.token !== 'string' || m.token.length > 100) return;
    if (m.command === 'open') token = m.token;
    if (m.command === 'reveal' && m.token === token) {
      const p = m.payload || {};
      const ms = Math.max(0, Math.min(2000, Number(p.ms) || 0));
      const root = document.documentElement.style;
      root.transition = ms > 0 ? `opacity ${ms}ms linear` : 'none';
      root.opacity = p.shown === true ? '1' : p.shown === false ? '0' : String(Math.min(1, Math.max(0, Number(p.shown) || 0)));
    }
  });

  let down = null;
  const onStage = (e) => e.target instanceof Element && !!e.target.closest('#stage');
  window.addEventListener('pointerdown', (e) => {
    down = e.isPrimary && e.button === 0 && onStage(e) ? { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId } : null;
  }, true);
  window.addEventListener('pointerup', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const held = performance.now() - down.t;
    down = null;
    if (moved < 6 && held < 350) post('tap');
  }, true);
  window.addEventListener('pointercancel', () => { down = null; }, true);

  const KEYS = new Set(['Escape', 'Backspace', 'Enter', ' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', 'i', 'I']);
  window.addEventListener('keydown', (e) => {
    if (!KEYS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    post('key', { key: e.key });
  });
})();
