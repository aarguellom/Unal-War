import './style.css';
import * as THREE from 'three';
import {
  BUILDING_SPECS,
  BuildingType,
  Faction,
  MAP_GRID,
  SIM_DT,
  TILE_SIZE,
  UnitType,
  worldToGrid,
} from './core/Config';
import { GameSim, computeVisionGrid } from './core/GameSim';
import { computeWallLineCells } from './core/Pathfinding';
import { BotAI } from './core/BotAI';
import { SceneManager } from './graphics/SceneManager';
import {
  BuildingRig,
  UnitRig,
  createBuildingRig,
  createMapEnvironment,
  createResourceNodeMesh,
  createUnitRig,
} from './graphics/ProceduralModels';
import { animateBuildingRig, animateUnitRig } from './graphics/UnitAnimator';
import { VFXManager } from './graphics/VFXManager';
import { AudioFX } from './graphics/AudioFX';
import { IconRenderer } from './graphics/IconRenderer';
import { NetRole, PeerNetwork } from './net/PeerNetwork';
import { GameCommand, GameSnapshot } from './net/Protocol';
import { LobbyUI } from './ui/LobbyUI';
import { HUD } from './ui/HUD';
import { Minimap } from './ui/Minimap';

class RTSApp {
  private sceneMgr: SceneManager;
  private vfx: VFXManager;
  private audio = new AudioFX();
  private icons = new IconRenderer();
  private sim = new GameSim();
  private bot: BotAI | null = null;
  private net: PeerNetwork;
  private lobby: LobbyUI;
  private hud: HUD;
  private minimap: Minimap;

  // Game session state
  private inMatch = false;
  private role: NetRole = 'offline';
  private myFaction: Faction = 'police';
  private latestSnapshot: GameSnapshot;
  private gameOverShown = false;

  // Fog of War buffers
  private exploredGrid = new Uint8Array(MAP_GRID * MAP_GRID);
  private visibleGrid = new Uint8Array(MAP_GRID * MAP_GRID);

  // Visual entity pools
  private unitRigs = new Map<number, UnitRig>();
  private buildingRigs = new Map<number, BuildingRig>();
  private resourceMeshes = new Map<number, THREE.Group>();
  private processedVfxIds = new Set<number>();

  // RTS Selection & Build placement
  private selectedUnitIds: number[] = [];
  private selectedBuildingId: number | null = null;
  private buildMode: BuildingType | null = null;
  private lastMouseClient = { x: 0, y: 0 };

  // Drag-selection & Wall drag-build state
  private dragging = false;
  private dragStart = { x: 0, y: 0 };
  private wallDragging = false;
  private wallDragStart: { gx: number; gz: number } | null = null;
  private wallPreviewCells: { gx: number; gz: number; valid: boolean }[] = [];
  private selBoxEl = document.getElementById('selection-box')!;

  // Timing
  private lastFrameTime = performance.now();
  private simAccumulator = 0;
  private globalTime = 0;

  constructor() {
    const container = document.getElementById('canvas-container')!;
    this.sceneMgr = new SceneManager(container);
    createMapEnvironment(this.sceneMgr.scene);
    this.vfx = new VFXManager(this.sceneMgr.scene);
    this.icons.init();

    this.sim.onFeedback = (faction, msg) => {
      if (faction === this.myFaction) this.hud.showToast(msg);
    };

    this.latestSnapshot = this.sim.toSnapshot(false);

    this.net = new PeerNetwork({
      onStatus: (msg, code) => this.lobby.setStatus(msg, code),
      onStartMatch: (role, faction) => this.startMatch(role, faction),
      onRemoteCommand: (cmd) => {
        if (this.role === 'host') this.sim.executeCommand(cmd);
      },
      onSnapshot: (snap) => {
        if (this.role === 'client') {
          this.latestSnapshot = snap;
          this.processVFX(snap);
        }
      },
      onDisconnect: (reason) => {
        if (this.inMatch) {
          this.hud.showToast(reason);
        } else {
          this.lobby.setStatus(reason);
        }
      },
    });

    this.lobby = new LobbyUI(
      {
        onHost: (faction) => this.net.hostGame(faction),
        onJoin: (code) => this.net.joinGame(code),
        onSinglePlayer: (faction) => this.startMatch('offline', faction),
      },
      this.icons
    );

    this.hud = new HUD(
      {
        onSelectBuildMode: (type) => {
          this.buildMode = type;
          this.wallDragging = false;
          this.wallDragStart = null;
          this.wallPreviewCells = [];
          this.sceneMgr.clearWallLinePreview();
          if (!type) this.sceneMgr.updateGhostPreview(null, 0, 0, false);
          this.audio.playOrderClick();
        },
        onTrainUnit: (buildingId, unitType) => {
          this.dispatchCommand({
            type: 'TRAIN',
            faction: this.myFaction,
            buildingId,
            unitType,
          });
          this.audio.playOrderClick();
        },
        onUpgradeBase: (buildingId) => {
          this.dispatchCommand({
            type: 'UPGRADE_BASE',
            faction: this.myFaction,
            buildingId,
          });
          this.audio.playOrderClick();
        },
        onToggleFog: () => this.toggleFog(),
        onToggleMusic: () => this.toggleMusic(),
        onCenterBase: () => this.centerOnMyBase(),
        onRestart: () => this.returnToLobby(),
      },
      this.icons
    );

    this.minimap = new Minimap((wx, wz) => {
      this.sceneMgr.centerOn(wx, wz);
    });

    this.bindInputEvents();
    this.syncVisualsFromSnapshot(this.latestSnapshot, 0.016);
    this.sceneMgr.centerOn(-10, -10);

    requestAnimationFrame(this.loop);
  }

