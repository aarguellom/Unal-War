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

    // Architectural Blueprint Deep Prussian Blue background
    ctx.fillStyle = '#154c8a';
    ctx.fillRect(0, 0, w, h);

    // Fine white blueprint drafting grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    const gridStep = 16;
    for (let i = gridStep; i < w; i += gridStep) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(w, i);
      ctx.stroke();
    }

    // Diagonal Bogota Avenue sketched in blueprint white lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    const toMini = (wx: number, wz: number) => ({
      x: ((wx + MAP_WORLD_SIZE * 0.5) / MAP_WORLD_SIZE) * w,
      y: ((wz + MAP_WORLD_SIZE * 0.5) / MAP_WORLD_SIZE) * h,
    });

    // Resources (Gold & Stone)
    for (const r of snap.resources) {
      const cell = worldToGrid(r.x, r.z);
      const idx = cell.gz * MAP_GRID + cell.gx;
      if (fogEnabled && explored[idx] === 0) continue;
      const p = toMini(r.x, r.z);
      ctx.fillStyle = r.kind === 'gold' ? '#ffd24d' : '#dce6f2';
      ctx.fillRect(p.x - 2.5, p.y - 2.5, 5, 5);
    }

    // Buildings (crisp architectural blocks)
    for (const b of snap.buildings) {
      const cell = worldToGrid(b.x, b.z);
      const idx = cell.gz * MAP_GRID + cell.gx;
      if (fogEnabled && b.faction !== myFaction && visible[idx] === 0) continue;
      const p = toMini(b.x, b.z);
      if (b.type === 'gate') {
        ctx.fillStyle = b.faction === 'police' ? '#7df9ff' : '#ffb74d';
      } else {
        ctx.fillStyle = b.faction === 'police' ? '#4ef28a' : '#ff5e4d';
      }
      const s = b.type === 'base' ? 10 : b.type === 'wall' || b.type === 'gate' ? 3.5 : 6;
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      if (b.type === 'base') {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(p.x - s / 2, p.y - s / 2, s, s);
      }
    }

    // Units
    for (const u of snap.units) {
      if (u.state === 'dead') continue;
      const cell = worldToGrid(u.x, u.z);
      const idx = cell.gz * MAP_GRID + cell.gx;
      if (fogEnabled && u.faction !== myFaction && visible[idx] === 0) continue;
      const p = toMini(u.x, u.z);
      ctx.fillStyle = u.faction === 'police' ? '#b8ffd0' : '#ffb3a8';
      const dot = u.type === 'siege' ? 4 : 2.8;
      ctx.fillRect(p.x - dot / 2, p.y - dot / 2, dot, dot);
    }

    // Blueprint Fog of War shroud
    if (fogEnabled) {
      const step = 2;
      const cellW = (w / MAP_GRID) * step;
      const cellH = (h / MAP_GRID) * step;
      for (let gz = 0; gz < MAP_GRID; gz += step) {
        for (let gx = 0; gx < MAP_GRID; gx += step) {
          const idx = gz * MAP_GRID + gx;
          if (visible[idx] > 0) continue;
          ctx.fillStyle = explored[idx] > 0 ? 'rgba(9, 32, 62, 0.42)' : 'rgba(8, 25, 48, 0.78)';
          ctx.fillRect((gx / MAP_GRID) * w, (gz / MAP_GRID) * h, cellW + 0.5, cellH + 0.5);
        }
      }
    }

    // Crisp white blueprint camera viewport rectangle
    const cp = toMini(camX, camZ);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(cp.x - 20, cp.y - 16, 40, 32);
  }
}
