// Maze carving and wayfinding for Lumenfall.
// A depth is a grid of wall/floor tiles. The carver walks cell to cell so
// every floor is reachable, then knocks through a few extra walls to make
// loops: a wrong turn should cost time and lantern oil, not end the run.
import { makeRng } from './rng.js';

export const WALL = 1;
export const FLOOR = 0;

export const DEPTHS = [
  {
    name: 'I · The Verdigris Gardens',
    cellsWide: 15,
    cellsHigh: 11,
    loops: 18,
    sentinels: 1,
    shards: 5,
    palette: {
      floorA: '#2e6b5e', floorB: '#275c52', grout: '#173f38',
      wallFace: '#14332c', wallTop: '#3f8a6e', wallEdge: '#8fd6b2',
      moss: '#7ee2a0', glow: '#ffd98a', accent: '#4fe3c1', fog: '#04181a',
    },
  },
  {
    name: 'II · The Ember Vaults',
    cellsWide: 19,
    cellsHigh: 13,
    loops: 28,
    sentinels: 2,
    shards: 7,
    palette: {
      floorA: '#63384c', floorB: '#552f42', grout: '#331c2c',
      wallFace: '#2c1826', wallTop: '#8a4a52', wallEdge: '#f0a868',
      moss: '#ffb36b', glow: '#ffe3a3', accent: '#ff9d5c', fog: '#160a18',
    },
  },
  {
    name: 'III · The Moonlit Deep',
    cellsWide: 23,
    cellsHigh: 15,
    loops: 40,
    sentinels: 3,
    shards: 9,
    palette: {
      floorA: '#33477e', floorB: '#2b3d6e', grout: '#16224a',
      wallFace: '#141f42', wallTop: '#5468b0', wallEdge: '#a9c6ff',
      moss: '#8fe8ff', glow: '#fff3c4', accent: '#7dd8ff', fog: '#050a20',
    },
  },
];

export function carveMaze(depthIndex, runSeed) {
  const spec = DEPTHS[depthIndex];
  const rng = makeRng(`${runSeed}-depth-${depthIndex}`);
  const width = spec.cellsWide * 2 + 1;
  const height = spec.cellsHigh * 2 + 1;
  const tiles = new Uint8Array(width * height).fill(WALL);
  const at = (x, y) => y * width + x;

  // Recursive-backtracker carve over the odd-coordinate cells.
  const stack = [[1, 1]];
  tiles[at(1, 1)] = FLOOR;
  const visited = new Set(['1,1']);
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const options = [];
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx > 0 && ny > 0 && nx < width - 1 && ny < height - 1 && !visited.has(`${nx},${ny}`)) {
        options.push([nx, ny]);
      }
    }
    if (!options.length) {
      stack.pop();
      continue;
    }
    const [nx, ny] = rng.pick(options);
    tiles[at((cx + nx) / 2, (cy + ny) / 2)] = FLOOR;
    tiles[at(nx, ny)] = FLOOR;
    visited.add(`${nx},${ny}`);
    stack.push([nx, ny]);
  }

  // Knock loops through interior walls that separate two floors.
  let knocked = 0;
  let guard = 0;
  while (knocked < spec.loops && guard++ < 4000) {
    const x = rng.int(1, width - 2);
    const y = rng.int(1, height - 2);
    if (tiles[at(x, y)] !== WALL) continue;
    const horizontal = tiles[at(x - 1, y)] === FLOOR && tiles[at(x + 1, y)] === FLOOR;
    const vertical = tiles[at(x, y - 1)] === FLOOR && tiles[at(x, y + 1)] === FLOOR;
    if (horizontal !== vertical) {
      tiles[at(x, y)] = FLOOR;
      knocked++;
    }
  }

  const maze = { spec, width, height, tiles, rng };
  placeFeatures(maze);
  return maze;
}

export function isFloor(maze, x, y) {
  return x >= 0 && y >= 0 && x < maze.width && y < maze.height && maze.tiles[y * maze.width + x] === FLOOR;
}

export function breadthDistances(maze, startX, startY) {
  const dist = new Int32Array(maze.width * maze.height).fill(-1);
  const queue = [[startX, startY]];
  dist[startY * maze.width + startX] = 0;
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (isFloor(maze, nx, ny) && dist[ny * maze.width + nx] < 0) {
        dist[ny * maze.width + nx] = dist[y * maze.width + x] + 1;
        queue.push([nx, ny]);
      }
    }
  }
  return dist;
}

export function findPath(maze, fromX, fromY, toX, toY) {
  if (!isFloor(maze, toX, toY)) return null;
  const key = (x, y) => y * maze.width + x;
  const cameFrom = new Map([[key(fromX, fromY), null]]);
  const queue = [[fromX, fromY]];
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    if (x === toX && y === toY) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (isFloor(maze, nx, ny) && !cameFrom.has(key(nx, ny))) {
        cameFrom.set(key(nx, ny), [x, y]);
        queue.push([nx, ny]);
      }
    }
  }
  if (!cameFrom.has(key(toX, toY))) return null;
  const path = [];
  let cursor = [toX, toY];
  while (cursor) {
    path.push(cursor);
    cursor = cameFrom.get(key(cursor[0], cursor[1]));
  }
  return path.reverse();
}

