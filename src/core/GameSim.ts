import {
  BUILDING_SPECS,
  BuildingType,
  Faction,
  MAP_GRID,
  MAP_WORLD_SIZE,
  MAX_POP_CAP,
  ResourceKind,
  TIER_SPECS,
  TILE_SIZE,
  UNIT_SPECS,
  UnitState,
  UnitType,
  getPerimeterTreeCells,
  gridToWorld,
  worldToGrid,
} from './Config';
import {
  BLOCK_ALL,
  BLOCK_NONE,
  BLOCK_POLICE,
  BLOCK_REBELS,
  Pathfinding,
  Point2D,
} from './Pathfinding';
import {
  BuildingSnapshot,
  FireZoneSnapshot,
  GameCommand,
  GameSnapshot,
  PlayerEconomy,
  ProjectileSnapshot,
  ResourceSnapshot,
  UnitSnapshot,
  VFXEvent,
} from '../net/Protocol';

export interface SimUnit {
  id: number;
  faction: Faction;
  type: UnitType;
  x: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  state: UnitState;
  targetUnitId: number | null;
  targetBuildingId: number | null;
  targetResourceId: number | null;
  carryType: ResourceKind | null;
  carryAmount: number;
  attackCooldown: number;
  gatherTimer: number;
  attackAnim: number;
  hitFlash: number;
  deathTimer: number;
  path: Point2D[];
  repathTimer: number;
  moveTarget: Point2D | null;
}

export interface SimBuilding {
  id: number;
  faction: Faction;
  type: BuildingType;
  gx: number;
  gz: number;
  size: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  built: boolean;
  buildProgress: number;
  trainQueue: UnitType[];
  trainTimer: number;
  rallyX: number;
  rallyZ: number;
  tier: 1 | 2 | 3;
  upgradingToTier: 2 | 3 | null;
  upgradeTimer: number;
}

export interface SimResource {
  id: number;
  kind: ResourceKind;
  gx: number;
  gz: number;
  x: number;
  z: number;
  amount: number;
  maxAmount: number;
}

export interface SimProjectile {
  id: number;
  faction: Faction;
  kind: 'pistol' | 'molotov';
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  x: number;
  y: number;
  z: number;
  progress: number;
  duration: number;
  damage: number;
  aoeRadius: number;
  targetUnitId: number | null;
  targetBuildingId: number | null;
}

export interface SimFireZone {
  id: number;
  faction: Faction;
  x: number;
  z: number;
  radius: number;
  remaining: number;
  tickTimer: number;
}

export class GameSim {
  public tick = 0;
  public elapsed = 0;
  public winner: Faction | null = null;

  public economies: Record<Faction, PlayerEconomy> = {
    police: { gold: 220, stone: 220, pop: 0, popMax: 10, hasTech: false, tier: 1 },
    rebels: { gold: 220, stone: 220, pop: 0, popMax: 10, hasTech: false, tier: 1 },
  };

  public units: SimUnit[] = [];
  public buildings: SimBuilding[] = [];
  public resources: SimResource[] = [];
  public projectiles: SimProjectile[] = [];
  public fireZones: SimFireZone[] = [];
  public pendingVFX: VFXEvent[] = [];

  public pathfinding = new Pathfinding();
  private nextId = 1;
  private nextVfxId = 1;

  public onFeedback?: (faction: Faction, message: string) => void;

  constructor() {
    this.reset();
  }

  public reset(): void {
    this.tick = 0;
    this.elapsed = 0;
    this.winner = null;
    this.nextId = 1;
    this.nextVfxId = 1;
    this.units = [];
    this.buildings = [];
    this.resources = [];
    this.projectiles = [];
    this.fireZones = [];
    this.pendingVFX = [];
    this.pathfinding.clear();

    // Mark every perimeter forest tree tile as solid BLOCK_ALL (exact same hitbox as a wall!)
    for (const tc of getPerimeterTreeCells()) {
      this.pathfinding.setFootprint(tc.gx, tc.gz, 1, BLOCK_ALL);
    }

    this.economies = {
      police: { gold: 220, stone: 220, pop: 0, popMax: 10, hasTech: false, tier: 1 },
      rebels: { gold: 220, stone: 220, pop: 0, popMax: 10, hasTech: false, tier: 1 },
    };

    // Main Bases (Symmetric corners)
    const policeBase = this.createBuilding('police', 'base', 7, 7, true);
    const rebelsBase = this.createBuilding('rebels', 'base', 53, 53, true);

    // 3 starting workers each
    for (let i = 0; i < 3; i++) {
      this.createUnit('police', 'worker', policeBase.x + 5.2 + i * 1.9, policeBase.z + 5.2);
      this.createUnit('rebels', 'worker', rebelsBase.x - 5.2 - i * 1.9, rebelsBase.z - 5.2);
    }

    // Symmetrical Gold Mines and Stone Quarries (Generous capacities for long Tier 3 battles!)
    // Police home mines
    this.createResource('gold', 3, 15, 2200);
    this.createResource('gold', 15, 3, 2200);
    this.createResource('stone', 15, 13, 2400);
    this.createResource('stone', 5, 22, 2400);
    this.createResource('stone', 22, 5, 2400);

    // Rebels home mines (exact mirror)
    this.createResource('gold', 59, 47, 2200);
    this.createResource('gold', 47, 59, 2200);
    this.createResource('stone', 47, 49, 2400);
    this.createResource('stone', 57, 40, 2400);
    this.createResource('stone', 40, 57, 2400);

    // Natural expansion Stone Quarries (ideal spots for Resource Depots!)
    this.createResource('stone', 11, 31, 2600);
    this.createResource('stone', 31, 11, 2600);
    this.createResource('stone', 51, 31, 2600);
    this.createResource('stone', 31, 51, 2600);

    // Contested center rich Gold Mines & Stone Quarries
    this.createResource('gold', 27, 35, 3400);
    this.createResource('gold', 35, 27, 3400);
    this.createResource('gold', 18, 44, 2600);
    this.createResource('gold', 44, 18, 2600);
    this.createResource('stone', 22, 26, 2800);
    this.createResource('stone', 40, 36, 2800);
    this.createResource('stone', 25, 39, 3000);
    this.createResource('stone', 37, 23, 3000);

    // Far neutral corner Stone Quarries (NE & SW)
    this.createResource('stone', 53, 8, 2800);
    this.createResource('stone', 9, 54, 2800);

    this.recomputeStats();
  }

  private createResource(kind: ResourceKind, gx: number, gz: number, amount: number): SimResource {
    const pos = gridToWorld(gx, gz, 2);
    const node: SimResource = {
      id: this.nextId++,
      kind,
      gx,
      gz,
      x: pos.x,
      z: pos.z,
      amount,
      maxAmount: amount,
    };
    this.resources.push(node);
    this.pathfinding.setFootprint(gx, gz, 2, BLOCK_ALL);
    return node;
  }