  private startMatch(role: NetRole, faction: Faction): void {
    this.role = role;
    this.myFaction = faction;
    this.inMatch = true;
    this.gameOverShown = false;
    this.selectedUnitIds = [];
    this.selectedBuildingId = null;
    this.buildMode = null;
    this.exploredGrid.fill(0);
    this.visibleGrid.fill(0);
    this.processedVfxIds.clear();
    this.clearVisualPools();

    this.sim.reset();
    this.bot = role === 'offline' ? new BotAI(faction === 'police' ? 'rebels' : 'police') : null;
    this.latestSnapshot = this.sim.toSnapshot(true);

    if (role === 'host') {
      this.net.sendSnapshot(this.latestSnapshot);
    }

    this.lobby.hide();
    this.hud.show(faction, role, this.net.roomCode);
    this.vfx.setFogEnabled(true);
    this.hud.setFogLabel(true);
    this.hud.setMusicLabel(this.audio.musicEnabled);
    this.audio.startMusic();
    this.centerOnMyBase();
    this.hud.showToast(
      faction === 'police'
        ? '¡Partida iniciada! Mina Oro y Piedra, crea Puntos de Acopio y CAIs.'
        : '¡Partida iniciada! Mina Oro y Piedra, crea Centros de Acopio y Facultades.'
    );
  }

  private returnToLobby(): void {
    this.inMatch = false;
    this.audio.stopMusic();
    this.setCanvasCursor('default');
    this.net.destroy();
    this.bot = null;
    this.buildMode = null;
    this.wallDragging = false;
    this.wallDragStart = null;
    this.wallPreviewCells = [];
    this.sceneMgr.clearWallLinePreview();
    this.sceneMgr.updateGhostPreview(null, 0, 0, false);
    this.hud.hide();
    this.lobby.show();
    this.sim.reset();
    this.clearVisualPools();
    this.latestSnapshot = this.sim.toSnapshot(false);
    this.vfx.setFogEnabled(false);
  }

  private clearVisualPools(): void {
    for (const r of this.unitRigs.values()) this.sceneMgr.scene.remove(r.root);
    this.unitRigs.clear();
    for (const b of this.buildingRigs.values()) this.sceneMgr.scene.remove(b.root);
    this.buildingRigs.clear();
    for (const m of this.resourceMeshes.values()) this.sceneMgr.scene.remove(m);
    this.resourceMeshes.clear();
    this.vfx.clearDynamic();
  }

  private toggleFog(): void {
    const next = !this.vfx.fogEnabled;
    this.vfx.setFogEnabled(next);
    this.hud.setFogLabel(next);
  }

  private toggleMusic(): void {
    const on = this.audio.toggleMusic();
    this.hud.setMusicLabel(on);
  }

  private setCanvasCursor(mode: 'default' | 'mine' | 'attack' | 'build' | 'place'): void {
    const el = this.sceneMgr.renderer.domElement;
    el.classList.remove('cursor-mine', 'cursor-attack', 'cursor-build', 'cursor-place');
    if (mode !== 'default') {
      el.classList.add(`cursor-${mode}`);
    }
  }

