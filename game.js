/* ============================================================
   Neon Dash — game.js
   Full game engine: loop, physics, rendering, input, sound,
   spawning, collision, scoring, and state management.
   ============================================================ */

'use strict';

// ---------------------------------------------------------------------------
// 1. CONSTANTS
// ---------------------------------------------------------------------------
const GRAVITY          = 2200;   // px/s²
const JUMP_VELOCITY    = -700;   // px/s (initial upward impulse)
const DOUBLE_JUMP_VEL  = -580;   // second jump is slightly weaker
const BASE_SPEED       = 340;    // px/s initial scroll speed
const MAX_SPEED        = 900;    // px/s cap
const SPEED_INCREMENT  = 28;     // px/s gained per point milestone
const SCORE_PER_SECOND = 10;     // raw score added per second of survival
const COIN_SCORE       = 15;     // bonus score per coin collected

const PLAYER_W  = 32;
const PLAYER_H  = 40;
const GROUND_H  = 80;   // height of the visible ground strip
const MIN_GAP   = 320;  // minimum pixels between obstacles
const MAX_GAP   = 700;  // maximum pixels between obstacles

// Obstacle types with relative weights
const OBS_TYPES = [
  { id: 'spike',   w: 28, h: 44, weight: 4 },
  { id: 'wall',    w: 24, h: 70, weight: 3 },
  { id: 'floater', w: 36, h: 28, weight: 2 },
  { id: 'double',  w: 24, h: 44, weight: 1 },
  { id: 'orb',     w: 30, h: 46, weight: 2 },
];
const OBS_WEIGHT_TOTAL = OBS_TYPES.reduce((s, t) => s + t.weight, 0);

// Coin
const COIN_W = 18;
const COIN_H = 18;

// Particle limits
const MAX_PARTICLES = 140;

// Color palette (canvas)
const C = {
  bgTop:    '#04050f',
  bgBot:    '#0a0d25',
  ground:   '#0d1230',
  groundTop:'#00d4ff',
  player:   '#00d4ff',
  playerTr: 'rgba(0,212,255,0.18)',
  obs1:     '#ff2d78',
  obs2:     '#a855f7',
  obsGlow:  'rgba(255,45,120,0.45)',
  coin:     '#ffd700',
  coinGlow: 'rgba(255,215,0,0.6)',
  star:     'rgba(200,220,255,0.7)',
  powerup:  'rgba(0,255,255,0.5)',
};

// Parallax speeds (multiplier of gameSpeed) — keeps layers light and cheap
const PARALLAX_FAR  = 0.03;
const PARALLAX_MID  = 0.1;
const PARALLAX_CITY = 0.28;

// Effect intensities
const MAX_SHAKE     = 18;
const FLASH_INTENSITY = 0.45;

// Reduced-motion check (evaluated once). Individual animators also guard.
const prefersReducedMotion =
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------------------
// Power-up constants
// ---------------------------------------------------------------------------
const POWERUP_W       = 20;
const POWERUP_H       = 20;
const POWERUP_SPAWN   = 0.0015;      // per-frame spawn chance (rare)
const MAGNET_DURATION = 10;          // seconds
const SHIELD_DURATION = 10;          // seconds (absorbs one hit, then deactivates)
const SPEED_DURATION  = 5;           // seconds
const SPEED_BOOST_MULT= 1.5;
const MAGNET_RADIUS   = 120;         // px attraction radius
const MAGNET_SPEED    = 150;         // px/s pull strength

const POWERUP_DEFS = [
  { id: 'magnet',  color: '#ffd700', label: 'Coin Magnet',  duration: MAGNET_DURATION },
  { id: 'shield',  color: '#00d4ff', label: 'Shield',       duration: SHIELD_DURATION },
  { id: 'speed',   color: '#a855f7', label: 'Speed Boost',  duration: SPEED_DURATION },
];

// ---------------------------------------------------------------------------
// 2. AUDIO ENGINE (Web Audio API — gracefully degraded)
// ---------------------------------------------------------------------------
const Audio$ = (() => {
  let ctx = null;
  let muted = false;

  function init() {
    if (ctx) return; // only initialise once
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (_) { ctx = null; }
  }

  function resumeCtx() {
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  /** Play a simple synthesised sound */
  function play(type) {
    if (!ctx || muted) return;
    resumeCtx();
    const t = ctx.currentTime;

    switch (type) {
      case 'jump': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(320, t);
        osc.frequency.exponentialRampToValueAtTime(700, t + 0.12);
        gain.gain.setValueAtTime(0.25, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.start(t); osc.stop(t + 0.18);
        break;
      }
      case 'coin': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, t);
        osc.frequency.exponentialRampToValueAtTime(1320, t + 0.08);
        gain.gain.setValueAtTime(0.22, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        osc.start(t); osc.stop(t + 0.15);
        break;
      }
      case 'gameover': {
        [0, 0.12, 0.26].forEach((delay, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain); gain.connect(ctx.destination);
          osc.type = 'sawtooth';
          const freq = 220 * Math.pow(0.75, i);
          osc.frequency.setValueAtTime(freq, t + delay);
          gain.gain.setValueAtTime(0.2, t + delay);
          gain.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.18);
          osc.start(t + delay); osc.stop(t + delay + 0.2);
        });
        break;
      }
      case 'collect_milestone': {
        // rising arpeggio
        [523, 659, 784, 1047].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain); gain.connect(ctx.destination);
          osc.type = 'sine';
          osc.frequency.value = freq;
          const s = t + i * 0.07;
          gain.gain.setValueAtTime(0.15, s);
          gain.gain.exponentialRampToValueAtTime(0.001, s + 0.12);
          osc.start(s); osc.stop(s + 0.14);
        });
        break;
      }
      case 'powerup': {
        // positive ascending chime
        [659, 880, 1047].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain); gain.connect(ctx.destination);
          osc.type = 'sine';
          osc.frequency.value = freq;
          const s = t + i * 0.06;
          gain.gain.setValueAtTime(0.15, s);
          gain.gain.exponentialRampToValueAtTime(0.001, s + 0.12);
          osc.start(s); osc.stop(s + 0.14);
        });
        break;
      }
    }
  }

  function toggleMute() { muted = !muted; return muted; }
  function isMuted()    { return muted; }

  return { init, play, toggleMute, isMuted };
})();

// ---------------------------------------------------------------------------
// 3. STATE MACHINE
// ---------------------------------------------------------------------------
// States: 'ready' | 'playing' | 'paused' | 'gameover'
let gameState = 'ready';

// ---------------------------------------------------------------------------
// 4. DOM REFERENCES
// ---------------------------------------------------------------------------
const canvas        = document.getElementById('game-canvas');
const ctx2d         = canvas.getContext('2d');

const screenStart   = document.getElementById('screen-start');
const screenPause   = document.getElementById('screen-pause');
const screenGameover= document.getElementById('screen-gameover');
const hudScore      = document.getElementById('hud-score');
const hudCoins      = document.getElementById('hud-coins');
const hudBest       = document.getElementById('hud-best');
const goScore       = document.getElementById('go-score');
const goCoins       = document.getElementById('go-coins');
const goBest        = document.getElementById('go-best');
const goNewBest     = document.getElementById('go-new-best');
const iconSoundOn   = document.getElementById('icon-sound-on');
const iconSoundOff  = document.getElementById('icon-sound-off');
const hudPowerups   = document.getElementById('hud-powerups');

// ---------------------------------------------------------------------------
// 5. GAME DATA
// ---------------------------------------------------------------------------
let score        = 0;
let coins        = 0;
let bestScore    = 0;
let rawScore     = 0;    // accumulated float before floor
let gameSpeed    = BASE_SPEED;
let distancePx   = 0;   // total pixels scrolled (for spawning)
let lastObsEnd   = 0;   // distancePx when last obstacle ended (for gap calc)
let nextObsDist  = 0;   // distancePx at which next obstacle appears

let player       = {};
let obstacles    = [];
let coinItems    = [];
let particles    = [];
let bgLayers     = [];   // parallax background layers
let bgStars      = [];   // kept as alias for compatibility during resize
let bgLines      = [];   // kept as alias for compatibility during resize

let rafId        = 0;    // requestAnimationFrame handle (0 = not running)
let lastTime     = 0;    // previous frame timestamp (ms)
let frameCount   = 0;    // used for animations
let shakeMag     = 0;    // screen-shake remaining magnitude
let flashAlpha   = 0;    // white flash remaining alpha

// ---------------------------------------------------------------------------
// Power-up state
// ---------------------------------------------------------------------------
let powerUpItems   = [];   // collectible power-ups on screen
let activePowerUps = {
  magnet: { remaining: 0 },   // seconds left
  shield: { charges: 0 },     // remaining charges (absorbs one collision each)
  speed:  { remaining: 0 },   // seconds left
};

// Ground Y (set on resize)
let groundY      = 0;

// ---------------------------------------------------------------------------
// 6. PERSISTENT PROFILE (versioned, migration-safe)
// ---------------------------------------------------------------------------
const PROFILE_VERSION = 2;
const PROFILE_KEY = 'neonDashProfile';

