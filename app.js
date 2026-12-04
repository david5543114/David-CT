'use strict';

/* =========================================================
   Тренажёр внимания — игровая логика
   ========================================================= */

/* ---------- Словари ---------- */

const SHAPES = ['circle', 'square', 'triangle', 'plus', 'star', 'diamond', 'hexagon', 'cross'];

const SHAPE_NAMES = {
  circle: 'круг',
  square: 'квадрат',
  triangle: 'треугольник',
  plus: 'плюс',
  star: 'звезда',
  diamond: 'ромб',
  hexagon: 'шестиугольник',
  cross: 'крест',
};

const COLORS = {
  white:   { fill: '#f6fff9', name: 'белый' },
  red:     { fill: '#ff5d5d', name: 'красный' },
  blue:    { fill: '#4c9aff', name: 'синий' },
  yellow:  { fill: '#ffd24a', name: 'жёлтый' },
  pink:    { fill: '#ff7fd0', name: 'розовый' },
  orange:  { fill: '#ff9d3f', name: 'оранжевый' },
  purple:  { fill: '#b07bff', name: 'фиолетовый' },
  cyan:    { fill: '#57e0ff', name: 'голубой' },
};

/* ---------- Уровни ---------- */

const LEVELS = {
  easy:   { count: 9,  time: 60, name: 'Лёгкий' },
  medium: { count: 16, time: 60, name: 'Средний' },
  hard:   { count: 25, time: 50, name: 'Сложный' },
};

const BEST_KEY = 'attention-trainer-best';

/* ---------- SVG фигур ---------- */

function svgFor(shape, colorKey) {
  const color = COLORS[colorKey];
  const g = '<g fill="' + color.fill + '" stroke="none">';
  const body = {
    circle:   '<circle cx="50" cy="50" r="38"/>',
    square:   '<rect x="14" y="14" width="72" height="72" rx="10"/>',
    triangle: '<polygon points="50,12 90,86 10,86"/>',
    plus:     '<rect x="22" y="22" width="56" height="56" rx="10" transform="rotate(45 50 50)"/>',
    star:     '<polygon points="50,8 61,38 93,38 67,57 77,89 50,70 23,89 33,57 7,38 39,38"/>',
    diamond:  '<polygon points="50,10 90,50 50,90 10,50"/>',
    hexagon:  '<polygon points="50,8 88,29 88,71 50,92 12,71 12,29"/>',
    cross:    '<path d="M38 14h24v24h24v24H62v24H38V62H14V38h24z"/>',
  }[shape];
  return '<svg viewBox="0 0 100 100" aria-hidden="true">' + g + body + '</g></svg>';
}

/* ---------- Утилиты ---------- */

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* ---------- Звук ---------- */

const Sound = {
  ctx: null,
  muted: false,
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },
  tone(freq, dur, type, gain, when) {
    if (this.muted || !this.ctx) return;
    const t0 = this.ctx.currentTime + (when || 0);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain || 0.12, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  },
  correct() { this.tone(660, 0.12); this.tone(880, 0.16, 'sine', 0.1, 0.09); },
  wrong()   { this.tone(170, 0.22, 'sawtooth', 0.07); },
  round()   { this.tone(520, 0.08, 'sine', 0.06); },
  start()   { this.tone(440, 0.1); this.tone(660, 0.12, 'sine', 0.1, 0.1); },
  end()     { this.tone(330, 0.25, 'triangle', 0.09); this.tone(220, 0.32, 'triangle', 0.09, 0.18); },
};

/* ---------- Состояние ---------- */

const state = {
  mode: 'medium',
  level: null,
  cells: [],
  cellEls: [],
  roundCells: [],
  target: null,
  score: 0,
  streak: 0,
  correct: 0,
  wrong: 0,
  findTimes: [],
  roundStart: 0,
  phase: 'menu',        // menu | playing | paused | over
  locked: false,
  rafId: 0,
  lastTs: 0,
  timeLeft: 0,
  transitionTimer: 0,
};

/* ---------- DOM ---------- */

const $ = (id) => document.getElementById(id);