  private updateContextualCursor(): void {
    if (!this.inMatch) {
      this.setCanvasCursor('default');
      return;
    }
    if (this.buildMode) {
      this.setCanvasCursor('place');
      return;
    }
    if (this.selectedUnitIds.length === 0) {
      this.setCanvasCursor('default');
      return;
    }

    const { x: clientX, y: clientY } = this.lastMouseClient;
    const hit = this.sceneMgr.screenToGround(clientX, clientY);
    if (!hit) {
      this.setCanvasCursor('default');
      return;
    }

    const mySelected = this.latestSnapshot.units.filter(
      (u) => this.selectedUnitIds.includes(u.id) && u.state !== 'dead'
    );
    const hasWorker = mySelected.some((u) => u.type === 'worker');
    const canAttackTroops = mySelected.some((u) => u.type !== 'siege');

    // 1. Hovering enemy unit -> Attack cursor (only if selected squad can damage troops!)
    if (canAttackTroops) {
      for (const u of this.latestSnapshot.units) {
        if (u.faction === this.myFaction || u.state === 'dead') continue;
        if (!this.isWorldVisible(u.x, u.z)) continue;
        const sc = this.sceneMgr.worldToScreen(new THREE.Vector3(u.x, 1.0, u.z));
        if (Math.hypot(sc.x - clientX, sc.y - clientY) < 36) {
          this.setCanvasCursor('attack');
          return;
        }
      }
    }

    // 2. Hovering enemy building -> Attack cursor! Or allied unfinished/damaged building with worker -> Build cursor!
    const hoverBld = this.pickBuildingAt(clientX, clientY, hit);
    if (hoverBld) {
      if (hoverBld.faction !== this.myFaction && this.isWorldVisible(hoverBld.x, hoverBld.z)) {
        this.setCanvasCursor('attack');
        return;
      }
      if (
        hoverBld.faction === this.myFaction &&
        hasWorker &&
        (!hoverBld.built || hoverBld.hp < hoverBld.maxHp)
      ) {
        this.setCanvasCursor('build');
        return;
      }
    }

    // 3. Hovering Gold Mine or Stone Quarry with worker selected -> Mine pickaxe cursor!
    if (hasWorker) {
      for (const r of this.latestSnapshot.resources) {
        const sc = this.sceneMgr.worldToScreen(new THREE.Vector3(r.x, 0.8, r.z));
        if (Math.hypot(hit.x - r.x, hit.z - r.z) <= 2.8 || Math.hypot(sc.x - clientX, sc.y - clientY) < 36) {
          this.setCanvasCursor('mine');
          return;
        }
      }
    }

    this.setCanvasCursor('default');
  }

  private centerOnMyBase(): void {
    const base = this.latestSnapshot.buildings.find(
      (b) => b.faction === this.myFaction && b.type === 'base'
    );
    if (base) {
      this.sceneMgr.centerOn(base.x, base.z);
    } else if (this.myFaction === 'police') {
      this.sceneMgr.centerOn(-42, -42);
    } else {
      this.sceneMgr.centerOn(42, 42);
    }
  }

  private dispatchCommand(cmd: GameCommand): void {
    if (!this.inMatch) return;
    if (this.role === 'client') {
      this.net.sendCommand(cmd);
    } else {
      this.sim.executeCommand(cmd);
    }
  }

  private canPlaceInSnapshot(gx: number, gz: number, type: BuildingType): boolean {
    if (this.role !== 'client') {
      return this.sim.canPlaceBuilding(gx, gz, type, this.myFaction);
    }
    const size = BUILDING_SPECS[type].size;
    if (gx < 1 || gz < 1 || gx + size > MAP_GRID - 1 || gz + size > MAP_GRID - 1) return false;
    for (const b of this.latestSnapshot.buildings) {
      if (
        gx < b.gx + b.size &&
        gx + size > b.gx &&
        gz < b.gz + b.size &&
        gz + size > b.gz
      ) {
        // Gate can replace an existing allied Wall!
        if (type === 'gate' && b.faction === this.myFaction && b.type === 'wall') {
          continue;
        }
        return false;
      }
    }
    for (const r of this.latestSnapshot.resources) {
      if (gx < r.gx + 2 && gx + size > r.gx && gz < r.gz + 2 && gz + size > r.gz) {
        return false;
      }
    }
    return true;
  }

  private updateWallDragLine(clientX: number, clientY: number): void {
    if (!this.wallDragging || !this.wallDragStart) return;
    const hit = this.sceneMgr.screenToGround(clientX, clientY);
    if (!hit) return;
    const endCell = worldToGrid(hit.x, hit.z);
    const rawCells = computeWallLineCells(
      this.wallDragStart.gx,
      this.wallDragStart.gz,
      endCell.gx,
      endCell.gz,
      28
    );

    const econ = this.latestSnapshot.economies[this.myFaction];
    const unitStoneCost = BUILDING_SPECS.wall.costStone;
    let remainingStone = econ.stone;
    let validCount = 0;

    this.wallPreviewCells = rawCells.map((c) => {
      const free = this.canPlaceInSnapshot(c.gx, c.gz, 'wall');
      const canAfford = remainingStone >= unitStoneCost;
      const valid = free && canAfford;
      if (valid) {
        remainingStone -= unitStoneCost;
        validCount++;
      }
      return { gx: c.gx, gz: c.gz, valid };
    });

    this.sceneMgr.updateWallLinePreview(this.wallPreviewCells);
    const hintEl = document.getElementById('build-hint');
    if (hintEl) {
      hintEl.textContent = `${validCount} vallas • Costo: ${validCount * unitStoneCost} Piedra (suelta para construir)`;
    }
  }