const DEFAULT_PROFILE = {
  version: PROFILE_VERSION,
  lifetimeCoins: 0,      // total coins ever collected (never decreases)
  coinBalance: 0,        // spendable coins
  bestScore: 0,
  skins: {
    owned: ['default'],
    equipped: 'default',
  },
  missions: {
    // missionId -> { progress, completed, claimed }
  },
  achievements: {
    // achievementId -> { unlocked, timestamp }
  },
  stats: {
    runsPlayed: 0,
    totalDistance: 0,
    totalTime: 0,
    coinsCollectedThisRun: 0,
    timeSurvivedThisRun: 0,
    maxScoreThisRun: 0,
  },
};

let profile = { ...DEFAULT_PROFILE };

function loadProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    // Migration: ensure all fields exist
    profile = deepMerge(DEFAULT_PROFILE, saved);
    // Version migration
    if (profile.version < PROFILE_VERSION) {
      migrateProfile(profile);
      profile.version = PROFILE_VERSION;
    }
    // Backward compat: migrate old best score key
    if (profile.bestScore === 0) {
      const oldBest = parseInt(localStorage.getItem('neonDashBest') || '0', 10);
      if (oldBest > 0) profile.bestScore = oldBest;
    }
  } catch (_) {
    profile = { ...DEFAULT_PROFILE };
  }
  // Sync bestScore to game variable
  bestScore = profile.bestScore;
}

function saveProfile() {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch (_) {}
}

function deepMerge(target, source) {
  const out = { ...target };
  for (const k of Object.keys(source)) {
    if (source[k] && typeof source[k] === 'object' && !Array.isArray(source[k])) {
      out[k] = deepMerge(target[k] || {}, source[k]);
    } else {
      out[k] = source[k];
    }
  }
  return out;
}

function migrateProfile(p) {
  // v1 -> v2: added stats, separated lifetimeCoins/coinBalance
  if (p.version < 2) {
    if (typeof p.coins === 'number') {
      // old single 'coins' field becomes both lifetime and balance
      p.lifetimeCoins = p.coins;
      p.coinBalance = p.coins;
      delete p.coins;
    }
    if (!p.stats) p.stats = { runsPlayed: 0, totalDistance: 0, totalTime: 0, coinsCollectedThisRun: 0, timeSurvivedThisRun: 0, maxScoreThisRun: 0 };
    if (!p.missions) p.missions = {};
    if (!p.achievements) p.achievements = {};
    if (!p.skins) p.skins = { owned: ['default'], equipped: 'default' };
  }
}

// Initialize profile on boot
loadProfile();

// ---------------------------------------------------------------------------
// 7. BEST SCORE PERSISTENCE (legacy wrapper, now uses profile)
// ---------------------------------------------------------------------------
function loadBest() {
  // Now handled by loadProfile()
  bestScore = profile.bestScore;
}
function saveBest() {
  profile.bestScore = bestScore;
  saveProfile();
}

// ---------------------------------------------------------------------------
// 8. MISSION SYSTEM
// ---------------------------------------------------------------------------
const MISSION_DEFS = [
  { id: 'coins_20',  type: 'coins',  target: 20,  reward: 50,  label: 'Collect 20 coins in a run' },
  { id: 'time_60',   type: 'time',   target: 60,  reward: 75,  label: 'Survive 60 seconds in a run' },
  { id: 'score_500', type: 'score',  target: 500, reward: 100, label: 'Reach 500 score in a run' },
];

function initMissions() {
  for (const m of MISSION_DEFS) {
    if (!profile.missions[m.id]) {
      profile.missions[m.id] = { progress: 0, completed: false, claimed: false };
    }
  }
  saveProfile();
}

function checkMissionProgress(type, value) {
  for (const m of MISSION_DEFS) {
    if (m.type !== type) continue;
    const mission = profile.missions[m.id];
    if (mission.completed || mission.claimed) continue;
    mission.progress = value;
    if (value >= m.target) {
      mission.completed = true;
      showNotification(`Mission Complete: ${m.label}! +${m.reward} coins`, 'mission');
    }
  }
  saveProfile();
}

function claimMissionReward(missionId) {
  const m = MISSION_DEFS.find(x => x.id === missionId);
  if (!m) return false;
  const mission = profile.missions[missionId];
  if (!mission || !mission.completed || mission.claimed) return false;
  mission.claimed = true;
  profile.coinBalance += m.reward;
  saveProfile();
  showNotification(`Claimed ${m.reward} coins!`, 'reward');
  renderMissionPanel();
  updateProfileStatsDisplay();
  return true;
}

// ---------------------------------------------------------------------------
// 9. SKIN SYSTEM
// ---------------------------------------------------------------------------
const SKIN_DEFS = [
  { id: 'default',      name: 'Neon Runner',   price: 0,   colors: { primary: '#00d4ff', secondary: '#a855f7', accent: '#00ffea', trail: '#00d4ff' } },
  { id: 'cyber',        name: 'Cyber Punk',    price: 200, colors: { primary: '#ff2d78', secondary: '#ff80ab', accent: '#fff0f5', trail: '#ff2d78' } },
  { id: 'void',         name: 'Void Walker',   price: 500, colors: { primary: '#a855f7', secondary: '#7c3aed', accent: '#e0d0ff', trail: '#a855f7' } },
  { id: 'gold',         name: 'Gold Standard', price: 1000, colors: { primary: '#ffd700', secondary: '#ffb300', accent: '#fff8e0', trail: '#ffd700' } },
];

function getSkin(id) {
  return SKIN_DEFS.find(s => s.id === id) || SKIN_DEFS[0];
}

function getEquippedSkin() {
  return getSkin(profile.skins.equipped);
}

function isSkinOwned(id) {
  return profile.skins.owned.includes(id);
}

function buySkin(id) {
  const skin = getSkin(id);
  if (!skin) return false;
  if (isSkinOwned(id)) return false;
  if (profile.coinBalance < skin.price) return false;
  profile.coinBalance -= skin.price;
  profile.skins.owned.push(id);
  saveProfile();
  showNotification(`Unlocked ${skin.name}!`, 'unlock');
  renderSkinPanel();
  updateProfileStatsDisplay();
  return true;
}

function equipSkin(id) {
  if (!isSkinOwned(id)) return false;
  profile.skins.equipped = id;
  saveProfile();
  showNotification(`Equipped ${getSkin(id).name}`, 'equip');
  renderSkinPanel();
  updateProfileStatsDisplay();
  return true;
}

// Apply skin colors to player rendering
function getPlayerColors() {
  return getEquippedSkin().colors;
}

// ---------------------------------------------------------------------------
// 10. ACHIEVEMENT SYSTEM
// ---------------------------------------------------------------------------
const ACHIEVEMENT_DEFS = [
  { id: 'first_run',      label: 'First Steps',       desc: 'Complete your first run',           check: () => profile.stats.runsPlayed >= 1 },
  { id: 'first_coin',     label: 'Shiny',             desc: 'Collect your first coin',           check: () => profile.lifetimeCoins >= 1 },
  { id: 'score_1000',     label: 'Speed Demon',       desc: 'Reach 1,000 score in a run',        check: () => profile.stats.maxScoreThisRun >= 1000 },
  { id: 'score_5000',     label: 'Neon Legend',       desc: 'Reach 5,000 score in a run',        check: () => profile.stats.maxScoreThisRun >= 5000 },
  { id: 'coins_100',      label: 'Coin Collector',    desc: 'Collect 100 lifetime coins',        check: () => profile.lifetimeCoins >= 100 },
  { id: 'coins_1000',     label: 'Treasure Hunter',   desc: 'Collect 1,000 lifetime coins',      check: () => profile.lifetimeCoins >= 1000 },
  { id: 'skin_first',     label: 'Fashion Forward',   desc: 'Unlock your first skin',            check: () => profile.skins.owned.length >= 2 },
  { id: 'skin_all',       label: 'Wardrobe Complete', desc: 'Unlock all skins',                  check: () => profile.skins.owned.length >= SKIN_DEFS.length },
  { id: 'survive_120',    label: 'Marathon Runner',   desc: 'Survive 120 seconds in a run',      check: () => profile.stats.timeSurvivedThisRun >= 120 },
  { id: 'perfect_run_10', label: 'Perfectionist',     desc: 'Collect 10 coins in a single run',  check: () => profile.stats.coinsCollectedThisRun >= 10 },
];

function checkAchievement(triggerId) {
  for (const a of ACHIEVEMENT_DEFS) {
    if (profile.achievements[a.id]?.unlocked) continue;
    if (a.check()) {
      unlockAchievement(a.id);
    }
  }
}

function unlockAchievement(id) {
  const a = ACHIEVEMENT_DEFS.find(x => x.id === id);
  if (!a) return;
  profile.achievements[id] = { unlocked: true, timestamp: Date.now() };
  saveProfile();
  showNotification(`Achievement Unlocked: ${a.label}`, 'achievement');
  renderAchievementPanel();
}

// ---------------------------------------------------------------------------
// 11. NOTIFICATION SYSTEM
// ---------------------------------------------------------------------------
let notificationQueue = [];
let notificationTimer = 0;

function showNotification(text, type = 'info') {
  // Add to queue
  notificationQueue.push({ text, type, time: Date.now() });
  // Show immediately if no active notification
  if (notificationQueue.length === 1) {
    showNextNotification();
  }
}

function showNextNotification() {
  if (notificationQueue.length === 0) return;
  const n = notificationQueue[0];
  const el = document.getElementById('notification-toast');
  if (!el) return; // UI not ready yet
  el.textContent = n.text;
  el.className = 'notification-toast ' + n.type;
  el.classList.remove('hidden');
  // Auto-hide after 3 seconds
  clearTimeout(notificationTimer);
  notificationTimer = setTimeout(() => {
    el.classList.add('hidden');
    notificationQueue.shift();
    setTimeout(showNextNotification, 200);
  }, 3000);
}

