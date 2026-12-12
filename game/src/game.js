// Lumenfall — The Sunken Observatory.
// You are the lantern-keeper of a drowned observatory. Three maze depths,
// each larger and better guarded: chart the map as you walk, steal the
// brass key from its dead end, gather sun shards, and escape through the
// star gate before your lantern oil runs dry. Every run is timed and
// counted in steps; a wrong turn costs oil, and a sentinel costs time.
import { DEPTHS, carveMaze, findPath, isFloor, revealAround } from './maze.js';
import { VIEW, TITLE_BUTTON, OVERLAY_BUTTON, drawGame } from './render.js';
import { ObservatoryAudio } from './audio.js';
import { clamp, distance } from './rng.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const audio = new ObservatoryAudio();
const params = new URLSearchParams(location.search);

const game = {
  mode: 'title',
  seed: params.get('seed') || 'lumenfall',
  depth: 0,
  maze: null,
  player: { x: 1.5, y: 1.5, angle: 0, moving: false, walkPhase: 0, invuln: 0 },
  camera: { x: 1.5, y: 1.5 },
  sentinels: [],
  marks: [],
  particles: [],
  floaters: [],
  keys: new Set(),
  autopilot: [],
  now: 0,
  totalTime: 0,
  depthTime: 0,
  steps: 0,
  lastTile: '1,1',
  shards: 0,
  totalShards: 0,
  hasKey: false,
  keyTaken: false,
  oil: 100,
  flares: 2,
  score: 0,
  catches: 0,
  checkpoint: { x: 1.5, y: 1.5 },
  flareUntil: 0,
  message: '',
  messageUntil: 0,
  lockedGateCooldown: 0,
  stepSoundAt: 0,
  best: loadBest(),
};

function loadBest() {
  try {
    const raw = localStorage.getItem('lumenfall-best');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveBest() {
  if (!game.best || game.score > game.best.score) {
    game.best = { time: Math.round(game.totalTime), score: game.score };
    try {
      localStorage.setItem('lumenfall-best', JSON.stringify(game.best));
    } catch {
      // Private browsing may refuse storage; the escape still counts.
    }
  }
}

function say(message, seconds = 3.2) {
  game.message = message;
  game.messageUntil = game.now + seconds;
}

function floater(value, color = '#ffe9a8', size = 26) {
  game.floaters.push({
    value, color, size,
    screenX: VIEW.playWidth / 2 + (Math.random() - 0.5) * 120,
    screenY: 330,
    life: 1.5, maxLife: 1.5,
  });
}

function burst(x, y, color, count = 18, speed = 2.4) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const velocity = speed * (0.35 + Math.random() * 0.85);
    game.particles.push({
      x, y,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity - 0.7,
      size: 1.6 + Math.random() * 2.8,
      color,
      life: 0.7 + Math.random() * 0.7,
      maxLife: 1.4,
    });
  }
}

function loadDepth(depth) {
  game.depth = depth;
  game.maze = carveMaze(depth, game.seed);
  game.player.x = game.maze.start.x + 0.5;
  game.player.y = game.maze.start.y + 0.5;
  game.player.angle = 0;
  game.player.invuln = 0;
  game.camera.x = game.player.x;
  game.camera.y = game.player.y;
  game.checkpoint = { x: game.player.x, y: game.player.y };
  game.marks = [];
  game.autopilot = [];
  game.shards = 0;
  game.hasKey = false;
  game.keyTaken = false;
  game.depthTime = 0;
  game.lastTile = `${game.maze.start.x},${game.maze.start.y}`;
  game.sentinels = game.maze.sentinelHomes.map((home, index) => ({
    x: home.x + 0.5,
    y: home.y + 0.5,
    home,
    path: [],
    repathAt: 0,
    phase: index * 2.1,
    speed: 1.55 + depth * 0.28,
  }));
  revealAround(game.maze, game.player.x, game.player.y, 3.4);
}

function startRun() {
  audio.unlock();
  game.totalTime = 0;
  game.steps = 0;
  game.totalShards = 0;
  game.score = 0;
  game.catches = 0;
  game.oil = 100;
  game.flares = 2;
  game.particles = [];
  game.floaters = [];
  loadDepth(0);
  game.mode = 'playing';
  say('Find the brass key — follow the compass', 4);
}

function completeDepth() {
  const timeBonus = Math.max(0, Math.round(900 - game.depthTime * 3));
  game.score += 1000 + timeBonus;
  burst(game.maze.exit.x + 0.5, game.maze.exit.y + 0.5, '#ffd166', 46, 3.6);
  if (game.depth >= DEPTHS.length - 1) {
    game.mode = 'victory';
    audio.victory();
    saveBest();
  } else {
    game.mode = 'depthComplete';
    audio.depthComplete();
  }
}

