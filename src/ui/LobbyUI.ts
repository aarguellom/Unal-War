import { Faction } from '../core/Config';
import { IconRenderer } from '../graphics/IconRenderer';

export interface LobbyHandlers {
  onHost: (faction: Faction) => void;
  onJoin: (roomCode: string) => void;
  onSinglePlayer: (faction: Faction) => void;
}

export class LobbyUI {
  public selectedFaction: Faction = 'police';

  private overlay = document.getElementById('lobby-overlay')!;
  private btnPolice = document.getElementById('pick-police')!;
  private btnRebels = document.getElementById('pick-rebels')!;
  private btnHost = document.getElementById('btn-host') as HTMLButtonElement;
  private btnJoin = document.getElementById('btn-join') as HTMLButtonElement;
  private btnSingle = document.getElementById('btn-singleplayer') as HTMLButtonElement;
  private inputCode = document.getElementById('input-room-code') as HTMLInputElement;
  private statusEl = document.getElementById('p2p-status')!;

  constructor(handlers: LobbyHandlers, icons: IconRenderer) {
    const imgPolice = document.getElementById('lobby-img-police') as HTMLImageElement | null;
    const imgRebels = document.getElementById('lobby-img-rebels') as HTMLImageElement | null;
    if (imgPolice) imgPolice.src = icons.getBuildingIcon('police', 'base');
    if (imgRebels) imgRebels.src = icons.getBuildingIcon('rebels', 'base');

    this.btnPolice.addEventListener('click', () => this.selectFaction('police'));
    this.btnRebels.addEventListener('click', () => this.selectFaction('rebels'));

    this.btnHost.addEventListener('click', () => {
      handlers.onHost(this.selectedFaction);
    });

    this.btnJoin.addEventListener('click', () => {
      handlers.onJoin(this.inputCode.value);
    });

    this.inputCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handlers.onJoin(this.inputCode.value);
    });

    this.btnSingle.addEventListener('click', () => {
      handlers.onSinglePlayer(this.selectedFaction);
    });
  }

  private selectFaction(f: Faction): void {
    this.selectedFaction = f;
    this.btnPolice.classList.toggle('active', f === 'police');
    this.btnRebels.classList.toggle('active', f === 'rebels');
  }

  public setStatus(message: string, roomCode?: string): void {
    this.statusEl.classList.remove('hidden');
    if (roomCode) {
      this.statusEl.innerHTML = `
        <div>${message}</div>
        <div style="margin-top:6px;display:flex;align-items:center;flex-wrap:wrap;gap:8px;">
          <span class="room-code-chip" id="copy-room-chip" title="Clic para copiar">${roomCode}</span>
          <span style="font-size:11.5px;color:#4e473c;">(Clic para copiar • Esperando oponente...)</span>
        </div>
      `;
      const chip = document.getElementById('copy-room-chip');
      chip?.addEventListener('click', () => {
        navigator.clipboard?.writeText(roomCode).catch(() => {});
        chip.textContent = `${roomCode} ✓`;
        setTimeout(() => {
          chip.textContent = roomCode;
        }, 1600);
      });
    } else {
      this.statusEl.textContent = message;
    }
  }

  public show(): void {
    this.overlay.classList.remove('hidden');
    this.statusEl.classList.add('hidden');
  }

  public hide(): void {
    this.overlay.classList.add('hidden');
  }
}
