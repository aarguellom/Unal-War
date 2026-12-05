import { Faction, MAP_GRID, gridToWorld, worldToGrid } from './Config';

export interface Point2D {
  x: number;
  z: number;
}

export const BLOCK_NONE = 0;
export const BLOCK_POLICE = 1; // bit 0: blocks Police units
export const BLOCK_REBELS = 2; // bit 1: blocks Rebel units
export const BLOCK_ALL = 3; // bits 0|1: blocks both factions

const DIRS = [
  { dx: 1, dz: 0, cost: 1.0 },
  { dx: -1, dz: 0, cost: 1.0 },
  { dx: 0, dz: 1, cost: 1.0 },
  { dx: 0, dz: -1, cost: 1.0 },
  { dx: 1, dz: 1, cost: 1.4142 },
  { dx: -1, dz: 1, cost: 1.4142 },
  { dx: 1, dz: -1, cost: 1.4142 },
  { dx: -1, dz: -1, cost: 1.4142 },
];

export function factionBlockBit(faction: Faction): number {
  return faction === 'police' ? BLOCK_POLICE : BLOCK_REBELS;
}

export class Pathfinding {
  // Bitmask per cell: 0=free, 1=blocks police, 2=blocks rebels, 3=blocks all
  public blocked: Uint8Array;

  constructor() {
    this.blocked = new Uint8Array(MAP_GRID * MAP_GRID);
  }

  public clear(): void {
    this.blocked.fill(0);
  }

  public setFootprint(gx: number, gz: number, size: number, mask: number): void {
    for (let dz = 0; dz < size; dz++) {
      for (let dx = 0; dx < size; dx++) {
        const cx = gx + dx;
        const cz = gz + dz;
        if (cx >= 0 && cx < MAP_GRID && cz >= 0 && cz < MAP_GRID) {
          this.blocked[cz * MAP_GRID + cx] = mask;
        }
      }
    }
  }

  public isBlockedFor(gx: number, gz: number, faction: Faction): boolean {
    if (gx < 0 || gz < 0 || gx >= MAP_GRID || gz >= MAP_GRID) return true;
    const bit = factionBlockBit(faction);
    return (this.blocked[gz * MAP_GRID + gx] & bit) !== 0;
  }

  public canPlace(gx: number, gz: number, size: number): boolean {
    if (gx < 1 || gz < 1 || gx + size > MAP_GRID - 1 || gz + size > MAP_GRID - 1) {
      return false;
    }
    for (let dz = 0; dz < size; dz++) {
      for (let dx = 0; dx < size; dx++) {
        if (this.blocked[(gz + dz) * MAP_GRID + (gx + dx)] !== BLOCK_NONE) return false;
      }
    }
    return true;
  }

