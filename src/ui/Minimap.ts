import { Faction, MAP_GRID, MAP_WORLD_SIZE, worldToGrid } from '../core/Config';
import { GameSnapshot } from '../net/Protocol';

export class Minimap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dragging = false;
  private onJump: (wx: number, wz: number) => void;

  constructor(onJump: (wx: number, wz: number) => void) {
    this.canvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.onJump = onJump;

    const handlePointer = (e: MouseEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const nz = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      const wx = (nx - 0.5) * MAP_WORLD_SIZE;
      const wz = (nz - 0.5) * MAP_WORLD_SIZE;
      this.onJump(wx, wz);
    };

    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      handlePointer(e);
    });
    window.addEventListener('mousemove', (e) => {
      if (this.dragging) handlePointer(e);
    });
    window.addEventListener('mouseup', () => {
      this.dragging = false;
    });
  }

  public render(
    snap: GameSnapshot,
    myFaction: Faction,
    camX: number,
    camZ: number,
    explored: Uint8Array,
    visible: Uint8Array,
    fogEnabled: boolean
  ): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    // Terrain base
    ctx.fillStyle = '#385236';
    ctx.fillRect(0, 0, w, h);

    // Diagonal Bogota Avenue
    ctx.strokeStyle = '#535c66';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w, 0);
    ctx.stroke();

    const toMini = (wx: number, wz: number) => ({
      x: ((wx + MAP_WORLD_SIZE * 0.5) / MAP_WORLD_SIZE) * w,
      y: ((wz + MAP_WORLD_SIZE * 0.5) / MAP_WORLD_SIZE) * h,
    });

    // Resources
    for (const r of snap.resources) {
      const cell = worldToGrid(r.x, r.z);
      const idx = cell.gz * MAP_GRID + cell.gx;
      if (fogEnabled && explored[idx] === 0) continue;
      const p = toMini(r.x, r.z);
      ctx.fillStyle = r.kind === 'gold' ? '#f5c542' : '#b2becd';
      ctx.fillRect(p.x - 2.5, p.y - 2.5, 5, 5);
    }

    // Buildings
    for (const b of snap.buildings) {
      const cell = worldToGrid(b.x, b.z);
      const idx = cell.gz * MAP_GRID + cell.gx;
      if (fogEnabled && b.faction !== myFaction && visible[idx] === 0) continue;
      const p = toMini(b.x, b.z);
      if (b.type === 'gate') {
        ctx.fillStyle = b.faction === 'police' ? '#61f2ff' : '#ffa726';
      } else {
        ctx.fillStyle = b.faction === 'police' ? '#1ae077' : '#ff4d3d';
      }
      const s = b.type === 'base' ? 9 : b.type === 'wall' || b.type === 'gate' ? 3.5 : 6;
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    }

    // Units
    for (const u of snap.units) {
      if (u.state === 'dead') continue;
      const cell = worldToGrid(u.x, u.z);
      const idx = cell.gz * MAP_GRID + cell.gx;
      if (fogEnabled && u.faction !== myFaction && visible[idx] === 0) continue;
      const p = toMini(u.x, u.z);
      ctx.fillStyle = u.faction === 'police' ? '#8cffba' : '#ff8c7d';
      ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }

    // Fog overlay on minimap (coarse 32x32 sample for fast 60fps draw)
    if (fogEnabled) {
      const step = 2;
      const cellW = (w / MAP_GRID) * step;
      const cellH = (h / MAP_GRID) * step;
      for (let gz = 0; gz < MAP_GRID; gz += step) {
        for (let gx = 0; gx < MAP_GRID; gx += step) {
          const idx = gz * MAP_GRID + gx;
          if (visible[idx] > 0) continue;
          ctx.fillStyle = explored[idx] > 0 ? 'rgba(10,16,24,0.42)' : 'rgba(8,12,18,0.82)';
          ctx.fillRect((gx / MAP_GRID) * w, (gz / MAP_GRID) * h, cellW + 0.5, cellH + 0.5);
        }
      }
    }

    // Camera viewport box
    const cp = toMini(camX, camZ);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(cp.x - 20, cp.y - 16, 40, 32);
  }
}