// ---------------------------------------------------------------------------
// 12. UI PANEL RENDERING
// ---------------------------------------------------------------------------
function renderMissionPanel() {
  const container = document.getElementById('mission-list');
  if (!container) return;
  container.innerHTML = '';
  for (const m of MISSION_DEFS) {
    const mission = profile.missions[m.id];
    const pct = Math.min(100, Math.round((mission.progress / m.target) * 100));
    const item = document.createElement('div');
    item.className = 'mission-item' + (mission.completed ? ' completed' : '') + (mission.claimed ? ' claimed' : '');
    item.innerHTML = `
      <div class="mission-info">
        <span class="mission-label">${m.label}</span>
        <div class="mission-bar"><div class="mission-fill" style="width:${pct}%"></div></div>
        <span class="mission-progress">${mission.progress}/${m.target}</span>
      </div>
      <div class="mission-reward">+${m.reward} <span class="coin-icon">◈</span></div>
      ${mission.completed && !mission.claimed ? `<button class="btn-claim" data-mission="${m.id}">CLAIM</button>` : ''}
      ${mission.claimed ? `<span class="mission-claimed">CLAIMED</span>` : ''}
    `;
    container.appendChild(item);
  }
  // Attach claim handlers
  container.querySelectorAll('.btn-claim').forEach(btn => {
    btn.addEventListener('click', () => claimMissionReward(btn.dataset.mission));
  });
}

function renderSkinPanel() {
  const container = document.getElementById('skin-grid');
  if (!container) return;
  container.innerHTML = '';
  for (const s of SKIN_DEFS) {
    const owned = isSkinOwned(s.id);
    const equipped = profile.skins.equipped === s.id;
    const item = document.createElement('div');
    item.className = 'skin-card' + (owned ? ' owned' : ' locked') + (equipped ? ' equipped' : '');
    item.innerHTML = `
      <div class="skin-preview" style="--skin-primary:${s.colors.primary}; --skin-secondary:${s.colors.secondary}; --skin-accent:${s.colors.accent};"></div>
      <div class="skin-name">${s.name}</div>
      <div class="skin-price">${s.price === 0 ? 'FREE' : s.price + ' <span class="coin-icon">◈</span>'}</div>
      ${!owned && s.price > 0 ? `<button class="btn-buy" data-skin="${s.id}">BUY</button>` : ''}
      ${owned && !equipped ? `<button class="btn-equip" data-skin="${s.id}">EQUIP</button>` : ''}
      ${equipped ? `<span class="skin-equipped">EQUIPPED</span>` : ''}
    `;
    container.appendChild(item);
  }
  container.querySelectorAll('.btn-buy').forEach(btn => {
    btn.addEventListener('click', () => buySkin(btn.dataset.skin));
  });
  container.querySelectorAll('.btn-equip').forEach(btn => {
    btn.addEventListener('click', () => equipSkin(btn.dataset.skin));
  });
}

function renderAchievementPanel() {
  const container = document.getElementById('achievement-list');
  if (!container) return;
  container.innerHTML = '';
  for (const a of ACHIEVEMENT_DEFS) {
    const unlocked = profile.achievements[a.id]?.unlocked;
    const item = document.createElement('div');
    item.className = 'achievement-item' + (unlocked ? ' unlocked' : ' locked');
    item.innerHTML = `
      <div class="achievement-icon">${unlocked ? '◆' : '◇'}</div>
      <div class="achievement-info">
        <span class="achievement-label">${a.label}</span>
        <span class="achievement-desc">${a.desc}</span>
      </div>
      ${unlocked ? `<span class="achievement-unlocked">UNLOCKED</span>` : ''}
    `;
    container.appendChild(item);
  }
}

// Initialize missions on boot
initMissions();

function updateProfileStatsDisplay() {
  const lifetimeEl = document.getElementById('stat-lifetime-coins');
  const balanceEl = document.getElementById('stat-coin-balance');
  const balanceSkinsEl = document.getElementById('stat-coin-balance-skins');
  if (lifetimeEl) lifetimeEl.textContent = profile.lifetimeCoins;
  if (balanceEl) balanceEl.textContent = profile.coinBalance;
  if (balanceSkinsEl) balanceSkinsEl.textContent = profile.coinBalance;
}

function resizeCanvas() {
  const container = canvas.parentElement;
  const hud = document.getElementById('hud');
  const hudH = hud ? hud.offsetHeight : 52;

  canvas.width  = container.clientWidth;
  canvas.height = container.clientHeight - hudH;

  groundY = canvas.height - GROUND_H;

  // Reposition player after resize
  if (player.y !== undefined) {
    player.groundY = groundY - PLAYER_H;
    // If player was on ground, snap back
    if (!player.jumping && !player.doubleJumped) {
      player.y = player.groundY;
    }
    // Clamp if above canvas
    if (player.y > player.groundY) player.y = player.groundY;
  }

  // Rebuild background stars (don't recreate during play — just reposition)
  buildBgStars();
}

// ---------------------------------------------------------------------------
// 8. BACKGROUND ELEMENTS (parallax layers)
// ---------------------------------------------------------------------------
function buildBgStars() {
  bgLayers = [];

  // --- Layer 0: Faint far stars (very slow drift) ---
  const farStars = [];
  const farCount = Math.floor(canvas.width * canvas.height / 4200);
  for (let i = 0; i < farCount; i++) {
    farStars.push({
      x:        Math.random() * canvas.width,
      y:        Math.random() * groundY * 0.85,
      r:        Math.random() * 1.3 + 0.3,
      alpha:    Math.random() * 0.35 + 0.1,
      flicker:  Math.random() * 2,
    });
  }
  bgLayers.push({ parallax: PARALLAX_FAR, stars: farStars });

  // --- Layer 1: Mid-distance stars + occasional colored spark ---
  const midStars = [];
  const midCount = Math.floor(canvas.width * canvas.height / 1900);
  for (let i = 0; i < midCount; i++) {
    midStars.push({
      x:        Math.random() * canvas.width,
      y:        Math.random() * groundY * 0.85,
      r:        Math.random() * 1.1 + 0.3,
      alpha:    Math.random() * 0.45 + 0.15,
      flicker:  Math.random() * 2,
      tint:     Math.random() < 0.15 ? (Math.random() < 0.5 ? C.player : C.coin) : null,
    });
  }
  bgLayers.push({ parallax: PARALLAX_MID, stars: midStars });

  // --- Layer 2: City buildings with neon windows ---
  const buildings = [];
  const numBuildings = Math.ceil(canvas.width / 50) + 3;
  for (let i = 0; i < numBuildings; i++) {
    buildings.push({
      x:  i * 50 - 10,
      w:  24 + Math.random() * 22,
      h:  30 + Math.random() * (groundY * 0.4),
      windows: [],
    });
    // Pre-generate a few window positions per tall building
    const b = buildings[i];
    if (b.h > groundY * 0.18) {
      const cols = 1 + Math.floor(b.w / 14);
      const rows = Math.floor(b.h / 16);
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          if (Math.random() < 0.5) {
            b.windows.push({
              x: b.x + 6 + c * 12,
              y: groundY - b.h + 8 + r * 16,
              on: Math.random() > 0.3,
            });
          }
        }
      }
    }
  }
  // Keep bgStars / bgLines as backward-compatible aliases
  bgStars = [];
  bgLines = [];
  bgLayers.push({ parallax: PARALLAX_CITY, buildings: buildings });
}

// ---------------------------------------------------------------------------
// 9. PLAYER INITIALISATION
// ---------------------------------------------------------------------------
function initPlayer() {
  const groundBaseY = groundY - PLAYER_H;
  player = {
    x:           80,
    y:           groundBaseY,
    vy:          0,
    w:           PLAYER_W,
    h:           PLAYER_H,
    groundY:     groundBaseY,
    jumping:     false,
    doubleJumped:false,
    canJump:     true,   // small debounce
    trailPoints: [],     // last N positions for motion trail
    squishY:     1,      // vertical squish anim factor
    squishX:     1,
  };
}

// ---------------------------------------------------------------------------
// 10. JUMP LOGIC
// ---------------------------------------------------------------------------
function doJump() {
  if (gameState !== 'playing') return;

  if (!player.jumping) {
    // First jump
    player.vy = JUMP_VELOCITY;
    player.jumping = true;
    player.squishY = 0.6;
    player.squishX = 1.3;
    Audio$.play('jump');
  } else if (!player.doubleJumped) {
    // Double jump
    player.vy = DOUBLE_JUMP_VEL;
    player.doubleJumped = true;
    player.squishY = 0.7;
    player.squishX = 1.2;
    Audio$.play('jump');
    spawnParticleBurst(player.x + player.w / 2, player.y + player.h / 2, C.player, 8);
  }
}

// ---------------------------------------------------------------------------
// 11. OBSTACLE HELPERS
// ---------------------------------------------------------------------------
function weightedObsType() {
  let r = Math.random() * OBS_WEIGHT_TOTAL;
  for (const t of OBS_TYPES) { r -= t.weight; if (r <= 0) return t; }
  return OBS_TYPES[0];
}