const el = {
  field: $('field'),
  targetShape: $('targetShape'),
  targetLabel: $('targetLabel'),
  targetName: $('targetName'),
  target: $('target'),
  timeFill: $('timeFill'),
  timeText: $('timeText'),
  score: $('score'),
  streak: $('streak'),
  streakChip: $('streakChip'),
  startScreen: $('startScreen'),
  endScreen: $('endScreen'),
  pauseScreen: $('pauseScreen'),
  finalScore: $('finalScore'),
  statCorrect: $('statCorrect'),
  statWrong: $('statWrong'),
  statAcc: $('statAcc'),
  statSpeed: $('statSpeed'),
  recordLine: $('recordLine'),
  endEyebrow: $('endEyebrow'),
};

/* ---------- Лучшие результаты ---------- */

function loadBest() {
  try { return JSON.parse(localStorage.getItem(BEST_KEY)) || {}; }
  catch (e) { return {}; }
}

function saveBest(best) {
  try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch (e) { /* нет доступа */ }
}

function renderBestLabels() {
  const best = loadBest();
  document.querySelectorAll('[data-best]').forEach((node) => {
    const v = best[node.dataset.best];
    node.textContent = v ? 'Рекорд: ' + v : '—';
  });
}

/* ---------- Сборка поля ---------- */

function buildField() {
  const n = state.level.count;
  const cols = Math.round(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  el.field.innerHTML = '';
  el.field.style.setProperty('--cols', String(cols));
  el.field.style.setProperty('--rows', String(rows));
  state.cellEls = [];
  state.cells = [];
  for (let i = 0; i < n; i++) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    const btn = document.createElement('button');
    btn.className = 'cell__inner';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Фигура');
    btn.addEventListener('click', () => onCellClick(i));
    cell.appendChild(btn);
    el.field.appendChild(cell);
    state.cellEls.push({ cell, btn });
  }
  fitField();
}

/* Подбирает размер поля так, чтобы оно целиком помещалось на экране */
function fitField() {
  const wrap = el.field.parentElement;
  if (!wrap) return;
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  if (!w || !h) return;
  const size = Math.max(80, Math.min(w, h, 640));
  el.field.style.setProperty('--field-size', size + 'px');
}

/* Пересчитывает размер поля, когда меняется размер области (адаптивность) */
function watchFieldSize() {
  const wrap = el.field.parentElement;
  if (!wrap || typeof ResizeObserver === 'undefined') return;
  const ro = new ResizeObserver(() => fitField());
  ro.observe(wrap);
}

/* ---------- Генерация раунда ---------- */

function randomDistractor(kind, target) {
  const s = pick(SHAPES);
  const c = pick(Object.keys(COLORS));
  if (kind === 'shape') return s === target ? randomDistractor(kind, target) : { shape: s, color: c };
  return c === target ? randomDistractor(kind, target) : { shape: s, color: c };
}

function buildRound() {
  const n = state.level.count;
  const kind = Math.random() < 0.5 ? 'shape' : 'color';
  const colors = Object.keys(COLORS);
  const target = kind === 'shape' ? pick(SHAPES) : pick(colors);

  const targetShape = kind === 'shape' ? target : pick(SHAPES);
  const targetColor = kind === 'color' ? target : pick(colors);

  const correctCell = { shape: targetShape, color: targetColor, hit: true };

  // "почти правильный" вариант: совпадает по второму признаку, но не по искомому
  const nearMiss = kind === 'shape'
    ? { shape: pick(SHAPES.filter((s) => s !== target)), color: targetColor }
    : { shape: targetShape, color: pick(colors.filter((c) => c !== target)) };

  const cells = [correctCell, nearMiss];

  while (cells.length < n) {
    cells.push(randomDistractor(kind, target));
  }
  shuffle(cells);

  state.target = { kind, value: target, shape: targetShape, color: targetColor };
  state.roundCells = cells;
  state.locked = false;
  state.roundStart = performance.now();

  renderTarget();
  renderCells();
  Sound.round();
}

function renderTarget() {
  const t = state.target;
  const valueLabel = t.kind === 'shape'
    ? SHAPE_NAMES[t.value]
    : COLORS[t.value].name;
  el.targetName.textContent = valueLabel;
  el.targetShape.innerHTML = svgFor(t.shape, t.color);
  el.targetShape.style.color = COLORS[t.color].fill;
  el.target.classList.remove('is-pop');
  void el.target.offsetWidth; // перезапуск анимации
  el.target.classList.add('is-pop');
}

