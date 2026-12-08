import * as rules from './game/engine.js';
import { BOARD_COLS, BOARD_ROWS } from './game/constants.js';
import { PIECES, worldCells } from './game/pieces.js';
import { createWebglRenderer } from './render/webglRenderer.js';
import * as api from './api/client.js';
import { bindGameKeys } from './ui/input.js';
import { createPreview } from './ui/nextPreview.js';
import { bindRecordTabs, createRecordViews, duration, el, number, setMessage } from './ui/dom.js';

const stage = el('game-stage');
const frame = el('canvas-frame');
const nicknameInput = el('nickname-input');
const pauseButton = el('btn-pause');
const restartButton = el('btn-restart');
const retryButton = el('btn-retry-submit');
const searchInput = el('personal-search-input');
const moveButtons = [...stage.querySelectorAll('[data-move]')];
const preview = createPreview(el('next-piece-preview'), PIECES);
const recordViews = createRecordViews();
const emptyBoard = rules.createBoard();
const stateLabels = {
  READY: '대기', STARTING: '시작 중', PLAYING: '진행 중', PAUSED: '일시정지', GAME_OVER: '게임 종료',
};
const palette = Object.fromEntries(Object.entries(PIECES).map(([type, { color }]) =>
  [type, color.slice(1).match(/../g).map(component => parseInt(component, 16) / 255)],
));

let game;
let session;
let pending;
let starting = false;
let sessionError = '';
let renderer;
let graphicsError = '';
let dirty = true;
let previousFrame;
let localStartedAt;
let lastClockText;
let searchedNickname = '';
let personalAuto = true;

const gameStatus = () => starting ? 'STARTING' : (game?.status ?? 'READY');

function renderHud() {
  const status = gameStatus();
  const editable = status === 'READY' || status === 'GAME_OVER';
  stage.dataset.gameStatus = status;
  stage.dataset.gameId = session?.gameId ?? '';
  el('hud-status').textContent = stateLabels[status];
  el('hud-status').dataset.state = status;
  el('hud-score').textContent = number(game?.score ?? 0);
  el('hud-level').textContent = game?.level ?? 1;
  el('hud-lines').textContent = game?.linesCleared ?? 0;
  nicknameInput.disabled = !editable;
  el('btn-start').disabled = status !== 'READY' || Boolean(graphicsError);
  pauseButton.textContent = status === 'PAUSED' ? '재개' : '일시정지';
  pauseButton.disabled = !['PLAYING', 'PAUSED'].includes(status) || Boolean(graphicsError);
  restartButton.disabled = !['PLAYING', 'PAUSED', 'GAME_OVER'].includes(status) || Boolean(graphicsError);
  for (const button of moveButtons) button.disabled = status !== 'PLAYING';
  preview(game?.nextPiece);

  let title = '';
  let text = '';
  let notice = '';
  const submission = status === 'GAME_OVER' ? pending : null;
  if (status === 'READY') {
    title = '플레이 준비';
    text = '닉네임을 입력해 게임을 시작하세요.';
  } else if (status === 'STARTING') {
    title = '게임 시작 중';
  } else if (status === 'PAUSED') {
    title = '일시정지';
    text = 'P 또는 재개 버튼을 눌러 계속하세요.';
  } else if (status === 'GAME_OVER') {
    title = '게임 종료';
    text = `${number(game.score)}점 · 레벨 ${game.level} · ${game.linesCleared}줄`;
    if (submission?.result) text += `\n서버 플레이 시간 ${duration(submission.result.playTimeMs)}`;
    if (submission?.submitting) notice = '기록 등록 중…';
    if (submission?.result) notice = '기록 저장 완료';
  }
  if (status === 'GAME_OVER' && notice) text += `\n${notice}`;
  el('game-overlay').hidden = !title;
  el('overlay-title').textContent = title;
  el('overlay-text').textContent = text;
  retryButton.hidden = !submission?.retryable;
  retryButton.disabled = Boolean(submission?.submitting);
  setMessage(el('status-banner'), notice);
  setMessage(el('error-banner'), graphicsError || sessionError || submission?.error || '');
}

function makeRecordLoader({ request, view, messageId, list, empty }) {
  let sequence = 0;
  return async (...args) => {
    const id = ++sequence;
    const message = el(messageId);
    view(null);
    setMessage(message, '기록을 불러오는 중…');
    try {
      const data = await request(...args);
      if (id !== sequence) return;
      view(data);
      setMessage(message, data[list].length ? '' : empty);
    } catch (error) {
      if (id === sequence) setMessage(message, error.message);
    }
  };
}

const loadLeaderboard = makeRecordLoader({
  request: api.leaderboard, view: recordViews.leaderboard, messageId: 'leaderboard-message',
  list: 'entries', empty: '아직 등록된 랭킹이 없습니다.',
});
const loadAll = makeRecordLoader({
  request: api.allRecords, view: recordViews.all, messageId: 'all-records-message',
  list: 'records', empty: '아직 등록된 기록이 없습니다.',
});
const loadPersonal = makeRecordLoader({
  request: api.personalRecords, view: recordViews.personal, messageId: 'personal-message',
  list: 'records', empty: '이 닉네임의 기록이 없습니다.',
});

function refreshRecords(nickname) {
  void loadLeaderboard();
  void loadAll();
  if (nickname) void loadPersonal(nickname);
}