function spawnObstacle() {
  const type = weightedObsType();
  const xPos = canvas.width + 20;
  let yPos;

  if (type.id === 'floater') {
    // floats in the air at player-jump height
    yPos = groundY - type.h - 80 - Math.random() * 40;
  } else if (type.id === 'double') {
    // two stacked spikes → treat as one tall entity (same x)
    yPos = groundY - type.h * 2 - 2;
  } else {
    yPos = groundY - type.h;
  }

  obstacles.push({
    type: type.id,
    x:    xPos,
    y:    yPos,
    w:    type.w,
    h:    type.id === 'double' ? type.h * 2 + 2 : type.h,
    passed: false,
  });
}

function scheduleNextObstacle() {
  const gap = MIN_GAP + Math.random() * (MAX_GAP - MIN_GAP);
  // As speed increases, proportionally reduce the raw gap so timing stays fair.
  // Use BASE_SPEED as the denominator floor so we never get a tiny gap.
  const speed = Math.max(gameSpeed, BASE_SPEED);
  const adjustedGap = gap * (BASE_SPEED / Math.min(speed, 600));
  nextObsDist = distancePx + Math.max(MIN_GAP, adjustedGap);
}

// ---------------------------------------------------------------------------
// 12. COIN HELPERS
// ---------------------------------------------------------------------------
function spawnCoin(xPos) {
  // Place coin at random height between mid-air and just above ground
  const minY = groundY - COIN_H - 20;
  const maxY = groundY - COIN_H - 100;
  const yPos = maxY + Math.random() * (minY - maxY);

  coinItems.push({
    x:    xPos,
    y:    yPos,
    w:    COIN_W,
    h:    COIN_H,
    spin: Math.random() * Math.PI * 2,
    collected: false,
    collectAnim: 0, // 0-1 for fade-up effect
  });
}

function spawnPowerUp(xPos) {
  const type = POWERUP_DEFS[Math.floor(Math.random() * POWERUP_DEFS.length)];
  const minY = groundY - POWERUP_H - 20;
  const maxY = groundY - POWERUP_H - 100;
  const yPos = maxY + Math.random() * (minY - maxY);

  powerUpItems.push({
    x:         xPos,
    y:         yPos,
    w:         POWERUP_W,
    h:         POWERUP_H,
    type:      type.id,
    collected: false,
    collectAnim: 0,
  });
}

// ---------------------------------------------------------------------------
// 13. PARTICLES
// ---------------------------------------------------------------------------
function spawnParticleBurst(cx, cy, color, count = 12) {
  for (let i = 0; i < count && particles.length < MAX_PARTICLES; i++) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const speed = 80 + Math.random() * 200;
    particles.push({
      x:     cx,
      y:     cy,
      vx:    Math.cos(angle) * speed,
      vy:    Math.sin(angle) * speed - 60,
      alpha: 1,
      r:     2 + Math.random() * 3,
      color,
      life:  0.5 + Math.random() * 0.3,
      maxLife: 0.5 + Math.random() * 0.3,
    });
  }
}

function spawnCoinCollectEffect(cx, cy) {
  spawnParticleBurst(cx, cy, C.coin, 10);
}

function spawnDeathEffect() {
  const cx = player.x + player.w / 2;
  const cy = player.y + player.h / 2;
  spawnParticleBurst(cx, cy, C.player, 20);
  spawnParticleBurst(cx, cy, '#ff2d78', 10);
}

/** Dust puff at player's feet on landing — particles drift down and spread */
function spawnLandingDust(x, y, count = 6) {
  for (let i = 0; i < count && particles.length < MAX_PARTICLES; i++) {
    const angle = Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.5;
    const speed = 30 + Math.random() * 80;
    particles.push({
      x:       x,
      y:       y,
      vx:      Math.cos(angle) * speed,
      vy:      Math.sin(angle) * speed,
      alpha:   0.6 + Math.random() * 0.3,
      r:       1 + Math.random() * 2,
      color:   '#a855f7',
      life:    0.4 + Math.random() * 0.2,
      maxLife: 0.4 + Math.random() * 0.2,
    });
  }
}

/** Activate a collected power-up effect */
function activatePowerUp(type) {
  if (type === 'magnet') {
    activePowerUps.magnet.remaining = MAGNET_DURATION;
    Audio$.play('powerup');
    spawnParticleBurst(player.x + player.w / 2, player.y + player.h / 2, C.powerup, 12);
    showNotification('Coin Magnet activated!', 'unlock');
  } else if (type === 'shield') {
    activePowerUps.shield.remaining = SHIELD_DURATION;
    activePowerUps.shield.charges   = 1;
    Audio$.play('powerup');
    spawnParticleBurst(player.x + player.w / 2, player.y + player.h / 2, C.powerup, 12);
    showNotification('Shield activated!', 'unlock');
  } else if (type === 'speed') {
    activePowerUps.speed.remaining = SPEED_DURATION;
    Audio$.play('powerup');
    spawnParticleBurst(player.x + player.w / 2, player.y + player.h / 2, C.powerup, 12);
    showNotification('Speed Boost activated!', 'unlock');
  }
}

/** Update power-up durations (runs every frame during gameplay) */
function updatePowerUps(dt) {
  if (activePowerUps.magnet.remaining > 0) {
    activePowerUps.magnet.remaining -= dt;
    if (activePowerUps.magnet.remaining < 0) activePowerUps.magnet.remaining = 0;
  }
  if (activePowerUps.shield.remaining > 0) {
    activePowerUps.shield.remaining -= dt;
    if (activePowerUps.shield.remaining < 0) activePowerUps.shield.remaining = 0;
    if (activePowerUps.shield.remaining <= 0) activePowerUps.shield.charges = 0;
  }
  if (activePowerUps.speed.remaining > 0) {
    activePowerUps.speed.remaining -= dt;
    if (activePowerUps.speed.remaining < 0) activePowerUps.speed.remaining = 0;
  }
}

/** Update power-up collectibles: move, collect, expire off-screen */
function updatePowerUpItems(dt) {
  for (let i = powerUpItems.length - 1; i >= 0; i--) {
    const p = powerUpItems[i];
    p.x -= gameSpeed * dt;

    // Collection animation
    if (p.collected) {
      p.collectAnim += dt * 3;
      if (p.collectAnim >= 1) { powerUpItems.splice(i, 1); }
      continue;
    }

    // Collision with player → activate power-up
    if (rectsOverlap(player.x, player.y, player.w, player.h, p.x, p.y, p.w, p.h)) {
      p.collected = true;
      activatePowerUp(p.type);
    }

    // Remove off-screen
    if (p.x + p.w < 0) { powerUpItems.splice(i, 1); }
  }
}

// ---------------------------------------------------------------------------
// 14. AABB COLLISION DETECTION
// ---------------------------------------------------------------------------
/**
 * Shrink hitboxes slightly for more forgiving collisions.
 * Returns true if the two rectangles overlap.
 */
function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  const shrink = 5;
  return (
    ax + shrink < bx + bw - shrink &&
    ax + aw - shrink > bx + shrink &&
    ay + shrink < by + bh - shrink &&
    ay + ah - shrink > by + shrink
  );
}

// ---------------------------------------------------------------------------
// 15. SCORE & SPEED
// ---------------------------------------------------------------------------
function updateScore(dt) {
  rawScore += SCORE_PER_SECOND * dt;
  score = Math.floor(rawScore);

  // Speed ramp: +SPEED_INCREMENT every 50 points
  const milestone = Math.floor(score / 50);
  let baseSpeed = Math.min(BASE_SPEED + milestone * SPEED_INCREMENT, MAX_SPEED);

  // Apply temporary speed boost multiplier
  if (activePowerUps.speed.remaining > 0) {
    gameSpeed = Math.min(baseSpeed * SPEED_BOOST_MULT, MAX_SPEED);
  } else {
    gameSpeed = baseSpeed;
  }
}

// ---------------------------------------------------------------------------
// 16. GAME RESET / INIT
// ---------------------------------------------------------------------------
function resetGame() {
  score        = 0;
  coins        = 0;
  rawScore     = 0;
  gameSpeed    = BASE_SPEED;
  distancePx   = 0;
  lastObsEnd   = 0;
  obstacles    = [];
  coinItems    = [];
  powerUpItems = [];
  particles    = [];
  frameCount   = 0;

  // Reset per-run stats
  profile.stats.coinsCollectedThisRun = 0;
  profile.stats.timeSurvivedThisRun = 0;
  profile.stats.maxScoreThisRun = 0;

  // Reset active power-ups (no carry-over between runs)
  activePowerUps.magnet.remaining = 0;
  activePowerUps.shield.remaining = 0;
  activePowerUps.shield.charges   = 0;
  activePowerUps.speed.remaining  = 0;

  initPlayer();
  scheduleNextObstacle();
  updateHUD();
}

// ---------------------------------------------------------------------------
// 17. HUD UPDATE
// ---------------------------------------------------------------------------
function updateHUD() {
  hudScore.textContent = score;
  hudCoins.textContent = profile.coinBalance;
  hudBest.textContent  = bestScore;
}