  private bindInputEvents(): void {
    const dom = this.sceneMgr.renderer.domElement;

    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    dom.addEventListener('mousedown', (e) => {
      if (!this.inMatch) return;
      this.lastMouseClient = { x: e.clientX, y: e.clientY };

      if (e.button === 0) {
        // Left click in Build Mode: drag-line for Walls (AoE2 style!), single-click for other buildings
        if (this.buildMode === 'wall') {
          const hit = this.sceneMgr.screenToGround(e.clientX, e.clientY);
          if (hit) {
            const cell = worldToGrid(hit.x, hit.z);
            this.wallDragging = true;
            this.wallDragStart = cell;
            this.updateWallDragLine(e.clientX, e.clientY);
          }
          return;
        }

        if (this.buildMode) {
          const hit = this.sceneMgr.screenToGround(e.clientX, e.clientY);
          if (hit) {
            const spec = BUILDING_SPECS[this.buildMode];
            const cell = worldToGrid(
              hit.x - (spec.size - 1) * TILE_SIZE * 0.5,
              hit.z - (spec.size - 1) * TILE_SIZE * 0.5
            );
            if (this.canPlaceInSnapshot(cell.gx, cell.gz, this.buildMode)) {
              this.dispatchCommand({
                type: 'BUILD',
                faction: this.myFaction,
                unitIds: this.selectedUnitIds,
                buildingType: this.buildMode,
                gx: cell.gx,
                gz: cell.gz,
              });
              this.vfx.spawnOrderMarker(hit.x, hit.z, 0x4ef28a);
              this.audio.playOrderClick();
              this.buildMode = null;
              this.sceneMgr.updateGhostPreview(null, 0, 0, false);
            } else {
              this.hud.showToast('Espacio bloqueado: coloca el edificio en terreno libre.');
            }
          }
          return;
        }

        // Start selection drag box
        this.dragging = true;
        this.dragStart = { x: e.clientX, y: e.clientY };
        this.selBoxEl.style.left = `${e.clientX}px`;
        this.selBoxEl.style.top = `${e.clientY}px`;
        this.selBoxEl.style.width = '0px';
        this.selBoxEl.style.height = '0px';
        this.selBoxEl.style.display = 'block';
      } else if (e.button === 2) {
        // Right click cancels build mode or wall drag, or issues contextual RTS order
        if (this.buildMode || this.wallDragging) {
          this.buildMode = null;
          this.wallDragging = false;
          this.wallDragStart = null;
          this.wallPreviewCells = [];
          this.sceneMgr.clearWallLinePreview();
          this.sceneMgr.updateGhostPreview(null, 0, 0, false);
          return;
        }
        this.handleRightClick(e.clientX, e.clientY);
      }
    });

    window.addEventListener('mousemove', (e) => {
      this.lastMouseClient = { x: e.clientX, y: e.clientY };
      if (!this.inMatch) return;

      if (this.wallDragging) {
        this.updateWallDragLine(e.clientX, e.clientY);
        return;
      }

      if (this.dragging) {
        const x = Math.min(this.dragStart.x, e.clientX);
        const y = Math.min(this.dragStart.y, e.clientY);
        const w = Math.abs(e.clientX - this.dragStart.x);
        const h = Math.abs(e.clientY - this.dragStart.y);
        this.selBoxEl.style.left = `${x}px`;
        this.selBoxEl.style.top = `${y}px`;
        this.selBoxEl.style.width = `${w}px`;
        this.selBoxEl.style.height = `${h}px`;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0 && this.wallDragging) {
        this.wallDragging = false;
        this.wallDragStart = null;
        const validCells = this.wallPreviewCells
          .filter((c) => c.valid)
          .map((c) => ({ gx: c.gx, gz: c.gz }));
        this.wallPreviewCells = [];
        this.sceneMgr.clearWallLinePreview();

        if (validCells.length > 0) {
          this.dispatchCommand({
            type: 'BUILD_WALL_LINE',
            faction: this.myFaction,
            unitIds: this.selectedUnitIds,
            cells: validCells,
          });
          const hit = this.sceneMgr.screenToGround(e.clientX, e.clientY);
          if (hit) this.vfx.spawnOrderMarker(hit.x, hit.z, 0x4ef28a);
          this.audio.playOrderClick();
        } else {
          this.hud.showToast('No hay piedra suficiente o el terreno está ocupado.');
        }

        if (!e.shiftKey) {
          this.buildMode = null;
          this.sceneMgr.updateGhostPreview(null, 0, 0, false);
        }
        return;
      }

      if (!this.dragging || e.button !== 0) return;
      this.dragging = false;
      this.selBoxEl.style.display = 'none';

      const dx = Math.abs(e.clientX - this.dragStart.x);
      const dy = Math.abs(e.clientY - this.dragStart.y);
      if (dx < 8 && dy < 8) {
        this.handleSingleLeftClick(e.clientX, e.clientY);
      } else {
        this.handleBoxSelect(
          Math.min(this.dragStart.x, e.clientX),
          Math.min(this.dragStart.y, e.clientY),
          Math.max(this.dragStart.x, e.clientX),
          Math.max(this.dragStart.y, e.clientY)
        );
      }
    });

    window.addEventListener('keydown', (e) => {
      if (!this.inMatch) return;
      if ((document.activeElement as HTMLElement)?.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        if (this.buildMode || this.wallDragging) {
          this.buildMode = null;
          this.wallDragging = false;
          this.wallDragStart = null;
          this.wallPreviewCells = [];
          this.sceneMgr.clearWallLinePreview();
          this.sceneMgr.updateGhostPreview(null, 0, 0, false);
        } else {
          this.selectedUnitIds = [];
          this.selectedBuildingId = null;
        }
      } else if (k === 'h') {
        this.centerOnMyBase();
      } else if (k === 'f') {
        this.toggleFog();
      } else if (k === 'm') {
        this.toggleMusic();
      }
    });
  }