function renderCells() {
  const n = state.level.count;
  for (let i = 0; i < n; i++) {
    const { cell, btn } = state.cellEls[i];
    const data = state.roundCells[i];
    btn.innerHTML = svgFor(data.shape, data.color);
    btn.setAttribute('aria-label', data.hit ? 'Правильная фигура' : 'Фигура');
    cell.style.setProperty('--d', Math.min(i * 30, 420) + 'ms');
    cell.classList.remove('is-correct', 'is-wrong', 'is-faded');
  }
}

/* ---------- Клик по фигуре ---------- */

function onCellClick(i) {
  if (state.phase !== 'playing' || state.locked || state.transitionTimer) return;
  const data = state.roundCells[i];
  const cellEl = state.cellEls[i].cell;
  const rect = cellEl.getBoundingClientRect();

  if (data.hit) {
    const speedMs = performance.now() - state.roundStart;
    const speedBonus = Math.max(0, 40 - Math.floor(speedMs / 400));
    state.streak += 1;
    const streakBonus = Math.min(state.streak - 1, 5) * 10;
    const gained = 100 + speedBonus + streakBonus;
    state.score += gained;
    state.correct += 1;
    state.findTimes.push(speedMs);

    updateHud();
    Sound.correct();
    flashScore(cellEl, '+' + gained);
    cellEl.classList.add('is-correct');

    state.locked = true;
    state.cellEls.forEach(({ cell }) => cell.classList.add('is-faded'));
    state.transitionTimer = setTimeout(() => {
      state.transitionTimer = 0;
      buildRound();
    }, 420);
  } else {
    state.streak = 0;
    state.wrong += 1;
    state.score = Math.max(0, state.score - 25);
    updateHud();
    Sound.wrong();
    flashScore(cellEl, '−25', true);
    cellEl.classList.add('is-wrong');
    setTimeout(() => cellEl.classList.remove('is-wrong'), 380);
  }
}

function flashScore(cellEl, text, bad) {
  const bubble = document.createElement('div');
  bubble.className = 'float-score' + (bad ? ' is-bad' : '');
  bubble.textContent = text;
  const rect = cellEl.getBoundingClientRect();
  bubble.style.left = (rect.left + rect.width / 2) + 'px';
  bubble.style.top = (rect.top + 8) + 'px';
  document.body.appendChild(bubble);
  setTimeout(() => bubble.remove(), 850);
}

/* ---------- HUD ---------- */

function updateHud() {
  el.score.textContent = String(state.score);
  el.streak.textContent = String(state.streak);
  el.streakChip.classList.toggle('is-hot', state.streak >= 2);
}

/* ---------- Таймер ---------- */

function tick(ts) {
  if (state.phase !== 'playing') return;
  if (!state.lastTs) state.lastTs = ts;
  const dt = (ts - state.lastTs) / 1000;
  state.lastTs = ts;

  state.timeLeft -= dt;
  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    endGame(false);
    return;
  }
  renderTime();
  state.rafId = requestAnimationFrame(tick);
}

function renderTime() {
  const total = state.level.time;
  const ratio = Math.max(0, state.timeLeft / total);
  el.timeFill.style.transform = 'scaleX(' + ratio + ')';
  el.timeFill.classList.toggle('is-low', ratio < 0.34);
  el.timeFill.classList.toggle('is-critical', ratio < 0.15);
  const sec = Math.ceil(state.timeLeft);
  if (el.timeText.textContent !== String(sec)) el.timeText.textContent = String(sec);
}

/* ---------- Игровой цикл ---------- */

function startGame(mode) {
  state.mode = mode;
  state.level = LEVELS[mode];
  state.score = 0;
  state.streak = 0;
  state.correct = 0;
  state.wrong = 0;
  state.findTimes = [];
  state.timeLeft = state.level.time;
  state.phase = 'playing';
  state.lastTs = 0;
  clearTimeout(state.transitionTimer);
  state.transitionTimer = 0;

  Sound.ensure();
  Sound.start();

  buildField();
  buildRound();
  updateHud();
  renderTime();

  document.querySelectorAll('.level').forEach((b) => {
    b.classList.toggle('level--active', b.dataset.mode === mode);
  });

  hideOverlays();
  state.rafId = requestAnimationFrame(tick);
}