function updatePowerUpHUD() {
  if (!hudPowerups) return;
  let html = '';
  if (activePowerUps.magnet.remaining > 0) {
    html += `<div class="powerup-badge magnet"><div class="powerup-dot"></div><span>Magnet ${Math.ceil(activePowerUps.magnet.remaining)}s</span></div>`;
  }
  if (activePowerUps.shield.remaining > 0) {
    html += `<div class="powerup-badge shield"><div class="powerup-dot"></div><span>Shield ${Math.ceil(activePowerUps.shield.remaining)}s</span></div>`;
  }
  if (activePowerUps.speed.remaining > 0) {
    html += `<div class="powerup-badge speed"><div class="powerup-dot"></div><span>Speed ${Math.ceil(activePowerUps.speed.remaining)}s</span></div>`;
  }
  hudPowerups.innerHTML = html;
}

// ---------------------------------------------------------------------------
// 18. STATE TRANSITIONS
// ---------------------------------------------------------------------------
function startGame() {
  Audio$.init();
  loadBest();
  resetGame();
  // Increment runs played
  profile.stats.runsPlayed++;
  saveProfile();
  checkAchievement('first_run');
  hideAllOverlays();
  setGameState('playing');
  // Kick off the loop only if not already running
  if (!rafId) rafId = requestAnimationFrame(gameLoop);
}

function pauseGame() {
  if (gameState !== 'playing') return;
  setGameState('paused');
  // Cancel frame so loop truly stops
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  showScreen(screenPause);
  // Swap pause button to play icon
  setPauseButtonIcon('paused');
}

function resumeGame() {
  if (gameState !== 'paused') return;
  hideAllOverlays();
  setGameState('playing');
  setPauseButtonIcon('playing');
  lastTime = 0; // reset so dt is 0 on next frame (avoids time-skip)
  rafId = requestAnimationFrame(gameLoop);
}

/** Abandon the current run and return to the main start screen */
function returnToMainMenu() {
  if (gameState !== 'paused') return;
  // Stop the game loop
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  // Remove abandoned run's coins from permanent balance (before resetting run stat)
  profile.coinBalance -= profile.stats.coinsCollectedThisRun;
  profile.lifetimeCoins -= profile.stats.coinsCollectedThisRun;
  saveProfile();
  // Reset per-run game state (same as resetGame but without re-incrementing runsPlayed)
  score        = 0;
  coins        = 0;
  rawScore     = 0;
  gameSpeed    = BASE_SPEED;
  distancePx   = 0;
  lastObsEnd   = 0;
  obstacles    = [];
  coinItems    = [];
  powerUpItems = [];
  particles    = [];
  frameCount   = 0;
  // Reset per-run stats
  profile.stats.coinsCollectedThisRun = 0;
  profile.stats.timeSurvivedThisRun = 0;
  profile.stats.maxScoreThisRun = 0;

  // Reset active power-ups (no carry-over between runs)
  activePowerUps.magnet.remaining = 0;
  activePowerUps.shield.remaining = 0;
  activePowerUps.shield.charges   = 0;
  activePowerUps.speed.remaining  = 0;

  initPlayer();
  scheduleNextObstacle();
  // Update HUD and profile display
  updateHUD();
  updateProfileStatsDisplay();
  // Return to ready state
  hideAllOverlays();
  setGameState('ready');
  showScreen(screenStart);
  setPauseButtonIcon('playing');
}

function triggerGameOver() {
  if (gameState !== 'playing') return; // guard against double-trigger
  Audio$.play('gameover');
  spawnDeathEffect();

  // Collision feedback — screen shake + white flash
  if (!prefersReducedMotion) {
    shakeMag   = MAX_SHAKE;
    flashAlpha = FLASH_INTENSITY;
  }

  const isNewBest = score > bestScore;
  if (isNewBest) { bestScore = score; saveBest(); }

  // Finalize run stats and check achievements
  checkAchievement('score_1000');
  checkAchievement('score_5000');
  checkAchievement('survive_120');
  checkAchievement('perfect_run_10');

  // Set state BEFORE cancelling RAF so loop guard fires on next tick
  setGameState('gameover');
  // Render one final frame so death particles + flash appear before overlay shows
  render();
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  showGameOver(isNewBest);
}

function restartGame() {
  hideAllOverlays();
  resetGame();
  setGameState('playing');
  setPauseButtonIcon('playing');
  lastTime = 0;
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } // safety — prevent duplicate loops
  rafId = requestAnimationFrame(gameLoop);
}

// ---------------------------------------------------------------------------
// 19. OVERLAY MANAGEMENT
// ---------------------------------------------------------------------------
function setGameState(s) { gameState = s; }

function hideAllOverlays() {
  screenStart.classList.add('hidden');
  screenPause.classList.add('hidden');
  screenGameover.classList.add('hidden');
  document.getElementById('screen-missions').classList.add('hidden');
  document.getElementById('screen-skins').classList.add('hidden');
  document.getElementById('screen-achievements').classList.add('hidden');
}

function showScreen(el) {
  hideAllOverlays();
  el.classList.remove('hidden');
}

function showGameOver(isNewBest) {
  goBest.textContent  = bestScore;
  hudBest.textContent = bestScore;
  goNewBest.classList.toggle('hidden', !isNewBest);

  // If reduced motion is preferred, set values instantly without animation
  if (prefersReducedMotion) {
    goScore.textContent = score;
    goCoins.textContent = coins;
  } else {
    // Animate the score and coin counters counting up
    animateCountUp(goScore, score, 700);
    animateCountUp(goCoins, coins, 700);
  }

  showScreen(screenGameover);

  // Play the milestone sound when a new best is achieved
  if (isNewBest) {
    Audio$.play('collect_milestone');
  }
}

/** Smoothly count a number from 0 to target over the given duration */
function animateCountUp(el, target, duration) {
  const start = performance.now();
  function step(now) {
    const elapsed = now - start;
    const progress = Math.min(elapsed / duration, 1);
    // Ease-out for a satisfying deceleration
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = Math.floor(target * eased);
    if (progress < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = target;
    }
  }
  requestAnimationFrame(step);
}

// ---------------------------------------------------------------------------
// 20. GAME LOOP
// ---------------------------------------------------------------------------
function gameLoop(timestamp) {
  if (gameState !== 'playing') { rafId = 0; return; }

  // Delta time (cap at 100ms to prevent physics explosions after tab switch)
  const dt = lastTime ? Math.min((timestamp - lastTime) / 1000, 0.1) : 0;
  lastTime = timestamp;
  frameCount++;

  update(dt);
  render();

  rafId = requestAnimationFrame(gameLoop);
}

// ---------------------------------------------------------------------------
// 21. UPDATE
// ---------------------------------------------------------------------------
function update(dt) {
  if (dt <= 0) return;

  updateScore(dt);
  distancePx += gameSpeed * dt;
  profile.stats.timeSurvivedThisRun += dt;
  profile.stats.totalDistance += gameSpeed * dt;
  profile.stats.totalTime += dt;

  updatePlayer(dt);
  updateObstacles(dt);
  updateCoins(dt);
  updateParticles(dt);

  // Track max score this run for missions
  if (score > profile.stats.maxScoreThisRun) {
    profile.stats.maxScoreThisRun = score;
    checkMissionProgress('score', score);
  }

  // Check time survival mission
  checkMissionProgress('time', profile.stats.timeSurvivedThisRun);

  // Spawn obstacle (suppressed during speed boost)
  if (activePowerUps.speed.remaining <= 0 && distancePx >= nextObsDist) {
    spawnObstacle();
    scheduleNextObstacle();
    // 30% chance to also spawn a coin between this and next obstacle
    if (Math.random() < 0.3) {
      spawnCoin(canvas.width + 60 + Math.random() * 160);
    }
  }

  // Occasionally spawn a lone coin
  if (Math.random() < 0.004) {
    spawnCoin(canvas.width + 20);
  }

  // Occasionally spawn a power-up (rare)
  if (Math.random() < POWERUP_SPAWN) {
    spawnPowerUp(canvas.width + 20);
  }

  // Update power-up durations and collectibles
  updatePowerUps(dt);
  updatePowerUpItems(dt);

  updateHUD();
  updatePowerUpHUD();
}

function updatePlayer(dt) {
  // Squish recovery
  player.squishY += (1 - player.squishY) * 12 * dt;
  player.squishX += (1 - player.squishX) * 12 * dt;

  // Gravity
  player.vy += GRAVITY * dt;
  player.y  += player.vy * dt;

   // Ground collision
  if (player.y >= player.groundY) {
    player.y         = player.groundY;
    player.vy        = 0;
    if (player.jumping) {
      // Landing squish
      player.squishY = 0.65;
      player.squishX = 1.3;
      // Landing dust puff
      if (!prefersReducedMotion) {
        spawnLandingDust(player.x + player.w / 2, groundY);
      }
    }
    player.jumping      = false;
    player.doubleJumped = false;
  }

  // Record trail
  player.trailPoints.push({ x: player.x + player.w / 2, y: player.y + player.h / 2 });
  if (player.trailPoints.length > 12) player.trailPoints.shift();
}

function updateObstacles(dt) {
  const speedBoostActive = activePowerUps.speed.remaining > 0;
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const obs = obstacles[i];

    // During speed boost, safely clear obstacles without collision checks
    if (speedBoostActive) {
      obstacles.splice(i, 1);
      continue;
    }

    obs.x -= gameSpeed * dt;

    // Collision
    if (rectsOverlap(player.x, player.y, player.w, player.h, obs.x, obs.y, obs.w, obs.h)) {
      // Shield absorbs one collision, then deactivates
      if (activePowerUps.shield.remaining > 0 && activePowerUps.shield.charges > 0) {
        activePowerUps.shield.charges--;
        activePowerUps.shield.remaining = 0;
        obstacles.splice(i, 1);
        spawnParticleBurst(obs.x + obs.w / 2, obs.y + obs.h / 2, C.powerup, 15);
        showNotification('Shield absorbed impact!', 'shield');
        continue;
      }
      triggerGameOver();
      return;
    }

    // Remove off-screen
    if (obs.x + obs.w < 0) { obstacles.splice(i, 1); }
  }
}