  private pickBuildingAt(
    clientX: number,
    clientY: number,
    groundHit: THREE.Vector3 | null,
    onlyFaction?: Faction
  ) {
    // 1. Accurate 3D mesh raycast (handles clicking tall roofs/tents in isometric view!)
    const ndc = new THREE.Vector2(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1
    );
    this.sceneMgr.raycaster.setFromCamera(ndc, this.sceneMgr.camera);
    for (const b of this.latestSnapshot.buildings) {
      if (onlyFaction && b.faction !== onlyFaction) continue;
      const rig = this.buildingRigs.get(b.id);
      if (!rig || !rig.root.visible) continue;
      if (this.sceneMgr.raycaster.intersectObject(rig.structureGroup, true).length > 0) {
        return b;
      }
    }

    // 2. Fallback: ground footprint check
    if (groundHit) {
      for (const b of this.latestSnapshot.buildings) {
        if (onlyFaction && b.faction !== onlyFaction) continue;
        const rad = b.size * TILE_SIZE * 0.58;
        if (Math.abs(groundHit.x - b.x) <= rad && Math.abs(groundHit.z - b.z) <= rad) {
          return b;
        }
      }
    }
    return null;
  }

  private handleSingleLeftClick(clientX: number, clientY: number): void {
    const hit = this.sceneMgr.screenToGround(clientX, clientY);

    // 1. Check own units close to click point (using screen-space distance for effortless isometric clicking!)
    let bestUnitId: number | null = null;
    let bestScreenDist = 34;
    for (const u of this.latestSnapshot.units) {
      if (u.faction !== this.myFaction || u.state === 'dead') continue;
      const sc = this.sceneMgr.worldToScreen(new THREE.Vector3(u.x, 1.0, u.z));
      const d = Math.hypot(sc.x - clientX, sc.y - clientY);
      if (d < bestScreenDist) {
        bestScreenDist = d;
        bestUnitId = u.id;
      }
    }

    if (bestUnitId !== null) {
      this.selectedUnitIds = [bestUnitId];
      this.selectedBuildingId = null;
      this.audio.playOrderClick();
      return;
    }

    // 2. Check own buildings (3D mesh raycast + footprint fallback)
    const pickedBld = this.pickBuildingAt(clientX, clientY, hit, this.myFaction);
    if (pickedBld) {
      this.selectedUnitIds = [];
      this.selectedBuildingId = pickedBld.id;
      this.audio.playOrderClick();
      return;
    }

    // Clicked empty ground -> deselect
    this.selectedUnitIds = [];
    this.selectedBuildingId = null;
  }

  private handleBoxSelect(minX: number, minY: number, maxX: number, maxY: number): void {
    const picked: number[] = [];
    for (const u of this.latestSnapshot.units) {
      if (u.faction !== this.myFaction || u.state === 'dead') continue;
      const sc = this.sceneMgr.worldToScreen(new THREE.Vector3(u.x, 1.0, u.z));
      if (sc.x >= minX && sc.x <= maxX && sc.y >= minY && sc.y <= maxY) {
        picked.push(u.id);
      }
    }
    this.selectedUnitIds = picked;
    if (picked.length > 0) {
      this.selectedBuildingId = null;
      this.audio.playOrderClick();
    }
  }