function deadEnds(maze) {
  const ends = [];
  for (let y = 1; y < maze.height - 1; y++) {
    for (let x = 1; x < maze.width - 1; x++) {
      if (!isFloor(maze, x, y)) continue;
      let neighbours = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (isFloor(maze, x + dx, y + dy)) neighbours++;
      }
      if (neighbours === 1) ends.push([x, y]);
    }
  }
  return ends;
}

function placeFeatures(maze) {
  const { rng, spec } = maze;
  maze.start = { x: 1, y: 1 };
  const fromStart = breadthDistances(maze, 1, 1);
  const distAt = (x, y) => fromStart[y * maze.width + x];

  // The exit is the farthest reachable tile: the way out is worth finding.
  let exit = { x: 1, y: 1 };
  let best = -1;
  for (let y = 1; y < maze.height - 1; y++) {
    for (let x = 1; x < maze.width - 1; x++) {
      if (isFloor(maze, x, y) && distAt(x, y) > best) {
        best = distAt(x, y);
        exit = { x, y };
      }
    }
  }
  maze.exit = exit;
  maze.solutionLength = best;

  const ends = rng.shuffle(deadEnds(maze).filter(([x, y]) =>
    !(x === 1 && y === 1) && !(x === exit.x && y === exit.y)));
  const taken = new Set([`1,1`, `${exit.x},${exit.y}`]);
  const claim = (x, y) => taken.add(`${x},${y}`);

  // The brass key hides in a far dead end, away from the exit, so the run
  // has two journeys: find the key, then carry it to the glowing gate.
  const fromExit = breadthDistances(maze, exit.x, exit.y);
  const exitDistAt = (x, y) => fromExit[y * maze.width + x];
  // Score a hiding place by its shorter leg, so neither the hunt for the
  // key nor the escape with it can collapse into a short stroll.
  const keyScore = ([x, y]) => Math.min(distAt(x, y), exitDistAt(x, y)) * 2 + distAt(x, y) + exitDistAt(x, y);
  const keyCandidates = ends
    .filter(([x, y]) => distAt(x, y) > best * 0.35 && exitDistAt(x, y) > best * 0.35)
    .sort((a, b) => keyScore(b) - keyScore(a));
  const keyTile = keyCandidates[0] || ends[0] || [maze.width - 2, 1];
  maze.key = { x: keyTile[0], y: keyTile[1] };
  claim(maze.key.x, maze.key.y);

  // Sun shards reward exploring dead ends; oil and flares sit on the way.
  maze.shards = [];
  const keyRoute = findPath(maze, 1, 1, maze.key.x, maze.key.y) || [];
  if (keyRoute.length > 24) {
    const [rx, ry] = keyRoute[Math.floor(keyRoute.length * 0.42)];
    if (!taken.has(`${rx},${ry}`)) {
      maze.shards.push({ x: rx, y: ry, taken: false });
      claim(rx, ry);
    }
  }
  for (const [x, y] of ends) {
    if (maze.shards.length >= spec.shards) break;
    if (taken.has(`${x},${y}`) || distAt(x, y) < 5) continue;
    maze.shards.push({ x, y, taken: false });
    claim(x, y);
  }
  const spread = (count, minDist) => {
    const spots = [];
    let guard = 0;
    while (spots.length < count && guard++ < 3000) {
      const x = rng.int(1, maze.width - 2);
      const y = rng.int(1, maze.height - 2);
      if (!isFloor(maze, x, y) || taken.has(`${x},${y}`) || distAt(x, y) < minDist) continue;
      if (spots.some((s) => Math.abs(s.x - x) + Math.abs(s.y - y) < 7)) continue;
      spots.push({ x, y, taken: false });
      claim(x, y);
    }
    return spots;
  };
  maze.oilFlasks = spread(3, 8);
  maze.flarePacks = spread(2, 10);
  maze.shrines = spread(2, 12);

  // Sentinels patrol the middle distances, never camping the start.
  maze.sentinelHomes = spread(spec.sentinels, Math.floor(best * 0.35));
  maze.explored = new Uint8Array(maze.width * maze.height);
  maze.exploredCount = 0;
}

export function revealAround(maze, centreX, centreY, radius) {
  let newly = 0;
  const r = Math.ceil(radius);
  for (let y = Math.floor(centreY) - r; y <= Math.floor(centreY) + r; y++) {
    for (let x = Math.floor(centreX) - r; x <= Math.floor(centreX) + r; x++) {
      if (x < 0 || y < 0 || x >= maze.width || y >= maze.height) continue;
      if (Math.hypot(x + 0.5 - centreX, y + 0.5 - centreY) > radius) continue;
      const index = y * maze.width + x;
      if (!maze.explored[index]) {
        maze.explored[index] = 1;
        maze.exploredCount++;
        newly++;
      }
    }
  }
  return newly;
}