  private createBuilding(
    faction: Faction,
    type: BuildingType,
    gx: number,
    gz: number,
    built: boolean
  ): SimBuilding {
    const spec = BUILDING_SPECS[type];
    const pos = gridToWorld(gx, gz, spec.size);
    const dir = faction === 'police' ? 1 : -1;
    const b: SimBuilding = {
      id: this.nextId++,
      faction,
      type,
      gx,
      gz,
      size: spec.size,
      x: pos.x,
      z: pos.z,
      hp: built ? spec.maxHp : Math.max(40, Math.floor(spec.maxHp * 0.15)),
      maxHp: spec.maxHp,
      built,
      buildProgress: built ? 1 : 0.1,
      trainQueue: [],
      trainTimer: 0,
      rallyX: pos.x + dir * (spec.size * TILE_SIZE * 0.65 + 2.8),
      rallyZ: pos.z + dir * (spec.size * TILE_SIZE * 0.65 + 2.8),
      tier: 1,
      upgradingToTier: null,
      upgradeTimer: 0,
    };
    this.buildings.push(b);
    // Gate allows OWN faction to pass freely while blocking ENEMY faction!
    const mask =
      type === 'gate' ? (faction === 'police' ? BLOCK_REBELS : BLOCK_POLICE) : BLOCK_ALL;
    this.pathfinding.setFootprint(gx, gz, spec.size, mask);
    this.handleTerrainChange();
    return b;
  }

  /**
   * Called whenever walls/gates/buildings are placed so units never get stuck inside
   * newly placed walls and immediately reroute through allied Gates!
   */
  private handleTerrainChange(): void {
    for (const u of this.units) {
      if (u.state === 'dead') continue;
      // 1. Eject unit gently if a wall/building was placed right under its feet
      const curCell = worldToGrid(u.x, u.z);
      if (this.pathfinding.isBlockedFor(curCell.gx, curCell.gz, u.faction)) {
        const free = this.pathfinding.findNearestWalkable(curCell.gx, curCell.gz, u.faction, 8);
        const wpos = gridToWorld(free.gx, free.gz, 1);
        u.x = wpos.x;
        u.z = wpos.z;
      }
      // 2. If its current cached path crosses a newly blocked tile, force immediate repath!
      if (u.path.length > 0) {
        const pathBlocked = u.path.some((wp) => {
          const c = worldToGrid(wp.x, wp.z);
          return this.pathfinding.isBlockedFor(c.gx, c.gz, u.faction);
        });
        if (pathBlocked) {
          u.path = [];
          u.repathTimer = 0;
        }
      }
    }
  }

  private createUnit(faction: Faction, type: UnitType, x: number, z: number): SimUnit {
    const spec = UNIT_SPECS[type];
    const tierSpec = TIER_SPECS[this.economies[faction].tier];
    const scaledMaxHp = Math.round(spec.maxHp * tierSpec.unitHpMult);
    const u: SimUnit = {
      id: this.nextId++,
      faction,
      type,
      x,
      z,
      rotY: faction === 'police' ? Math.PI * 0.25 : -Math.PI * 0.75,
      hp: scaledMaxHp,
      maxHp: scaledMaxHp,
      state: 'idle',
      targetUnitId: null,
      targetBuildingId: null,
      targetResourceId: null,
      carryType: null,
      carryAmount: 0,
      attackCooldown: 0,
      gatherTimer: 0,
      attackAnim: 0,
      hitFlash: 0,
      deathTimer: 0,
      path: [],
      repathTimer: 0,
      moveTarget: null,
    };
    this.units.push(u);
    return u;
  }

  public emitVFX(ev: Omit<VFXEvent, 'id'>): void {
    this.pendingVFX.push({ ...ev, id: this.nextVfxId++ });
  }

  public recomputeStats(): void {
    for (const f of ['police', 'rebels'] as Faction[]) {
      const econ = this.economies[f];
      let aliveUnits = 0;
      for (const u of this.units) {
        if (u.faction === f && u.state !== 'dead') aliveUnits++;
      }
      let popMax = 0;
      let hasTech = false;
      for (const b of this.buildings) {
        if (b.faction === f && b.built) {
          popMax += BUILDING_SPECS[b.type].popBonus;
          if (b.type === 'tech') hasTech = true;
        }
      }
      econ.pop = aliveUnits;
      econ.popMax = Math.min(MAX_POP_CAP, Math.max(10, popMax));
      econ.hasTech = hasTech;
    }
  }