async function start() {
  if (starting || graphicsError) return;
  if (!nicknameInput.value.trim()) {
    setMessage(el('error-banner'), '닉네임을 입력해 주세요.');
    nicknameInput.focus();
    return;
  }
  starting = true;
  sessionError = '';
  renderHud();
  stage.focus({ preventScroll: true });
  try {
    const issued = await api.startGame(nicknameInput.value);
    session = issued;
    nicknameInput.value = issued.nickname;
    if (personalAuto) {
      searchedNickname = issued.nickname;
      searchInput.value = issued.nickname;
      if (!el('panel-personal').hidden) void loadPersonal(issued.nickname);
    }
    game = rules.createGame();
    if (graphicsError) rules.togglePause(game);
    pending = null;
    localStartedAt = performance.now();
  } catch (error) {
    sessionError = error.message;
  } finally {
    starting = false;
    dirty = true;
    renderHud();
    if (!session && sessionError) nicknameInput.focus();
    else if (gameStatus() === 'PLAYING') stage.focus({ preventScroll: true });
  }
}

function pause() {
  if (starting || graphicsError || !game) return;
  rules.togglePause(game);
  dirty = true;
  renderHud();
  stage.focus({ preventScroll: true });
}

async function submit(submission) {
  if (!submission || submission.submitting || submission.result) return;
  submission.submitting = true;
  submission.error = '';
  renderHud();
  try {
    submission.result = await api.submitResult(submission.gameId, submission.payload);
    submission.retryable = false;
    refreshRecords(searchedNickname || submission.nickname);
  } catch (error) {
    submission.error = error.message;
    submission.retryable = error.status === 0 || error.status >= 500;
  } finally {
    submission.submitting = false;
    if (pending === submission) renderHud();
  }
}

function gameChanged() {
  dirty = true;
  if (game.status === 'GAME_OVER' && !pending) {
    const { score, level, linesCleared } = game;
    pending = { gameId: session.gameId, nickname: session.nickname, payload: { score, level, linesCleared } };
    void submit(pending);
  } else {
    renderHud();
  }
}

const moves = {
  left: () => rules.move(game, -1),
  right: () => rules.move(game, 1),
  rotate: () => rules.rotateCW(game),
  soft: () => rules.softDrop(game),
  hard: () => rules.hardDrop(game),
};

function move(action) {
  if (gameStatus() === 'PLAYING' && moves[action]()) gameChanged();
}

function graphicsLost() {
  graphicsError = 'WebGL 연결이 끊겼습니다. 복구되면 게임을 재개할 수 있습니다.';
  if (game?.status === 'PLAYING') rules.togglePause(game);
  renderHud();
}

const canvas = el('game-canvas');
try {
  renderer = createWebglRenderer(canvas, frame, {
    cols: BOARD_COLS, rows: BOARD_ROWS, palette,
    onLost: graphicsLost,
    onRestore() {
      graphicsError = '';
      dirty = true;
      renderHud();
    },
  });
  if (!renderer) graphicsError = '이 브라우저는 WebGL을 지원하지 않습니다.';
} catch {
  graphicsError = 'WebGL 그래픽을 초기화할 수 없습니다.';
}

function afterResize() {
  if (renderer?.resize()) dirty = true;
}
new ResizeObserver(afterResize).observe(frame);
window.addEventListener('resize', afterResize);

function animate(now) {
  const elapsed = previousFrame === undefined ? 0 : now - previousFrame;
  previousFrame = now;
  if (!starting && game && rules.tick(game, elapsed)) gameChanged();
  if (Number(canvas.dataset.dpr) !== (window.devicePixelRatio || 1)) afterResize();
  if (dirty && renderer) {
    const active = game?.activePiece ? worldCells(game.activePiece) : [];
    const ghost = gameStatus() === 'PLAYING' ? worldCells(rules.landingPiece(game)) : [];
    renderer.draw(game?.board ?? emptyBoard, active, ghost);
    dirty = false;
  }
  if (game && game.status !== 'GAME_OVER') {
    const clockText = duration(now - localStartedAt);
    if (clockText !== lastClockText) {
      lastClockText = clockText;
      el('hud-time').textContent = clockText;
    }
  }
  requestAnimationFrame(animate);
}

el('start-form').addEventListener('submit', event => {
  event.preventDefault();
  if (gameStatus() === 'READY') void start();
});
pauseButton.addEventListener('click', pause);
restartButton.addEventListener('click', start);
retryButton.addEventListener('click', () => void submit(pending));
for (const button of moveButtons) {
  button.addEventListener('click', () => {
    move(button.dataset.move);
    stage.focus({ preventScroll: true });
  });
}
bindGameKeys({ status: gameStatus, start, pause, restart: start, move });

function searchPersonal() {
  const nickname = searchInput.value.trim();
  if (nickname) {
    searchedNickname = nickname;
    void loadPersonal(nickname);
  } else {
    setMessage(el('personal-message'), '조회할 닉네임을 입력해 주세요.');
  }
}
el('personal-form').addEventListener('submit', event => {
  event.preventDefault();
  personalAuto = false;
  searchPersonal();
});
bindRecordTabs(index => {
  if (index === 0) void loadLeaderboard();
  if (index === 1) searchPersonal();
  if (index === 2) void loadAll();
});
el('btn-refresh').addEventListener('click', () => void loadLeaderboard());
el('btn-refresh-all').addEventListener('click', () => void loadAll());
renderHud();
void loadLeaderboard();
requestAnimationFrame(animate);