function updateCoins(dt) {
  for (let i = coinItems.length - 1; i >= 0; i--) {
    const c = coinItems[i];
    c.x -= gameSpeed * dt;
    c.spin += 3 * dt;

    // Magnet attraction: pull nearby coins toward player
    if (activePowerUps.magnet.remaining > 0) {
      const dx = (player.x + player.w / 2) - (c.x + c.w / 2);
      const dy = (player.y + player.h / 2) - (c.y + c.h / 2);
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0 && dist < MAGNET_RADIUS) {
        const ax = (dx / dist) * MAGNET_SPEED * dt;
        const ay = (dy / dist) * MAGNET_SPEED * dt;
        c.x += ax;
        c.y += ay;
      }
    }

    // Collection animation
    if (c.collected) {
      c.collectAnim += dt * 3;
      if (c.collectAnim >= 1) { coinItems.splice(i, 1); }
      continue;
    }

    // Collision
    if (rectsOverlap(player.x, player.y, player.w, player.h, c.x, c.y, c.w, c.h)) {
      c.collected = true;
      coins++;
      profile.coinBalance++;
      profile.lifetimeCoins++;
      profile.stats.coinsCollectedThisRun++;
      score += COIN_SCORE;
      rawScore += COIN_SCORE;
      Audio$.play('coin');
      spawnCoinCollectEffect(c.x + c.w / 2, c.y + c.h / 2);
      checkMissionProgress('coins', profile.stats.coinsCollectedThisRun);
      checkAchievement('first_coin');
    }

    // Remove off-screen
    if (c.x + c.w < 0) { coinItems.splice(i, 1); }
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 400 * dt; // mini gravity on particles
    p.alpha = p.life / p.maxLife;
  }
}

// ---------------------------------------------------------------------------
// 22. RENDER
// ---------------------------------------------------------------------------
function render() {
  const W = canvas.width;
  const H = canvas.height;
  const cx = ctx2d;

  cx.clearRect(0, 0, W, H);

  // Screen shake — wrap world drawing in a random jitters offset
  const shaking = shakeMag > 0 && !prefersReducedMotion;
  if (shaking) {
    const dx = (Math.random() * 2 - 1) * shakeMag;
    const dy = (Math.random() * 2 - 1) * shakeMag;
    cx.save();
    cx.translate(dx, dy);
  }

  drawBackground(cx, W, H);
  drawGround(cx, W);
  drawParticles(cx);
  drawObstacles(cx);
  drawCoins(cx);
  drawPowerUps(cx);
  drawPlayer(cx);
  drawPlayerTrail(cx);

  if (shaking) {
    cx.restore();
    // Decay shake so it doesn't persist across renders
    shakeMag -= shakeMag * 0.2;
    if (shakeMag < 1) shakeMag = 0;
  }

  // White flash overlay (collision impact)
  if (flashAlpha > 0) {
    cx.fillStyle = 'rgba(255,255,255,' + flashAlpha + ')';
    cx.fillRect(0, 0, W, H);
    flashAlpha -= flashAlpha * 0.18 + 0.03;
    if (flashAlpha < 0.02) flashAlpha = 0;
  }
}

// --- Background ---
function drawBackground(cx, W, H) {
  // Sky gradient
  const grad = cx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#04050f');
  grad.addColorStop(1, '#0c0e28');
  cx.fillStyle = grad;
  cx.fillRect(0, 0, W, H);

  // Parallax layers — each layer is offset by distancePx * parallaxFactor
  for (const layer of bgLayers) {
    if (layer.stars)       drawParallaxStars(cx, layer, W);
    if (layer.buildings)   drawParallaxBuildings(cx, layer, W);
  }
}

function drawParallaxStars(cx, layer, W) {
  const offsetX = (distancePx * layer.parallax) % W;
  cx.save();
  cx.translate(-offsetX, 0);
  // Draw twice (current + one canvas width offset) for seamless wrap
  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) cx.translate(W, 0);
    for (const s of layer.stars) {
      const flicker = Math.sin(frameCount * 0.05 + s.flicker) * 0.15;
      cx.globalAlpha = Math.max(0.05, s.alpha + flicker);
      cx.fillStyle = s.tint || C.star;
      cx.beginPath();
      cx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      cx.fill();
    }
  }
  cx.restore();
}

function drawParallaxBuildings(cx, layer, W) {
  const offsetX = (distancePx * layer.parallax) % W;
  cx.save();
  cx.translate(-offsetX, 0);
  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) cx.translate(W, 0);
    // Building silhouettes
    cx.fillStyle = 'rgba(8,10,32,0.85)';
    for (const b of layer.buildings) {
      cx.fillRect(b.x, groundY - b.h, b.w, b.h);
    }
    // Neon glow outline on taller buildings
    cx.strokeStyle = 'rgba(0,212,255,0.08)';
    cx.lineWidth = 1;
    for (const b of layer.buildings) {
      if (b.h > groundY * 0.22) {
        cx.strokeRect(b.x, groundY - b.h, b.w, b.h);
      }
    }
    // Neon window lights (blink subtly)
    const winAlpha = 0.15 + Math.sin(frameCount * 0.08) * 0.08;
    cx.globalAlpha = winAlpha;
    cx.fillStyle = '#00d4ff';
    for (const b of layer.buildings) {
      for (const w of b.windows) {
        if (w.on) cx.fillRect(w.x, w.y, 4, 6);
      }
    }
  }
  cx.globalAlpha = 1;
  cx.restore();
}

// --- Ground ---
function drawGround(cx, W) {
  // Ground fill
  const gGrad = cx.createLinearGradient(0, groundY, 0, canvas.height);
  gGrad.addColorStop(0, '#0d1230');
  gGrad.addColorStop(1, '#07091a');
  cx.fillStyle = gGrad;
  cx.fillRect(0, groundY, W, GROUND_H);

  // Top glowing edge
  cx.shadowColor = C.groundTop;
  cx.shadowBlur  = 12;
  cx.strokeStyle = C.groundTop;
  cx.lineWidth   = 2;
  cx.beginPath();
  cx.moveTo(0, groundY);
  cx.lineTo(W, groundY);
  cx.stroke();
  cx.shadowBlur = 0;

  // Scrolling grid lines on ground
  const gridSpacing = 80;
  const offset = (distancePx % gridSpacing);
  cx.strokeStyle = 'rgba(0,212,255,0.08)';
  cx.lineWidth = 1;
  for (let x = -offset; x < W; x += gridSpacing) {
    cx.beginPath();
    cx.moveTo(x, groundY);
    cx.lineTo(x - 20, canvas.height);
    cx.stroke();
  }
}

// --- Player ---
function drawPlayer(cx) {
  const px = player.x;
  const py = player.y;
  const pw = player.w;
  const ph = player.h;
  const cx2 = px + pw / 2;
  const cy2 = py + ph / 2;

  // Skin colors
  const skin = getPlayerColors();

  // Running cycle — only animate limbs when grounded
  const runCycle  = prefersReducedMotion ? 0 : Math.sin(frameCount * 0.35);
  const onGround  = !player.jumping;
  const bodyBob   = onGround ? runCycle * 1.4 : 0;
  const limbSwing = onGround ? runCycle * 4 : 0;

  // Ground shadow (drawn first, not affected by squish transform)
  if (onGround && !prefersReducedMotion) {
    cx.save();
    cx.globalAlpha = 0.35;
    cx.fillStyle = '#000';
    cx.beginPath();
    cx.ellipse(cx2, groundY + 4, pw * 0.32, 4, 0, 0, Math.PI * 2);
    cx.fill();
    cx.restore();
  }

  cx.save();
  cx.translate(cx2, cy2 + bodyBob);
  cx.scale(player.squishX, player.squishY);
  cx.translate(-cx2, -cy2);

  // Glow halo
  cx.shadowColor = skin.primary;
  cx.shadowBlur  = 18;

  // Body (rounded rect) with gradient
  const bodyGrad = cx.createLinearGradient(px, py, px + pw, py + ph);
  bodyGrad.addColorStop(0, skin.primary);
  bodyGrad.addColorStop(1, skin.secondary);
  cx.fillStyle = bodyGrad;
  roundRect(cx, px, py, pw, ph, 6);
  cx.fill();

  // Inner highlight
  cx.shadowBlur = 0;
  const hlGrad = cx.createLinearGradient(px, py, px, py + ph * 0.5);
  hlGrad.addColorStop(0, 'rgba(255,255,255,0.35)');
  hlGrad.addColorStop(1, 'rgba(255,255,255,0)');
  cx.fillStyle = hlGrad;
  roundRect(cx, px + 3, py + 3, pw - 6, ph * 0.45, 4);
  cx.fill();

  // Visor / eye
  cx.fillStyle = 'rgba(4,5,15,0.85)';
  cx.fillRect(px + 6, py + 8, pw - 12, 10);
  // Eye glow line
  cx.strokeStyle = skin.accent;
  cx.lineWidth = 2;
  cx.shadowColor = skin.accent;
  cx.shadowBlur  = 8;
  cx.beginPath();
  cx.moveTo(px + 8, py + 13);
  cx.lineTo(px + pw - 8, py + 13);
  cx.stroke();
  cx.shadowBlur = 0;
  cx.shadowColor = 'transparent';

  // Arms — swing opposite to legs for natural run cycle
  cx.strokeStyle = skin.primary;
  cx.lineWidth = 3;
  cx.lineCap = 'round';
  const armLen = 12;
  const armY  = py + 10;
  // Left arm (swings opposite to left leg)
  cx.beginPath();
  cx.moveTo(px + 6, armY);
  cx.lineTo(px + 6 - limbSwing * 0.4, armY + armLen * 0.5);
  cx.stroke();
  // Right arm (swings opposite to right leg)
  cx.beginPath();
  cx.moveTo(px + pw - 6, armY);
  cx.lineTo(px + pw - 6 + limbSwing * 0.4, armY + armLen * 0.5);
  cx.stroke();

  // Legs + feet — animated stride
  cx.lineWidth = 3;
  cx.strokeStyle = skin.primary;
  // Left leg
  cx.beginPath();
  cx.moveTo(px + 8, py + ph);
  cx.lineTo(px + 8 + limbSwing, py + ph + 6);
  cx.stroke();
  // Left foot
  cx.fillStyle = '#0a0d25';
  cx.beginPath();
  cx.ellipse(px + 8 + limbSwing, py + ph + 6, 3.5, 1.5, 0, 0, Math.PI * 2);
  cx.fill();
  // Right leg
  cx.beginPath();
  cx.moveTo(px + pw - 8, py + ph);
  cx.lineTo(px + pw - 8 - limbSwing, py + ph + 6);
  cx.stroke();
  // Right foot
  cx.beginPath();
  cx.ellipse(px + pw - 8 - limbSwing, py + ph + 6, 3.5, 1.5, 0, 0, Math.PI * 2);
  cx.fill();

  cx.restore();
}

