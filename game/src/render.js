// Rendering Lumenfall: a lantern-lit stone maze on the left, and the
// cartographer's panel on the right where the map fills in as you walk.
import { WALL, isFloor } from './maze.js';
import { clamp, formatClock, tileHash } from './rng.js';

export const VIEW = { width: 1280, height: 800, playWidth: 940, tile: 46 };
export const TITLE_BUTTON = { x: 120, y: 560, w: 350, h: 64 };
export const OVERLAY_BUTTON = { x: 330, y: 540, w: 280, h: 60 };

const SERIF = 'Georgia, "Times New Roman", serif';

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, fill = 'rgba(8, 24, 28, 0.88)') {
  roundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(244, 233, 207, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function text(ctx, value, x, y, { size = 18, color = '#f4e9cf', align = 'left', weight = 'normal', spacing = 0 } = {}) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${SERIF}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(value, x, y);
  if (spacing && 'letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

export function drawGame(ctx, game) {
  const { maze } = game;
  const palette = maze.spec.palette;
  ctx.fillStyle = palette.fog;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  drawMazeWorld(ctx, game);
  if (game.mode !== 'title') {
    drawSidebar(ctx, game);
    drawViewportHud(ctx, game);
  }
  drawFloaters(ctx, game);
  if (game.mode === 'title') drawTitle(ctx, game);
  if (game.mode === 'paused') drawPaused(ctx, game);
  if (game.mode === 'depthComplete') drawDepthComplete(ctx, game);
  if (game.mode === 'victory') drawVictory(ctx, game);
}

function cameraOrigin(game) {
  const playW = game.mode === 'title' ? VIEW.width : VIEW.playWidth;
  const mazePixelW = game.maze.width * VIEW.tile;
  const mazePixelH = game.maze.height * VIEW.tile;
  const focusX = game.mode === 'title' ? mazePixelW / 2 : game.camera.x * VIEW.tile;
  const focusY = game.mode === 'title' ? mazePixelH / 2 : game.camera.y * VIEW.tile;
  return {
    x: clamp(focusX - playW / 2, Math.min(0, mazePixelW - playW), Math.max(0, mazePixelW - playW)),
    y: clamp(focusY - VIEW.height / 2, Math.min(0, mazePixelH - VIEW.height), Math.max(0, mazePixelH - VIEW.height)),
    playW,
  };
}

function drawMazeWorld(ctx, game) {
  const { maze } = game;
  const palette = maze.spec.palette;
  const tile = VIEW.tile;
  const origin = cameraOrigin(game);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, origin.playW, VIEW.height);
  ctx.clip();

  const backdrop = ctx.createRadialGradient(origin.playW / 2, VIEW.height / 2, 80, origin.playW / 2, VIEW.height / 2, 760);
  backdrop.addColorStop(0, palette.floorA);
  backdrop.addColorStop(1, palette.fog);
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, origin.playW, VIEW.height);

  // The stonework never changes within a depth, so it is painted once to
  // an offscreen canvas and blitted; only light and actors redraw per frame.
  const stonework = staticMazeCanvas(game);
  ctx.drawImage(
    stonework,
    origin.x, origin.y, origin.playW, VIEW.height,
    0, 0, origin.playW, VIEW.height,
  );

  const toScreen = (wx, wy) => [wx * tile - origin.x, wy * tile - origin.y];
  for (const mark of game.marks) {
    const [sx, sy] = toScreen(mark.x, mark.y);
    ctx.strokeStyle = 'rgba(140, 240, 255, 0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sx - 8, sy - 8); ctx.lineTo(sx + 8, sy + 8);
    ctx.moveTo(sx + 8, sy - 8); ctx.lineTo(sx - 8, sy + 8);
    ctx.stroke();
  }
  for (const shrine of maze.shrines) drawShrine(ctx, game, ...toScreen(shrine.x + 0.5, shrine.y + 0.5));
  for (const flask of maze.oilFlasks) if (!flask.taken) drawOilFlask(ctx, game, ...toScreen(flask.x + 0.5, flask.y + 0.5));
  for (const pack of maze.flarePacks) if (!pack.taken) drawFlarePack(ctx, game, ...toScreen(pack.x + 0.5, pack.y + 0.5));
  for (const shard of maze.shards) if (!shard.taken) drawShard(ctx, game, ...toScreen(shard.x + 0.5, shard.y + 0.5));
  if (!game.hasKey && !game.keyTaken) drawBrassKey(ctx, game, ...toScreen(maze.key.x + 0.5, maze.key.y + 0.5), 1.15);
  drawExitGate(ctx, game, ...toScreen(maze.exit.x + 0.5, maze.exit.y + 0.5));
  for (const sentinel of game.sentinels) drawSentinel(ctx, game, ...toScreen(sentinel.x, sentinel.y), sentinel);
  drawKeeper(ctx, game, ...toScreen(game.player.x, game.player.y));
  drawParticles(ctx, game, origin);
  drawLanternLight(ctx, game, origin);
  ctx.restore();
}

let stoneworkCache = { maze: null, canvas: null };

function staticMazeCanvas(game) {
  if (stoneworkCache.maze === game.maze) return stoneworkCache.canvas;
  const { maze } = game;
  const tile = VIEW.tile;
  const offscreen = document.createElement('canvas');
  offscreen.width = maze.width * tile;
  offscreen.height = maze.height * tile;
  const paint = offscreen.getContext('2d');
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      if (maze.tiles[y * maze.width + x] === WALL) drawWallTile(paint, game, x, y, x * tile, y * tile);
      else drawFloorTile(paint, game, x, y, x * tile, y * tile);
    }
  }
  stoneworkCache = { maze, canvas: offscreen };
  return offscreen;
}