function descend() {
  loadDepth(game.depth + 1);
  game.oil = clamp(game.oil + 35, 0, 100);
  game.flares += 1;
  game.mode = 'playing';
  say(`${game.maze.spec.name} — the sentinels are faster here`, 4);
}

function collides(x, y) {
  const radius = 0.30;
  const corners = [
    [x - radius, y - radius], [x + radius, y - radius],
    [x - radius, y + radius], [x + radius, y + radius],
  ];
  return corners.some(([cx, cy]) => !isFloor(game.maze, Math.floor(cx), Math.floor(cy)));
}

function movePlayer(dt) {
  const player = game.player;
  let dx = 0;
  let dy = 0;
  if (game.keys.has('arrowleft') || game.keys.has('a')) dx -= 1;
  if (game.keys.has('arrowright') || game.keys.has('d')) dx += 1;
  if (game.keys.has('arrowup') || game.keys.has('w')) dy -= 1;
  if (game.keys.has('arrowdown') || game.keys.has('s')) dy += 1;
  if (dx || dy) game.autopilot = [];

  if (!dx && !dy && game.autopilot.length) {
    const [tx, ty] = game.autopilot[0];
    const targetX = tx + 0.5;
    const targetY = ty + 0.5;
    if (distance(player.x, player.y, targetX, targetY) < 0.09) {
      game.autopilot.shift();
    } else {
      dx = targetX - player.x;
      dy = targetY - player.y;
    }
  }

  player.moving = Boolean(dx || dy);
  if (!player.moving) return;
  const length = Math.hypot(dx, dy);
  dx /= length;
  dy /= length;
  player.angle = Math.atan2(dy, dx);
  const sprinting = game.keys.has('shift');
  const oilPenalty = game.oil <= 0 ? 0.72 : 1;
  const speed = (sprinting ? 6.1 : 4.15) * oilPenalty;
  const nextX = player.x + dx * speed * dt;
  const nextY = player.y + dy * speed * dt;
  if (!collides(nextX, player.y)) player.x = nextX;
  if (!collides(player.x, nextY)) player.y = nextY;
  player.walkPhase += dt * (sprinting ? 13 : 9.5);
  game.oil = clamp(game.oil - dt * (sprinting ? 0.55 : 0.30), 0, 100);
  if (game.now >= game.stepSoundAt) {
    audio.step(sprinting);
    game.stepSoundAt = game.now + (sprinting ? 0.24 : 0.34);
  }

  const tileKey = `${Math.floor(player.x)},${Math.floor(player.y)}`;
  if (tileKey !== game.lastTile) {
    game.lastTile = tileKey;
    game.steps++;
  }
}

function walkToTile(tileX, tileY) {
  let goal = [tileX, tileY];
  if (!isFloor(game.maze, tileX, tileY)) {
    const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => [tileX + dx, tileY + dy])
      .filter(([x, y]) => isFloor(game.maze, x, y));
    if (!neighbours.length) return false;
    goal = neighbours[0];
  }
  const path = findPath(
    game.maze,
    Math.floor(game.player.x), Math.floor(game.player.y),
    goal[0], goal[1],
  );
  if (!path) return false;
  game.autopilot = path.slice(1);
  return true;
}

function updateSentinels(dt) {
  const player = game.player;
  for (const sentinel of game.sentinels) {
    const distToPlayer = distance(sentinel.x, sentinel.y, player.x, player.y);
    const hunting = distToPlayer < 4.6 && player.invuln <= 0;
    if (game.now >= sentinel.repathAt || !sentinel.path.length) {
      sentinel.repathAt = game.now + (hunting ? 0.55 : 2.4);
      let goal;
      if (hunting) {
        goal = [Math.floor(player.x), Math.floor(player.y)];
      } else {
        // Patrol: wander to a floor tile near home so corridors feel haunted.
        let tries = 0;
        do {
          goal = [
            sentinel.home.x + Math.round((Math.random() - 0.5) * 12),
            sentinel.home.y + Math.round((Math.random() - 0.5) * 12),
          ];
          tries++;
        } while (!isFloor(game.maze, goal[0], goal[1]) && tries < 24);
      }
      const path = findPath(
        game.maze,
        Math.floor(sentinel.x), Math.floor(sentinel.y),
        goal[0], goal[1],
      );
      if (path) sentinel.path = path.slice(1);
    }
    if (sentinel.path.length) {
      const [tx, ty] = sentinel.path[0];
      const targetX = tx + 0.5;
      const targetY = ty + 0.5;
      const dist = distance(sentinel.x, sentinel.y, targetX, targetY);
      const speed = sentinel.speed * (hunting ? 1.38 : 1);
      if (dist < 0.08) {
        sentinel.path.shift();
      } else {
        sentinel.x += ((targetX - sentinel.x) / dist) * speed * dt;
        sentinel.y += ((targetY - sentinel.y) / dist) * speed * dt;
      }
    }
    if (distToPlayer < 0.58 && player.invuln <= 0 && game.mode === 'playing') {
      catchPlayer(sentinel);
    }
  }
}