// --- Player trail ---
function drawPlayerTrail(cx) {
  const pts = player.trailPoints;
  if (pts.length < 2) return;
  const skin = getPlayerColors();
  for (let i = 1; i < pts.length; i++) {
    const alpha = (i / pts.length) * 0.5;
    const r = (i / pts.length) * 6;
    cx.globalAlpha = alpha;
    cx.fillStyle = skin.trail;
    cx.shadowColor = skin.trail;
    cx.shadowBlur  = 8;
    cx.beginPath();
    cx.arc(pts[i].x, pts[i].y, r, 0, Math.PI * 2);
    cx.fill();
  }
  cx.globalAlpha = 1;
  cx.shadowBlur  = 0;
}

// --- Obstacles ---
function drawObstacles(cx) {
  for (const obs of obstacles) {
    cx.save();
    cx.shadowColor = C.obs1;
    cx.shadowBlur  = 16;

    switch (obs.type) {
      case 'spike':   drawSpike(cx, obs);   break;
      case 'wall':    drawWall(cx, obs);    break;
      case 'floater': drawFloater(cx, obs); break;
      case 'double':  drawDouble(cx, obs);  break;
      case 'orb':     drawOrb(cx, obs);     break;
    }
    cx.restore();
  }
}

function drawSpike(cx, obs) {
  const { x, y, w, h } = obs;
  const grd = cx.createLinearGradient(x, y + h, x + w, y);
  grd.addColorStop(0, '#ff2d78');
  grd.addColorStop(1, '#ff80ab');
  cx.fillStyle = grd;
  cx.beginPath();
  cx.moveTo(x, y + h);
  cx.lineTo(x + w / 2, y);
  cx.lineTo(x + w, y + h);
  cx.closePath();
  cx.fill();
  // Inner triangle
  cx.fillStyle = 'rgba(255,255,255,0.2)';
  cx.beginPath();
  cx.moveTo(x + w * 0.25, y + h);
  cx.lineTo(x + w / 2, y + h * 0.3);
  cx.lineTo(x + w * 0.5, y + h);
  cx.closePath();
  cx.fill();
}

function drawWall(cx, obs) {
  const { x, y, w, h } = obs;
  const grd = cx.createLinearGradient(x, y, x + w, y);
  grd.addColorStop(0, '#a855f7');
  grd.addColorStop(1, '#7c3aed');
  cx.fillStyle = grd;
  roundRect(cx, x, y, w, h, 4);
  cx.fill();
  // Glow stripe
  cx.fillStyle = 'rgba(255,255,255,0.15)';
  cx.fillRect(x + 4, y + 4, 4, h - 8);
}

function drawFloater(cx, obs) {
  const { x, y, w, h } = obs;
  // Floating cube-like obstacle
  const grd = cx.createLinearGradient(x, y, x, y + h);
  grd.addColorStop(0, '#ff2d78');
  grd.addColorStop(1, '#a855f7');
  cx.fillStyle = grd;
  roundRect(cx, x, y, w, h, 5);
  cx.fill();
  // Pulsing inner ring
  cx.strokeStyle = 'rgba(255,255,255,0.3)';
  cx.lineWidth = 1.5;
  roundRect(cx, x + 4, y + 4, w - 8, h - 8, 3);
  cx.stroke();
  // Warning line below (shows player must jump over / duck under)
  cx.strokeStyle = 'rgba(255,45,120,0.35)';
  cx.lineWidth = 1;
  cx.setLineDash([4, 4]);
  cx.beginPath();
  cx.moveTo(x + w / 2, y + h);
  cx.lineTo(x + w / 2, groundY);
  cx.stroke();
  cx.setLineDash([]);
}

function drawDouble(cx, obs) {
  // Two spikes stacked
  const { x, y, w } = obs;
  const sh = obs.h / 2;
  // Bottom spike
  drawSpike(cx, { x, y: y + sh, w, h: sh - 1 });
  // Top spike (rotated simulation)
  drawSpike(cx, { x, y, w, h: sh - 1 });
}

function drawOrb(cx, obs) {
  // Spiky orb — visually distinct from triangle spike and rectangular wall
  const { x, y, w, h } = obs;
  const cx2 = x + w / 2;
  const cy2 = y + h / 2;
  const rInner = Math.min(w, h) * 0.28;
  const rOuter = Math.min(w, h) * 0.42;
  const rSpikes = Math.min(w, h) * 0.48;

  // Pulsing core sphere
  const grd = cx.createRadialGradient(cx2, cy2, 0, cx2, cy2, rInner);
  grd.addColorStop(0, '#ff2d78');
  grd.addColorStop(1, '#7c3aed');
  cx.fillStyle = grd;
  cx.beginPath();
  cx.arc(cx2, cy2, rInner, 0, Math.PI * 2);
  cx.fill();

  // Spikes (8 rays around the perimeter)
  cx.strokeStyle = '#ff2d78';
  cx.lineWidth = 3;
  cx.lineCap = 'round';
  const spikeCount = 8;
  for (let i = 0; i < spikeCount; i++) {
    const a = (Math.PI * 2 * i) / spikeCount;
    const ix = cx2 + Math.cos(a) * rInner;
    const iy = cy2 + Math.sin(a) * rInner;
    const ox = cx2 + Math.cos(a) * rSpikes;
    const oy = cy2 + Math.sin(a) * rSpikes;
    cx.beginPath();
    cx.moveTo(ix, iy);
    cx.lineTo(ox, oy);
    cx.stroke();
  }

  // Outer energy ring
  cx.strokeStyle = 'rgba(168,85,247,0.5)';
  cx.lineWidth = 1.5;
  cx.beginPath();
  cx.arc(cx2, cy2, rOuter, 0, Math.PI * 2);
  cx.stroke();
}

// --- Coins ---
function drawCoins(cx) {
  for (const c of coinItems) {
    if (c.collected) {
      // Pop + fade-up effect
      cx.save();
      cx.globalAlpha = 1 - c.collectAnim;
      cx.translate(c.x + c.w / 2, c.y - c.collectAnim * 30);
      // Scale peaks at ~1.4 when collectAnim ≈ 0.5, then shrinks
      const popScale = 1 + Math.sin(c.collectAnim * Math.PI) * 0.4;
      cx.scale(popScale, popScale);
      drawCoinShape(cx, 0, 0, COIN_W / 2 * (1 + c.collectAnim * 0.5));
      cx.restore();
    } else {
      cx.save();
      cx.translate(c.x + c.w / 2, c.y + c.h / 2);
      // Vertical stretch to simulate coin spin
      const stretchX = Math.abs(Math.cos(c.spin));
      cx.scale(stretchX < 0.1 ? 0.1 : stretchX, 1);
      drawCoinShape(cx, 0, 0, COIN_W / 2);
      cx.restore();
    }
  }
}

function drawCoinShape(cx, x, y, r) {
  // Subtle glow pulse
  const pulse = prefersReducedMotion ? 1 : (1 + Math.sin(frameCount * 0.12) * 0.3);
  cx.shadowColor = C.coin;
  cx.shadowBlur  = 14 * pulse;
  const grd = cx.createRadialGradient(x, y, 0, x, y, r);
  grd.addColorStop(0,   '#fff7a0');
  grd.addColorStop(0.5, '#ffd700');
  grd.addColorStop(1,   '#b8860b');
  cx.fillStyle = grd;
  cx.beginPath();
  cx.arc(x, y, r, 0, Math.PI * 2);
  cx.fill();
  // Diamond symbol
  cx.fillStyle = 'rgba(255,255,255,0.5)';
  cx.beginPath();
  cx.moveTo(x, y - r * 0.45);
  cx.lineTo(x + r * 0.3, y);
  cx.lineTo(x, y + r * 0.45);
  cx.lineTo(x - r * 0.3, y);
  cx.closePath();
  cx.fill();
  cx.shadowBlur = 0;
}

