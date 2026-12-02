/* ============================================================
   SUPER PHILLY RUNNER
   A classic side-scrolling platformer set in Philadelphia.
   No engine, no build step: plain canvas + JS.
   ============================================================ */
(function () {
  'use strict';

  // ---------------- config ----------------
  var TILE = 32, VIEW_W = 960, VIEW_H = 544, COLS = 200, ROWS = 17;
  var WORLD_W = COLS * TILE, WORLD_H = ROWS * TILE;
  var GRAV = 0.62, MAX_FALL = 13;
  var WALK = 4.0, RUN = 6.4, ACC = 0.32, AIR_ACC = 0.22, FRIC = 0.3;
  var JUMP = 13.6;                          // ~149px apex: clears 4-tile pipes
  var GROUND_Y = 15 * TILE;              // top surface of the street
  var GOAL_X = 194 * TILE;               // liberty bell trigger
  var FONT = '"Press Start 2P","Courier New",monospace';

  var cv = document.getElementById('game');
  var ctx = cv.getContext('2d');

  // ---------------- helpers ----------------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rr(x, y, w, h, r) {           // rounded rect path
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  var seed = 1337;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function rrng(a, b) { return a + rnd() * (b - a); }
  function hash2(x, y) { var n = x * 374761393 + y * 668265263; n = (n ^ (n >> 13)) * 1274126177; return ((n ^ (n >> 16)) >>> 0) / 4294967295; }

  // ---------------- audio ----------------
  var AC = null, muted = false;
  function audio() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(f, d, f2, type, vol, delay) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    type = type || 'square'; vol = vol == null ? 0.09 : vol; delay = delay || 0;
    var t0 = ac.currentTime + delay;
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(1, f), t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t0 + d);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    o.connect(g); g.connect(ac.destination);
    o.start(t0); o.stop(t0 + d + 0.03);
  }
  var SFX = {
    jump:   function () { tone(320, 0.14, 700, 'square', 0.08); },
    coin:   function () { tone(988, 0.07, 0, 'square', 0.08); tone(1319, 0.2, 0, 'square', 0.08, 0.07); },
    stomp:  function () { tone(240, 0.12, 60, 'triangle', 0.16); },
    bump:   function () { tone(130, 0.08, 70, 'square', 0.12); },
    brk:    function () { tone(700, 0.16, 90, 'sawtooth', 0.11); tone(180, 0.1, 60, 'square', 0.08, 0.03); },
    power:  function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.09, 0, 'square', 0.09, i * 0.07); }); },
    grow:   function () { [392, 523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.08, 0, 'triangle', 0.1, i * 0.06); }); },
    fire:   function () { tone(900, 0.1, 180, 'sawtooth', 0.08); },
    hurt:   function () { tone(420, 0.3, 90, 'sawtooth', 0.12); },
    die:    function () { [784, 740, 698, 523, 392, 330].forEach(function (f, i) { tone(f, 0.14, 0, 'triangle', 0.12, i * 0.13); }); },
    oneup:  function () { [659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.1, 0, 'square', 0.09, i * 0.08); }); },
    hurry:  function () { tone(1047, 0.1, 0, 'square', 0.1); tone(1047, 0.1, 0, 'square', 0.1, 0.2); },
    clear:  function () { [523, 659, 784, 1047, 784, 1047, 1319, 1568].forEach(function (f, i) { tone(f, 0.16, 0, 'triangle', 0.11, i * 0.14); }); },
    start:  function () { [392, 523, 659].forEach(function (f, i) { tone(f, 0.1, 0, 'square', 0.09, i * 0.09); }); }
  };
  function sfx(n) { if (SFX[n]) SFX[n](); }

  // ---------------- background music ----------------
  // philly-song.mp3 sits next to super-philly.html and loops during play.
  var music = null, musicRetry = 0;
  function initMusic() {
    if (music !== null || typeof Audio === 'undefined') return;
    try {
      music = new Audio('philly-song.mp3');
      music.loop = true;
      music.volume = 0.55;
      music.preload = 'auto';
    } catch (e) { music = null; }
  }
  function syncMusic() {
    initMusic();
    if (!music) return;
    music.muted = muted;
    var want = (G.mode === 'title' || G.mode === 'play') && !G.paused;
    if (want) {
      if (music.paused && musicRetry <= 0) {
        musicRetry = 45;                       // don't spam play() while autoplay-blocked
        var pr = music.play();
        if (pr && pr.catch) pr.catch(function () {});
      }
    } else if (!music.paused) {
      music.pause();                           // keeps position: resumes on respawn
    }
    if (musicRetry > 0) musicRetry--;
  }

  // ---------------- input ----------------
  var keys = { left: false, right: false, jump: false, run: false, fire: false };
  var jumpBuf = 0, anyKeyFlag = false;
  var KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    Space: 'jump', ArrowUp: 'jump', KeyW: 'jump', KeyK: 'jump',
    ShiftLeft: 'run', ShiftRight: 'run',
    KeyX: 'fire', KeyJ: 'fire', ControlLeft: 'fire', ControlRight: 'fire'
  };
  window.addEventListener('keydown', function (e) {
    var k = KEYMAP[e.code];
    if (k) { keys[k] = true; if (k === 'jump') jumpBuf = 8; e.preventDefault(); }
    anyKeyFlag = true;
    if (e.code === 'Enter' || (e.code === 'Space' && G.mode !== 'play')) {
      e.preventDefault();
      if (G.mode === 'title' || G.mode === 'gameover' || G.mode === 'clear') startGame();
    }
    if (e.code === 'KeyP' && G.mode === 'play') G.paused = !G.paused;
    if (e.code === 'KeyM') muted = !muted;
    if (['ArrowUp', 'ArrowDown', 'Space'].indexOf(e.code) >= 0) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) {
    var k = KEYMAP[e.code];
    if (k) { keys[k] = false; e.preventDefault(); }
  });
  window.addEventListener('blur', function () {
    keys.left = keys.right = keys.jump = keys.run = keys.fire = false;
  });
  cv.addEventListener('click', function () {
    audio();
    if (G.mode !== 'play') startGame();
    else if (G.paused) G.paused = false;
  });

  // ---- touch screen buttons (phones/tablets) ----
  function bindTouch(id, keyName, isJump) {
    var el = document.getElementById(id);
    if (!el) return;
    var press = function (e) {
      e.preventDefault(); audio();
      keys[keyName] = true;
      if (isJump) jumpBuf = 8;
      el.classList.add('on');
      if (G.mode !== 'play') startGame();
    };
    var release = function (e) {
      if (e) e.preventDefault();
      keys[keyName] = false;
      el.classList.remove('on');
    };
    el.addEventListener('pointerdown', press);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  bindTouch('btn-left', 'left');
  bindTouch('btn-right', 'right');
  bindTouch('btn-run', 'run');
  bindTouch('btn-fire', 'fire');
  bindTouch('btn-jump', 'jump', true);

  // ---- best score (persists across sessions) ----
  function loadBest() {
    try { G.best = parseInt(localStorage.getItem('philly-best') || '0', 10) || 0; }
    catch (e) { G.best = 0; }
  }
  function saveBest() {
    if (G.score > G.best) {
      G.best = G.score;
      try { localStorage.setItem('philly-best', String(G.best)); } catch (e) {}
    }
  }

  // ---- go fullscreen + landscape on phones when the game starts ----
  function goImmersive() {
    try {
      if (window.matchMedia && window.matchMedia('(pointer:coarse)').matches) {
        var el = document.documentElement;
        if (el.requestFullscreen) el.requestFullscreen().catch(function () {});
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {});
      }
    } catch (e) {}
  }

  // ---------------- global state ----------------
  var G = {
    mode: 'title', paused: false,
    score: 0, dollars: 0, lives: 3, best: 0,
    time: 300, timeFrames: 0, hurryShown: false,
    checkpoint: 0, frame: 0, camX: 0,
    clearT: 0, deathT: 0, bellSwing: 0
  };

  var map, enemies, bills, items, fireballs, particles, pops, bumps;
  var player = null;

  // ---------------- level ----------------
  // legend: X street | # stone | B brick | ? money block | ! cheesesteak
  //         @ salmon | * pretzel star | p pipe | u used
  //         (extracted at build) o dollar bill | e rat | t train | k cupcake
  function buildLevel() {
    var m = [], y, x, i;
    for (y = 0; y < ROWS; y++) { m[y] = []; for (x = 0; x < COLS; x++) m[y][x] = ' '; }
    // put(x, y, ch) — also accepts put(ch, x, y) for the dynamic markers
    function put(a, b, c) {
      var px, py, ch;
      if (typeof a === 'string') { ch = a; px = b; py = c; }
      else { px = a; py = b; ch = c; }
      if (px >= 0 && px < COLS && py >= 0 && py < ROWS) m[py][px] = ch;
    }
    function rect(px, py, w, h, ch) { for (var j = 0; j < h; j++) for (var i2 = 0; i2 < w; i2++) put(px + i2, py + j, ch); }
    function ground(a, b) { rect(a, 15, b - a + 1, 2, 'X'); }
    function pipe(px, h) { rect(px, 15 - h, 2, h, 'p'); }
    function stair(px, h) { for (i = 0; i < h; i++) put(px + i, 14 - i, '#'); }
    function rowOf(px0, px1, py, ch) { for (var q = px0; q <= px1; q++) put(q, py, ch); }

    // street segments (pits between them)
    [[0, 44], [49, 74], [80, 111], [118, 149], [155, 199]].forEach(function (s) { ground(s[0], s[1]); });

    // --- section A: start of Broad Street ---
    put(10, 11, '?'); put(12, 11, 'B'); put(13, 11, '?'); put(14, 11, 'B');
    put('e', 24, 14); put('e', 38, 14);
    put('o', 26, 12); put('o', 27, 12); put('o', 28, 12);
    pipe(32, 2);
    put('o', 40, 12); put('o', 41, 11); put('o', 42, 12);

    // --- pit 1 (cols 45-48) with a money arc ---
    put('o', 45, 12); put('o', 46, 11); put('o', 47, 11); put('o', 48, 12);

    // --- section B: pipes + first cheesesteak ---
    pipe(52, 2); pipe(58, 4); pipe(64, 3);
    put('e', 55, 14); put('e', 62, 14); put('e', 71, 14);
    put('B', 60, 11); put('!', 61, 11); put('B', 62, 11);
    put('o', 58, 10); put('o', 59, 10);
    put('B', 68, 11); put('B', 69, 11);
    put('o', 70, 11); put('o', 71, 11);

    // --- pit 2 (cols 75-79) ---
    put('o', 76, 12); put('o', 77, 11); put('o', 78, 11); put('o', 79, 12);

    // --- section C: stairs, salmon, high platform, METRO train ---
    stair(84, 4);
    put('e', 90, 14); put('e', 106, 14);
    put('B', 93, 11); put('@', 94, 11); put('B', 95, 11);
    put('o', 97, 12); put('o', 98, 12);
    rect(100, 9, 5, 1, '#');
    put('o', 101, 8); put('o', 102, 8); put('o', 103, 8);
    put('t', 109, 13);

    // --- pit 3 (cols 112-117) with stepping bricks ---
    put('B', 114, 12); put('B', 115, 12);
    put('o', 114, 10); put('o', 115, 10);

    // --- section D: rowhouse roofs, star, cupcake, second train ---
    put('B', 120, 11); put('B', 121, 11); put('?', 122, 11);
    put('B', 123, 11); put('B', 124, 11); put('B', 125, 11);
    rect(127, 10, 5, 1, '#'); put('*', 129, 7);
    put('o', 127, 6); put('o', 131, 6);
    put('e', 134, 14); put('e', 141, 14);
    put('k', 137, 11);
    put('B', 143, 11); put('?', 144, 11); put('B', 145, 11);
    put('t', 146, 13);

    // --- pit 4 (cols 150-154) ---
    put('o', 151, 12); put('o', 152, 11); put('o', 153, 11); put('o', 154, 12);

    // --- section E: final run to the Liberty Bell ---
    put('e', 158, 14); put('e', 166, 14); put('e', 172, 14); put('e', 188, 14);
    put('B', 161, 11); put('?', 162, 11); put('B', 163, 11);
    put('o', 168, 12); put('o', 169, 12);
    stair(176, 5);
    pipe(184, 3);
    put('o', 186, 12); put('o', 187, 12);

    // --- extract dynamic things from the map ---
    var en = [], bl = [], it = [];
    for (y = 0; y < ROWS; y++) {
      for (x = 0; x < COLS; x++) {
        var ch = m[y][x];
        if (ch === 'e') {
          m[y][x] = ' ';
          en.push({ type: 'rat', x: x * TILE, y: y * TILE, w: 30, h: 24, vx: -1.3, vy: 0, dir: -1, onGround: false, squash: 0, anim: rnd() * 6 });
        } else if (ch === 't') {
          m[y][x] = ' ';
          var lo = x, hi = x;
          while (lo > 0 && m[15][lo - 1] === 'X') lo--;
          while (hi < COLS - 1 && m[15][hi + 1] === 'X') hi++;
          var tw = 110, th = 56;
          var minX = lo * TILE + 4, maxX = (hi + 1) * TILE - tw - 4;
          en.push({ type: 'train', x: clamp(x * TILE, minX, maxX), y: GROUND_Y - th, w: tw, h: th, vx: -3.4, vy: 0, dir: -1, minX: minX, maxX: maxX, anim: 0, squash: 0 });
        } else if (ch === 'o') {
          m[y][x] = ' ';
          bl.push({ x: x * TILE + 3, y: y * TILE + 3, phase: rnd() * 6.28, taken: false });
        } else if (ch === 'k') {
          m[y][x] = ' ';
          it.push(mkItem('oneup', x * TILE + 3, y * TILE + 4, 0));
        }
      }
    }
    return { map: m, enemies: en, bills: bl, items: it };
  }

  function mkItem(type, x, y, spawn) {
    return {
      type: type, x: x, y: y, w: 26, h: 26,
      vx: type === 'star' ? 1.7 : -1.3, vy: 0,
      onGround: false, spawn: spawn || 0, spawnY: 0, anim: 0
    };
  }

  function resetLevel() {
    var L = buildLevel();
    map = L.map; enemies = L.enemies; bills = L.bills; items = L.items;
    fireballs = []; particles = []; pops = []; bumps = {};
    G.time = 300; G.timeFrames = 0; G.hurryShown = false;
    G.bellSwing = 0;
    setPlayerAt(G.checkpoint);
    G.camX = clamp(player.x - VIEW_W * 0.4, 0, WORLD_W - VIEW_W);
  }

  function setPlayerAt(x) {
    player = {
      x: x, y: GROUND_Y - 30, w: 22, h: 30,
      vx: 0, vy: 0, onGround: true, face: 1,
      power: 'small', star: 0, inv: 0, anim: 0,
      coyote: 6, fireCd: 0, pose: 'idle'
    };
  }

  function startGame() {
    G.mode = 'play'; G.paused = false;
    G.score = 0; G.dollars = 0; G.lives = 3; G.checkpoint = 0;
    resetLevel();
    sfx('start');
    goImmersive();
  }

  // ---------------- tile physics ----------------
  var SOLID = { X: 1, '#': 1, B: 1, '?': 1, '!': 1, '@': 1, '*': 1, p: 1, u: 1 };
  function tileAt(tx, ty) {
    if (tx < 0 || tx >= COLS) return 'X';            // walls at level edges
    if (ty < 0) return ' ';
    if (ty >= ROWS) return ' ';                      // the pit below
    return map[ty][tx];
  }
  function isSolid(tx, ty) { return !!SOLID[tileAt(tx, ty)]; }
  function solidAtPx(px, py) { return isSolid(Math.floor(px / TILE), Math.floor(py / TILE)); }

  var blockTile = null;                        // tile char that last blocked a horizontal move
  function moveX(e, dx) {
    if (dx === 0) return false;
    e.x += dx;
    var y0 = e.y + 3, y1 = e.y + e.h - 3;
    var ty0 = Math.floor(y0 / TILE), ty1 = Math.floor(y1 / TILE), ty, tx;
    if (dx > 0) {
      tx = Math.floor((e.x + e.w - 1) / TILE);
      for (ty = ty0; ty <= ty1; ty++) if (isSolid(tx, ty)) { e.x = tx * TILE - e.w - 0.01; e.vx = 0; blockTile = tileAt(tx, ty); return true; }
    } else {
      tx = Math.floor(e.x / TILE);
      for (ty = ty0; ty <= ty1; ty++) if (isSolid(tx, ty)) { e.x = (tx + 1) * TILE + 0.01; e.vx = 0; blockTile = tileAt(tx, ty); return true; }
    }
    return false;
  }

  function moveY(e, dy) {
    if (dy === 0) return false;
    e.y += dy;
    var x0 = e.x + 4, x1 = e.x + e.w - 4;
    var tx0 = Math.floor(x0 / TILE), tx1 = Math.floor(x1 / TILE), tx, ty;
    if (dy > 0) {
      ty = Math.floor((e.y + e.h - 1) / TILE);
      for (tx = tx0; tx <= tx1; tx++) if (isSolid(tx, ty)) { e.y = ty * TILE - e.h; e.vy = 0; e.onGround = true; return true; }
      e.onGround = false;
    } else {
      ty = Math.floor(e.y / TILE);
      for (tx = tx0; tx <= tx1; tx++) if (isSolid(tx, ty)) { e.y = (ty + 1) * TILE; e.vy = 0; if (e === player) bumpTile(tx, ty); return true; }
    }
    return false;
  }

  function bumpTile(tx, ty) {
    var ch = tileAt(tx, ty);
    if (ch === '?' || ch === '!' || ch === '@' || ch === '*') {
      map[ty][tx] = 'u';
      var type = ch === '?' ? 'bill' : ch === '!' ? 'cheese' : ch === '@' ? 'salmon' : 'star';
      if (type === 'bill') {
        G.dollars++; G.score += 200; sfx('coin');
        pop(tx * TILE + 16, ty * TILE - 6, '+200');
        spark(tx * TILE + 16, ty * TILE - 4, '#7dd87d');
      } else {
        items.push(mkItem(type, tx * TILE + 3, ty * TILE, 24));
        items[items.length - 1].spawnY = ty * TILE;
        sfx('power');
      }
      bumps[tx + ',' + ty] = 14;
    } else if (ch === 'B') {
      if (player.power !== 'small') {
        map[ty][tx] = ' ';
        G.score += 50; sfx('brk');
        debris(tx * TILE + 16, ty * TILE + 16);
        pop(tx * TILE + 16, ty * TILE, '+50');
      } else { bumps[tx + ',' + ty] = 14; sfx('bump'); }
    } else if (ch === 'X' || ch === '#' || ch === 'p' || ch === 'u') {
      bumps[tx + ',' + ty] = 14; sfx('bump');
    }
  }

  // ---------------- fx ----------------
  function pop(x, y, text) { pops.push({ x: x, y: y, text: text, life: 60 }); }
  function spark(x, y, color) {
    for (var i = 0; i < 6; i++) {
      var a = (i / 6) * Math.PI * 2;
      particles.push({ x: x, y: y, vx: Math.cos(a) * 2.4, vy: Math.sin(a) * 2.4 - 1, life: 26, color: color, size: 3, grav: 0.12 });
    }
  }
  function debris(x, y) {
    for (var i = 0; i < 4; i++) {
      particles.push({
        x: x + (i % 2 ? 8 : -8), y: y + (i > 1 ? 8 : -8),
        vx: (i % 2 ? 2.2 : -2.2), vy: (i > 1 ? -4 : -7),
        life: 70, color: '#b0532f', size: 11, grav: 0.42, spin: 0.2
      });
    }
  }

  // ---------------- player ----------------
  function applyPower(type) {
    var p = player;
    if (type === 'cheese') {
      if (p.power === 'small') { if (grow()) { pop(p.x + 11, p.y - 8, 'WIT?'); sfx('grow'); return; } }
      G.score += 1000; pop(p.x + 11, p.y - 8, '+1000'); sfx('coin');
    } else if (type === 'salmon') {
      if (p.power === 'small') { if (!grow()) { G.score += 1000; } }
      p.power = 'fire';
      pop(p.x + 11, p.y - 8, 'OMEGA!'); sfx('grow');
    } else if (type === 'star') {
      p.star = 660; pop(p.x + 11, p.y - 8, 'BOOM!'); sfx('power');
    } else if (type === 'oneup') {
      G.lives++; pop(p.x + 11, p.y - 8, '+1UP'); sfx('oneup');
    }
  }

  function canGrow() {
    var p = player;
    var ny = p.y - 24, nh = 54, nw = 28, nx = p.x - 3;
    if (ny < 0) return false;
    var tx0 = Math.floor((nx + 4) / TILE), tx1 = Math.floor((nx + nw - 4) / TILE);
    var ty0 = Math.floor(ny / TILE), ty1 = Math.floor((ny + nh - 3) / TILE);
    for (var ty = ty0; ty <= ty1; ty++) for (var tx = tx0; tx <= tx1; tx++) if (isSolid(tx, ty)) return false;
    return true;
  }
  function grow() {
    var p = player;
    if (!canGrow()) return false;
    p.x -= 3; p.y -= 24; p.w = 28; p.h = 54; p.power = 'big';
    return true;
  }
  function shrink(toSmall) {
    var p = player;
    p.y += p.h - 30; p.x += (p.w - 22) / 2; p.w = 22; p.h = 30;
    if (toSmall) p.power = 'small';
  }

  function hurtPlayer() {
    var p = player;
    if (p.inv > 0 || p.star > 0 || G.mode !== 'play') return;
    if (p.power === 'fire') { p.power = 'big'; p.inv = 90; sfx('hurt'); }
    else if (p.power === 'big') { shrink(true); p.inv = 90; sfx('hurt'); }
    else killPlayer();
  }

  function killPlayer() {
    if (G.mode !== 'play') return;
    G.mode = 'dying'; G.deathT = 0;
    player.vy = -11; player.vx = 0;
    sfx('die');
  }

  function updatePlayer() {
    var p = player;
    if (p.inv > 0) p.inv--;
    if (p.star > 0) p.star--;
    if (p.fireCd > 0) p.fireCd--;
    if (p.autoHop > 0) p.autoHop--;

    var maxSpd = keys.run ? RUN : WALK;
    var wantL = keys.left, wantR = keys.right;
    if (wantL && !wantR) { p.vx -= p.onGround ? ACC : AIR_ACC; p.face = -1; }
    else if (wantR && !wantL) { p.vx += p.onGround ? ACC : AIR_ACC; p.face = 1; }
    else if (p.onGround) {
      if (p.vx > 0) p.vx = Math.max(0, p.vx - FRIC);
      else p.vx = Math.min(0, p.vx + FRIC);
    }
    p.vx = clamp(p.vx, -maxSpd, maxSpd);

    if (jumpBuf > 0) jumpBuf--;
    if (p.coyote > 0) p.coyote--;
    if (jumpBuf > 0 && p.coyote > 0) {
      p.vy = -JUMP; p.onGround = false; p.coyote = 0; jumpBuf = 0;
      sfx('jump');
    }
    if (!keys.jump && !(p.autoHop > 0) && p.vy < -4.5) p.vy = -4.5;

    p.vy = Math.min(MAX_FALL, p.vy + GRAV);
    var blocked = moveX(p, p.vx);
    // auto-hop: run into a pipe or stair on the ground and he vaults it —
    // holding right keeps flowing past the obstacle (pits/enemies still need real jumps)
    if (blocked && p.onGround && (wantL || wantR) && (blockTile === 'p' || blockTile === '#')) {
      p.vy = -JUMP; p.onGround = false; p.coyote = 0; p.autoHop = 18; sfx('jump');
    }
    p.onGround = false;
    moveY(p, p.vy);
    if (p.onGround) p.coyote = 6;

    // fireballs
    if (keys.fire && p.power === 'fire' && p.fireCd <= 0) {
      var live = fireballs.filter(function (f) { return f.life > 0; }).length;
      if (live < 2) {
        fireballs.push({ x: p.x + (p.face > 0 ? p.w : -12), y: p.y + p.h * 0.35, w: 12, h: 12, vx: p.face * 7.5, vy: 3, life: 220, bounces: 0 });
        p.fireCd = 14; sfx('fire');
      }
    }

    // pose
    if (!p.onGround) p.pose = 'jump';
    else if ((wantL && p.vx > 1.2) || (wantR && p.vx < -1.2)) p.pose = 'skid';
    else if (Math.abs(p.vx) > 0.35) p.pose = 'run';
    else p.pose = 'idle';
    p.anim += Math.abs(p.vx) * 0.16 + (p.pose === 'run' ? 0.04 : 0);

    // fell in a pit
    if (p.y > WORLD_H + 40) killPlayer();

    // checkpoint
    if (G.checkpoint === 0 && p.x >= 118 * TILE) {
      G.checkpoint = 119 * TILE;
      pop(p.x, p.y - 10, 'CHECK!'); sfx('coin');
    }
  }

  // ---------------- items ----------------
  function updateItems() {
    for (var i = items.length - 1; i >= 0; i--) {
      var it = items[i];
      if (it.spawn > 0) {
        it.spawn--; it.y -= 32 / 24;
        if (it.spawn === 0) it.y = Math.round(it.y);
        continue;
      }
      it.anim += 0.15;
      var wasGround = it.onGround;
      if (it.type === 'star') it.vy = Math.min(MAX_FALL, it.vy + GRAV);
      else it.vy = Math.min(MAX_FALL, it.vy + GRAV);
      if (moveX(it, it.vx)) it.vx = -it.vx || 1.3;
      it.onGround = false;
      moveY(it, it.vy);
      if (it.type === 'star' && it.onGround && !wasGround) it.vy = -6.5;
      // edge turning (so they don't walk into pits)
      var footY = it.y + it.h + 3;
      var aheadX = it.vx > 0 ? it.x + it.w + 2 : it.x - 2;
      if (it.onGround && !solidAtPx(aheadX, footY)) it.vx = -it.vx;
      if (it.x < 0) { it.x = 0; it.vx = Math.abs(it.vx); }
      if (it.x + it.w > WORLD_W) { it.x = WORLD_W - it.w; it.vx = -Math.abs(it.vx); }

      // pickup
      if (overlap(player, it)) {
        applyPower(it.type);
        items.splice(i, 1);
      }
    }
  }

  // ---------------- enemies ----------------
  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function killEnemy(e, how) {
    var idx = enemies.indexOf(e);
    if (idx < 0) return;
    enemies.splice(idx, 1);
    G.score += how === 'star' ? 300 : 200;
    pop(e.x + e.w / 2, e.y, how === 'star' ? '+300' : '+200');
    spark(e.x + e.w / 2, e.y + e.h / 2, how === 'fire' ? '#ff9a3c' : '#ffe36e');
    if (how !== 'stomp') sfx('stomp');
  }

  function updateEnemies() {
    var p = player;
    for (var i = enemies.length - 1; i >= 0; i--) {
      var e = enemies[i];
      if (e.squash > 0) { e.squash--; if (e.squash === 0) enemies.splice(i, 1); continue; }

      if (e.type === 'rat') {
        e.anim += 0.2;
        e.vx = 1.3 * e.dir;
        if (moveX(e, e.vx)) e.dir *= -1;
        var footY = e.y + e.h + 3;
        var aheadX = e.dir > 0 ? e.x + e.w + 2 : e.x - 2;
        if (e.onGround && !solidAtPx(aheadX, footY)) e.dir *= -1;
        e.onGround = false;
        e.vy = Math.min(MAX_FALL, e.vy + GRAV);
        moveY(e, e.vy);
        if (e.y > WORLD_H + 60) { enemies.splice(i, 1); continue; }
      } else if (e.type === 'train') {
        e.anim += Math.abs(e.vx) * 0.3;
        e.x += e.vx;
        if (e.x <= e.minX) { e.x = e.minX; e.vx = Math.abs(e.vx); e.dir = 1; }
        if (e.x >= e.maxX) { e.x = e.maxX; e.vx = -Math.abs(e.vx); e.dir = -1; }
        // don't drive through solid walls (stairs etc.)
        var noseX = e.vx > 0 ? e.x + e.w + 2 : e.x - 2;
        if (solidAtPx(noseX, GROUND_Y - 12)) { e.vx = -e.vx; e.dir *= -1; }
      }

      // star / fireball contact handled in player collision below
      if (!overlap(p, e)) continue;
      if (p.star > 0) { killEnemy(e, 'star'); continue; }
      if (e.type === 'train') { hurtPlayer(); continue; }
      // stomp?
      if (p.vy > 0 && (p.y + p.h) - p.vy <= e.y + 8) {
        e.squash = 22; e.vx = 0;
        p.vy = keys.jump ? -10 : -7;
        G.score += 100; pop(e.x + e.w / 2, e.y, '+100');
        sfx('stomp');
      } else hurtPlayer();
    }
  }

  // ---------------- fireballs ----------------
  function updateFireballs() {
    for (var i = fireballs.length - 1; i >= 0; i--) {
      var f = fireballs[i];
      f.life--;
      f.vy = Math.min(MAX_FALL, f.vy + 0.45);
      if (moveX(f, f.vx)) { f.life = 0; }
      f.onGround = false;
      if (moveY(f, f.vy) && f.vy === 0 && f.onGround) { f.vy = -6.5; f.bounces++; }
      if (f.bounces > 4 || f.life <= 0 || f.y > WORLD_H + 40) { fireballs.splice(i, 1); continue; }
      for (var j = enemies.length - 1; j >= 0; j--) {
        if (overlap(f, enemies[j])) { killEnemy(enemies[j], 'fire'); fireballs.splice(i, 1); break; }
      }
    }
  }

  // ---------------- pickups / timer / goal ----------------
  function updateBills() {
    for (var i = bills.length - 1; i >= 0; i--) {
      var b = bills[i];
      var box = { x: b.x, y: b.y + Math.sin(G.frame * 0.05 + b.phase) * 4, w: 26, h: 20 };
      if (overlap(player, box)) {
        bills.splice(i, 1);
        G.dollars++; G.score += 200;
        sfx('coin'); spark(b.x + 13, b.y + 10, '#7dd87d');
        if (G.dollars > 0 && G.dollars % 25 === 0) { G.lives++; pop(player.x, player.y - 12, '+1UP'); sfx('oneup'); }
      }
    }
  }

  function updateTimer() {
    G.timeFrames++;
    if (G.timeFrames >= 24) {
      G.timeFrames = 0; G.time--;
      if (G.time === 100 && !G.hurryShown) { G.hurryShown = true; sfx('hurry'); }
      if (G.time <= 0) { G.time = 0; killPlayer(); }
    }
  }

  function checkGoal() {
    if (player.x + player.w >= GOAL_X && G.mode === 'play') {
      G.mode = 'clear'; G.clearT = 0;
      var bonus = G.time * 50;
      G.score += bonus;
      saveBest();
      player.vx = 0;
      sfx('clear');
    }
  }

  // ---------------- update dispatch ----------------
  function updateCamera() {
    var target = player.x + player.w / 2 - VIEW_W * 0.42;
    G.camX = clamp(target, 0, WORLD_W - VIEW_W);
  }

  function update() {
    G.frame++;
    syncMusic();
    if (G.mode === 'title') return;
    if (G.mode === 'play') {
      if (G.paused) return;
      updateTimer();
      updatePlayer();
      updateItems();
      updateEnemies();
      updateFireballs();
      updateBills();
      // fx
      var k;
      for (k in bumps) { bumps[k]--; if (bumps[k] <= 0) delete bumps[k]; }
      for (var i = particles.length - 1; i >= 0; i--) {
        var pt = particles[i];
        pt.x += pt.vx; pt.y += pt.vy; pt.vy += pt.grav || 0; pt.life--;
        if (pt.life <= 0) particles.splice(i, 1);
      }
      for (var j = pops.length - 1; j >= 0; j--) {
        pops[j].y -= 0.7; pops[j].life--;
        if (pops[j].life <= 0) pops.splice(j, 1);
      }
      checkGoal();
      updateCamera();
    } else if (G.mode === 'dying') {
      G.deathT++;
      player.vy = Math.min(MAX_FALL, player.vy + GRAV);
      player.y += player.vy;
      if (G.deathT > 130) {
        G.lives--;
        if (G.lives <= 0) { G.mode = 'gameover'; saveBest(); }
        else { G.mode = 'play'; resetLevel(); }
      }
    } else if (G.mode === 'clear') {
      G.clearT++;
      G.bellSwing = Math.max(0, 0.4 * Math.sin(G.clearT * 0.18) * Math.exp(-G.clearT * 0.012));
      if (G.clearT > 150 && anyKeyFlag) { /* handled in keydown */ }
    }
  }

  // ---------------- background: precomputed Philly ----------------
  var clouds = [], skyline = [], houses = [], decos = [], birds = [];

  function buildBackground() {
    var i;
    for (i = 0; i < 26; i++) clouds.push({ x: rrng(-200, WORLD_W * 0.2 + VIEW_W), y: rrng(30, 190), s: rrng(0.6, 1.5) });

    // skyline (parallax 0.28) — incl. spire tower, glass tower, City Hall
    var sx = -100, kinds = ['gen', 'gen', 'gen', 'liberty', 'gen', 'tower', 'gen', 'cityhall', 'gen', 'gen'];
    while (sx < WORLD_W * 0.28 + VIEW_W + 200) {
      var kind = kinds[Math.floor(rnd() * kinds.length)];
      var w = kind === 'gen' ? rrng(60, 130) : 110;
      var h = kind === 'gen' ? rrng(110, 230) : (kind === 'tower' ? 300 : kind === 'liberty' ? 270 : 210);
      skyline.push({ x: sx, w: w, h: h, kind: kind });
      sx += w + rrng(14, 60);
    }

    // rowhouses (parallax 0.55)
    var hx = -80;
    var cols = ['#9c4a3c', '#8a6a4f', '#4a6a8a', '#5a7a5a', '#8a8a92', '#a8784c', '#7a4a6a'];
    var hi = 0;
    while (hx < WORLD_W * 0.55 + VIEW_W + 200) {
      var hw = rrng(72, 112), hh = rrng(130, 190);
      var hkind = (hi % 7 === 5) ? 'bodega' : (hi % 5 === 3 ? 'store' : 'home');
      houses.push({
        x: hx, w: hw, h: hh, color: hkind === 'bodega' ? '#1d7a3e' : cols[Math.floor(rnd() * cols.length)],
        cornice: rnd() > 0.5 ? '#efe6d4' : '#3a3a44', kind: hkind,
        awn: rnd() > 0.55, lit: rnd() > 0.5, floors: Math.max(2, Math.round(hh / 62))
      });
      hx += hw + rrng(2, 10); hi++;
    }

    // street decorations (world coords, ground level)
    decos = [
      { x: 2 * TILE, type: 'banner', label: 'WELCOME TO PHILLY' },
      { x: 20 * TILE, type: 'hydrant' },
      { x: 36 * TILE, type: 'sign', label: 'PASSYUNK AVE' },
      { x: 51 * TILE, type: 'hydrant' },
      { x: 70 * TILE, type: 'sign', label: 'GO BIRDS!' },
      { x: 82 * TILE, type: 'trash' },
      { x: 97 * TILE, type: 'sign', label: 'BROAD ST' },
      { x: 105 * TILE, type: 'hydrant' },
      { x: 126 * TILE, type: 'trash' },
      { x: 139 * TILE, type: 'sign', label: 'WIT?' },
      { x: 147 * TILE, type: 'hydrant' },
      { x: 160 * TILE, type: 'sign', label: 'THE 215' },
      { x: 171 * TILE, type: 'trash' },
      { x: 190 * TILE, type: 'hydrant' },
      { x: 192 * TILE, type: 'sign', label: 'OLD CITY' }
    ];

    for (i = 0; i < 7; i++) birds.push({ x: rrng(0, WORLD_W * 0.4), y: rrng(60, 200), s: rrng(0.7, 1.2), ph: rnd() * 6.28 });
  }

  function drawCloud(c, cam) {
    var span = WORLD_W * 0.12 + VIEW_W + 600;
    var sx = ((c.x - cam * 0.12) % span + span) % span - 300;
    var s = c.s;
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath();
    ctx.ellipse(sx, c.y, 46 * s, 18 * s, 0, 0, 6.29);
    ctx.ellipse(sx - 28 * s, c.y + 6 * s, 26 * s, 13 * s, 0, 0, 6.29);
    ctx.ellipse(sx + 30 * s, c.y + 7 * s, 28 * s, 12 * s, 0, 0, 6.29);
    ctx.ellipse(sx + 4 * s, c.y - 12 * s, 24 * s, 16 * s, 0, 0, 6.29);
    ctx.fill();
  }

  function drawSkyline(cam) {
    var p = cam * 0.28, base = 486;
    for (var i = 0; i < skyline.length; i++) {
      var b = skyline[i], sx = b.x - p;
      if (sx + b.w < -20 || sx > VIEW_W + 20) continue;
      ctx.fillStyle = '#5f7399';
      if (b.kind === 'liberty') {
        ctx.beginPath();
        ctx.moveTo(sx, base); ctx.lineTo(sx, base - b.h + 60);
        ctx.lineTo(sx + b.w * 0.5, base - b.h); ctx.lineTo(sx + b.w, base - b.h + 60);
        ctx.lineTo(sx + b.w, base); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#6d82a8';
        ctx.fillRect(sx + 8, base - b.h + 74, b.w - 16, 14);
      } else if (b.kind === 'tower') {
        ctx.fillRect(sx, base - b.h, b.w, b.h);
        ctx.fillStyle = '#6d82a8'; ctx.fillRect(sx + 6, base - b.h - 26, 5, 26);
        ctx.fillStyle = '#5f7399';
      } else if (b.kind === 'cityhall') {
        ctx.fillRect(sx + 10, base - b.h + 70, b.w - 20, b.h - 70);
        ctx.fillRect(sx + b.w * 0.25, base - b.h, b.w * 0.5, 80);
        // clock + penn statue
        ctx.fillStyle = '#f2e6c0';
        ctx.beginPath(); ctx.arc(sx + b.w / 2, base - b.h + 34, 9, 0, 6.29); ctx.fill();
        ctx.fillStyle = '#4a5b7a';
        ctx.fillRect(sx + b.w / 2 - 2, base - b.h - 16, 4, 16);
        ctx.beginPath(); ctx.arc(sx + b.w / 2, base - b.h - 20, 4, 0, 6.29); ctx.fill();
      } else {
        ctx.fillRect(sx, base - b.h, b.w, b.h);
      }
      // windows
      ctx.fillStyle = 'rgba(240,244,255,0.5)';
      for (var wy = base - b.h + 14; wy < base - 16; wy += 18) {
        for (var wx = sx + 8; wx < sx + b.w - 10; wx += 16) {
          if (hash2(Math.floor(wx), wy) > 0.45) ctx.fillRect(wx, wy, 6, 9);
        }
      }
    }
  }

  function drawHouses(cam) {
    var p = cam * 0.55, base = 482;
    for (var i = 0; i < houses.length; i++) {
      var h = houses[i], sx = h.x - p;
      if (sx + h.w < -20 || sx > VIEW_W + 20) continue;
      var top = base - h.h;
      ctx.fillStyle = h.color;
      ctx.fillRect(sx, top, h.w, h.h);
      // cornice
      ctx.fillStyle = h.cornice;
      ctx.fillRect(sx - 4, top - 9, h.w + 8, 11);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(sx - 4, top + 2, h.w + 8, 3);

      if (h.kind === 'bodega') {
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 15px ' + FONT;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('BODEGA', sx + h.w / 2, top + 30);
        ctx.fillStyle = '#0d4a22'; ctx.fillRect(sx + 4, top + 12, h.w - 8, 34);
        ctx.fillStyle = '#ffffff'; ctx.fillText('BODEGA', sx + h.w / 2, top + 30);
      } else if (h.kind === 'store') {
        ctx.fillStyle = '#f2e6c0'; ctx.fillRect(sx + 6, top + 16, h.w - 12, 16);
        ctx.fillStyle = '#2a2a33';
        ctx.font = '7px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('DELI', sx + h.w / 2, top + 24);
      }

      // windows
      var cols2 = h.w > 96 ? 3 : 2;
      var pad = 10, ww = Math.min(20, (h.w - pad * 2) / cols2 - 8), wh = 24;
      var startX = sx + (h.w - (cols2 * (ww + 10) - 10)) / 2;
      for (var f = 0; f < h.floors; f++) {
        var wy = top + 44 + f * 46;
        if (wy + wh > base - 34) break;
        for (var c2 = 0; c2 < cols2; c2++) {
          var wx = startX + c2 * (ww + 10);
          ctx.fillStyle = '#efe6d4'; ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
          ctx.fillStyle = (h.lit && f === 0 && c2 === 0) ? '#ffd75e' : '#26313f';
          ctx.fillRect(wx, wy, ww, wh);
          ctx.fillStyle = 'rgba(255,255,255,0.25)';
          ctx.fillRect(wx + 2, wy + 2, ww - 4, 7);
          ctx.fillStyle = '#efe6d4';
          ctx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
          ctx.fillRect(wx, wy + wh / 2 - 1, ww, 2);
        }
      }
      // door + stoop
      var dw = 22, dh = 38, dx = sx + h.w / 2 - dw / 2;
      ctx.fillStyle = '#efe6d4'; ctx.fillRect(dx - 3, base - dh - 14, dw + 6, dh + 14);
      ctx.fillStyle = h.kind === 'bodega' ? '#123f22' : '#2f241c';
      ctx.fillRect(dx, base - dh, dw, dh);
      ctx.fillStyle = '#ffd75e';
      ctx.beginPath(); ctx.arc(dx + dw - 6, base - dh / 2, 2, 0, 6.29); ctx.fill();
      // stoop steps
      ctx.fillStyle = '#b9b3a5';
      ctx.fillRect(dx - 8, base - 14, dw + 16, 7);
      ctx.fillRect(dx - 12, base - 7, dw + 24, 7);
      if (h.awn) {
        for (var a = 0; a < 5; a++) {
          ctx.fillStyle = a % 2 ? '#c8102e' : '#f2e6c0';
          ctx.fillRect(dx - 14 + a * (dw + 28) / 5, base - dh - 12, (dw + 28) / 5, 9);
        }
      }
      // chimney
      ctx.fillStyle = h.cornice;
      ctx.fillRect(sx + h.w - 18, top - 22, 12, 14);
    }
  }

  function drawBirds(cam, t) {
    ctx.strokeStyle = '#3a4150'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (var i = 0; i < birds.length; i++) {
      var b = birds[i];
      var span = WORLD_W * 0.4 + VIEW_W + 400;
      var sx = ((b.x + t * 0.4 - cam * 0.4) % span + span) % span - 200;
      var sy = b.y + Math.sin(t * 0.03 + b.ph) * 14;
      var flap = Math.sin(t * 0.25 + b.ph) * 6;
      ctx.beginPath();
      ctx.moveTo(sx - 9 * b.s, sy - flap);
      ctx.quadraticCurveTo(sx - 4 * b.s, sy + 4, sx, sy);
      ctx.quadraticCurveTo(sx + 4 * b.s, sy + 4, sx + 9 * b.s, sy - flap);
      ctx.stroke();
    }
  }

  function drawDeco(d, cam) {
    var sx = d.x - cam;
    if (sx < -220 || sx > VIEW_W + 60) return;
    if (d.type === 'hydrant') {
      ctx.fillStyle = '#c8102e';
      rr(sx, GROUND_Y - 30, 18, 30, 5); ctx.fill();
      ctx.fillStyle = '#8f0a20';
      rr(sx - 5, GROUND_Y - 22, 28, 10, 4); ctx.fill();
      ctx.fillStyle = '#c8102e';
      ctx.beginPath(); ctx.arc(sx + 9, GROUND_Y - 32, 7, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#ffd75e'; ctx.fillRect(sx + 6, GROUND_Y - 16, 6, 6);
    } else if (d.type === 'trash') {
      ctx.fillStyle = '#5d6470';
      rr(sx, GROUND_Y - 34, 26, 34, 4); ctx.fill();
      ctx.fillStyle = '#4a505c'; ctx.fillRect(sx + 5, GROUND_Y - 34, 3, 34); ctx.fillRect(sx + 16, GROUND_Y - 34, 3, 34);
      ctx.fillStyle = '#6d7484'; rr(sx - 3, GROUND_Y - 40, 32, 8, 3); ctx.fill();
    } else if (d.type === 'sign') {
      ctx.fillStyle = '#6d7484'; ctx.fillRect(sx + 12, GROUND_Y - 66, 5, 66);
      ctx.fillStyle = '#1d7a3e';
      rr(sx - 6, GROUND_Y - 74, 100, 24, 4); ctx.fill();
      ctx.strokeStyle = '#efe6d4'; ctx.lineWidth = 2;
      rr(sx - 3, GROUND_Y - 71, 94, 18, 3); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = '8px ' + FONT;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(d.label, sx + 44, GROUND_Y - 62);
    } else if (d.type === 'banner') {
      ctx.fillStyle = '#6d7484';
      ctx.fillRect(sx, GROUND_Y - 120, 6, 120);
      ctx.fillRect(sx + 300, GROUND_Y - 120, 6, 120);
      ctx.fillStyle = '#c8102e';
      rr(sx + 6, GROUND_Y - 128, 294, 44, 6); ctx.fill();
      ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 3;
      rr(sx + 11, GROUND_Y - 123, 284, 34, 4); ctx.stroke();
      ctx.fillStyle = '#ffd75e'; ctx.font = '13px ' + FONT;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(d.label, sx + 153, GROUND_Y - 106);
    }
  }

  function drawBackground(cam) {
    // sky
    var g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, '#69b7e8'); g.addColorStop(0.6, '#a8d8f0'); g.addColorStop(1, '#e8f3e0');
    ctx.fillStyle = g; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // sun
    ctx.fillStyle = 'rgba(255,240,170,0.9)';
    ctx.beginPath(); ctx.arc(820, 90, 42, 0, 6.29); ctx.fill();
    for (var i = 0; i < clouds.length; i++) drawCloud(clouds[i], cam);
    drawBirds(cam, G.frame);
    drawSkyline(cam);
    drawHouses(cam);
  }

  // ---------------- tiles ----------------
  function bumpOffset(tx, ty) {
    var t = bumps[tx + ',' + ty];
    if (!t) return 0;
    return -Math.sin((14 - t) / 14 * Math.PI) * 9;
  }

  function drawTile(ch, tx, ty, sx, sy) {
    switch (ch) {
      case 'X': {
        ctx.fillStyle = '#4b4751'; ctx.fillRect(sx, sy, TILE, TILE);
        // cobble joints
        ctx.fillStyle = '#413e48';
        var row = Math.floor(ty);
        for (var yy = 8; yy < 32; yy += 8) ctx.fillRect(sx, sy + yy, TILE, 1);
        for (var xx = ((row % 2) ? 8 : 20); xx < 32; xx += 16) ctx.fillRect(sx + xx, sy, 1, 8);
        var hsh = hash2(tx, ty);
        if (hsh > 0.7) { ctx.fillStyle = '#3a3742'; ctx.fillRect(sx + 6 + hsh * 10, sy + 12, 9, 1); ctx.fillRect(sx + 14, sy + 6 + hsh * 8, 1, 7); }
        if (!isSolid(tx, ty - 1)) {
          ctx.fillStyle = '#8d8d99'; ctx.fillRect(sx, sy, TILE, 5);      // curb
          ctx.fillStyle = '#6e6e7a'; ctx.fillRect(sx, sy + 5, TILE, 2);
        }
        break;
      }
      case 'B': {
        ctx.fillStyle = '#b0532f'; ctx.fillRect(sx, sy, TILE, TILE);
        ctx.fillStyle = '#7c3a1e';
        for (var by = 0; by < 32; by += 8) ctx.fillRect(sx, sy + by, TILE, 1);
        for (var bxx = 0; bxx < 32; bxx += 16) {
          ctx.fillRect(sx + bxx, sy, 1, 8);
          ctx.fillRect(sx + ((bxx + 8) % 32), sy + 8, 1, 8);
          ctx.fillRect(sx + bxx, sy + 16, 1, 8);
          ctx.fillRect(sx + ((bxx + 8) % 32), sy + 24, 1, 8);
        }
        if (!isSolid(tx, ty - 1)) { ctx.fillStyle = '#cd6a41'; ctx.fillRect(sx, sy, TILE, 3); }
        break;
      }
      case '#': {
        ctx.fillStyle = '#8d8d95'; ctx.fillRect(sx, sy, TILE, TILE);
        ctx.fillStyle = '#a9a9b1'; ctx.fillRect(sx, sy, TILE, 3); ctx.fillRect(sx, sy, 3, TILE);
        ctx.fillStyle = '#6b6b73'; ctx.fillRect(sx, sy + 29, TILE, 3); ctx.fillRect(sx + 29, sy, 3, TILE);
        ctx.strokeStyle = '#7c7c84'; ctx.lineWidth = 1;
        ctx.strokeRect(sx + 7.5, sy + 7.5, 17, 17);
        break;
      }
      case '?': case '!': case '@': case '*': {
        ctx.fillStyle = '#e6b422'; rr(sx + 1, sy + 1, 30, 30, 5); ctx.fill();
        ctx.strokeStyle = '#a87c10'; ctx.lineWidth = 3; rr(sx + 2.5, sy + 2.5, 27, 27, 4); ctx.stroke();
        ctx.fillStyle = '#a87c10';
        [[5, 5], [27, 5], [5, 27], [27, 27]].forEach(function (r) {
          ctx.beginPath(); ctx.arc(sx + r[0], sy + r[1], 1.8, 0, 6.29); ctx.fill();
        });
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (ch === '?') {
          ctx.fillStyle = '#5a3c06'; ctx.font = 'bold 17px ' + FONT;
          ctx.fillText('$', sx + 16, sy + 17);
        } else {
          ctx.save(); ctx.translate(sx + 16, sy + 16);
          if (ch === '!') {            // cheesesteak glyph
            ctx.fillStyle = '#e3a863'; rr(-11, -4, 22, 9, 5); ctx.fill();
            ctx.fillStyle = '#8a4f2a'; ctx.fillRect(-9, -3, 18, 4);
            ctx.fillStyle = '#f4c531'; ctx.fillRect(-8, 1, 16, 2);
          } else if (ch === '@') {     // salmon glyph
            ctx.fillStyle = '#f47a55'; rr(-11, -4, 22, 9, 5); ctx.fill();
            ctx.fillStyle = '#ffd9c4'; ctx.fillRect(-7, -3, 3, 7); ctx.fillRect(-1, -3, 3, 7); ctx.fillRect(5, -3, 3, 7);
            ctx.fillStyle = '#c9ced6'; ctx.fillRect(-11, 2, 22, 2);
          } else {                     // star glyph
            drawStarPath(ctx, 0, 0, 11, 5, 5);
            ctx.fillStyle = '#fff3b0'; ctx.fill();
            ctx.strokeStyle = '#a87c10'; ctx.lineWidth = 1.5; ctx.stroke();
          }
          ctx.restore();
        }
        break;
      }
      case 'u': {
        ctx.fillStyle = '#9a7a4a'; rr(sx + 1, sy + 1, 30, 30, 5); ctx.fill();
        ctx.fillStyle = '#7a5c34'; rr(sx + 4, sy + 4, 24, 24, 3); ctx.stroke();
        ctx.fillStyle = '#6b4c28';
        [[7, 7], [25, 7], [7, 25], [25, 25]].forEach(function (r) {
          ctx.beginPath(); ctx.arc(sx + r[0], sy + r[1], 2, 0, 6.29); ctx.fill();
        });
        break;
      }
      case 'p': {
        var topTile = !isSolid(tx, ty - 1);
        var leftTile = tileAt(tx - 1, ty) !== 'p';
        var rightTile = tileAt(tx + 1, ty) !== 'p';
        ctx.fillStyle = '#33a033'; ctx.fillRect(sx, sy, TILE, TILE);
        ctx.fillStyle = '#57c457'; ctx.fillRect(sx + 5, sy, 5, TILE);
        ctx.fillStyle = '#1e6b1e';
        if (leftTile) ctx.fillRect(sx, sy, 4, TILE);
        if (rightTile) ctx.fillRect(sx + 28, sy, 4, TILE);
        if (topTile) {
          var lx = leftTile ? sx - 5 : sx, lw = leftTile ? TILE + 5 : TILE + 5;
          ctx.fillStyle = '#33a033'; rr(lx, sy, lw, 13, 4); ctx.fill();
          ctx.fillStyle = '#57c457'; ctx.fillRect(lx + 5, sy + 2, lw - 10, 3);
          ctx.fillStyle = '#1e6b1e'; ctx.fillRect(lx, sy + 10, lw, 3);
        }
        break;
      }
    }
  }

  function drawTiles(cam) {
    var c0 = Math.max(0, Math.floor(cam / TILE) - 1);
    var c1 = Math.min(COLS - 1, Math.floor((cam + VIEW_W) / TILE) + 1);
    for (var ty = 0; ty < ROWS; ty++) {
      for (var tx = c0; tx <= c1; tx++) {
        var ch = map[ty][tx];
        if (ch === ' ') continue;
        drawTile(ch, tx, ty, tx * TILE - cam, ty * TILE + bumpOffset(tx, ty));
      }
    }
  }

  // ---------------- liberty bell ----------------
  function drawStarPath(c, cx, cy, R, r, pts) {
    c.beginPath();
    for (var i = 0; i < pts * 2; i++) {
      var rad = i % 2 === 0 ? R : r;
      var a = -Math.PI / 2 + i * Math.PI / pts;
      var px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
  }

  function drawGoal(cam) {
    var poleX = 197 * TILE + 16 - cam;
    if (poleX < -300 || poleX > VIEW_W + 300) return;
    var top = 7 * TILE;
    // pole + arm
    ctx.fillStyle = '#4a4f5a';
    ctx.fillRect(poleX - 5, top, 10, GROUND_Y - top);
    ctx.fillStyle = '#5d6470';
    ctx.fillRect(poleX - 5, top, 4, GROUND_Y - top);
    var bellX = GOAL_X + 16 - cam;
    ctx.fillStyle = '#4a4f5a'; ctx.fillRect(bellX, top + 6, poleX - bellX, 8);
    // plaque
    ctx.fillStyle = '#1d7a3e'; rr(poleX - 44, GROUND_Y - 66, 88, 26, 4); ctx.fill();
    ctx.strokeStyle = '#efe6d4'; ctx.lineWidth = 2; rr(poleX - 41, GROUND_Y - 63, 82, 20, 3); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = '8px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('LIBERTY', poleX, GROUND_Y - 53);

    // the bell (swings after clear)
    ctx.save();
    ctx.translate(bellX + 24, top + 14);
    ctx.rotate(G.bellSwing);
    // yoke
    ctx.fillStyle = '#5a3a18'; rr(-20, -8, 40, 12, 3); ctx.fill();
    // body
    var grad = ctx.createLinearGradient(-30, 0, 30, 0);
    grad.addColorStop(0, '#a9741f'); grad.addColorStop(0.4, '#e8bf5a'); grad.addColorStop(1, '#8f6118');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-13, 4);
    ctx.bezierCurveTo(-16, 26, -30, 44, -32, 60);
    ctx.lineTo(32, 60);
    ctx.bezierCurveTo(30, 44, 16, 26, 13, 4);
    ctx.closePath(); ctx.fill();
    // lip
    ctx.fillStyle = '#7a5212'; rr(-35, 58, 70, 9, 3); ctx.fill();
    // the famous crack
    ctx.strokeStyle = '#5a3a0c'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(6, 8); ctx.lineTo(1, 22); ctx.lineTo(9, 32); ctx.lineTo(3, 46); ctx.lineTo(11, 58);
    ctx.stroke();
    // clapper
    ctx.fillStyle = '#5a3a0c';
    ctx.beginPath(); ctx.arc(0, 66, 6, 0, 6.29); ctx.fill();
    ctx.restore();
  }

  // ---------------- sprites ----------------
  function drawGuy(x, y, w, h, o) {
    o = o || {};
    var face = o.face || 1, pose = o.pose || 'idle', ph = o.phase || 0;
    var W = w, H = h;
    ctx.save();
    ctx.translate(x + w / 2, y + h);
    ctx.scale(face, 1);
    if (o.star) { try { ctx.filter = 'hue-rotate(' + ((G.frame * 25) % 360) + 'deg) saturate(2)'; } catch (e) {} }
    else if (o.gold) { try { ctx.filter = 'grayscale(1) sepia(1) saturate(7) hue-rotate(-18deg) brightness(1.12)'; } catch (e) {} }

    var skin = '#8a5a33', skinD = '#7a4d2b';
    var black = '#15161a', beardC = '#101114', glove = '#f7f4ec';
    var shirt = o.fire ? '#f2efe6' : '#15161a';
    var shirtD = o.fire ? '#d8d2c2' : '#0c0d10';

    ctx.lineCap = 'round';
    var s = pose === 'run' ? Math.sin(ph) : 0;

    // ---- back arm ----
    var bGx, bGy;
    if (pose === 'jump') { bGx = -W * 0.42; bGy = -H * 0.30; }
    else if (pose === 'skid') { bGx = -W * 0.46; bGy = -H * 0.48; }
    else { bGx = -W * 0.36 - s * W * 0.16; bGy = -H * 0.32 + Math.abs(s) * H * 0.04; }
    ctx.strokeStyle = skinD; ctx.lineWidth = W * 0.2;
    ctx.beginPath(); ctx.moveTo(-W * 0.36, -H * 0.42); ctx.lineTo(bGx, bGy); ctx.stroke();
    ctx.fillStyle = glove;
    ctx.beginPath(); ctx.arc(bGx, bGy, W * 0.18, 0, 6.29); ctx.fill();

    // ---- legs ----
    var fBx, fBy, bBx, bBy;
    if (pose === 'jump') { fBx = W * 0.24; fBy = -H * 0.11; bBx = -W * 0.16; bBy = -H * 0.03; }
    else if (pose === 'run') { fBx = W * 0.10 + s * W * 0.26; fBy = -H * 0.02 - Math.max(0, s) * H * 0.05; bBx = W * 0.10 - s * W * 0.26; bBy = -H * 0.02 - Math.max(0, -s) * H * 0.05; }
    else if (pose === 'skid') { fBx = W * 0.30; fBy = -H * 0.02; bBx = -W * 0.14; bBy = -H * 0.02; }
    else { fBx = W * 0.16; fBy = 0; bBx = -W * 0.16; bBy = 0; }
    // back leg
    ctx.strokeStyle = skinD; ctx.lineWidth = W * 0.24;
    ctx.beginPath(); ctx.moveTo(-W * 0.10, -H * 0.16); ctx.lineTo(bBx, bBy); ctx.stroke();
    ctx.fillStyle = '#23242a';
    ctx.beginPath(); ctx.ellipse(bBx, bBy - H * 0.015, W * 0.17, H * 0.028, 0, 0, 6.29); ctx.fill();

    // ---- torso ----
    ctx.fillStyle = shirt;
    rr(-W * 0.46, -H * 0.48, W * 0.92, H * 0.35, W * 0.24); ctx.fill();
    ctx.fillStyle = shirtD;
    rr(-W * 0.46, -H * 0.20, W * 0.92, H * 0.07, W * 0.1); ctx.fill();
    if (o.fire) {
      ctx.fillStyle = '#c8102e';
      rr(-W * 0.46, -H * 0.48, W * 0.92, H * 0.05, W * 0.2); ctx.fill();
    }

    // ---- front leg ----
    ctx.strokeStyle = skin; ctx.lineWidth = W * 0.24;
    ctx.beginPath(); ctx.moveTo(W * 0.10, -H * 0.16); ctx.lineTo(fBx, fBy); ctx.stroke();
    ctx.fillStyle = '#23242a';
    ctx.beginPath(); ctx.ellipse(fBx, fBy - H * 0.015, W * 0.17, H * 0.028, 0, 0, 6.29); ctx.fill();

    // ---- head ----
    // ears
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(-W * 0.44, -H * 0.64, W * 0.10, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(W * 0.44, -H * 0.64, W * 0.10, 0, 6.29); ctx.fill();
    // face
    ctx.fillStyle = skin;
    rr(-W * 0.44, -H * 0.88, W * 0.88, H * 0.42, W * 0.32); ctx.fill();
    // eyes
    ctx.fillStyle = '#fdfaf2';
    ctx.beginPath(); ctx.ellipse(-W * 0.15, -H * 0.71, W * 0.15, H * 0.055, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(W * 0.17, -H * 0.71, W * 0.15, H * 0.055, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#141414';
    ctx.beginPath(); ctx.arc(-W * 0.11, -H * 0.71, W * 0.07, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(W * 0.21, -H * 0.71, W * 0.07, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(-W * 0.13, -H * 0.725, W * 0.025, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(W * 0.19, -H * 0.725, W * 0.025, 0, 6.29); ctx.fill();
    // nose
    ctx.fillStyle = skinD;
    ctx.beginPath(); ctx.ellipse(W * 0.05, -H * 0.615, W * 0.15, H * 0.045, 0, 0, 6.29); ctx.fill();
    // beard
    ctx.fillStyle = beardC;
    ctx.beginPath(); ctx.ellipse(0, -H * 0.535, W * 0.5, H * 0.105, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-W * 0.40, -H * 0.61, W * 0.12, H * 0.07, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(W * 0.40, -H * 0.61, W * 0.12, H * 0.07, 0, 0, 6.29); ctx.fill();
    // mouth (open smile inside the beard)
    ctx.fillStyle = '#7f2f38';
    ctx.beginPath(); ctx.ellipse(W * 0.05, -H * 0.545, W * 0.16, H * 0.038, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#fdfaf2';
    ctx.fillRect(W * 0.05 - W * 0.13, -H * 0.565, W * 0.26, H * 0.014);
    // mustache
    ctx.fillStyle = beardC;
    ctx.beginPath(); ctx.ellipse(W * 0.03, -H * 0.595, W * 0.31, H * 0.042, 0, 0, 6.29); ctx.fill();

    // ---- beanie ----
    ctx.fillStyle = black;
    rr(-W * 0.5, -H * 1.0, W, H * 0.27, W * 0.4); ctx.fill();
    ctx.strokeStyle = '#26282e'; ctx.lineWidth = Math.max(1, W * 0.05);
    for (var r = -3; r <= 3; r++) {
      ctx.beginPath();
      ctx.moveTo(r * W * 0.14, -H * 0.99);
      ctx.lineTo(r * W * 0.14, -H * 0.77);
      ctx.stroke();
    }
    ctx.fillStyle = '#0b0c0e';
    rr(-W * 0.53, -H * 0.81, W * 1.06, H * 0.075, W * 0.1); ctx.fill();

    // ---- front arm ----
    var fGx, fGy;
    if (pose === 'jump') { fGx = W * 0.30; fGy = -H * 1.06; }
    else if (pose === 'skid') { fGx = W * 0.40; fGy = -H * 0.78; }
    else { fGx = W * 0.36 + s * W * 0.16; fGy = -H * 0.40 - Math.abs(s) * H * 0.06; }
    ctx.strokeStyle = shirtD; ctx.lineWidth = W * 0.22;
    ctx.beginPath(); ctx.moveTo(W * 0.36, -H * 0.43); ctx.lineTo(fGx, fGy); ctx.stroke();
    ctx.strokeStyle = skin; ctx.lineWidth = W * 0.17;
    ctx.beginPath(); ctx.moveTo(W * 0.38, -H * 0.40); ctx.lineTo(fGx, fGy); ctx.stroke();
    ctx.fillStyle = glove;
    ctx.beginPath(); ctx.arc(fGx, fGy, W * 0.2, 0, 6.29); ctx.fill();
    // glove cuff
    ctx.strokeStyle = '#d8d2c2'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(fGx, fGy, W * 0.14, 0.6, 2.4); ctx.stroke();

    // diamond ring (shows off when he jumps)
    if (pose === 'jump') {
      ctx.save();
      ctx.translate(fGx + W * 0.02, fGy - W * 0.14);
      ctx.rotate(0.78);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(-4, -4, 8, 8);
      ctx.strokeStyle = '#cfd6e4'; ctx.lineWidth = 1.5; ctx.strokeRect(-4, -4, 8, 8);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -13); ctx.lineTo(2, -3); ctx.lineTo(12, 0); ctx.lineTo(2, 3); ctx.lineTo(0, 13);
      ctx.lineTo(-2, 3); ctx.lineTo(-12, 0); ctx.lineTo(-2, -3); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawRat(e, cam) {
    var w = e.w, h = e.h;
    ctx.save();
    ctx.translate(e.x - cam + w / 2, e.y + h / 2);
    ctx.scale(e.dir, 1);
    if (e.squash > 0) ctx.scale(1.15, 0.35);
    var tail = Math.sin(e.anim) * 4;
    // tail
    ctx.strokeStyle = '#e8a0a8'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w * 0.35, h * 0.1);
    ctx.quadraticCurveTo(-w * 0.7, h * 0.25 + tail, -w * 0.95, -h * 0.05 + tail);
    ctx.stroke();
    // feet
    var step = Math.sin(e.anim * 2) * 3;
    ctx.fillStyle = '#e8a0a8';
    ctx.beginPath(); ctx.ellipse(-w * 0.15 + step, h * 0.34, 5, 3, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(w * 0.2 - step, h * 0.34, 5, 3, 0, 0, 6.29); ctx.fill();
    // body
    ctx.fillStyle = '#9a9aa4';
    ctx.beginPath(); ctx.ellipse(-w * 0.05, 0, w * 0.42, h * 0.34, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#c2c2cc';
    ctx.beginPath(); ctx.ellipse(-w * 0.05, h * 0.14, w * 0.32, h * 0.16, 0, 0, 6.29); ctx.fill();
    // head
    ctx.fillStyle = '#9a9aa4';
    ctx.beginPath(); ctx.ellipse(w * 0.28, -h * 0.04, w * 0.24, h * 0.27, 0, 0, 6.29); ctx.fill();
    // ear
    ctx.fillStyle = '#9a9aa4';
    ctx.beginPath(); ctx.arc(w * 0.16, -h * 0.3, h * 0.17, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#e8a0a8';
    ctx.beginPath(); ctx.arc(w * 0.16, -h * 0.3, h * 0.09, 0, 6.29); ctx.fill();
    if (e.squash > 0) {
      ctx.strokeStyle = '#141414'; ctx.lineWidth = 2;
      [[w * 0.36, -h * 0.1], [w * 0.5, -h * 0.1]].forEach(function (p) {
        ctx.beginPath();
        ctx.moveTo(p[0] - 3, p[1] - 3); ctx.lineTo(p[0] + 3, p[1] + 3);
        ctx.moveTo(p[0] + 3, p[1] - 3); ctx.lineTo(p[0] - 3, p[1] + 3);
        ctx.stroke();
      });
    } else {
      ctx.fillStyle = '#141414';
      ctx.beginPath(); ctx.arc(w * 0.4, -h * 0.1, 2.2, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(w * 0.41, -h * 0.11, 0.8, 0, 6.29); ctx.fill();
    }
    // nose + whiskers
    ctx.fillStyle = '#e8a0a8';
    ctx.beginPath(); ctx.arc(w * 0.54, h * 0.02, 2.6, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#6a6a74'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.04); ctx.lineTo(w * 0.72, -h * 0.06);
    ctx.moveTo(w * 0.5, h * 0.06); ctx.lineTo(w * 0.72, h * 0.14);
    ctx.stroke();
    ctx.restore();
  }

  function drawTrain(e, cam) {
    var w = e.w, h = e.h, sx = e.x - cam, sy = e.y;
    ctx.save();
    ctx.translate(sx + w / 2, sy);
    if (e.dir > 0) ctx.scale(-1, 1);          // nose always drawn on the left
    // body
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#d4d7dd'); g.addColorStop(0.5, '#b6bac2'); g.addColorStop(1, '#8f949e');
    ctx.fillStyle = g; rr(0, 0, w, h - 8, 9); ctx.fill();
    // roof
    ctx.fillStyle = '#7d828c'; rr(4, 0, w - 8, 9, 5); ctx.fill();
    // red stripe (METRO)
    ctx.fillStyle = '#c8102e'; ctx.fillRect(0, h * 0.6, w, 9);
    ctx.fillStyle = '#9a0b22'; ctx.fillRect(0, h * 0.6 + 9, w, 3);
    // windows
    for (var i = 0; i < 4; i++) {
      var wx = 14 + i * 25;
      ctx.fillStyle = '#2b3a4a'; rr(wx, 12, 19, 20, 3); ctx.fill();
      ctx.fillStyle = 'rgba(180,220,255,0.45)'; rr(wx + 2, 14, 7, 8, 2); ctx.fill();
    }
    // headlight + nose
    ctx.fillStyle = '#3a3f48'; rr(0, h * 0.2, 12, h * 0.5, 4); ctx.fill();
    ctx.fillStyle = '#ffe36e';
    ctx.beginPath(); ctx.arc(7, h * 0.38, 5, 0, 6.29); ctx.fill();
    // METRO label
    ctx.fillStyle = '#ffffff'; ctx.font = '8px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('METRO', w * 0.55, h * 0.645);
    // bumper
    ctx.fillStyle = '#2a2d33'; rr(0, h - 14, w, 8, 3); ctx.fill();
    // wheels
    var spin = e.anim;
    [22, w * 0.5, w - 26].forEach(function (wx2) {
      ctx.fillStyle = '#23242a';
      ctx.beginPath(); ctx.arc(wx2, h - 6, 8, 0, 6.29); ctx.fill();
      ctx.strokeStyle = '#6a6f78'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(wx2 - 6 * Math.cos(spin), h - 6 - 6 * Math.sin(spin));
      ctx.lineTo(wx2 + 6 * Math.cos(spin), h - 6 + 6 * Math.sin(spin));
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawItem(it, cam) {
    var sx = it.x - cam, sy = it.y, w = it.w, h = it.h;
    ctx.save();
    if (it.spawn > 0) {                       // hidden while emerging from the block
      ctx.beginPath();
      ctx.rect(cam - 400, -600, VIEW_W + 800, it.spawnY + 600);
      ctx.clip();
    }
    ctx.translate(sx + w / 2, sy + h / 2);
    if (it.type === 'star') ctx.rotate(Math.sin(it.anim) * 0.25);
    else ctx.rotate(Math.sin(it.anim) * 0.06);

    if (it.type === 'cheese' || it.type === 'salmon') {
      if (it.type === 'salmon') {
        // a salmon fillet, walking — orange flesh, pale stripes, silver skin
        ctx.fillStyle = '#f47a55';
        rr(-w / 2, -h * 0.34, w, h * 0.68, h * 0.26); ctx.fill();
        ctx.fillStyle = '#ffd9c4';
        for (var s2 = 0; s2 < 3; s2++) ctx.fillRect(-w / 2 + 6 + s2 * 6, -h * 0.24, 3, h * 0.4);
        ctx.fillStyle = '#c9ced6';
        rr(-w / 2 + 2, h * 0.18, w - 4, h * 0.14, 3); ctx.fill();
      } else {
        // a cheesesteak, walking
        ctx.fillStyle = '#e3a863';
        rr(-w / 2, -h * 0.42, w, h * 0.34, h * 0.16); ctx.fill();
        ctx.fillStyle = '#8a4f2a';
        rr(-w / 2 + 2, -h * 0.1, w - 4, h * 0.2, 4); ctx.fill();
        ctx.fillStyle = '#f4c531';
        for (var d = 0; d < 4; d++) ctx.fillRect(-w / 2 + 3 + d * 6, -h * 0.06, 5, 5);
        ctx.fillStyle = '#d89a55';
        rr(-w / 2, h * 0.14, w, h * 0.3, h * 0.14); ctx.fill();
      }
      // little feet
      ctx.fillStyle = '#23242a';
      var step = Math.sin(it.anim * 2) * 3;
      ctx.beginPath(); ctx.ellipse(-6 + step, h * 0.46, 4, 3, 0, 0, 6.29); ctx.fill();
      ctx.beginPath(); ctx.ellipse(6 - step, h * 0.46, 4, 3, 0, 0, 6.29); ctx.fill();
    } else if (it.type === 'star') {
      drawStarPath(ctx, 0, 0, h * 0.52, h * 0.24, 5);
      ctx.fillStyle = '#f4c531'; ctx.fill();
      ctx.strokeStyle = '#a87c10'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#141414';
      ctx.beginPath(); ctx.arc(-4, -2, 2, 0, 6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(4, -2, 2, 0, 6.29); ctx.fill();
      ctx.strokeStyle = '#141414'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 3, 4, 0.3, Math.PI - 0.3); ctx.stroke();
    } else if (it.type === 'oneup') {
      // cupcake cupcake
      ctx.fillStyle = '#e85d9a';
      ctx.beginPath();
      ctx.moveTo(-w * 0.36, -h * 0.05); ctx.lineTo(w * 0.36, -h * 0.05);
      ctx.lineTo(w * 0.26, h * 0.44); ctx.lineTo(-w * 0.26, h * 0.44);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#c23f7c';
      for (var st = -1; st <= 1; st++) ctx.fillRect(st * 7 - 1.5, -h * 0.02, 3, h * 0.42);
      ctx.fillStyle = '#f7e7c8';
      ctx.beginPath(); ctx.ellipse(0, -h * 0.16, w * 0.4, h * 0.24, 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#c8102e';
      ctx.beginPath(); ctx.arc(0, -h * 0.42, 4, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 7px ' + FONT;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('1UP', 0, h * 0.2);
    }
    ctx.restore();
  }

  function drawBill(b, cam) {
    var sy = b.y + Math.sin(G.frame * 0.05 + b.phase) * 4;
    var sc = Math.max(0.22, Math.abs(Math.cos(G.frame * 0.06 + b.phase)));
    ctx.save();
    ctx.translate(b.x - cam + 13, sy + 10);
    ctx.scale(sc, 1);
    ctx.fillStyle = '#7bb661'; rr(-13, -10, 26, 20, 3); ctx.fill();
    ctx.strokeStyle = '#4f8a45'; ctx.lineWidth = 1.5; rr(-11, -8, 22, 16, 2); ctx.stroke();
    ctx.fillStyle = '#e9f5e2';
    ctx.beginPath(); ctx.ellipse(0, 0, 6, 7, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#2f5e2a'; ctx.font = 'bold 9px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('$', 0, 1);
    ctx.restore();
  }

  function drawFireball(f, cam) {
    var r = 6 + Math.sin(G.frame * 0.6) * 1.5;
    var sx = f.x - cam + f.w / 2, sy = f.y + f.h / 2;
    var g = ctx.createRadialGradient(sx, sy, 1, sx, sy, r + 3);
    g.addColorStop(0, '#fff3b0'); g.addColorStop(0.5, '#ff9a3c'); g.addColorStop(1, '#e04a12');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sx, sy, r + 3, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(sx - 1, sy - 1, 2, 0, 6.29); ctx.fill();
  }

  function drawFx() {
    var i;
    for (i = 0; i < particles.length; i++) {
      var p = particles[i];
      ctx.globalAlpha = clamp(p.life / 18, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - G.camX - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.font = '9px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (i = 0; i < pops.length; i++) {
      var q = pops[i];
      ctx.globalAlpha = clamp(q.life / 20, 0, 1);
      ctx.lineWidth = 3; ctx.strokeStyle = '#000';
      ctx.strokeText(q.text, q.x - G.camX, q.y);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(q.text, q.x - G.camX, q.y);
    }
    ctx.globalAlpha = 1;
  }

  // ---------------- HUD ----------------
  function hudText(txt, x, y, align) {
    ctx.font = '12px ' + FONT;
    ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#000'; ctx.fillText(txt, x + 2, y + 2);
    ctx.fillStyle = '#ffffff'; ctx.fillText(txt, x, y);
  }

  function drawHUD() {
    ctx.fillStyle = 'rgba(10,12,20,0.42)';
    rr(6, 6, VIEW_W - 12, 46, 8); ctx.fill();
    hudText('PHILLY', 18, 26);
    hudText('1-1', 148, 26);
    hudText('SCORE', 226, 26);
    hudText(String(G.score).padStart(6, '0'), 226, 44);
    hudText('DOLLARS', 430, 26);
    hudText('$' + String(G.dollars).padStart(2, '0'), 430, 44);
    hudText('TIME', 610, 26);
    hudText(String(G.time).padStart(3, '0'), 610, 44);
    hudText('LIVES', 740, 26);
    hudText('x' + G.lives, 740, 44);
    hudText(muted ? 'MUTE' : 'SND', 870, 26);
    if (player && player.star > 0) {
      ctx.fillStyle = '#ffd75e';
      hudText('STAR!', 870, 44);
    }
  }

  // ---------------- screens ----------------
  function centerText(txt, y, size, color, shadow) {
    ctx.font = size + 'px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (shadow) { ctx.fillStyle = shadow; ctx.fillText(txt, VIEW_W / 2 + 4, y + 4); }
    ctx.fillStyle = color; ctx.fillText(txt, VIEW_W / 2, y);
  }

  function drawTitle() {
    ctx.fillStyle = 'rgba(8,10,18,0.45)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    centerText('NELLGEEZ/LYRICS', 52, 16, '#ffd75e', '#7a3a12');
    centerText('SUPER', 96, 44, '#ffffff', '#7a3a12');
    centerText('PHILLY', 168, 72, '#ffd75e', '#7a3a12');
    centerText('RUNNER', 230, 40, '#ffffff', '#7a3a12');
    // hero pose
    if (player) {
      drawGuy(VIEW_W / 2 - 45, 300, 90, 120, { face: 1, pose: 'run', phase: G.frame * 0.12 });
    }
    if (Math.floor(G.frame / 30) % 2 === 0) centerText('PRESS ENTER', 444, 18, '#ffffff', '#000');
    if (G.best > 0) centerText('BEST ' + String(G.best).padStart(6, '0'), 472, 11, '#ffd75e', '#000');
    centerText('ARROWS/AD RUN   SPACE JUMP   SHIFT SPRINT   X MEATBALL', 498, 9, '#dfe6f2');
    centerText('COLLECT DOLLARS  EAT CHEESESTEAKS  RING THE LIBERTY BELL', 520, 9, '#9fd6ff');
    centerText('A FAN TRIBUTE - NOT AFFILIATED WITH NINTENDO', 540, 8, '#8f97a8');
  }

  function drawPause() {
    ctx.fillStyle = 'rgba(8,10,18,0.55)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    centerText('PAUSED', VIEW_H / 2 - 10, 36, '#ffd75e', '#000');
    centerText('PRESS P TO RESUME', VIEW_H / 2 + 40, 12, '#ffffff');
  }

  function drawClear() {
    ctx.fillStyle = 'rgba(8,10,18,' + clamp(G.clearT / 60, 0, 0.62) + ')';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    if (G.clearT > 40) {
      centerText('PHILLY PHILLY!', 180, 40, '#ffd75e', '#7a3a12');
      centerText('THE BELL IS RUNG', 236, 16, '#ffffff');
      centerText('TIME BONUS  ' + (G.time * 50), 286, 13, '#9fd6ff');
      centerText('SCORE  ' + String(G.score).padStart(6, '0'), 320, 13, '#ffffff');
      if (G.best > 0) centerText('BEST  ' + String(G.best).padStart(6, '0'), 354, 11, '#ffd75e');
    }
    if (G.clearT > 150 && Math.floor(G.frame / 30) % 2 === 0) {
      centerText('PRESS ENTER TO RUN IT BACK', 400, 12, '#ffffff', '#000');
    }
  }

  function drawGameOver() {
    ctx.fillStyle = 'rgba(8,10,18,0.72)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    centerText('GAME OVER', VIEW_H / 2 - 30, 40, '#c8102e', '#000');
    centerText('SCORE  ' + String(G.score).padStart(6, '0'), VIEW_H / 2 + 30, 14, '#ffffff');
    if (G.best > 0) centerText('BEST  ' + String(G.best).padStart(6, '0'), VIEW_H / 2 + 64, 12, '#ffd75e');
    if (Math.floor(G.frame / 30) % 2 === 0) centerText('PRESS ENTER', VIEW_H / 2 + 108, 14, '#ffd75e', '#000');
  }

  // ---------------- render ----------------
  function render() {
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);
    drawBackground(G.camX);

    if (G.mode === 'title') {
      drawTitle();
      return;
    }

    var cam = Math.round(G.camX);
    // world layer — screen-space: every draw below subtracts cam itself,
    // so there must be NO ctx.translate(-cam) here (double-subtracting the
    // camera once slid the hero off the left edge as the level scrolled)
    ctx.save();
    var i;
    for (i = 0; i < decos.length; i++) drawDeco(decos[i], cam);
    drawGoal(cam);
    drawTiles(cam);
    for (i = 0; i < bills.length; i++) drawBill(bills[i], cam);
    for (i = 0; i < items.length; i++) drawItem(items[i], cam);
    for (i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.type === 'rat') drawRat(e, cam); else drawTrain(e, cam);
    }
    for (i = 0; i < fireballs.length; i++) if (fireballs[i].life > 0) drawFireball(fireballs[i], cam);
    // player
    var p = player;
    // invincible: solid GOLD the whole time — never invisible, never flickers out
    drawGuy(p.x - cam, p.y, p.w, p.h, {
      face: p.face, pose: G.mode === 'dying' ? 'jump' : p.pose,
      phase: p.anim, fire: p.power === 'fire', star: p.star > 0,
      gold: p.inv > 0
    });
    drawFx();
    ctx.restore();

    drawHUD();

    if (G.paused && G.mode === 'play') drawPause();
    else if (G.mode === 'clear') drawClear();
    else if (G.mode === 'gameover') drawGameOver();
  }

  // ---------------- main loop ----------------
  var last = performance.now(), acc = 0;
  var STEP = 1000 / 60;
  function frame(now) {
    acc += Math.min(now - last, 100);
    last = now;
    while (acc >= STEP) {
      // clear the one-shot "any key" flag each step after it has been seen
      update();
      anyKeyFlag = false;
      acc -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }

  // title screen needs a player stand-in for the hero pose
  setPlayerAt(0);
  buildBackground();
  resetLevel();
  loadBest();
  G.mode = 'title';
  requestAnimationFrame(frame);

  // offline support when served over http(s) (not on file://)
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }

  // debug/testing hook (harmless in normal play)
  window.__philly = {
    G: G, keys: keys,
    get player() { return player; },
    get map() { return map; },
    get enemies() { return enemies; },
    get bills() { return bills; },
    get items() { return items; },
    startGame: startGame,
    GOAL_X: GOAL_X, TILE: TILE, COLS: COLS, ROWS: ROWS, GROUND_Y: GROUND_Y
  };
})();