  public executeCommand(cmd: GameCommand): void {
    if (this.winner) return;

    if (cmd.type === 'MOVE') {
      const units = this.getOwnedAliveUnits(cmd.faction, cmd.unitIds);
      const count = units.length;
      const cols = Math.ceil(Math.sqrt(count));
      units.forEach((u, idx) => {
        const row = Math.floor(idx / cols);
        const col = idx % cols;
        const offsetX = (col - (cols - 1) * 0.5) * 1.9;
        const offsetZ = (row - (Math.ceil(count / cols) - 1) * 0.5) * 1.9;
        const tx = Math.max(-MAP_WORLD_SIZE * 0.48, Math.min(MAP_WORLD_SIZE * 0.48, cmd.x + offsetX));
        const tz = Math.max(-MAP_WORLD_SIZE * 0.48, Math.min(MAP_WORLD_SIZE * 0.48, cmd.z + offsetZ));
        this.clearTargets(u);
        u.moveTarget = { x: tx, z: tz };
        u.path = this.pathfinding.findPathWorld(u.x, u.z, tx, tz, u.faction);
        u.state = 'walk';
      });
      return;
    }

    if (cmd.type === 'ATTACK_UNIT') {
      const target = this.units.find((u) => u.id === cmd.targetId && u.state !== 'dead');
      if (!target || target.faction === cmd.faction) return;
      const owned = this.getOwnedAliveUnits(cmd.faction, cmd.unitIds);
      let assigned = 0;
      for (const u of owned) {
        if (UNIT_SPECS[u.type].buildingsOnly) continue; // Siege rams only damage structures!
        this.clearTargets(u);
        u.targetUnitId = target.id;
        u.path = this.pathfinding.findPathWorld(u.x, u.z, target.x, target.z, u.faction);
        u.state = 'attack';
        assigned++;
      }
      if (assigned === 0 && owned.length > 0) {
        this.onFeedback?.(
          cmd.faction,
          'Las unidades de asedio (Tanqueta / Ariete) solo atacan estructuras, vallas y puertas.'
        );
      }
      return;
    }

    if (cmd.type === 'ATTACK_BUILDING') {
      const target = this.buildings.find((b) => b.id === cmd.targetId);
      if (!target || target.faction === cmd.faction) return;
      for (const u of this.getOwnedAliveUnits(cmd.faction, cmd.unitIds)) {
        this.clearTargets(u);
        u.targetBuildingId = target.id;
        u.path = this.pathfinding.findPathToFootprint(
          u.x,
          u.z,
          target.gx,
          target.gz,
          target.size,
          u.faction
        );
        u.state = 'attack';
      }
      return;
    }

    if (cmd.type === 'GATHER') {
      const res = this.resources.find((r) => r.id === cmd.resourceId && r.amount > 0);
      if (!res) return;
      for (const u of this.getOwnedAliveUnits(cmd.faction, cmd.unitIds)) {
        if (u.type !== 'worker') continue;
        this.clearTargets(u);
        u.targetResourceId = res.id;
        u.state = 'gather';
        u.path = this.pathToBestResourceSlot(u, res);
      }
      return;
    }

    if (cmd.type === 'BUILD') {
      const spec = BUILDING_SPECS[cmd.buildingType];
      if (!spec || cmd.buildingType === 'base') return;
      const econ = this.economies[cmd.faction];

      // Allow placing a Gate directly on top of an existing allied Wall (AoE2 style conversion!)
      let replacingWallIdx = -1;
      if (cmd.buildingType === 'gate') {
        replacingWallIdx = this.buildings.findIndex(
          (b) =>
            b.faction === cmd.faction &&
            b.type === 'wall' &&
            b.gx === cmd.gx &&
            b.gz === cmd.gz
        );
      }

      const stoneCost =
        replacingWallIdx !== -1 ? Math.max(0, spec.costStone - 15) : spec.costStone;

      if (econ.gold < spec.costGold || econ.stone < stoneCost) {
        this.onFeedback?.(cmd.faction, 'Recursos insuficientes para construir.');
        return;
      }

      if (replacingWallIdx === -1 && !this.pathfinding.canPlace(cmd.gx, cmd.gz, spec.size)) {
        this.onFeedback?.(cmd.faction, 'Terreno bloqueado: elige otro espacio libre.');
        return;
      }

      if (replacingWallIdx !== -1) {
        const oldWall = this.buildings[replacingWallIdx];
        this.pathfinding.setFootprint(oldWall.gx, oldWall.gz, oldWall.size, BLOCK_NONE);
        this.buildings.splice(replacingWallIdx, 1);
      }

      econ.gold -= spec.costGold;
      econ.stone -= stoneCost;
      const building = this.createBuilding(cmd.faction, cmd.buildingType, cmd.gx, cmd.gz, false);

      let workers = this.getOwnedAliveUnits(cmd.faction, cmd.unitIds).filter(
        (u) => u.type === 'worker'
      );
      if (workers.length === 0) {
        const allWorkers = this.units
          .filter((u) => u.faction === cmd.faction && u.type === 'worker' && u.state !== 'dead')
          .sort(
            (a, b) =>
              distSq(a.x, a.z, building.x, building.z) - distSq(b.x, b.z, building.x, building.z)
          );
        if (allWorkers.length > 0) workers = [allWorkers[0]];
      }
      for (const w of workers) {
        this.clearTargets(w);
        w.targetBuildingId = building.id;
        w.path = this.pathfinding.findPathToFootprint(
          w.x,
          w.z,
          building.gx,
          building.gz,
          building.size,
          w.faction
        );
        w.state = 'build';
      }
      return;
    }

    if (cmd.type === 'BUILD_WALL_LINE') {
      const spec = BUILDING_SPECS.wall;
      const econ = this.economies[cmd.faction];
      const placed: SimBuilding[] = [];

      for (const cell of cmd.cells) {
        if (econ.stone < spec.costStone || econ.gold < spec.costGold) break;
        if (!this.pathfinding.canPlace(cell.gx, cell.gz, 1)) continue;
        econ.gold -= spec.costGold;
        econ.stone -= spec.costStone;
        placed.push(this.createBuilding(cmd.faction, 'wall', cell.gx, cell.gz, false));
      }

      if (placed.length === 0) {
        this.onFeedback?.(cmd.faction, 'No se pudo colocar vallas (piedra insuficiente o terreno ocupado).');
        return;
      }

      let workers = this.getOwnedAliveUnits(cmd.faction, cmd.unitIds).filter(
        (u) => u.type === 'worker'
      );
      if (workers.length === 0) {
        const first = placed[0];
        const allWorkers = this.units
          .filter((u) => u.faction === cmd.faction && u.type === 'worker' && u.state !== 'dead')
          .sort((a, b) => distSq(a.x, a.z, first.x, first.z) - distSq(b.x, b.z, first.x, first.z));
        if (allWorkers.length > 0) workers = [allWorkers[0]];
      }

      // Spread workers across the start/end of the wall line so they build super fast!
      workers.forEach((w, idx) => {
        const targetBld = placed[Math.min(placed.length - 1, idx % placed.length)];
        this.clearTargets(w);
        w.targetBuildingId = targetBld.id;
        w.path = this.pathfinding.findPathToFootprint(
          w.x,
          w.z,
          targetBld.gx,
          targetBld.gz,
          targetBld.size,
          w.faction
        );
        w.state = 'build';
      });
      return;
    }

    if (cmd.type === 'REPAIR_BUILD') {
      const building = this.buildings.find((b) => b.id === cmd.buildingId && b.faction === cmd.faction);
      if (!building || (building.built && building.hp >= building.maxHp)) return;
      for (const u of this.getOwnedAliveUnits(cmd.faction, cmd.unitIds)) {
        if (u.type !== 'worker') continue;
        this.clearTargets(u);
        u.targetBuildingId = building.id;
        u.path = this.pathfinding.findPathToFootprint(
          u.x,
          u.z,
          building.gx,
          building.gz,
          building.size,
          u.faction
        );
        u.state = 'build';
      }
      return;
    }

    if (cmd.type === 'TRAIN') {
      const building = this.buildings.find(
        (b) => b.id === cmd.buildingId && b.faction === cmd.faction && b.built
      );
      if (!building) return;
      const bSpec = BUILDING_SPECS[building.type];
      if (!bSpec.trainable.includes(cmd.unitType)) return;

      const uSpec = UNIT_SPECS[cmd.unitType];
      const econ = this.economies[cmd.faction];
      if (uSpec.requiresTier && econ.tier < uSpec.requiresTier) {
        this.onFeedback?.(
          cmd.faction,
          `Mejora tu Base a Tier ${uSpec.requiresTier} para desbloquear ${uSpec.names[cmd.faction]}.`
        );
        return;
      }
      if (uSpec.requiresTech && !econ.hasTech && econ.tier < 2) {
        this.onFeedback?.(
          cmd.faction,
          cmd.faction === 'police'
            ? 'Mejora tu Base a Tier 2 o construye la Armería para Policía Pistola.'
            : 'Mejora tu Base a Tier 2 o construye la Caleta para Capucho Molotov.'
        );
        return;
      }

      const queuedPop = this.buildings
        .filter((b) => b.faction === cmd.faction)
        .reduce((acc, b) => acc + b.trainQueue.length, 0);

      if (econ.pop + queuedPop >= econ.popMax) {
        this.onFeedback?.(cmd.faction, 'Límite de población alcanzado. Construye más edificios.');
        return;
      }
      if (building.trainQueue.length >= 5) return;
      if (econ.gold < uSpec.costGold || econ.stone < uSpec.costStone) {
        this.onFeedback?.(cmd.faction, 'Oro o Piedra insuficientes.');
        return;
      }

      econ.gold -= uSpec.costGold;
      econ.stone -= uSpec.costStone;
      building.trainQueue.push(cmd.unitType);
      return;
    }

    if (cmd.type === 'UPGRADE_BASE') {
      const base = this.buildings.find(
        (b) => b.id === cmd.buildingId && b.faction === cmd.faction && b.type === 'base' && b.built
      );
      if (!base) return;
      const econ = this.economies[cmd.faction];
      if (econ.tier >= 3) {
        this.onFeedback?.(cmd.faction, 'Tu base ya está en el nivel máximo (Tier 3).');
        return;
      }
      if (base.upgradingToTier !== null) {
        this.onFeedback?.(cmd.faction, 'Ya se está mejorando la base.');
        return;
      }
      const nextTier = (econ.tier + 1) as 2 | 3;
      const tSpec = TIER_SPECS[nextTier];
      if (econ.gold < tSpec.costGold || econ.stone < tSpec.costStone) {
        this.onFeedback?.(
          cmd.faction,
          `Necesitas ${tSpec.costGold} Oro y ${tSpec.costStone} Piedra para subir a Tier ${nextTier}.`
        );
        return;
      }
      econ.gold -= tSpec.costGold;
      econ.stone -= tSpec.costStone;
      base.upgradingToTier = nextTier;
      base.upgradeTimer = 0;
      this.onFeedback?.(cmd.faction, `Mejorando base a Tier ${nextTier}...`);
    }
  }