// --- Power-ups ---
function drawPowerUps(cx) {
  for (const p of powerUpItems) {
    if (p.collected) {
      cx.save();
      cx.globalAlpha = 1 - p.collectAnim;
      cx.translate(p.x + p.w / 2, p.y - p.collectAnim * 30);
      const popScale = 1 + Math.sin(p.collectAnim * Math.PI) * 0.4;
      cx.scale(popScale, popScale);
      drawPowerUpShape(cx, 0, 0, POWERUP_W / 2 * (1 + p.collectAnim * 0.5), p.type);
      cx.restore();
    } else {
      cx.save();
      cx.translate(p.x + p.w / 2, p.y + p.h / 2);
      const stretchX = Math.abs(Math.cos(p.spin || 0));
      cx.scale(stretchX < 0.1 ? 0.1 : stretchX, 1);
      drawPowerUpShape(cx, 0, 0, POWERUP_W / 2, p.type);
      cx.restore();
    }
  }
}

function drawPowerUpShape(cx, x, y, r, type) {
  const def = POWERUP_DEFS.find(d => d.id === type) || POWERUP_DEFS[0];
  const pulse = prefersReducedMotion ? 1 : (1 + Math.sin(frameCount * 0.15) * 0.3);
  cx.shadowColor = def.color;
  cx.shadowBlur  = 12 * pulse;

  // Outer glow ring
  cx.strokeStyle = def.color;
  cx.lineWidth = 2;
  cx.beginPath();
  cx.arc(x, y, r, 0, Math.PI * 2);
  cx.stroke();

  // Core
  const grd = cx.createRadialGradient(x, y, 0, x, y, r);
  grd.addColorStop(0,   '#ffffff');
  grd.addColorStop(0.5, def.color);
  grd.addColorStop(1,   'rgba(0,0,0,0.6)');
  cx.fillStyle = grd;
  cx.beginPath();
  cx.arc(x, y, r, 0, Math.PI * 2);
  cx.fill();

  // Type symbol
  cx.fillStyle = '#ffffff';
  const symbol = type === 'magnet' ? 'M' : (type === 'shield' ? 'S' : '⚡');
  cx.font = Math.round(r * 1.1) + "px 'Orbitron', 'Share Tech Mono', monospace";
  cx.textAlign = 'center';
  cx.textBaseline = 'middle';
  cx.fillText(symbol, x, y + r * 0.1);

  cx.shadowBlur = 0;
}

// --- Particles ---
function drawParticles(cx) {
  for (const p of particles) {
    cx.globalAlpha = p.alpha;
    cx.fillStyle   = p.color;
    cx.shadowColor = p.color;
    cx.shadowBlur  = 6;
    cx.beginPath();
    cx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    cx.fill();
  }
  cx.globalAlpha = 1;
  cx.shadowBlur  = 0;
}

// ---------------------------------------------------------------------------
// 23. UTILITY: roundRect (compatible across browsers)
// ---------------------------------------------------------------------------
function roundRect(cx, x, y, w, h, r) {
  if (cx.roundRect) {
    cx.beginPath();
    cx.roundRect(x, y, w, h, r);
  } else {
    // Fallback for older browsers
    cx.beginPath();
    cx.moveTo(x + r, y);
    cx.lineTo(x + w - r, y);
    cx.arcTo(x + w, y, x + w, y + r, r);
    cx.lineTo(x + w, y + h - r);
    cx.arcTo(x + w, y + h, x + w - r, y + h, r);
    cx.lineTo(x + r, y + h);
    cx.arcTo(x, y + h, x, y + h - r, r);
    cx.lineTo(x, y + r);
    cx.arcTo(x, y, x + r, y, r);
    cx.closePath();
  }
}

// ---------------------------------------------------------------------------
// 24. INPUT HANDLING
// ---------------------------------------------------------------------------
// Keyboard
const keysHeld = new Set();

window.addEventListener('keydown', (e) => {
  // Prevent page scroll for game keys
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    e.preventDefault();
  }

  if (keysHeld.has(e.code)) return; // ignore key-repeat
  keysHeld.add(e.code);

  switch (e.code) {
    case 'Space':
    case 'ArrowUp':
    case 'KeyW':
      if (gameState === 'ready') { startGame(); return; }
      if (gameState === 'gameover') { restartGame(); return; }
      if (gameState === 'paused') { resumeGame(); return; }
      doJump();
      break;
    case 'KeyP':
    case 'Escape':
      if (gameState === 'playing') pauseGame();
      else if (gameState === 'paused') resumeGame();
      break;
    case 'KeyM':
      toggleMute();
      break;
    case 'Enter':
      if (gameState === 'ready')    { startGame(); }
      else if (gameState === 'gameover') { restartGame(); }
      else if (gameState === 'paused')   { resumeGame(); }
      break;
  }
}, { passive: false });

window.addEventListener('keyup', (e) => { keysHeld.delete(e.code); });

// Mouse / Touch — tap on canvas to jump
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  Audio$.init(); // Ensure audio context is created on first user gesture
  if (gameState === 'ready')     { startGame(); return; }
  if (gameState === 'gameover')  { restartGame(); return; }
  if (gameState === 'paused')    { resumeGame(); return; }
  doJump();
}, { passive: false });

// Prevent double-tap zoom on mobile
canvas.addEventListener('dblclick', (e) => e.preventDefault());

// Mute button
document.getElementById('btn-mute').addEventListener('click', toggleMute);

// Pause button
document.getElementById('btn-pause').addEventListener('click', () => {
  if (gameState === 'playing') pauseGame();
  else if (gameState === 'paused') resumeGame();
});

// Start / resume / restart buttons
document.getElementById('btn-start').addEventListener('click', () => {
  Audio$.init();
  startGame();
});
document.getElementById('btn-resume').addEventListener('click', resumeGame);
document.getElementById('btn-pause-mainmenu').addEventListener('click', returnToMainMenu);
document.getElementById('btn-restart').addEventListener('click', () => {
  Audio$.init();
  restartGame();
});

// Navigation buttons
document.getElementById('btn-missions').addEventListener('click', () => {
  renderMissionPanel();
  updateProfileStatsDisplay();
  showScreen(document.getElementById('screen-missions'));
});
document.getElementById('btn-skins').addEventListener('click', () => {
  renderSkinPanel();
  updateProfileStatsDisplay();
  showScreen(document.getElementById('screen-skins'));
});
document.getElementById('btn-achievements').addEventListener('click', () => {
  renderAchievementPanel();
  showScreen(document.getElementById('screen-achievements'));
});
document.getElementById('btn-missions-back').addEventListener('click', () => showScreen(screenStart));
document.getElementById('btn-skins-back').addEventListener('click', () => showScreen(screenStart));
document.getElementById('btn-achievements-back').addEventListener('click', () => showScreen(screenStart));

// ---------------------------------------------------------------------------
// 25. MUTE TOGGLE & PAUSE ICON HELPERS
// ---------------------------------------------------------------------------
function toggleMute() {
  const nowMuted = Audio$.toggleMute();
  iconSoundOn.style.display  = nowMuted ? 'none'  : '';
  iconSoundOff.style.display = nowMuted ? ''      : 'none';
}

/** Swap the pause button SVG between pause bars and a play triangle */
function setPauseButtonIcon(state) {
  const btn = document.getElementById('btn-pause');
  if (state === 'paused') {
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
      <polygon points="5,3 19,12 5,21"/>
    </svg>`;
    btn.setAttribute('aria-label', 'Resume game');
    btn.setAttribute('title', 'Resume (P or Escape)');
  } else {
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
      <rect x="6" y="4" width="4" height="16"/>
      <rect x="14" y="4" width="4" height="16"/>
    </svg>`;
    btn.setAttribute('aria-label', 'Pause game');
    btn.setAttribute('title', 'Pause (P or Escape)');
  }
}

// ---------------------------------------------------------------------------
// 26. WINDOW RESIZE
// ---------------------------------------------------------------------------
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    resizeCanvas();
    // Re-draw a static frame during menu states
    if (gameState !== 'playing') {
      renderStaticFrame();
    }
  }, 80);
});

function renderStaticFrame() {
  buildBgStars();
  const W = canvas.width;
  const H = canvas.height;
  drawBackground(ctx2d, W, H);
  drawGround(ctx2d, W);
  if (player.x !== undefined) drawPlayer(ctx2d);
}

// ---------------------------------------------------------------------------
// 27. PAGE VISIBILITY — auto-pause when tab hidden
// ---------------------------------------------------------------------------
document.addEventListener('visibilitychange', () => {
  if (document.hidden && gameState === 'playing') {
    pauseGame(); // pauseGame already calls showScreen(screenPause)
  }
});

// ---------------------------------------------------------------------------
// 28. BOOTSTRAP
// ---------------------------------------------------------------------------
function init() {
  loadBest();
  hudBest.textContent = bestScore;
  resizeCanvas();
  // Draw a nice static background before game starts
  initPlayer();
  renderStaticFrame();
}

init();