  private handleRightClick(clientX: number, clientY: number): void {
    if (this.selectedUnitIds.length === 0) return;
    const hit = this.sceneMgr.screenToGround(clientX, clientY);
    if (!hit) return;

    const mySelectedUnits = this.latestSnapshot.units.filter(
      (u) => this.selectedUnitIds.includes(u.id) && u.state !== 'dead'
    );
    const hasWorker = mySelectedUnits.some((u) => u.type === 'worker');

    // 1. Enemy unit target?
    let bestEnemyId: number | null = null;
    let bestEnemyDist = 36;
    for (const u of this.latestSnapshot.units) {
      if (u.faction === this.myFaction || u.state === 'dead') continue;
      if (!this.isWorldVisible(u.x, u.z)) continue;
      const sc = this.sceneMgr.worldToScreen(new THREE.Vector3(u.x, 1.0, u.z));
      const d = Math.hypot(sc.x - clientX, sc.y - clientY);
      if (d < bestEnemyDist) {
        bestEnemyDist = d;
        bestEnemyId = u.id;
      }
    }
    if (bestEnemyId !== null) {
      const target = this.latestSnapshot.units.find((u) => u.id === bestEnemyId)!;
      this.dispatchCommand({
        type: 'ATTACK_UNIT',
        faction: this.myFaction,
        unitIds: this.selectedUnitIds,
        targetId: bestEnemyId,
      });
      this.vfx.spawnOrderMarker(target.x, target.z, 0xff453a);
      this.audio.playOrderClick();
      return;
    }

    // 2. Building target (Enemy = Attack, Own damaged/unbuilt + worker = Repair/Build)?
    const targetBld = this.pickBuildingAt(clientX, clientY, hit);
    if (targetBld) {
      if (targetBld.faction !== this.myFaction && this.isWorldVisible(targetBld.x, targetBld.z)) {
        this.dispatchCommand({
          type: 'ATTACK_BUILDING',
          faction: this.myFaction,
          unitIds: this.selectedUnitIds,
          targetId: targetBld.id,
        });
        this.vfx.spawnOrderMarker(targetBld.x, targetBld.z, 0xff453a);
        this.audio.playOrderClick();
        return;
      } else if (
        targetBld.faction === this.myFaction &&
        hasWorker &&
        (!targetBld.built || targetBld.hp < targetBld.maxHp)
      ) {
        this.dispatchCommand({
          type: 'REPAIR_BUILD',
          faction: this.myFaction,
          unitIds: this.selectedUnitIds,
          buildingId: targetBld.id,
        });
        this.vfx.spawnOrderMarker(targetBld.x, targetBld.z, 0x61b5ff);
        this.audio.playOrderClick();
        return;
      }
    }

    // 3. Resource mine target (Gold / Stone)?
    if (hasWorker) {
      for (const r of this.latestSnapshot.resources) {
        if (Math.hypot(hit.x - r.x, hit.z - r.z) <= 2.6) {
          this.dispatchCommand({
            type: 'GATHER',
            faction: this.myFaction,
            unitIds: this.selectedUnitIds,
            resourceId: r.id,
          });
          this.vfx.spawnOrderMarker(r.x, r.z, 0xf5c542);
          this.audio.playOrderClick();
          return;
        }
      }
    }

    // 4. Default: Move in formation
    this.dispatchCommand({
      type: 'MOVE',
      faction: this.myFaction,
      unitIds: this.selectedUnitIds,
      x: hit.x,
      z: hit.z,
    });
    this.vfx.spawnOrderMarker(hit.x, hit.z, 0x4ef28a);
    this.audio.playOrderClick();
  }

  private isWorldVisible(wx: number, wz: number): boolean {
    if (!this.vfx.fogEnabled || !this.inMatch) return true;
    const c = worldToGrid(wx, wz);
    return this.visibleGrid[c.gz * MAP_GRID + c.gx] > 0;
  }

  private processVFX(snap: GameSnapshot): void {
    for (const ev of snap.vfxEvents) {
      if (this.processedVfxIds.has(ev.id)) continue;
      this.processedVfxIds.add(ev.id);
      if (this.processedVfxIds.size > 400) {
        // Keep bounded memory
        const first = this.processedVfxIds.values().next().value;
        if (first !== undefined) this.processedVfxIds.delete(first);
      }

      if (!this.isWorldVisible(ev.x, ev.z)) continue;
      this.vfx.handleEvent(ev);

      if (ev.type === 'slash') this.audio.playSlash(ev.faction);
      else if (ev.type === 'siege_ram') this.audio.playSiegeRam();
      else if (ev.type === 'pistol') this.audio.playPistol();
      else if (ev.type === 'molotov_impact') this.audio.playMolotovImpact();
      else if (ev.type === 'mine_spark') this.audio.playMineClink();
      else if (ev.type === 'build_dust') this.audio.playBuildHammer();
      else if (ev.type === 'build_complete' && ev.faction === this.myFaction)
        this.audio.playBuildComplete();
      else if (ev.type === 'unit_trained' && ev.faction === this.myFaction)
        this.audio.playUnitTrained();
      else if (ev.type === 'dropoff' && ev.faction === this.myFaction) this.audio.playDropoff();
      else if (ev.type === 'tier_up') this.audio.playAgeUp();
      else if (ev.type === 'death') this.audio.playDeath();
    }
  }