  public step(dt: number): void {
    if (this.winner) return;
    this.tick++;
    this.elapsed += dt;

    this.updateBuildings(dt);
    this.updateUnits(dt);
    this.applyUnitSeparation(dt);
    this.updateProjectiles(dt);
    this.updateFireZones(dt);
    this.cleanupDestroyed();
    this.recomputeStats();
    this.checkVictory();
  }

  private updateBuildings(dt: number): void {
    for (const b of this.buildings) {
      if (!b.built) continue;

      // Base Tier upgrade research (like advancing Ages in AoE2!)
      if (b.type === 'base' && b.upgradingToTier !== null) {
        const nextTier = b.upgradingToTier;
        const tSpec = TIER_SPECS[nextTier];
        b.upgradeTimer += dt;
        if (b.upgradeTimer >= tSpec.researchTime) {
          b.upgradeTimer = 0;
          b.upgradingToTier = null;
          b.tier = nextTier;
          this.economies[b.faction].tier = nextTier;

          // Increase Base HP & add extra floor visually
          b.maxHp += tSpec.baseHpBonus;
          b.hp += tSpec.baseHpBonus;

          // Retroactively buff ALL alive troops of this faction (HP & Damage!)
          for (const u of this.units) {
            if (u.faction === b.faction && u.state !== 'dead') {
              const newMaxHp = Math.round(UNIT_SPECS[u.type].maxHp * tSpec.unitHpMult);
              const hpGain = Math.max(0, newMaxHp - u.maxHp);
              u.maxHp = newMaxHp;
              u.hp += hpGain;
            }
          }

          this.emitVFX({ type: 'tier_up', x: b.x, y: 3.5, z: b.z, faction: b.faction });
          const pct = Math.round((tSpec.unitHpMult - 1) * 100);
          this.onFeedback?.(
            b.faction,
            `¡${tSpec.names[b.faction]} completado! +1 piso en la base, +${tSpec.baseHpBonus} HP y tropas +${pct}% vida y daño.`
          );
        }
      }

      if (b.trainQueue.length === 0) continue;
      const nextUnit = b.trainQueue[0];
      const spec = UNIT_SPECS[nextUnit];
      b.trainTimer += dt;
      if (b.trainTimer >= spec.trainTime) {
        b.trainTimer = 0;
        b.trainQueue.shift();

        // Spawn adjacent to building towards rally point
        const angle = Math.atan2(b.rallyZ - b.z, b.rallyX - b.x);
        const spawnDist = b.size * TILE_SIZE * 0.55 + 1.3;
        const sx = b.x + Math.cos(angle) * spawnDist;
        const sz = b.z + Math.sin(angle) * spawnDist;
        const unit = this.createUnit(b.faction, nextUnit, sx, sz);
        unit.moveTarget = { x: b.rallyX, z: b.rallyZ };
        unit.path = this.pathfinding.findPathWorld(sx, sz, b.rallyX, b.rallyZ, unit.faction);
        unit.state = 'walk';
        this.emitVFX({ type: 'unit_trained', x: sx, y: 1.2, z: sz, faction: b.faction });
      }
    }
  }