function drawFloorTile(ctx, game, x, y, sx, sy) {
  const palette = game.maze.spec.palette;
  const tile = VIEW.tile;
  const variation = tileHash(x, y, game.depth);
  ctx.fillStyle = (x + y) % 2 === 0 ? palette.floorA : palette.floorB;
  ctx.fillRect(sx, sy, tile, tile);
  ctx.strokeStyle = palette.grout;
  ctx.lineWidth = 2;
  ctx.strokeRect(sx + 1, sy + 1, tile - 2, tile - 2);
  if (variation > 0.72) {
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    ctx.ellipse(sx + tile * (0.3 + variation * 0.4), sy + tile * 0.62, tile * 0.2, tile * 0.09, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  if (variation < 0.14) {
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(sx + 8, sy + tile - 9);
    ctx.lineTo(sx + tile * 0.45, sy + tile * 0.55);
    ctx.lineTo(sx + tile - 10, sy + tile * 0.62);
    ctx.stroke();
  }
}

function drawWallTile(ctx, game, x, y, sx, sy) {
  const { maze } = game;
  const palette = maze.spec.palette;
  const tile = VIEW.tile;
  const floorBelow = isFloor(maze, x, y + 1);
  const variation = tileHash(x, y, 40 + game.depth);
  ctx.fillStyle = palette.wallFace;
  ctx.fillRect(sx, sy, tile, tile);
  const face = ctx.createLinearGradient(sx, sy, sx, sy + tile);
  face.addColorStop(0, 'rgba(255,255,255,0.13)');
  face.addColorStop(0.55, 'rgba(0,0,0,0.05)');
  face.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = face;
  ctx.fillRect(sx, sy, tile, tile);
  // A lit cap on walls that overlook a corridor reads as carved stone.
  if (floorBelow) {
    ctx.fillStyle = palette.wallTop;
    ctx.fillRect(sx + 2, sy + 2, tile - 4, 13);
    ctx.fillStyle = palette.wallEdge;
    ctx.fillRect(sx + 2, sy + 13, tile - 4, 3);
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.fillRect(sx, sy + tile - 7, tile, 7);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.32)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(sx + 0.8, sy + 0.8, tile - 1.6, tile - 1.6);
  if (variation > 0.78) {
    ctx.fillStyle = palette.moss;
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < 4; i++) {
      const mx = sx + 7 + tileHash(x, y, i) * (tile - 14);
      const my = sy + 18 + tileHash(y, x, i + 9) * (tile - 24);
      ctx.beginPath();
      ctx.arc(mx, my, 2.4 + tileHash(x + i, y) * 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (variation < 0.07 && floorBelow) {
    text(ctx, '✦', sx + tile / 2, sy + tile * 0.66, { size: 17, color: palette.accent, align: 'center' });
  }
}

function glowDisc(ctx, x, y, radius, color, alpha = 0.5) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawShard(ctx, game, x, y) {
  const bob = Math.sin(game.now * 2.6 + x * 0.05) * 3;
  glowDisc(ctx, x, y + bob, 30, 'rgba(255, 205, 92, 0.85)', 0.45);
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(Math.sin(game.now * 1.8 + y) * 0.18);
  ctx.fillStyle = '#ffd166';
  ctx.strokeStyle = '#fff3c4';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -14); ctx.lineTo(9, 0); ctx.lineTo(0, 14); ctx.lineTo(-9, 0);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.moveTo(0, -14); ctx.lineTo(4.5, 0); ctx.lineTo(0, 0);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawBrassKey(ctx, game, x, y, scale = 1) {
  const bob = Math.sin(game.now * 2.2) * 3;
  glowDisc(ctx, x, y + bob, 42, 'rgba(255, 190, 70, 0.9)', 0.55);
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(scale, scale);
  ctx.rotate(-0.5 + Math.sin(game.now * 1.6) * 0.08);
  ctx.strokeStyle = '#ffcf5c';
  ctx.fillStyle = '#ffcf5c';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(-11, 0, 9, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(20, 0); ctx.stroke();
  ctx.fillRect(13, 0, 5, 10);
  ctx.fillRect(20, 0, 5, 13);
  ctx.restore();
}

function drawOilFlask(ctx, game, x, y) {
  glowDisc(ctx, x, y, 26, 'rgba(255, 160, 70, 0.8)', 0.35);
  ctx.fillStyle = '#8a4b1f';
  roundedRect(ctx, x - 8, y - 4, 16, 18, 5); ctx.fill();
  ctx.fillStyle = '#ffb36b';
  roundedRect(ctx, x - 6, y + 2, 12, 10, 4); ctx.fill();
  ctx.fillStyle = '#5d3418';
  ctx.fillRect(x - 4, y - 12, 8, 9);
  text(ctx, 'oil', x, y + 24, { size: 11, color: '#ffd9a0', align: 'center' });
}

function drawFlarePack(ctx, game, x, y) {
  glowDisc(ctx, x, y, 28, 'rgba(120, 230, 255, 0.8)', 0.35);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.6);
  ctx.fillStyle = '#d94f4f';
  roundedRect(ctx, -5, -15, 10, 30, 4); ctx.fill();
  ctx.fillStyle = '#ffe3a3';
  ctx.fillRect(-5, -15, 10, 6);
  ctx.restore();
  text(ctx, 'flare', x, y + 24, { size: 11, color: '#bdefff', align: 'center' });
}

function drawShrine(ctx, game, x, y) {
  const active = game.checkpoint && Math.abs(game.checkpoint.x - (x / VIEW.tile)) < 2;
  glowDisc(ctx, x, y, 44, 'rgba(120, 255, 220, 0.75)', active ? 0.5 : 0.28);
  ctx.fillStyle = '#274b4a';
  roundedRect(ctx, x - 13, y + 4, 26, 16, 4); ctx.fill();
  ctx.strokeStyle = '#9ff5dd';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#b8fff0';
  ctx.beginPath();
  ctx.moveTo(x, y - 22 + Math.sin(game.now * 2) * 2);
  ctx.quadraticCurveTo(x + 9, y - 6, x, y + 4);
  ctx.quadraticCurveTo(x - 9, y - 6, x, y - 22 + Math.sin(game.now * 2) * 2);
  ctx.fill();
  text(ctx, 'shrine', x, y + 30, { size: 11, color: '#b8fff0', align: 'center' });
}

function drawExitGate(ctx, game, x, y) {
  const palette = game.maze.spec.palette;
  const open = game.hasKey;
  const pulse = 0.5 + Math.sin(game.now * 3) * 0.5;
  glowDisc(ctx, x, y, 105 + pulse * 22, open ? 'rgba(255, 215, 120, 0.95)' : 'rgba(110, 220, 255, 0.8)', 0.62);
  // Light beam so the way out can be spotted down a corridor.
  const beam = ctx.createLinearGradient(x, y - 190, x, y);
  beam.addColorStop(0, 'rgba(255,240,190,0)');
  beam.addColorStop(1, open ? 'rgba(255,225,150,0.42)' : 'rgba(150,225,255,0.30)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(x - 13, y - 8); ctx.lineTo(x + 13, y - 8);
  ctx.lineTo(x + 34, y - 195); ctx.lineTo(x - 34, y - 195);
  ctx.closePath(); ctx.fill();
  // Stone arch with a swirling portal.
  ctx.fillStyle = '#20343d';
  roundedRect(ctx, x - 27, y - 42, 54, 72, 24); ctx.fill();
  ctx.strokeStyle = open ? '#ffd166' : '#7dd8ff';
  ctx.lineWidth = 3.5; ctx.stroke();
  const portal = ctx.createRadialGradient(x, y - 8, 2, x, y - 8, 34);
  portal.addColorStop(0, '#ffffff');
  portal.addColorStop(0.35, open ? '#ffe9a8' : '#aee9ff');
  portal.addColorStop(1, open ? '#e08a2e' : '#2563a8');
  ctx.fillStyle = portal;
  ctx.beginPath(); ctx.ellipse(x, y - 7, 19, 30, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.ellipse(x, y - 7, 7 + i * 5.5, 12 + i * 8, game.now * (0.7 + i * 0.25), 0.3, Math.PI * 1.55);
    ctx.stroke();
  }
  // Star finial and label: unmistakably the way out.
  text(ctx, '★', x, y - 56, { size: 30, color: '#ffd166', align: 'center', weight: 'bold' });
  panel(ctx, x - 52, y + 34, 104, 26, 'rgba(10, 28, 34, 0.9)');
  text(ctx, open ? 'EXIT · OPEN' : 'EXIT · LOCKED', x, y + 47, {
    size: 14, color: open ? '#ffe9a8' : '#aee9ff', align: 'center', weight: 'bold',
  });
  if (!open) text(ctx, '🔒', x, y - 7, { size: 20, align: 'center' });
  void palette;
}

function drawKeeper(ctx, game, x, y) {
  const { player } = game;
  const bob = player.moving ? Math.abs(Math.sin(player.walkPhase)) * 3.2 : Math.sin(game.now * 2) * 0.8;
  const facing = Math.cos(player.angle) < 0 ? -1 : 1;
  glowDisc(ctx, x, y - 8, 120, 'rgba(255, 205, 110, 0.9)', 0.42);
  ctx.save();
  if (player.invuln > 0 && Math.floor(game.now * 12) % 2 === 0) ctx.globalAlpha = 0.45;
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath(); ctx.ellipse(x, y + 19, 17, 6, 0, 0, Math.PI * 2); ctx.fill();
  // Cloak
  const cloak = ctx.createLinearGradient(x, y - 26, x, y + 22);
  cloak.addColorStop(0, '#1f7a6d');
  cloak.addColorStop(1, '#0d3f42');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(x, y - 27 - bob);
  ctx.quadraticCurveTo(x + 17 * facing, y - 8 - bob, x + 14, y + 19);
  ctx.quadraticCurveTo(x, y + 24, x - 14, y + 19);
  ctx.quadraticCurveTo(x - 17 * facing, y - 8 - bob, x, y - 27 - bob);
  ctx.fill();
  ctx.strokeStyle = 'rgba(159,245,221,0.55)';
  ctx.lineWidth = 1.6; ctx.stroke();
  // Hood and face
  ctx.fillStyle = '#14524e';
  ctx.beginPath(); ctx.arc(x, y - 22 - bob, 13.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f2c79b';
  ctx.beginPath(); ctx.arc(x + 2.5 * facing, y - 20 - bob, 8.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#20303a';
  ctx.beginPath(); ctx.arc(x + 5.5 * facing, y - 21 - bob, 1.7, 0, Math.PI * 2); ctx.fill();
  // Scarf
  ctx.strokeStyle = '#e4572e';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 4 * facing, y - 12 - bob);
  ctx.quadraticCurveTo(x - 16 * facing, y - 6 - bob + Math.sin(game.now * 5) * 2, x - 19 * facing, y + 3);
  ctx.stroke();
  // Lantern on a swinging arm
  const swing = Math.sin(player.walkPhase * 0.9) * (player.moving ? 5 : 1.6);
  const lx = x + 19 * facing;
  const ly = y - 2 - bob + swing * 0.35;
  ctx.strokeStyle = '#f2c79b';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(x + 7 * facing, y - 10 - bob); ctx.lineTo(lx, ly - 8); ctx.stroke();
  glowDisc(ctx, lx, ly, 46, 'rgba(255, 220, 140, 1)', 0.8);
  ctx.fillStyle = '#3a2a16';
  roundedRect(ctx, lx - 7, ly - 10, 14, 19, 3); ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  roundedRect(ctx, lx - 4.5, ly - 6, 9, 11, 2); ctx.fill();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(lx, ly - 12, 5, Math.PI, 0); ctx.stroke();
  ctx.restore();
}

function drawSentinel(ctx, game, x, y, sentinel) {
  const hover = Math.sin(game.now * 2.4 + sentinel.phase) * 3.5;
  glowDisc(ctx, x, y + hover, 62, 'rgba(255, 90, 110, 0.85)', 0.38);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(x, y + 21, 15, 5, 0, 0, Math.PI * 2); ctx.fill();
  const robe = ctx.createLinearGradient(x, y - 28, x, y + 22);
  robe.addColorStop(0, '#5b2340');
  robe.addColorStop(1, '#24101f');
  ctx.fillStyle = robe;
  ctx.beginPath();
  ctx.moveTo(x, y - 30 + hover);
  ctx.quadraticCurveTo(x + 16, y - 10 + hover, x + 12, y + 18 + hover);
  ctx.lineTo(x + 5, y + 12 + hover);
  ctx.lineTo(x, y + 19 + hover);
  ctx.lineTo(x - 5, y + 12 + hover);
  ctx.lineTo(x - 12, y + 18 + hover);
  ctx.quadraticCurveTo(x - 16, y - 10 + hover, x, y - 30 + hover);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,130,150,0.6)';
  ctx.lineWidth = 1.5; ctx.stroke();
  // Porcelain mask with burning eyes
  ctx.fillStyle = '#f3ead8';
  ctx.beginPath(); ctx.ellipse(x, y - 20 + hover, 10.5, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff465e';
  ctx.beginPath(); ctx.arc(x - 4, y - 22 + hover, 2.1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 4, y - 22 + hover, 2.1, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#7a2436';
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(x, y - 13 + hover, 4.5, 0.25, Math.PI - 0.25); ctx.stroke();
  text(ctx, '!', x, y - 46 + hover, { size: 20, color: '#ff8fa0', align: 'center', weight: 'bold' });
}

function drawParticles(ctx, game, origin) {
  for (const particle of game.particles) {
    const sx = particle.x * VIEW.tile - origin.x;
    const sy = particle.y * VIEW.tile - origin.y;
    ctx.globalAlpha = clamp(particle.life / particle.maxLife, 0, 1);
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(sx, sy, particle.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Fireflies drift through every depth.
  for (let i = 0; i < 26; i++) {
    const fx = ((tileHash(i, 7) * 1600 + game.now * (6 + i % 5)) % (origin.playW + 80)) - 40;
    const fy = tileHash(i, 13) * VIEW.height + Math.sin(game.now * 0.9 + i * 1.7) * 16;
    ctx.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(game.now * 1.6 + i));
    ctx.fillStyle = '#c9ffe8';
    ctx.beginPath(); ctx.arc(fx, fy, 1.8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawLanternLight(ctx, game, origin) {
  const px = game.player.x * VIEW.tile - origin.x;
  const py = game.player.y * VIEW.tile - origin.y;
  const flareBoost = game.now < game.flareUntil ? 260 : 0;
  const oilDim = game.oil <= 0 ? -90 : (game.oil / 100) * 70;
  const radius = 430 + flareBoost + oilDim + Math.sin(game.now * 7) * 7;
  const shade = ctx.createRadialGradient(px, py, radius * 0.32, px, py, radius);
  shade.addColorStop(0, 'rgba(2, 10, 14, 0)');
  shade.addColorStop(0.72, 'rgba(2, 10, 14, 0.20)');
  shade.addColorStop(1, 'rgba(2, 8, 12, 0.66)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, origin.playW, VIEW.height);
}

function drawViewportHud(ctx, game) {
  panel(ctx, 18, 16, 430, 64);
  text(ctx, game.maze.spec.name.toUpperCase(), 36, 38, { size: 19, weight: 'bold', spacing: 1 });
  text(ctx, game.hasKey ? 'Carry the brass key to the ★ EXIT gate' : 'Find the brass key, then reach the ★ EXIT', 36, 64, {
    size: 16, color: game.hasKey ? '#ffe9a8' : '#aee9ff',
  });
  // Compass to the current objective.
  const target = game.hasKey ? game.maze.exit : game.maze.key;
  const angle = Math.atan2(target.y + 0.5 - game.player.y, target.x + 0.5 - game.player.x);
  const cx = VIEW.playWidth - 58;
  const cy = 64;
  panel(ctx, cx - 42, cy - 42, 84, 84);
  ctx.strokeStyle = 'rgba(244,233,207,0.5)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(cx, cy, 29, 0, Math.PI * 2); ctx.stroke();
  text(ctx, 'N', cx, cy - 22, { size: 12, align: 'center', color: '#9fb8b2' });
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = game.hasKey ? '#ffd166' : '#7dd8ff';
  ctx.beginPath();
  ctx.moveTo(24, 0); ctx.lineTo(-9, -8); ctx.lineTo(-3, 0); ctx.lineTo(-9, 8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  text(ctx, game.hasKey ? 'EXIT' : 'KEY', cx, cy + 34, { size: 12, align: 'center', weight: 'bold', color: game.hasKey ? '#ffd166' : '#7dd8ff' });
  if (game.message && game.now < game.messageUntil) {
    panel(ctx, 170, VIEW.height - 86, 600, 52, 'rgba(8, 24, 28, 0.92)');
    text(ctx, game.message, 470, VIEW.height - 60, { size: 20, align: 'center', weight: 'bold' });
  }
}

function drawSidebar(ctx, game) {
  const x0 = VIEW.playWidth;
  const palette = game.maze.spec.palette;
  const gradient = ctx.createLinearGradient(x0, 0, VIEW.width, VIEW.height);
  gradient.addColorStop(0, '#0d2a2e');
  gradient.addColorStop(1, '#08161f');
  ctx.fillStyle = gradient;
  ctx.fillRect(x0, 0, VIEW.width - x0, VIEW.height);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(x0, 0, 3, VIEW.height);

  text(ctx, '✦ LUMENFALL ✦', x0 + 170, 34, { size: 27, align: 'center', weight: 'bold', spacing: 2 });
  text(ctx, 'the sunken observatory', x0 + 170, 60, { size: 15, align: 'center', color: '#9fc6ba' });
  drawMinimap(ctx, game, x0 + 28, 82, 284);
  const mapBottom = 82 + Math.round(284 * game.maze.height / game.maze.width) + 12;

  const exploredPct = Math.round(100 * game.maze.exploredCount / (game.maze.width * game.maze.height));
  text(ctx, `MAP CHARTED  ${exploredPct}%`, x0 + 170, mapBottom + 8, { size: 16, align: 'center', weight: 'bold', color: '#b8fff0' });

  const statsY = mapBottom + 34;
  const stat = (label, value, col, row, color = '#f4e9cf') => {
    const sx = x0 + 34 + col * 148;
    const sy = statsY + row * 58;
    panel(ctx, sx, sy, 136, 50, 'rgba(255,255,255,0.045)');
    text(ctx, label, sx + 12, sy + 15, { size: 12, color: '#9fc6ba', weight: 'bold', spacing: 1 });
    text(ctx, value, sx + 12, sy + 35, { size: 23, weight: 'bold', color });
  };
  stat('TIME', formatClock(game.totalTime), 0, 0);
  stat('STEPS', String(game.steps), 1, 0);
  stat('◆ SHARDS', `${game.shards} / ${game.maze.spec.shards}`, 0, 1, '#ffd166');
  stat('SCORE', String(game.score), 1, 1, '#b8fff0');

  const keyY = statsY + 124;
  panel(ctx, x0 + 34, keyY, 284, 54, game.hasKey ? 'rgba(90, 62, 10, 0.55)' : 'rgba(255,255,255,0.045)');
  if (game.hasKey) drawBrassKey(ctx, { ...game, now: 0 }, x0 + 72, keyY + 27, 0.95);
  else text(ctx, '🗝', x0 + 72, keyY + 27, { size: 30, align: 'center' });
  text(ctx, game.hasKey ? 'BRASS KEY CARRIED' : 'BRASS KEY MISSING', x0 + 112, keyY + 20, {
    size: 17, weight: 'bold', color: game.hasKey ? '#ffe9a8' : '#aee9ff',
  });
  text(ctx, game.hasKey ? 'the ★ exit gate is open' : 'follow the compass needle', x0 + 112, keyY + 40, { size: 14, color: '#c8d8cf' });

  const oilY = keyY + 68;
  text(ctx, 'LANTERN OIL', x0 + 34, oilY, { size: 13, weight: 'bold', color: '#9fc6ba', spacing: 1 });
  text(ctx, `✦ flares × ${game.flares}`, x0 + 318, oilY, { size: 15, align: 'right', color: '#bdefff', weight: 'bold' });
  roundedRect(ctx, x0 + 34, oilY + 12, 284, 16, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
  const oilWidth = 284 * clamp(game.oil, 0, 100) / 100;
  if (oilWidth > 4) {
    const oilGradient = ctx.createLinearGradient(x0 + 34, 0, x0 + 318, 0);
    oilGradient.addColorStop(0, '#e4572e');
    oilGradient.addColorStop(1, '#ffd166');
    roundedRect(ctx, x0 + 34, oilY + 12, oilWidth, 16, 8);
    ctx.fillStyle = oilGradient; ctx.fill();
  }

  const legendY = oilY + 52;
  panel(ctx, x0 + 34, legendY, 284, 96, 'rgba(255,255,255,0.035)');
  text(ctx, '★ exit gate      🗝 brass key', x0 + 52, legendY + 22, { size: 16, color: '#ffe9a8' });
  text(ctx, '◆ sun shard      ● sentinel', x0 + 52, legendY + 48, { size: 16, color: '#ffb3c0' });
  text(ctx, '♨ shrine = checkpoint', x0 + 52, legendY + 74, { size: 16, color: '#b8fff0' });
  text(ctx, 'WASD / arrows · walk      Shift · sprint', x0 + 170, VIEW.height - 58, { size: 14.5, align: 'center', color: '#c8d8cf' });
  text(ctx, 'Click · walk there    F · flare    C · chalk', x0 + 170, VIEW.height - 36, { size: 14.5, align: 'center', color: '#c8d8cf' });
  text(ctx, 'P pause · R restart · M mute', x0 + 170, VIEW.height - 15, { size: 13, align: 'center', color: '#7e9a92' });
}

function drawMinimap(ctx, game, x, y, width) {
  const { maze } = game;
  const height = Math.round(width * maze.height / maze.width);
  panel(ctx, x - 8, y - 8, width + 16, height + 16, 'rgba(4, 14, 18, 0.92)');
  const cellW = width / maze.width;
  const cellH = height / maze.height;
  for (let ty = 0; ty < maze.height; ty++) {
    for (let tx = 0; tx < maze.width; tx++) {
      const explored = maze.explored[ty * maze.width + tx];
      const wall = maze.tiles[ty * maze.width + tx] === WALL;
      ctx.fillStyle = !explored ? '#0a141c' : wall ? '#1d4a47' : '#e8d9ae';
      ctx.fillRect(x + tx * cellW, y + ty * cellH, Math.ceil(cellW), Math.ceil(cellH));
    }
  }
  const dot = (wx, wy, color, radius) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + wx * cellW, y + wy * cellH, radius, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const shard of maze.shards) {
    if (!shard.taken && maze.explored[shard.y * maze.width + shard.x]) dot(shard.x + 0.5, shard.y + 0.5, '#e8a13a', 2.6);
  }
  for (const mark of game.marks) dot(mark.x, mark.y, '#57d8ff', 2.6);
  if (!game.hasKey && maze.explored[maze.key.y * maze.width + maze.key.x]) {
    text(ctx, '🗝', x + (maze.key.x + 0.5) * cellW, y + (maze.key.y + 0.5) * cellH, { size: 13, align: 'center' });
  }
  for (const sentinel of game.sentinels) {
    const tx = Math.floor(sentinel.x);
    const ty = Math.floor(sentinel.y);
    if (maze.explored[ty * maze.width + tx]) dot(sentinel.x, sentinel.y, '#ff465e', 3.4);
  }
  // The exit star is charted from the start: the way out is always marked,
  // reaching it with the key is the challenge.
  const exitX = x + (maze.exit.x + 0.5) * cellW;
  const exitY = y + (maze.exit.y + 0.5) * cellH;
  glowDisc(ctx, exitX, exitY, 20, 'rgba(255, 205, 92, 0.95)', 0.75);
  text(ctx, '★', exitX, exitY, { size: 19, align: 'center', weight: 'bold', color: '#ffd166' });
  dot(game.player.x, game.player.y, '#ffffff', 4.2);
  ctx.strokeStyle = '#e4572e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x + game.player.x * cellW, y + game.player.y * cellH, 6.5 + Math.sin(game.now * 4) * 1.4, 0, Math.PI * 2);
  ctx.stroke();
}

function drawFloaters(ctx, game) {
  for (const floater of game.floaters) {
    const progress = 1 - floater.life / floater.maxLife;
    ctx.globalAlpha = clamp(1 - progress * 1.15, 0, 1);
    text(ctx, floater.value, floater.screenX, floater.screenY - progress * 54, {
      size: floater.size || 24, align: 'center', weight: 'bold', color: floater.color || '#ffe9a8',
    });
  }
  ctx.globalAlpha = 1;
}

function bigButton(ctx, rect, label, sublabel) {
  const gradient = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
  gradient.addColorStop(0, '#2a9d84');
  gradient.addColorStop(1, '#14665c');
  roundedRect(ctx, rect.x, rect.y, rect.w, rect.h, 16);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = '#b8fff0';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, label, rect.x + rect.w / 2, rect.y + rect.h / 2 - (sublabel ? 11 : 0), {
    size: 25, align: 'center', weight: 'bold',
  });
  if (sublabel) text(ctx, sublabel, rect.x + rect.w / 2, rect.y + rect.h / 2 + 17, { size: 14, align: 'center', color: '#d7fff4' });
}

function drawTitle(ctx, game) {
  const shade = ctx.createLinearGradient(0, 0, VIEW.width, 0);
  shade.addColorStop(0, 'rgba(3, 14, 18, 0.88)');
  shade.addColorStop(0.62, 'rgba(3, 14, 18, 0.62)');
  shade.addColorStop(1, 'rgba(3, 14, 18, 0.18)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  text(ctx, '✦  A MAZE OF THREE DEPTHS  ✦', 124, 108, { size: 18, color: '#8fe8d8', weight: 'bold', spacing: 3 });
  text(ctx, 'LUMENFALL', 118, 178, { size: 96, weight: 'bold', spacing: 4 });
  text(ctx, 'The Sunken Observatory', 124, 238, { size: 34, color: '#ffd98a' });
  const lines = [
    'Chart each maze as your lantern reveals it.',
    'Steal the brass key from its dead end, gather',
    'sun shards, dodge the porcelain sentinels, and',
    'escape through the ★ gate before your oil dies.',
  ];
  lines.forEach((line, i) => text(ctx, line, 124, 302 + i * 32, { size: 22, color: '#e9f2e4' }));
  const features = [
    '🗺  a map that fills as you walk',
    '⏱  every run timed & counted in steps',
    '✦  flares, chalk marks & shrine checkpoints',
  ];
  features.forEach((line, i) => text(ctx, line, 124, 452 + i * 34, { size: 20, color: '#b8fff0' }));
  bigButton(ctx, TITLE_BUTTON, '▶  BEGIN THE DESCENT', 'or press Enter');
  text(ctx, 'WASD / arrows walk · mouse click walks there · Shift sprint · F flare · C chalk', 124, 672, { size: 17, color: '#c8d8cf' });
  if (game.best) text(ctx, `Best escape: ${formatClock(game.best.time)} · score ${game.best.score}`, 124, 706, { size: 17, color: '#ffd98a' });
}

function overlayPanel(ctx, title, subtitle) {
  ctx.fillStyle = 'rgba(3, 12, 16, 0.62)';
  ctx.fillRect(0, 0, VIEW.playWidth, VIEW.height);
  panel(ctx, 190, 150, 560, 470, 'rgba(8, 28, 32, 0.96)');
  text(ctx, title, 470, 222, { size: 46, align: 'center', weight: 'bold' });
  text(ctx, subtitle, 470, 268, { size: 21, align: 'center', color: '#b8fff0' });
}

function statRows(ctx, rows, startY = 330) {
  rows.forEach(([label, value], i) => {
    const y = startY + i * 42;
    text(ctx, label, 300, y, { size: 20, color: '#9fc6ba' });
    text(ctx, value, 640, y, { size: 23, align: 'right', weight: 'bold' });
  });
}

function drawPaused(ctx, game) {
  overlayPanel(ctx, 'PAUSED', 'the lantern waits, the sentinels do not');
  statRows(ctx, [
    ['Depth', game.maze.spec.name],
    ['Time', formatClock(game.totalTime)],
    ['Steps', String(game.steps)],
    ['Score', String(game.score)],
  ]);
  bigButton(ctx, OVERLAY_BUTTON, '▶  KEEP WALKING', 'or press P');
}

function drawDepthComplete(ctx, game) {
  overlayPanel(ctx, '★ GATE CROSSED ★', `${game.maze.spec.name} is charted`);
  statRows(ctx, [
    ['Depth time', formatClock(game.depthTime)],
    ['Total time', formatClock(game.totalTime)],
    ['Steps so far', String(game.steps)],
    ['◆ Sun shards', `${game.totalShards} gathered`],
    ['Score', String(game.score)],
  ], 318);
  bigButton(ctx, OVERLAY_BUTTON, '▼  DESCEND DEEPER', 'or press Enter');
}

function drawVictory(ctx, game) {
  overlayPanel(ctx, '☀ DAWN FOUND ☀', 'you carried the light out of the deep');
  statRows(ctx, [
    ['Escape time', formatClock(game.totalTime)],
    ['Total steps', String(game.steps)],
    ['◆ Sun shards', `${game.totalShards} / 21`],
    ['Sentinel catches', String(game.catches)],
    ['Final score', String(game.score)],
  ], 318);
  bigButton(ctx, OVERLAY_BUTTON, '↻  PLAY AGAIN', 'a new maze, a new seed');
}
