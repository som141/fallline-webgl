const moves = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'rotate',
  ArrowDown: 'soft',
  Space: 'hard',
};
const repeats = new Set(['ArrowLeft', 'ArrowRight', 'ArrowDown']);

export function bindGameKeys({ status, start, pause, restart, move }) {
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target instanceof Element &&
        (event.target.matches('input, textarea, select, button, [role="tab"]') ||
         event.target.isContentEditable)) return;
    const state = status();
    const { code } = event;
    let action;
    if (state === 'PLAYING' && moves[code]) action = () => move(moves[code]);
    if (state === 'READY' && code === 'Enter') action = start;
    if (['PLAYING', 'PAUSED'].includes(state) && ['KeyP', 'Escape'].includes(code)) action = pause;
    if (['PLAYING', 'PAUSED', 'GAME_OVER'].includes(state) && code === 'KeyR') action = restart;
    if (!action) return;
    event.preventDefault();
    if (!event.repeat || repeats.has(code)) action();
  });
}