  private updateUnits(dt: number): void {
    for (const u of this.units) {
      if (u.attackCooldown > 0) u.attackCooldown = Math.max(0, u.attackCooldown - dt);
      if (u.attackAnim > 0) u.attackAnim = Math.max(0, u.attackAnim - dt * 2.5);
      if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt * 4.5);
      if (u.repathTimer > 0) u.repathTimer = Math.max(0, u.repathTimer - dt);

      if (u.state === 'dead') {
        u.deathTimer += dt;
        continue;
      }

      const spec = UNIT_SPECS[u.type];

      if (u.state === 'idle') {
        if (u.type !== 'worker') {
          this.tryAutoAcquire(u, spec.vision * 0.78);
        }
        continue;
      }

      if (u.state === 'walk') {
        if (u.path.length === 0 && u.moveTarget) {
          const distGoal = Math.hypot(u.moveTarget.x - u.x, u.moveTarget.z - u.z);
          if (distGoal > 1.8 && u.repathTimer <= 0) {
            u.path = this.pathfinding.findPathWorld(
              u.x,
              u.z,
              u.moveTarget.x,
              u.moveTarget.z,
              u.faction
            );
            u.repathTimer = 0.5;
            if (u.path.length === 0) {
              u.state = 'idle';
              u.moveTarget = null;
            }
            continue;
          }
        }
        const arrived = this.followPath(u, spec.speed, dt);
        if (arrived) {
          if (
            u.moveTarget &&
            Math.hypot(u.moveTarget.x - u.x, u.moveTarget.z - u.z) > 2.2 &&
            u.repathTimer <= 0
          ) {
            // Recompute cleanly around newly built walls / through Gates instead of stopping!
            u.path = this.pathfinding.findPathWorld(
              u.x,
              u.z,
              u.moveTarget.x,
              u.moveTarget.z,
              u.faction
            );
            u.repathTimer = 0.6;
            if (u.path.length === 0) {
              u.state = 'idle';
              u.moveTarget = null;
            }
          } else {
            u.state = 'idle';
            u.moveTarget = null;
          }
        }
        continue;
      }

      if (u.state === 'gather') {
        let res = this.resources.find((r) => r.id === u.targetResourceId && r.amount > 0);
        if (!res) {
          res = this.findNearestResource(u.x, u.z, u.carryType ?? undefined);
          if (!res) {
            u.state = 'idle';
            continue;
          }
          u.targetResourceId = res.id;
          u.path = this.pathToBestResourceSlot(u, res);
        }

        const d = Math.hypot(res.x - u.x, res.z - u.z);
        if (d > 4.35) {
          if (u.path.length === 0 && u.repathTimer <= 0) {
            u.path = this.pathToBestResourceSlot(u, res);
            u.repathTimer = 0.5;
          }
          this.followPath(u, spec.speed, dt);
        } else {
          // Stop moving once comfortably at our slot (or immediately if crowded)
          if (u.path.length > 0 && d > 3.55) {
            this.followPath(u, spec.speed, dt);
          } else {
            u.path = [];
          }
          // Mine resource!
          u.rotY = Math.atan2(res.x - u.x, res.z - u.z);
          u.gatherTimer += dt;
          if (u.gatherTimer >= 0.7) {
            u.gatherTimer = 0;
            u.attackAnim = 1.0;
            const take = Math.min(2, res.amount);
            res.amount -= take;
            u.carryType = res.kind;
            u.carryAmount += take;
            this.emitVFX({
              type: 'mine_spark',
              x: res.x,
              y: 1.1,
              z: res.z,
              color: res.kind === 'gold' ? 0xf5c542 : 0xb0bac9,
            });

            if (u.carryAmount >= 10 || res.amount <= 0) {
              const dropoff = this.findNearestDropoff(u.faction, u.x, u.z);
              if (dropoff) {
                u.state = 'return';
                u.path = this.pathfinding.findPathToFootprint(
                  u.x,
                  u.z,
                  dropoff.gx,
                  dropoff.gz,
                  dropoff.size,
                  u.faction
                );
              }
            }
          }
        }
        continue;
      }

      if (u.state === 'return') {
        const dropoff = this.findNearestDropoff(u.faction, u.x, u.z);
        if (!dropoff) {
          u.state = 'idle';
          continue;
        }
        const d = Math.hypot(dropoff.x - u.x, dropoff.z - u.z);
        const dropRadius = dropoff.size * TILE_SIZE * 0.5 + 3.0;
        if (d > dropRadius) {
          if (u.path.length === 0 && u.repathTimer <= 0) {
            u.path = this.pathfinding.findPathToFootprint(
              u.x,
              u.z,
              dropoff.gx,
              dropoff.gz,
              dropoff.size,
              u.faction
            );
            u.repathTimer = 0.5;
          }
          this.followPath(u, spec.speed, dt);
        } else {
          // Deliver resources!
          if (u.carryType === 'gold') this.economies[u.faction].gold += u.carryAmount;
          if (u.carryType === 'stone') this.economies[u.faction].stone += u.carryAmount;
          this.emitVFX({
            type: 'dropoff',
            x: dropoff.x,
            y: 1.5,
            z: dropoff.z,
            faction: u.faction,
            color: u.carryType === 'gold' ? 0xf5c542 : 0xb0bac9,
          });
          u.carryAmount = 0;
          // Return to mine (picking least-crowded slot around the rock!)
          const res =
            this.resources.find((r) => r.id === u.targetResourceId && r.amount > 0) ??
            this.findNearestResource(u.x, u.z, u.carryType ?? undefined);
          if (res) {
            u.targetResourceId = res.id;
            u.state = 'gather';
            u.path = this.pathToBestResourceSlot(u, res);
          } else {
            u.state = 'idle';
          }
        }
        continue;
      }

      if (u.state === 'build') {
        const b = this.buildings.find((item) => item.id === u.targetBuildingId);
        if (!b || (b.built && b.hp >= b.maxHp)) {
          // Auto-chain to nearest unfinished allied building/wall/gate!
          const nextSite = this.findNearestUnfinishedBuilding(u.faction, u.x, u.z, 18);
          if (nextSite) {
            u.targetBuildingId = nextSite.id;
            u.path = this.pathfinding.findPathToFootprint(
              u.x,
              u.z,
              nextSite.gx,
              nextSite.gz,
              nextSite.size,
              u.faction
            );
            continue;
          }
          u.state = 'idle';
          u.targetBuildingId = null;
          continue;
        }
        const buildRadius = b.size * TILE_SIZE * 0.5 + 2.6;
        const d = Math.hypot(b.x - u.x, b.z - u.z);
        if (d > buildRadius) {
          if (u.path.length === 0 && u.repathTimer <= 0) {
            u.path = this.pathfinding.findPathToFootprint(
              u.x,
              u.z,
              b.gx,
              b.gz,
              b.size,
              u.faction
            );
            u.repathTimer = 0.5;
          }
          this.followPath(u, spec.speed, dt);
        } else {
          u.rotY = Math.atan2(b.x - u.x, b.z - u.z);
          const bSpec = BUILDING_SPECS[b.type];
          const progressDelta = dt / bSpec.buildTime;
          if (!b.built) {
            b.buildProgress = Math.min(1, b.buildProgress + progressDelta);
            b.hp = Math.min(b.maxHp, b.hp + b.maxHp * progressDelta * 0.9);
            if (b.buildProgress >= 1) {
              b.built = true;
              b.hp = b.maxHp;
              this.emitVFX({ type: 'build_complete', x: b.x, y: 1.6, z: b.z, faction: b.faction });
              // AoE2 UX 1: Chain immediately to next unfinished wall/gate/building nearby!
              const nextSite = this.findNearestUnfinishedBuilding(u.faction, b.x, b.z, 18);
              if (nextSite) {
                u.targetBuildingId = nextSite.id;
                u.path = this.pathfinding.findPathToFootprint(
                  u.x,
                  u.z,
                  nextSite.gx,
                  nextSite.gz,
                  nextSite.size,
                  u.faction
                );
                continue;
              }
              // AoE2 UX 2: If worker just finished a Resource Depot, auto-mine nearest mine!
              if (b.type === 'depot') {
                const nearRes = this.findNearestResource(b.x, b.z);
                if (nearRes && Math.hypot(nearRes.x - b.x, nearRes.z - b.z) < 16) {
                  u.targetBuildingId = null;
                  u.targetResourceId = nearRes.id;
                  u.state = 'gather';
                  u.path = this.pathfinding.findPathToFootprint(
                    u.x,
                    u.z,
                    nearRes.gx,
                    nearRes.gz,
                    2,
                    u.faction
                  );
                  continue;
                }
              }
            }
          } else {
            b.hp = Math.min(b.maxHp, b.hp + 35 * dt);
          }
          u.gatherTimer += dt;
          if (u.gatherTimer >= 0.55) {
            u.gatherTimer = 0;
            u.attackAnim = 1.0;
            this.emitVFX({ type: 'build_dust', x: b.x, y: 0.8, z: b.z });
          }
        }
        continue;
      }

      if (u.state === 'attack') {
        let tx = 0;
        let tz = 0;
        let extraRange = 0;
        let targetUnit: SimUnit | undefined;
        let targetBld: SimBuilding | undefined;

        if (u.targetUnitId !== null) {
          targetUnit = this.units.find((o) => o.id === u.targetUnitId && o.state !== 'dead');
          if (targetUnit) {
            tx = targetUnit.x;
            tz = targetUnit.z;
            extraRange = UNIT_SPECS[targetUnit.type].radius;
          } else {
            u.targetUnitId = null;
          }
        }
        if (!targetUnit && u.targetBuildingId !== null) {
          targetBld = this.buildings.find((b) => b.id === u.targetBuildingId);
          if (targetBld) {
            tx = targetBld.x;
            tz = targetBld.z;
            extraRange = targetBld.size * TILE_SIZE * 0.5;
          } else {
            u.targetBuildingId = null;
          }
        }

        if (!targetUnit && !targetBld) {
          u.state = 'idle';
          this.tryAutoAcquire(u, spec.vision * 0.78);
          continue;
        }

        const dist = Math.hypot(tx - u.x, tz - u.z);
        const effRange = spec.range + extraRange;

        if (dist > effRange) {
          if ((u.path.length === 0 || u.repathTimer <= 0) && dist > effRange * 0.9) {
            u.path = targetBld
              ? this.pathfinding.findPathToFootprint(
                  u.x,
                  u.z,
                  targetBld.gx,
                  targetBld.gz,
                  targetBld.size,
                  u.faction
                )
              : this.pathfinding.findPathWorld(u.x, u.z, tx, tz, u.faction);
            u.repathTimer = 0.65;
          }
          const stoppedAtWall = this.followPath(u, spec.speed, dt);
          // If blocked outside enemy gate/wall while trying to reach target behind it, attack the blocking gate/wall!
          if (stoppedAtWall && dist > effRange) {
            const blocker = this.buildings.find(
              (b) =>
                b.faction !== u.faction &&
                (b.type === 'gate' || b.type === 'wall') &&
                Math.hypot(b.x - u.x, b.z - u.z) <= spec.range + 2.4
            );
            if (blocker) {
              u.targetUnitId = null;
              u.targetBuildingId = blocker.id;
            }
          }
        } else {
          // Stop and attack!
          u.path = [];
          u.rotY = Math.atan2(tx - u.x, tz - u.z);
          if (u.attackCooldown <= 0) {
            this.performAttack(u, targetUnit, targetBld);
          }
        }
      }
    }
  }

  private performAttack(
    attacker: SimUnit,
    targetUnit?: SimUnit,
    targetBld?: SimBuilding
  ): void {
    const spec = UNIT_SPECS[attacker.type];
    const econ = this.economies[attacker.faction];
    const tierDmgMult = TIER_SPECS[econ.tier].unitDmgMult;
    const techMult = (econ.hasTech ? 1.2 : 1.0) * tierDmgMult;
    const dmg = Math.round(spec.damage * techMult);
    const tx = targetUnit ? targetUnit.x : targetBld!.x;
    const tz = targetUnit ? targetUnit.z : targetBld!.z;

    attacker.attackAnim = 1.0;

    if (attacker.type === 'ranged') {
      if (attacker.faction === 'police') {
        // Pistol: crisp fast shot
        attacker.attackCooldown = spec.cooldown;
        this.projectiles.push({
          id: this.nextId++,
          faction: attacker.faction,
          kind: 'pistol',
          startX: attacker.x,
          startZ: attacker.z,
          targetX: tx,
          targetZ: tz,
          x: attacker.x,
          y: 1.5,
          z: attacker.z,
          progress: 0,
          duration: 0.14,
          damage: dmg,
          aoeRadius: 0,
          targetUnitId: targetUnit?.id ?? null,
          targetBuildingId: targetBld?.id ?? null,
        });
        this.emitVFX({
          type: 'pistol',
          x: attacker.x,
          y: 1.5,
          z: attacker.z,
          tx,
          tz,
          faction: 'police',
        });
      } else {
        // Molotov: slower parabolic throw with AoE fire pool!
        attacker.attackCooldown = 1.75;
        this.projectiles.push({
          id: this.nextId++,
          faction: attacker.faction,
          kind: 'molotov',
          startX: attacker.x,
          startZ: attacker.z,
          targetX: tx,
          targetZ: tz,
          x: attacker.x,
          y: 1.6,
          z: attacker.z,
          progress: 0,
          duration: 0.58,
          damage: Math.round(13 * techMult),
          aoeRadius: 3.3,
          targetUnitId: targetUnit?.id ?? null,
          targetBuildingId: targetBld?.id ?? null,
        });
      }
    } else if (attacker.type === 'siege') {
      // Pure Battering Ram: NEVER damages troops, deals devastating damage to buildings/walls/gates!
      if (!targetBld) return;
      attacker.attackCooldown = spec.cooldown;
      const hitX = attacker.x + Math.sin(attacker.rotY) * 1.4;
      const hitZ = attacker.z + Math.cos(attacker.rotY) * 1.4;
      this.emitVFX({
        type: 'siege_ram',
        x: hitX,
        y: 1.3,
        z: hitZ,
        tx,
        tz,
        faction: attacker.faction,
      });
      this.damageBuilding(targetBld, dmg);
    } else {
      // Melee hit (Bolillo / Machete / Worker tool)
      attacker.attackCooldown = spec.cooldown;
      const midX = attacker.x + Math.sin(attacker.rotY) * 1.1;
      const midZ = attacker.z + Math.cos(attacker.rotY) * 1.1;
      this.emitVFX({
        type: 'slash',
        x: midX,
        y: 1.35,
        z: midZ,
        tx,
        tz,
        faction: attacker.faction,
      });
      if (targetUnit) this.damageUnit(targetUnit, dmg, attacker);
      if (targetBld) this.damageBuilding(targetBld, dmg);
    }
  }

  private updateProjectiles(dt: number): void {
    const remaining: SimProjectile[] = [];
    for (const p of this.projectiles) {
      p.progress += dt / p.duration;
      const t = Math.min(1, p.progress);
      p.x = p.startX + (p.targetX - p.startX) * t;
      p.z = p.startZ + (p.targetZ - p.startZ) * t;

      if (p.kind === 'molotov') {
        // Real parabolic arc
        const arcHeight = 4.5;
        p.y = 1.5 * (1 - t) + 0.3 * t + 4 * arcHeight * t * (1 - t);
      } else {
        p.y = 1.45;
      }

      if (p.progress >= 1) {
        if (p.kind === 'molotov') {
          this.emitVFX({
            type: 'molotov_impact',
            x: p.targetX,
            y: 0.4,
            z: p.targetZ,
            faction: p.faction,
          });
          // Immediate AoE splash
          for (const u of this.units) {
            if (u.faction !== p.faction && u.state !== 'dead') {
              if (Math.hypot(u.x - p.targetX, u.z - p.targetZ) <= p.aoeRadius) {
                this.damageUnit(u, p.damage);
              }
            }
          }
          for (const b of this.buildings) {
            if (b.faction !== p.faction) {
              const rad = b.size * TILE_SIZE * 0.5 + p.aoeRadius;
              if (Math.hypot(b.x - p.targetX, b.z - p.targetZ) <= rad) {
                this.damageBuilding(b, Math.round(p.damage * 1.25));
              }
            }
          }
          // Spawn persistent GLSL Fire Zone
          this.fireZones.push({
            id: this.nextId++,
            faction: p.faction,
            x: p.targetX,
            z: p.targetZ,
            radius: p.aoeRadius,
            remaining: 3.0,
            tickTimer: 0.5,
          });
        } else {
          // Single-target pistol damage
          if (p.targetUnitId !== null) {
            const tu = this.units.find((u) => u.id === p.targetUnitId && u.state !== 'dead');
            if (tu) this.damageUnit(tu, p.damage);
          } else if (p.targetBuildingId !== null) {
            const tb = this.buildings.find((b) => b.id === p.targetBuildingId);
            if (tb) this.damageBuilding(tb, p.damage);
          }
        }
      } else {
        remaining.push(p);
      }
    }
    this.projectiles = remaining;
  }

  private updateFireZones(dt: number): void {
    const active: SimFireZone[] = [];
    for (const fz of this.fireZones) {
      fz.remaining -= dt;
      fz.tickTimer -= dt;
      if (fz.tickTimer <= 0) {
        fz.tickTimer = 0.5;
        for (const u of this.units) {
          if (u.faction !== fz.faction && u.state !== 'dead') {
            if (Math.hypot(u.x - fz.x, u.z - fz.z) <= fz.radius) {
              this.damageUnit(u, 4);
            }
          }
        }
        for (const b of this.buildings) {
          if (b.faction !== fz.faction) {
            if (Math.hypot(b.x - fz.x, b.z - fz.z) <= b.size * TILE_SIZE * 0.5 + fz.radius * 0.7) {
              this.damageBuilding(b, 5);
            }
          }
        }
      }
      if (fz.remaining > 0) active.push(fz);
    }
    this.fireZones = active;
  }

  private damageUnit(u: SimUnit, dmg: number, attacker?: SimUnit): void {
    if (u.state === 'dead') return;
    u.hp -= dmg;
    u.hitFlash = 1.0;
    this.emitVFX({ type: 'hit', x: u.x, y: 1.4, z: u.z });

    if (u.hp <= 0) {
      u.hp = 0;
      u.state = 'dead';
      u.deathTimer = 0;
      u.path = [];
      this.emitVFX({ type: 'death', x: u.x, y: 0.8, z: u.z, faction: u.faction });
    } else if (
      u.state === 'idle' &&
      attacker &&
      u.type !== 'worker' &&
      !UNIT_SPECS[u.type].buildingsOnly
    ) {
      u.targetUnitId = attacker.id;
      u.state = 'attack';
    }
  }

  private damageBuilding(b: SimBuilding, dmg: number): void {
    b.hp -= dmg;
    this.emitVFX({ type: 'hit', x: b.x, y: 2.0, z: b.z });
  }

  private cleanupDestroyed(): void {
    // Remove dead units after death animation finishes
    this.units = this.units.filter((u) => !(u.state === 'dead' && u.deathTimer > 2.2));

    // Remove destroyed buildings & free their grid footprint
    const aliveBuildings: SimBuilding[] = [];
    for (const b of this.buildings) {
      if (b.hp <= 0) {
        this.pathfinding.setFootprint(b.gx, b.gz, b.size, BLOCK_NONE);
        this.emitVFX({ type: 'molotov_impact', x: b.x, y: 1.2, z: b.z });
      } else {
        aliveBuildings.push(b);
      }
    }
    this.buildings = aliveBuildings;

    // Remove depleted mines & free their footprint
    const activeRes: SimResource[] = [];
    for (const r of this.resources) {
      if (r.amount <= 0) {
        this.pathfinding.setFootprint(r.gx, r.gz, 2, BLOCK_NONE);
      } else {
        activeRes.push(r);
      }
    }
    this.resources = activeRes;
  }

  private checkVictory(): void {
    const policeHasBase = this.buildings.some((b) => b.faction === 'police' && b.type === 'base');
    const rebelsHasBase = this.buildings.some((b) => b.faction === 'rebels' && b.type === 'base');
    if (!policeHasBase && !rebelsHasBase) {
      this.winner = 'police';
    } else if (!policeHasBase) {
      this.winner = 'rebels';
    } else if (!rebelsHasBase) {
      this.winner = 'police';
    }
  }

  private tryAutoAcquire(u: SimUnit, aggroRange: number): void {
    const spec = UNIT_SPECS[u.type];
    if (!spec.buildingsOnly) {
      let bestUnit: SimUnit | null = null;
      let bestD = aggroRange * aggroRange;
      for (const o of this.units) {
        if (o.faction === u.faction || o.state === 'dead') continue;
        const d2 = distSq(u.x, u.z, o.x, o.z);
        if (d2 < bestD) {
          bestD = d2;
          bestUnit = o;
        }
      }
      if (bestUnit) {
        u.targetUnitId = bestUnit.id;
        u.state = 'attack';
        return;
      }
    }

    let bestBld: SimBuilding | null = null;
    let bestD = aggroRange * aggroRange;
    for (const b of this.buildings) {
      if (b.faction === u.faction) continue;
      const d2 = distSq(u.x, u.z, b.x, b.z);
      if (d2 < bestD) {
        bestD = d2;
        bestBld = b;
      }
    }
    if (bestBld) {
      u.targetBuildingId = bestBld.id;
      u.state = 'attack';
    }
  }

  private followPath(u: SimUnit, speed: number, dt: number): boolean {
    if (u.path.length === 0) return true;
    const wp = u.path[0];
    const dx = wp.x - u.x;
    const dz = wp.z - u.z;
    const dist = Math.hypot(dx, dz);
    const stepDist = speed * dt;
    const wpCell = worldToGrid(wp.x, wp.z);
    // Keep arrival tolerance tight near walls/gates so units stay centered in doorways!
    const arriveEps = this.pathfinding.hasBlockedNeighbor(wpCell.gx, wpCell.gz, u.faction)
      ? 0.06
      : 0.25;
    if (dist <= stepDist + arriveEps) {
      if (!this.pathfinding.isBlockedFor(wpCell.gx, wpCell.gz, u.faction)) {
        u.x = wp.x;
        u.z = wp.z;
      }
      u.path.shift();
      return u.path.length === 0;
    }
    const nx = u.x + (dx / dist) * stepDist;
    const nz = u.z + (dz / dist) * stepDist;
    const nextCell = worldToGrid(nx, nz);
    // Strict faction barrier enforcement: never step into an enemy gate, solid wall, or tree!
    if (this.pathfinding.isBlockedFor(nextCell.gx, nextCell.gz, u.faction)) {
      u.path = [];
      u.repathTimer = 0; // Force immediate A* reroute around wall / through Gate!
      return true;
    }
    u.x = nx;
    u.z = nz;
    u.rotY = Math.atan2(dx, dz);
    return false;
  }

  private applyUnitSeparation(dt: number): void {
    const alive = this.units.filter((u) => u.state !== 'dead');
    const isWorking = (u: SimUnit) =>
      u.type === 'worker' && (u.state === 'gather' || u.state === 'return' || u.state === 'build');

    const tryNudge = (u: SimUnit, ox: number, oz: number) => {
      const nx = u.x + ox;
      const nz = u.z + oz;
      const cell = worldToGrid(nx, nz);
      if (!this.pathfinding.isBlockedFor(cell.gx, cell.gz, u.faction)) {
        u.x = nx;
        u.z = nz;
      }
    };

    for (let i = 0; i < alive.length; i++) {
      const a = alive[i];
      const ra = UNIT_SPECS[a.type].radius;
      for (let j = i + 1; j < alive.length; j++) {
        const b = alive[j];
        const bothWorkers = isWorking(a) && isWorking(b);
        const minDist = bothWorkers ? 0.92 : ra + UNIT_SPECS[b.type].radius + 0.22;
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        let d2 = dx * dx + dz * dz;

        if (d2 >= minDist * minDist) continue;

        if (d2 <= 0.0001) {
          const angle = ((a.id * 7 + b.id * 13) % 628) / 100;
          dx = Math.cos(angle) * 0.05;
          dz = Math.sin(angle) * 0.05;
          d2 = 0.0025;
        }

        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;
        const px = -nz;
        const pz = nx;

        if (bothWorkers) {
          // Ultra-smooth crowd handling: workers surround mines tightly without pushing anyone out of reach!
          const sideStep = 0.4 * dt;
          const gentlePush = Math.min(0.28 * dt, (minDist - d) * 0.4 * dt);
          tryNudge(a, -nx * gentlePush + px * sideStep, -nz * gentlePush + pz * sideStep);
          tryNudge(b, nx * gentlePush - px * sideStep, nz * gentlePush - pz * sideStep);
        } else {
          const push = Math.min(2.4 * dt, (minDist - d) * 3.0 * dt);
          const sideStep = 1.25 * dt;
          tryNudge(a, -nx * push + px * sideStep, -nz * push + pz * sideStep);
          tryNudge(b, nx * push - px * sideStep, nz * push - pz * sideStep);
        }
      }
      // Clamp inside world
      const limit = MAP_WORLD_SIZE * 0.485;
      a.x = Math.max(-limit, Math.min(limit, a.x));
      a.z = Math.max(-limit, Math.min(limit, a.z));
    }
  }

  private getOwnedAliveUnits(faction: Faction, ids: number[]): SimUnit[] {
    const set = new Set(ids);
    return this.units.filter((u) => u.faction === faction && u.state !== 'dead' && set.has(u.id));
  }

  private clearTargets(u: SimUnit): void {
    u.targetUnitId = null;
    u.targetBuildingId = null;
    u.targetResourceId = null;
    u.moveTarget = null;
  }

  /**
   * Distributes multiple workers evenly around ALL walkable perimeter tiles (up to 12 slots)
   * of a 2x2 Gold/Stone mine so big worker crowds never pile up on one side and block each other!
   */
  private pathToBestResourceSlot(u: SimUnit, res: SimResource): Point2D[] {
    const slots: { gx: number; gz: number; wx: number; wz: number; isCorner: boolean }[] = [];
    for (let dz = -1; dz <= 2; dz++) {
      for (let dx = -1; dx <= 2; dx++) {
        if (dx >= 0 && dx < 2 && dz >= 0 && dz < 2) continue;
        const gx = res.gx + dx;
        const gz = res.gz + dz;
        if (!this.pathfinding.isBlockedFor(gx, gz, u.faction)) {
          const w = gridToWorld(gx, gz, 1);
          const isCorner = (dx === -1 || dx === 2) && (dz === -1 || dz === 2);
          slots.push({ gx, gz, wx: w.x, wz: w.z, isCorner });
        }
      }
    }

    if (slots.length === 0) {
      return this.pathfinding.findPathToFootprint(u.x, u.z, res.gx, res.gz, 2, u.faction);
    }

    // Score each slot by how many OTHER workers are already standing at or heading to that slot
    let bestSlot = slots[0];
    let bestScore = Infinity;

    for (const s of slots) {
      let crowd = 0;
      for (const other of this.units) {
        if (other.id === u.id || other.state === 'dead' || other.type !== 'worker') continue;
        if (other.targetResourceId !== res.id) continue;
        const targetPt = other.path.length > 0 ? other.path[other.path.length - 1] : other;
        if (Math.hypot(targetPt.x - s.wx, targetPt.z - s.wz) < 1.55) {
          crowd++;
        }
      }
      const dist = Math.hypot(s.wx - u.x, s.wz - u.z);
      const score = crowd * 18 + (s.isCorner ? 2.5 : 0) + dist * 0.4;
      if (score < bestScore) {
        bestScore = score;
        bestSlot = s;
      }
    }

    return this.pathfinding.findPathWorld(u.x, u.z, bestSlot.wx, bestSlot.wz, u.faction);
  }

  private findNearestDropoff(faction: Faction, x: number, z: number): SimBuilding | undefined {
    let best: SimBuilding | undefined;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (b.faction === faction && (b.type === 'base' || b.type === 'depot') && b.built) {
        const d = distSq(x, z, b.x, b.z);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
    }
    return best;
  }

  private findNearestResource(x: number, z: number, kind?: ResourceKind): SimResource | undefined {
    let best: SimResource | undefined;
    let bestD = Infinity;
    for (const r of this.resources) {
      if (r.amount <= 0) continue;
      if (kind && r.kind !== kind) continue;
      const d = distSq(x, z, r.x, r.z);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  private findNearestUnfinishedBuilding(
    faction: Faction,
    x: number,
    z: number,
    maxDist: number
  ): SimBuilding | undefined {
    let best: SimBuilding | undefined;
    let bestD = maxDist * maxDist;
    for (const b of this.buildings) {
      if (b.faction === faction && !b.built) {
        const d = distSq(x, z, b.x, b.z);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
    }
    return best;
  }

  public canPlaceBuilding(
    gx: number,
    gz: number,
    type: BuildingType,
    faction?: Faction
  ): boolean {
    const spec = BUILDING_SPECS[type];
    if (this.pathfinding.canPlace(gx, gz, spec.size)) return true;
    if (type === 'gate' && faction) {
      return this.buildings.some(
        (b) => b.faction === faction && b.type === 'wall' && b.gx === gx && b.gz === gz
      );
    }
    return false;
  }

  public toSnapshot(consumeVFX = true): GameSnapshot {
    const units: UnitSnapshot[] = this.units.map((u) => ({
      id: u.id,
      faction: u.faction,
      type: u.type,
      x: Math.round(u.x * 100) / 100,
      z: Math.round(u.z * 100) / 100,
      rotY: Math.round(u.rotY * 100) / 100,
      hp: Math.round(u.hp),
      maxHp: u.maxHp,
      state: u.state,
      carryType: u.carryType,
      carryAmount: u.carryAmount,
      attackAnim: Math.round(u.attackAnim * 100) / 100,
      hitFlash: Math.round(u.hitFlash * 100) / 100,
    }));

    const buildings: BuildingSnapshot[] = this.buildings.map((b) => {
      const nextU = b.trainQueue[0];
      const trainTime = nextU ? UNIT_SPECS[nextU].trainTime : 1;
      const upgradeDur = b.upgradingToTier ? TIER_SPECS[b.upgradingToTier].researchTime : 1;
      return {
        id: b.id,
        faction: b.faction,
        type: b.type,
        gx: b.gx,
        gz: b.gz,
        size: b.size,
        x: b.x,
        z: b.z,
        hp: Math.round(b.hp),
        maxHp: b.maxHp,
        built: b.built,
        buildProgress: Math.round(b.buildProgress * 100) / 100,
        trainQueue: [...b.trainQueue],
        trainProgress: nextU ? Math.min(1, b.trainTimer / trainTime) : 0,
        tier: b.tier,
        upgradingToTier: b.upgradingToTier,
        upgradeProgress: b.upgradingToTier ? Math.min(1, b.upgradeTimer / upgradeDur) : 0,
      };
    });

    const resources: ResourceSnapshot[] = this.resources.map((r) => ({ ...r }));
    const projectiles: ProjectileSnapshot[] = this.projectiles.map((p) => ({
      id: p.id,
      faction: p.faction,
      kind: p.kind,
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
      z: Math.round(p.z * 100) / 100,
      progress: Math.round(p.progress * 100) / 100,
    }));
    const fireZones: FireZoneSnapshot[] = this.fireZones.map((f) => ({
      id: f.id,
      faction: f.faction,
      x: f.x,
      z: f.z,
      radius: f.radius,
      remaining: Math.round(f.remaining * 10) / 10,
    }));

    const vfxEvents = consumeVFX ? this.pendingVFX.splice(0) : [...this.pendingVFX];

    return {
      tick: this.tick,
      elapsed: this.elapsed,
      winner: this.winner,
      economies: {
        police: { ...this.economies.police },
        rebels: { ...this.economies.rebels },
      },
      units,
      buildings,
      resources,
      projectiles,
      fireZones,
      vfxEvents,
    };
  }
}

function distSq(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

export function computeVisionGrid(
  snapshot: GameSnapshot,
  faction: Faction,
  exploredOut: Uint8Array,
  visibleOut: Uint8Array
): void {
  visibleOut.fill(0);

  const revealCircle = (wx: number, wz: number, radiusWorld: number) => {
    const cx = Math.floor((wx + MAP_WORLD_SIZE * 0.5) / TILE_SIZE);
    const cz = Math.floor((wz + MAP_WORLD_SIZE * 0.5) / TILE_SIZE);
    const rCells = Math.ceil(radiusWorld / TILE_SIZE);
    const r2 = rCells * rCells;
    for (let dz = -rCells; dz <= rCells; dz++) {
      const gz = cz + dz;
      if (gz < 0 || gz >= MAP_GRID) continue;
      for (let dx = -rCells; dx <= rCells; dx++) {
        const gx = cx + dx;
        if (gx < 0 || gx >= MAP_GRID) continue;
        if (dx * dx + dz * dz <= r2) {
          const idx = gz * MAP_GRID + gx;
          visibleOut[idx] = 255;
          exploredOut[idx] = 128;
        }
      }
    }
  };

  for (const u of snapshot.units) {
    if (u.faction === faction && u.state !== 'dead') {
      revealCircle(u.x, u.z, UNIT_SPECS[u.type].vision);
    }
  }
  for (const b of snapshot.buildings) {
    if (b.faction === faction) {
      revealCircle(b.x, b.z, BUILDING_SPECS[b.type].vision);
    }
  }
}