  private syncVisualsFromSnapshot(snap: GameSnapshot, dt: number): void {
    // 1. Vision & Fog of War Shader Update
    if (this.inMatch) {
      computeVisionGrid(snap, this.myFaction, this.exploredGrid, this.visibleGrid);
      this.vfx.updateFogTexture(this.exploredGrid, this.visibleGrid);
    }

    // 2. Sync Resources (Gold Mines & Stone Quarries)
    const aliveRes = new Set<number>();
    for (const r of snap.resources) {
      aliveRes.add(r.id);
      let mesh = this.resourceMeshes.get(r.id);
      if (!mesh) {
        mesh = createResourceNodeMesh(r.kind);
        mesh.position.set(r.x, 0, r.z);
        this.sceneMgr.scene.add(mesh);
        this.resourceMeshes.set(r.id, mesh);
      }
      const scale = 0.55 + 0.45 * (r.amount / r.maxAmount);
      mesh.scale.setScalar(scale);
    }
    for (const [id, mesh] of this.resourceMeshes.entries()) {
      if (!aliveRes.has(id)) {
        this.sceneMgr.scene.remove(mesh);
        this.resourceMeshes.delete(id);
      }
    }

    // 3. Sync Buildings (including seamless 4-way Wall connections & animated Gates!)
    const wallLikeSet = new Set<string>();
    for (const b of snap.buildings) {
      if (b.type === 'wall' || b.type === 'gate') {
        wallLikeSet.add(`${b.gx},${b.gz}`);
      }
    }

    const aliveBlds = new Set<number>();
    for (const b of snap.buildings) {
      aliveBlds.add(b.id);
      let rig = this.buildingRigs.get(b.id);
      if (!rig) {
        rig = createBuildingRig(b.faction, b.type, b.size);
        rig.root.position.set(b.x, 0, b.z);
        this.sceneMgr.scene.add(rig.root);
        this.buildingRigs.set(b.id, rig);
      }
      const vis = b.faction === this.myFaction || this.isWorldVisible(b.x, b.z);
      rig.root.visible = vis;
      rig.selectionRing.visible = this.selectedBuildingId === b.id;

      if (vis) {
        // Seamless 4-way connections for walls (ZERO gaps in any direction!)
        if (b.type === 'wall' && rig.wallConnN && rig.wallConnS && rig.wallConnE && rig.wallConnW) {
          const hasN = wallLikeSet.has(`${b.gx},${b.gz - 1}`);
          const hasS = wallLikeSet.has(`${b.gx},${b.gz + 1}`);
          const hasE = wallLikeSet.has(`${b.gx + 1},${b.gz}`);
          const hasW = wallLikeSet.has(`${b.gx - 1},${b.gz}`);
          const anyNeighbor = hasN || hasS || hasE || hasW;
          rig.wallConnN.visible = anyNeighbor ? hasN : false;
          rig.wallConnS.visible = anyNeighbor ? hasS : false;
          rig.wallConnE.visible = anyNeighbor ? hasE : true;
          rig.wallConnW.visible = anyNeighbor ? hasW : true;
        }

        // Auto-orient Gate along wall line & lift/swing open when allied troops approach!
        let gateOpen = false;
        if (b.type === 'gate') {
          const hasNS =
            wallLikeSet.has(`${b.gx},${b.gz - 1}`) || wallLikeSet.has(`${b.gx},${b.gz + 1}`);
          const hasEW =
            wallLikeSet.has(`${b.gx - 1},${b.gz}`) || wallLikeSet.has(`${b.gx + 1},${b.gz}`);
          rig.structureGroup.rotation.y = hasNS && !hasEW ? Math.PI / 2 : 0;

          if (b.built) {
            gateOpen = snap.units.some(
              (u) =>
                u.faction === b.faction &&
                u.state !== 'dead' &&
                Math.hypot(u.x - b.x, u.z - b.z) <= 4.4
            );
          }
        }

        animateBuildingRig(rig, b, this.globalTime, this.sceneMgr.camera.quaternion, gateOpen);
      }
    }
    for (const [id, rig] of this.buildingRigs.entries()) {
      if (!aliveBlds.has(id)) {
        this.sceneMgr.scene.remove(rig.root);
        this.buildingRigs.delete(id);
        if (this.selectedBuildingId === id) this.selectedBuildingId = null;
      }
    }

    // 4. Sync Units
    const aliveUnits = new Set<number>();
    for (const u of snap.units) {
      aliveUnits.add(u.id);
      let rig = this.unitRigs.get(u.id);
      if (!rig) {
        rig = createUnitRig(u.faction, u.type);
        rig.root.position.set(u.x, 0, u.z);
        rig.modelRoot.rotation.y = u.rotY;
        this.sceneMgr.scene.add(rig.root);
        this.unitRigs.set(u.id, rig);
      }
      const vis = u.faction === this.myFaction || this.isWorldVisible(u.x, u.z);
      rig.root.visible = vis;
      rig.selectionRing.visible = u.state !== 'dead' && this.selectedUnitIds.includes(u.id);
      if (vis) {
        animateUnitRig(rig, u, dt, this.globalTime, this.sceneMgr.camera.quaternion);
      }
    }
    for (const [id, rig] of this.unitRigs.entries()) {
      if (!aliveUnits.has(id)) {
        this.sceneMgr.scene.remove(rig.root);
        this.unitRigs.delete(id);
      }
    }

    // Prune dead units from active selection
    if (this.selectedUnitIds.length > 0) {
      const aliveOwned = new Set(
        snap.units
          .filter((u) => u.faction === this.myFaction && u.state !== 'dead')
          .map((u) => u.id)
      );
      this.selectedUnitIds = this.selectedUnitIds.filter((id) => aliveOwned.has(id));
    }

    // 5. Sync Projectiles & Molotov Fire Pools
    this.vfx.syncProjectiles(snap.projectiles);
    this.vfx.syncFireZones(snap.fireZones, this.globalTime);
  }