  public findNearestWalkable(
    gx: number,
    gz: number,
    faction: Faction,
    maxRadius = 10
  ): { gx: number; gz: number } {
    if (!this.isBlockedFor(gx, gz, faction)) return { gx, gz };
    for (let r = 1; r <= maxRadius; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const nx = gx + dx;
          const nz = gz + dz;
          if (!this.isBlockedFor(nx, nz, faction)) return { gx: nx, gz: nz };
        }
      }
    }
    return { gx, gz };
  }

  public hasBlockedNeighbor(gx: number, gz: number, faction: Faction): boolean {
    return (
      this.isBlockedFor(gx + 1, gz, faction) ||
      this.isBlockedFor(gx - 1, gz, faction) ||
      this.isBlockedFor(gx, gz + 1, faction) ||
      this.isBlockedFor(gx, gz - 1, faction)
    );
  }

  /**
   * Full-map A* pathfinder targeting a single world coordinate.
   * Always routes around solid walls/trees and straight through allied Gates!
   */
  public findPathWorld(
    startX: number,
    startZ: number,
    endX: number,
    endZ: number,
    faction: Faction
  ): Point2D[] {
    const rawEnd = worldToGrid(endX, endZ);
    const endCell = this.findNearestWalkable(rawEnd.gx, rawEnd.gz, faction, 10);
    const goalSet = new Set<number>([endCell.gz * MAP_GRID + endCell.gx]);
    const path = this.runAStar(startX, startZ, endCell.gx, endCell.gz, goalSet, faction);
    // Snap final point to exact clicked coordinate if it is free and reached
    if (
      path.length > 0 &&
      !this.isBlockedFor(rawEnd.gx, rawEnd.gz, faction) &&
      Math.hypot(path[path.length - 1].x - endX, path[path.length - 1].z - endZ) < 2.2
    ) {
      path[path.length - 1] = { x: endX, z: endZ };
    }
    return path;
  }

  /**
   * Multi-goal A* pathfinder targeting ANY reachable walkable tile adjacent to a building/resource footprint.
   * Prevents workers from trying to reach the blocked side of a walled mine/base — always routes through Gates!
   */
  public findPathToFootprint(
    startX: number,
    startZ: number,
    targetGx: number,
    targetGz: number,
    targetSize: number,
    faction: Faction
  ): Point2D[] {
    const goalSet = new Set<number>();
    // Prefer orthogonal perimeter edges first so workers walk squarely up to mines/buildings
    for (let i = 0; i < targetSize; i++) {
      const edgeCells = [
        { gx: targetGx + i, gz: targetGz - 1 },
        { gx: targetGx + i, gz: targetGz + targetSize },
        { gx: targetGx - 1, gz: targetGz + i },
        { gx: targetGx + targetSize, gz: targetGz + i },
      ];
      for (const c of edgeCells) {
        if (!this.isBlockedFor(c.gx, c.gz, faction)) {
          goalSet.add(c.gz * MAP_GRID + c.gx);
        }
      }
    }
    // Fallback to diagonal corners if all orthogonal sides are blocked
    if (goalSet.size === 0) {
      const corners = [
        { gx: targetGx - 1, gz: targetGz - 1 },
        { gx: targetGx + targetSize, gz: targetGz - 1 },
        { gx: targetGx - 1, gz: targetGz + targetSize },
        { gx: targetGx + targetSize, gz: targetGz + targetSize },
      ];
      for (const c of corners) {
        if (!this.isBlockedFor(c.gx, c.gz, faction)) {
          goalSet.add(c.gz * MAP_GRID + c.gx);
        }
      }
    }

    const centerGx = Math.floor(targetGx + targetSize * 0.5);
    const centerGz = Math.floor(targetGz + targetSize * 0.5);

    if (goalSet.size === 0) {
      const fallback = this.findNearestWalkable(centerGx, centerGz, faction, 10);
      goalSet.add(fallback.gz * MAP_GRID + fallback.gx);
    }

    return this.runAStar(startX, startZ, centerGx, centerGz, goalSet, faction);
  }

  private runAStar(
    startX: number,
    startZ: number,
    heurGx: number,
    heurGz: number,
    goalSet: Set<number>,
    faction: Faction
  ): Point2D[] {
    const bit = factionBlockBit(faction);
    const rawStart = worldToGrid(startX, startZ);
    const startCell = this.findNearestWalkable(rawStart.gx, rawStart.gz, faction, 6);
    const startIdx = startCell.gz * MAP_GRID + startCell.gx;

    if (goalSet.has(startIdx)) {
      return [];
    }

    const total = MAP_GRID * MAP_GRID;
    const gScore = new Float32Array(total);
    gScore.fill(1e9);
    const cameFrom = new Int32Array(total);
    cameFrom.fill(-1);
    const closed = new Uint8Array(total);

    gScore[startIdx] = 0;

    const heapF: number[] = [];
    const heapN: number[] = [];

    const push = (f: number, n: number) => {
      heapF.push(f);
      heapN.push(n);
      let i = heapF.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= heapF[i]) break;
        [heapF[p], heapF[i]] = [heapF[i], heapF[p]];
        [heapN[p], heapN[i]] = [heapN[i], heapN[p]];
        i = p;
      }
    };

    const pop = (): number => {
      const top = heapN[0];
      const lastF = heapF.pop()!;
      const lastN = heapN.pop()!;
      if (heapF.length > 0) {
        heapF[0] = lastF;
        heapN[0] = lastN;
        let i = 0;
        const len = heapF.length;
        while (true) {
          let smallest = i;
          const l = (i << 1) + 1;
          const r = l + 1;
          if (l < len && heapF[l] < heapF[smallest]) smallest = l;
          if (r < len && heapF[r] < heapF[smallest]) smallest = r;
          if (smallest === i) break;
          [heapF[i], heapF[smallest]] = [heapF[smallest], heapF[i]];
          [heapN[i], heapN[smallest]] = [heapN[smallest], heapN[i]];
          i = smallest;
        }
      }
      return top;
    };

    const heuristic = (x: number, z: number) => {
      const dx = Math.abs(x - heurGx);
      const dz = Math.abs(z - heurGz);
      return dx + dz + (1.4142 - 2) * Math.min(dx, dz);
    };

    push(heuristic(startCell.gx, startCell.gz), startIdx);

    let bestIdx = startIdx;
    let bestH = heuristic(startCell.gx, startCell.gz);
    let iterations = 0;

    // Cover entire 64x64 map (4096 cells) so A* NEVER gives up before finding a distant Gate!
    while (heapF.length > 0 && iterations < 4500) {
      iterations++;
      const current = pop();
      if (closed[current]) continue;
      closed[current] = 1;

      if (goalSet.has(current)) {
        bestIdx = current;
        break;
      }

      const cx = current % MAP_GRID;
      const cz = (current / MAP_GRID) | 0;
      const ch = heuristic(cx, cz);
      if (ch < bestH) {
        bestH = ch;
        bestIdx = current;
      }

      for (let d = 0; d < DIRS.length; d++) {
        const dir = DIRS[d];
        const nx = cx + dir.dx;
        const nz = cz + dir.dz;
        if (nx < 0 || nz < 0 || nx >= MAP_GRID || nz >= MAP_GRID) continue;
        const nIdx = nz * MAP_GRID + nx;
        if (closed[nIdx] || (this.blocked[nIdx] & bit) !== 0) continue;

        // Strict corner-cutting prevention around walls, trees, and 1-tile Gates
        if (dir.dx !== 0 && dir.dz !== 0) {
          if (
            (this.blocked[cz * MAP_GRID + nx] & bit) !== 0 ||
            (this.blocked[nz * MAP_GRID + cx] & bit) !== 0
          ) {
            continue;
          }
        }

        const tentativeG = gScore[current] + dir.cost;
        if (tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = current;
          gScore[nIdx] = tentativeG;
          push(tentativeG + heuristic(nx, nz), nIdx);
        }
      }
    }

    const rawCells: { gx: number; gz: number }[] = [];
    let cur = bestIdx;
    while (cur !== -1 && cur !== startIdx) {
      rawCells.push({ gx: cur % MAP_GRID, gz: (cur / MAP_GRID) | 0 });
      cur = cameFrom[cur];
    }
    rawCells.reverse();

    if (rawCells.length === 0) {
      return [];
    }

    // Preserve EVERY corner AND EVERY tile adjacent to walls/gates so units stay centered in doorways!
    const simplified: Point2D[] = [];
    for (let i = 0; i < rawCells.length; i++) {
      const c = rawCells[i];
      if (
        i === 0 ||
        i === rawCells.length - 1 ||
        this.hasBlockedNeighbor(c.gx, c.gz, faction)
      ) {
        simplified.push(gridToWorld(c.gx, c.gz, 1));
        continue;
      }
      const prev = rawCells[i - 1];
      const next = rawCells[i + 1];
      const d1x = Math.sign(c.gx - prev.gx);
      const d1z = Math.sign(c.gz - prev.gz);
      const d2x = Math.sign(next.gx - c.gx);
      const d2z = Math.sign(next.gz - c.gz);
      if (d1x !== d2x || d1z !== d2z) {
        simplified.push(gridToWorld(c.gx, c.gz, 1));
      }
    }

    return simplified;
  }
}