function catchPlayer(sentinel) {
  game.catches++;
  game.totalTime += 15;
  game.depthTime += 15;
  game.oil = clamp(game.oil - 12, 0, 100);
  burst(game.player.x, game.player.y, '#ff8fa0', 30, 3);
  floater('+15s  CAUGHT!', '#ff8fa0', 30);
  say('A sentinel caught you — back to the last shrine (+15s)', 4);
  audio.sentinelHit();
  game.player.x = game.checkpoint.x;
  game.player.y = game.checkpoint.y;
  game.player.invuln = 2.6;
  game.autopilot = [];
  sentinel.path = [];
  sentinel.repathAt = game.now + 1.5;
}

function checkPickups() {
  const { player, maze } = game;
  const near = (tile) => distance(player.x, player.y, tile.x + 0.5, tile.y + 0.5) < 0.62;

  if (!game.keyTaken && near(maze.key)) {
    game.keyTaken = true;
    game.hasKey = true;
    game.score += 500;
    burst(maze.key.x + 0.5, maze.key.y + 0.5, '#ffd166', 34, 3);
    floater('🗝 BRASS KEY!  +500');
    say('You have the brass key — now reach the ★ EXIT gate', 4.5);
    audio.keyFound();
  }
  for (const shard of maze.shards) {
    if (!shard.taken && near(shard)) {
      shard.taken = true;
      game.shards++;
      game.totalShards++;
      game.score += 250;
      burst(shard.x + 0.5, shard.y + 0.5, '#ffd166', 20, 2.6);
      floater(`◆ shard ${game.shards}/${maze.spec.shards}  +250`, '#ffd166', 23);
      audio.shard(game.totalShards);
    }
  }
  for (const flask of maze.oilFlasks) {
    if (!flask.taken && near(flask)) {
      flask.taken = true;
      game.oil = clamp(game.oil + 38, 0, 100);
      floater('lantern oil +38', '#ffb36b', 22);
      audio.pickup();
    }
  }
  for (const pack of maze.flarePacks) {
    if (!pack.taken && near(pack)) {
      pack.taken = true;
      game.flares += 2;
      floater('✦ flares +2', '#bdefff', 22);
      audio.pickup();
    }
  }
  for (const shrine of maze.shrines) {
    if (near(shrine) && distance(game.checkpoint.x, game.checkpoint.y, shrine.x + 0.5, shrine.y + 0.5) > 0.5) {
      game.checkpoint = { x: shrine.x + 0.5, y: shrine.y + 0.5 };
      game.score += 150;
      burst(shrine.x + 0.5, shrine.y + 0.5, '#9ff5dd', 24, 2.4);
      floater('shrine lit — checkpoint  +150', '#b8fff0', 22);
      audio.shrine();
    }
  }
  if (near(maze.exit)) {
    if (game.hasKey) {
      completeDepth();
    } else if (game.now >= game.lockedGateCooldown) {
      game.lockedGateCooldown = game.now + 2.4;
      say('🔒 The star gate is locked — find the brass key first', 3.4);
      audio.lockedGate();
    }
  }
}

function useFlare() {
  if (game.mode !== 'playing') return;
  if (game.flares <= 0) {
    say('No flares left — find a red flare pack', 2.6);
    return;
  }
  game.flares--;
  game.flareUntil = game.now + 2.6;
  revealAround(game.maze, game.player.x, game.player.y, 8.5);
  burst(game.player.x, game.player.y, '#bdefff', 40, 4.2);
  floater('✦ FLARE — map revealed', '#bdefff', 24);
  audio.flare();
}

function dropChalk() {
  if (game.mode !== 'playing') return;
  game.marks.push({ x: game.player.x, y: game.player.y });
  if (game.marks.length > 28) game.marks.shift();
  floater('✕ chalk mark', '#8ce8ff', 20);
  audio.chalk();
}