  private loop = (now: number): void => {
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    this.globalTime += dt;

    if (this.inMatch) {
      this.sceneMgr.updateCamera(dt);

      // Authoritative simulation runs on Offline & Host
      if (this.role !== 'client') {
        this.simAccumulator += dt;
        let stepped = false;
        while (this.simAccumulator >= SIM_DT) {
          this.simAccumulator -= SIM_DT;
          this.bot?.update(this.sim, SIM_DT);
          this.sim.step(SIM_DT);
          stepped = true;
        }
        if (stepped) {
          this.latestSnapshot = this.sim.toSnapshot(true);
          this.processVFX(this.latestSnapshot);
          if (this.role === 'host') {
            this.net.sendSnapshot(this.latestSnapshot);
          }
        }
      }

      // Ghost building placement cursor update
      if (this.buildMode && !this.wallDragging) {
        const hit = this.sceneMgr.screenToGround(this.lastMouseClient.x, this.lastMouseClient.y);
        if (hit) {
          const spec = BUILDING_SPECS[this.buildMode];
          const cell = worldToGrid(
            hit.x - (spec.size - 1) * TILE_SIZE * 0.5,
            hit.z - (spec.size - 1) * TILE_SIZE * 0.5
          );
          const valid = this.canPlaceInSnapshot(cell.gx, cell.gz, this.buildMode);
          this.sceneMgr.updateGhostPreview(this.buildMode, cell.gx, cell.gz, valid);
        }
      }

      this.syncVisualsFromSnapshot(this.latestSnapshot, dt);
      this.updateContextualCursor();
      this.vfx.update(dt);

      this.hud.update(
        this.latestSnapshot,
        this.myFaction,
        this.selectedUnitIds,
        this.selectedBuildingId,
        this.buildMode
      );

      this.minimap.render(
        this.latestSnapshot,
        this.myFaction,
        this.sceneMgr.target.x,
        this.sceneMgr.target.z,
        this.exploredGrid,
        this.visibleGrid,
        this.vfx.fogEnabled
      );

      if (this.latestSnapshot.winner && !this.gameOverShown) {
        this.gameOverShown = true;
        this.audio.playGameOver(this.latestSnapshot.winner === this.myFaction);
        this.hud.showGameOver(this.latestSnapshot.winner, this.myFaction);
      }
    } else {
      // Gentle scenic showcase pan behind Lobby overlay
      const rx = Math.cos(this.globalTime * 0.14) * 28;
      const rz = Math.sin(this.globalTime * 0.14) * 28;
      this.sceneMgr.centerOn(rx, rz);
      this.syncVisualsFromSnapshot(this.latestSnapshot, dt);
    }

    this.sceneMgr.render();
    requestAnimationFrame(this.loop);
  };
}

new RTSApp();