/**
 * Generates an AoE2-style 4-connected orthogonal wall line (straight or clean 90° L-corner)
 * between two grid coordinates so there are NEVER diagonal gaps.
 */
export function computeWallLineCells(
  startGx: number,
  startGz: number,
  endGx: number,
  endGz: number,
  maxCells = 30
): { gx: number; gz: number }[] {
  const cells: { gx: number; gz: number }[] = [];
  let cx = Math.max(1, Math.min(MAP_GRID - 2, startGx));
  let cz = Math.max(1, Math.min(MAP_GRID - 2, startGz));
  const tx = Math.max(1, Math.min(MAP_GRID - 2, endGx));
  const tz = Math.max(1, Math.min(MAP_GRID - 2, endGz));

  cells.push({ gx: cx, gz: cz });

  const dx = Math.abs(tx - cx);
  const dz = Math.abs(tz - cz);
  const stepX = tx >= cx ? 1 : -1;
  const stepZ = tz >= cz ? 1 : -1;

  const pushCell = (gx: number, gz: number) => {
    if (cells.length < maxCells) cells.push({ gx, gz });
  };

  if (dx >= dz) {
    while (cx !== tx && cells.length < maxCells) {
      cx += stepX;
      pushCell(cx, cz);
    }
    while (cz !== tz && cells.length < maxCells) {
      cz += stepZ;
      pushCell(cx, cz);
    }
  } else {
    while (cz !== tz && cells.length < maxCells) {
      cz += stepZ;
      pushCell(cx, cz);
    }
    while (cx !== tx && cells.length < maxCells) {
      cx += stepX;
      pushCell(cx, cz);
    }
  }

  return cells;
}