function update(dt) {
  game.now += dt;
  for (const particle of game.particles) {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += 1.6 * dt;
    particle.life -= dt;
  }
  game.particles = game.particles.filter((p) => p.life > 0);
  for (const floaterItem of game.floaters) floaterItem.life -= dt;
  game.floaters = game.floaters.filter((f) => f.life > 0);

  if (game.mode !== 'playing') return;
  game.totalTime += dt;
  game.depthTime += dt;
  game.player.invuln = Math.max(0, game.player.invuln - dt);
  movePlayer(dt);
  revealAround(game.maze, game.player.x, game.player.y, game.oil > 0 ? 3.4 : 2.4);
  updateSentinels(dt);
  checkPickups();
  const follow = 1 - Math.exp(-dt * 5.2);
  game.camera.x += (game.player.x - game.camera.x) * follow;
  game.camera.y += (game.player.y - game.camera.y) * follow;
}

let lastTimestamp = performance.now();
function frame(timestamp) {
  // Sub-step long frames so a slow display never lets the keeper tunnel
  // through a wall corner, and the clock keeps honest time.
  const dt = clamp((timestamp - lastTimestamp) / 1000, 0, 0.1);
  lastTimestamp = timestamp;
  const substeps = Math.max(1, Math.ceil(dt / (1 / 60)));
  for (let i = 0; i < substeps; i++) update(dt / substeps);
  drawGame(ctx, game);
  requestAnimationFrame(frame);
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (VIEW.width / rect.width),
    y: (event.clientY - rect.top) * (VIEW.height / rect.height),
  };
}

function inside(point, rect) {
  return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
}

canvas.addEventListener('pointerdown', (event) => {
  audio.unlock();
  const point = canvasPoint(event);
  if (game.mode === 'title' && inside(point, TITLE_BUTTON)) return startRun();
  if (game.mode === 'paused' && inside(point, OVERLAY_BUTTON)) { game.mode = 'playing'; return; }
  if (game.mode === 'depthComplete' && inside(point, OVERLAY_BUTTON)) return descend();
  if (game.mode === 'victory' && inside(point, OVERLAY_BUTTON)) {
    game.seed = `lumenfall-${Math.floor(Math.random() * 1e9)}`;
    return startRun();
  }
  if (game.mode !== 'playing') return;
  if (event.button === 2) return useFlare();
  if (point.x >= VIEW.playWidth) return;
  // Convert the click through the same camera the renderer used.
  const mazePixelW = game.maze.width * VIEW.tile;
  const mazePixelH = game.maze.height * VIEW.tile;
  const originX = clamp(game.camera.x * VIEW.tile - VIEW.playWidth / 2, Math.min(0, mazePixelW - VIEW.playWidth), Math.max(0, mazePixelW - VIEW.playWidth));
  const originY = clamp(game.camera.y * VIEW.tile - VIEW.height / 2, Math.min(0, mazePixelH - VIEW.height), Math.max(0, mazePixelH - VIEW.height));
  const tileX = Math.floor((point.x + originX) / VIEW.tile);
  const tileY = Math.floor((point.y + originY) / VIEW.tile);
  if (walkToTile(tileX, tileY)) say('Walking there — WASD takes back control', 1.8);
});

canvas.addEventListener('contextmenu', (event) => event.preventDefault());

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  audio.unlock();
  game.keys.add(key === 'shift' ? 'shift' : key);
  if (key === 'enter') {
    if (game.mode === 'title') startRun();
    else if (game.mode === 'depthComplete') descend();
    else if (game.mode === 'victory') {
      game.seed = `lumenfall-${Math.floor(Math.random() * 1e9)}`;
      startRun();
    }
  }
  if (key === 'p' || key === 'escape') {
    if (game.mode === 'playing') game.mode = 'paused';
    else if (game.mode === 'paused') game.mode = 'playing';
  }
  if (key === 'f') useFlare();
  if (key === 'c' || key === ' ') dropChalk();
  if (key === 'm') say(audio.toggleMute() ? 'Sound muted' : 'Sound on', 1.8);
  if (key === 'r' && game.mode !== 'title') startRun();
});
window.addEventListener('keyup', (event) => {
  game.keys.delete(event.key.toLowerCase());
});
window.addEventListener('blur', () => game.keys.clear());

loadDepth(0);
requestAnimationFrame(frame);

// A small handle for play-testing and screenshots: it drives the same
// click-to-walk pathfinding a mouse player uses, nothing more.
window.__lumenfall = {
  game,
  start: startRun,
  descend,
  walkToTile,
  useFlare,
  snapshot() {
    return {
      mode: game.mode,
      depth: game.depth,
      player: { x: game.player.x, y: game.player.y },
      key: { ...game.maze.key },
      exit: { ...game.maze.exit },
      hasKey: game.hasKey,
      steps: game.steps,
      totalTime: game.totalTime,
      score: game.score,
      shards: game.shards,
      explored: game.maze.exploredCount,
      mazeTiles: game.maze.width * game.maze.height,
      solutionLength: game.maze.solutionLength,
      autopilot: game.autopilot.length,
    };
  },
};
