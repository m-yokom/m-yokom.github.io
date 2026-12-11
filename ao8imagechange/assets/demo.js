// 体験版: 1-1「旅立ちの朝」で、アプリと同じルールで遊べる見本（index.html の #game）。
// - アプリと同じく、9箇所の変化から3箇所を選び、変化後の絵（差分の画像）の不透明度を 30 秒かけて 0 → 1 にする（その後 5 秒の猶予）
// - 変わっていく所をダブルタッチ（0.5 秒以内に同じ所を2回）。当たり判定はアプリと同じ格子（stage.js の hit）
// - 間違えるとハートが1つ減り、変化が 5 秒ぶん戻る。時間切れもハートを1つ使って最初から（見つけた所はそのまま）
//   時間切れから最初に戻るときは、約 1 秒の暗転をはさむ（BLACKOUT_MS。暗い間に絵を変化前へ戻す）
// - 終わったら「正解を確認」で、変化前・変化後を 0.5 秒ごとに切り替えて見せる（枠は出さない。アプリと同じ）
// 値はアプリの lib/screens/play_screen.dart（RoundConfig）と lib/core/round.dart に合わせる。
(function () {
  'use strict';
  var FADE = 30000, GRACE = 5000, REWIND = 5000, LIVES = 3, TARGETS = 3, COUNTDOWN = 3;
  var DOUBLE_MS = 500, DOUBLE_PX = 40, TOLERANCE = 0.03, ANSWER_MS = 500;
  var BLACKOUT_MS = 1000, BLACKOUT_FADE_MS = 300; // 暗転の全体の長さと、暗くなる・明るくなるのにかける時間

  var root = document.getElementById('game');
  var S = window.STAGE;
  if (!root || !S) return;
  var BASE = new URL('stage/', document.currentScript.src).href;

  function grid(s) {
    if (!s) return null;
    var i = s.indexOf(':'), n = parseInt(s.slice(0, i), 10), hex = s.slice(i + 1), cells = new Array(n * n);
    for (var k = 0; k < hex.length; k++) {
      var v = parseInt(hex[k], 16);
      for (var b = 0; b < 4; b++) { var idx = k * 4 + b; if (idx < cells.length) cells[idx] = (v >> (3 - b)) & 1; }
    }
    return { n: n, cells: cells };
  }
  S.changes.forEach(function (c) { c.grid = grid(c.hit); });

  function hits(c, x, y) {
    if (c.grid) {
      var n = c.grid.n, gx = Math.floor(x * n), gy = Math.floor(y * n);
      return gx >= 0 && gy >= 0 && gx < n && gy < n && c.grid.cells[gy * n + gx] === 1;
    }
    var r = c.rect;
    return x >= r[0] - TOLERANCE && x <= r[0] + r[2] + TOLERANCE && y >= r[1] - TOLERANCE && y <= r[1] + r[3] + TOLERANCE;
  }

  // ---- DOM ----
  function el(tag, cls, parent, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  var head = el('div', 'game-head', root);
  var foundBox = el('div', 'game-found', head, '見つけた箇所');
  var foundNum = el('b', '', foundBox, '0 / 3');
  var hearts = el('div', 'hearts', head);
  hearts.setAttribute('aria-label', 'ハート');
  var timeText = el('div', 'game-time', head, '');
  var board = el('div', 'board', root);
  board.setAttribute('role', 'img');
  board.setAttribute('aria-label', '1-1「旅立ちの朝」の絵。少しずつ3箇所が変化していく');
  var baseImg = el('img', 'base', board);
  baseImg.src = BASE + 'base.jpg';
  baseImg.alt = '';
  var layer = el('div', '', board);
  var marks = el('div', '', board);
  var cover = el('div', 'cover', board);
  var blackout = el('div', 'blackout', board);
  blackout.style.transitionDuration = BLACKOUT_FADE_MS + 'ms';
  var timebar = el('div', 'timebar', root);
  var timeFill = el('i', '', timebar);
  var msg = el('p', 'game-msg', root);
  msg.setAttribute('aria-live', 'polite');
  var buttons = el('div', 'game-buttons', root);
  var answerBtn = el('button', 'btn secondary', buttons, '正解を確認');
  var retryBtn = el('button', 'btn', buttons, 'もう一度挑戦');
  answerBtn.type = retryBtn.type = 'button';
  var rules = document.querySelectorAll('[data-rule]');

  // ---- 状態 ----
  var state = 'idle', targets = [], patches = [], found = {}, misses = [], lives = LIVES;
  var clockStart = 0, rewound = 0, frozenElapsed = 0, raf = 0, answerTimer = 0, countTimer = 0, msgTimer = 0, blackoutTimers = [];
  var lastTap = null;

  function rule(n) { rules.forEach(function (r) { r.classList.toggle('active', r.getAttribute('data-rule') === String(n)); }); }
  function say(text, ms) {
    msg.textContent = text;
    clearTimeout(msgTimer);
    if (ms) msgTimer = setTimeout(function () { if (state === 'playing') msg.textContent = '変わっていく所をダブルタッチ'; }, ms);
  }
  function drawHearts() {
    hearts.innerHTML = '';
    for (var i = 0; i < LIVES; i++) el('span', i < lives ? '' : 'lost', hearts, '♥');
  }
  function drawFound() { foundNum.textContent = Object.keys(found).length + ' / ' + TARGETS; }
  function setOpacity(o) { patches.forEach(function (p) { p.style.opacity = o; }); }
  function elapsed() { return state === 'playing' ? Math.max(0, performance.now() - clockStart - rewound) : frozenElapsed; }

  function showCover(html, button, onClick) {
    cover.innerHTML = html;
    cover.hidden = false;
    if (button) {
      var b = el('button', 'btn', cover, button);
      b.type = 'button';
      b.addEventListener('click', onClick);
    }
  }

  function pick() {
    var pool = S.changes.slice();
    for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    return pool.slice(0, TARGETS);
  }

  function setup() {
    cancelAnimationFrame(raf);
    clearInterval(answerTimer);
    clearInterval(countTimer);
    blackoutTimers.forEach(clearTimeout);
    blackoutTimers = [];
    blackout.classList.remove('on');
    targets = pick();
    found = {};
    misses = [];
    lives = LIVES;
    layer.innerHTML = '';
    marks.innerHTML = '';
    marks.hidden = false;
    var tag = document.getElementById('answer-tag');
    if (tag) tag.remove();
    var rem = document.getElementById('remember');
    if (rem) rem.remove();
    cover.style.background = '';
    patches = targets.map(function (c) {
      var img = el('img', '', layer);
      var r = c.patchRect;
      img.src = BASE + c.patch;
      img.alt = '';
      img.style.left = r[0] * 100 + '%';
      img.style.top = r[1] * 100 + '%';
      img.style.width = r[2] * 100 + '%';
      img.style.height = r[3] * 100 + '%';
      img.style.opacity = 0;
      return img;
    });
    drawHearts();
    drawFound();
    timeFill.style.transform = 'scaleX(1)';
    timebar.classList.remove('warn');
    timeText.textContent = '';
    answerBtn.hidden = retryBtn.hidden = true;
    msg.textContent = '';
  }

  function intro() {
    state = 'idle';
    setup();
    rule(1);
    showCover('<p>1-1「旅立ちの朝」で遊んでみよう</p><p class="small">30秒かけて、3箇所が少しずつ変わっていきます</p>', '体験する', countdown);
  }

  function countdown() {
    setup();
    state = 'countdown';
    rule(1);
    var n = COUNTDOWN;
    cover.innerHTML = '';
    cover.style.background = 'transparent';
    var num = el('div', 'count', cover, String(n));
    el('div', 'remember', board, '今の絵をよく覚えてね').id = 'remember';
    countTimer = setInterval(function () {
      n--;
      if (n > 0) { num.textContent = String(n); return; }
      clearInterval(countTimer);
      var r = document.getElementById('remember');
      if (r) r.remove();
      cover.hidden = true;
      cover.style.background = '';
      start();
    }, 1000);
  }

  function start() {
    state = 'playing';
    clockStart = performance.now();
    rewound = 0;
    rule(2);
    say('変わっていく所をダブルタッチ');
    loop();
  }

  function loop() {
    if (state !== 'playing') return;
    var e = elapsed(), limit = FADE + GRACE;
    setOpacity(Math.min(1, e / FADE));
    var left = Math.max(0, limit - e);
    timeFill.style.transform = 'scaleX(' + left / limit + ')';
    timebar.classList.toggle('warn', e >= FADE);
    timeText.textContent = '残り ' + Math.ceil(left / 1000) + '秒';
    if (left <= 0) { timeUp(); return; }
    raf = requestAnimationFrame(loop);
  }

  function timeUp() {
    lives--;
    drawHearts();
    if (lives <= 0) { end(false, '時間切れ。ハートがなくなりました'); return; }
    // アプリと同じ: ハートを1つ使い、最初から（見つけた所はそのまま）。間に約 1 秒の暗転をはさむ
    state = 'blackout';
    cancelAnimationFrame(raf);
    lastTap = null;
    say('時間切れ！ ハートを1つ使って、最初からもう一度');
    blackout.classList.add('on');
    blackoutTimers = [
      // 真っ暗な間に、絵を変化前・時間を満タンに戻す
      setTimeout(function () {
        setOpacity(0);
        timeFill.style.transform = 'scaleX(1)';
        timebar.classList.remove('warn');
        timeText.textContent = '残り ' + Math.ceil((FADE + GRACE) / 1000) + '秒';
        blackout.classList.remove('on');
      }, BLACKOUT_MS - BLACKOUT_FADE_MS),
      setTimeout(function () {
        blackoutTimers = [];
        state = 'playing';
        clockStart = performance.now();
        rewound = 0;
        say('時間切れ！ ハートを1つ使って、最初からもう一度', 1500);
        loop();
      }, BLACKOUT_MS)
    ];
  }

  function mark(cls, x, y, size) {
    var m = el('div', 'mark pop ' + cls, marks, cls === 'miss' ? '×' : null);
    m.style.left = x * 100 + '%';
    m.style.top = y * 100 + '%';
    if (size) { m.style.width = size * 100 + '%'; m.style.aspectRatio = '1 / 1'; }
    return m;
  }

  function guess(x, y) {
    if (state !== 'playing') return;
    for (var i = 0; i < targets.length; i++) {
      var c = targets[i];
      if (!hits(c, x, y)) continue;
      if (found[c.id]) return; // 見つけ済み: 何もしない（アプリと同じ）
      found[c.id] = true;
      var r = c.rect;
      mark('ring', r[0] + r[2] / 2, r[1] + r[3] / 2, Math.max(0.09, Math.max(r[2], r[3]) * 1.2));
      drawFound();
      if (Object.keys(found).length >= TARGETS) { end(true); return; }
      say('正解！ あと' + (TARGETS - Object.keys(found).length) + '箇所', 1600);
      return;
    }
    misses.push([x, y]);
    mark('miss', x, y);
    lives--;
    drawHearts();
    if (lives <= 0) { end(false, 'ハートがなくなりました'); return; }
    rewound += Math.min(REWIND, elapsed()); // 変化が 5 秒ぶん戻る（時間も 5 秒増える）
    say('そこは変わっていないみたい…（変化が5秒戻ります）', 1800);
  }

  function end(cleared, text) {
    frozenElapsed = elapsed();
    state = cleared ? 'cleared' : 'failed';
    cancelAnimationFrame(raf);
    rule(3);
    say(cleared ? 'クリア！ 3箇所すべて見つけました' : text + '。どこが変わっていたか、確かめてみよう');
    answerBtn.hidden = retryBtn.hidden = false;
    answerBtn.textContent = '正解を確認';
  }

  function toggleAnswer() {
    if (state === 'answer') { stopAnswer(); return; }
    state = 'answer';
    marks.hidden = true;
    var on = false, tag = el('div', 'answer-tag', board, '変化前');
    tag.id = 'answer-tag';
    setOpacity(0);
    answerTimer = setInterval(function () {
      on = !on;
      setOpacity(on ? 1 : 0);
      tag.textContent = on ? '変化後' : '変化前';
    }, ANSWER_MS);
    answerBtn.textContent = '確認をやめる';
    say('変化前と変化後を、0.5秒ごとに切り替えています');
  }

  function stopAnswer() {
    clearInterval(answerTimer);
    var t = document.getElementById('answer-tag');
    if (t) t.remove();
    marks.hidden = false;
    setOpacity(Math.min(1, frozenElapsed / FADE));
    state = Object.keys(found).length >= TARGETS ? 'cleared' : 'failed';
    answerBtn.textContent = '正解を確認';
    say(state === 'cleared' ? 'クリア！ 3箇所すべて見つけました' : 'もう一度挑戦すると、変化する箇所が変わります');
  }

  // ダブルタッチ: 0.5 秒以内に、ほぼ同じ所を2回（アプリと同じ）
  board.addEventListener('pointerdown', function (ev) {
    if (state !== 'playing') return;
    var b = board.getBoundingClientRect();
    var now = performance.now(), px = ev.clientX, py = ev.clientY;
    if (lastTap && now - lastTap.t <= DOUBLE_MS && Math.hypot(px - lastTap.x, py - lastTap.y) <= DOUBLE_PX) {
      lastTap = null;
      guess((px - b.left) / b.width, (py - b.top) / b.height);
    } else {
      lastTap = { t: now, x: px, y: py };
    }
  });
  board.addEventListener('dblclick', function (ev) { ev.preventDefault(); });
  answerBtn.addEventListener('click', toggleAnswer);
  retryBtn.addEventListener('click', countdown);

  // 画像を先に読み込んでおく
  S.changes.forEach(function (c) { new Image().src = BASE + c.patch; });
  // 確認用（?debug のときだけ）: 選ばれた3箇所を外から見られるようにする
  if (/[?&]debug\b/.test(location.search)) window.__demo = { targets: function () { return targets; }, state: function () { return state; } };
  intro();
})();