function endGame(manual) {
  if (state.phase !== 'playing') return;
  state.phase = 'over';
  cancelAnimationFrame(state.rafId);
  clearTimeout(state.transitionTimer);
  state.transitionTimer = 0;
  Sound.end();

  const best = loadBest();
  let record = false;
  if (!best[state.mode] || state.score > best[state.mode]) {
    best[state.mode] = state.score;
    saveBest(best);
    record = true;
  }
  renderBestLabels();

  el.finalScore.textContent = String(state.score);
  el.statCorrect.textContent = String(state.correct);
  el.statWrong.textContent = String(state.wrong);
  const total = state.correct + state.wrong;
  el.statAcc.textContent = total ? Math.round((state.correct / total) * 100) + '%' : '—';
  const avg = state.findTimes.length
    ? (state.findTimes.reduce((a, b) => a + b, 0) / state.findTimes.length / 1000).toFixed(1)
    : 0;
  el.statSpeed.textContent = avg ? avg + ' с' : '—';
  el.endEyebrow.textContent = manual ? 'Завершено' : 'Время вышло';
  el.recordLine.textContent = record
    ? '🏆 Новый рекорд!'
    : best[state.mode] ? 'Рекорд: ' + best[state.mode] : '';

  el.startScreen.classList.remove('overlay--visible');
  el.pauseScreen.classList.remove('overlay--visible');
  el.endScreen.classList.add('overlay--visible');
}

function pauseGame() {
  if (state.phase !== 'playing') return;
  state.phase = 'paused';
  cancelAnimationFrame(state.rafId);
  el.pauseScreen.classList.add('overlay--visible');
}

function resumeGame() {
  if (state.phase !== 'paused') return;
  state.phase = 'playing';
  state.lastTs = 0;
  el.pauseScreen.classList.remove('overlay--visible');
  state.rafId = requestAnimationFrame(tick);
}

function hideOverlays() {
  [el.startScreen, el.endScreen, el.pauseScreen].forEach((s) => s.classList.remove('overlay--visible'));
}

/* ---------- Слушатели ---------- */

$('startBtn').addEventListener('click', () => Sound.ensure(), { once: true });
$('startBtn').addEventListener('click', () => startGame(state.mode));

$('againBtn').addEventListener('click', () => startGame(state.mode));
$('menuBtn').addEventListener('click', () => {
  hideOverlays();
  state.phase = 'menu';
  el.startScreen.classList.add('overlay--visible');
});
$('resumeBtn').addEventListener('click', resumeGame);
$('pauseBtn').addEventListener('click', () => (state.phase === 'paused' ? resumeGame() : pauseGame()));

$('soundBtn').addEventListener('click', () => {
  Sound.ensure();
  Sound.muted = !Sound.muted;
  document.body.classList.toggle('is-muted', Sound.muted);
});

document.querySelectorAll('.level').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.mode = btn.dataset.mode;
    document.querySelectorAll('.level').forEach((b) => b.classList.toggle('level--active', b === btn));
  });
});

document.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Escape') {
    if (state.phase === 'playing') pauseGame();
    else if (state.phase === 'paused') resumeGame();
  } else if (e.code === 'Space') {
    e.preventDefault();
    if (state.phase === 'playing' || state.phase === 'paused') startGame(state.mode);
  }
});

// авто-пауза при переключении вкладки
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
});

// поле всегда вписывается в экран
window.addEventListener('resize', fitField);
window.addEventListener('orientationchange', () => setTimeout(fitField, 120));
watchFieldSize();

// разблокировка звука после первого касания
document.addEventListener('pointerdown', () => Sound.ensure(), { once: true });

/* ---------- Инициализация ---------- */

renderBestLabels();

// Прямая ссылка на уровень: index.html?mode=hard&start
(function applyUrlParams() {
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode');
  if (mode && LEVELS[mode]) {
    state.mode = mode;
    document.querySelectorAll('.level').forEach((b) => {
      b.classList.toggle('level--active', b.dataset.mode === mode);
    });
  }
  if (params.has('start')) startGame(state.mode);
})();