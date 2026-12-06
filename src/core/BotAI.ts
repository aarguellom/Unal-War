import { BUILDING_SPECS, Faction, TIER_SPECS, UNIT_SPECS, worldToGrid } from './Config';
import { GameSim } from './GameSim';

export class BotAI {
  private faction: Faction;
  private timer = 0;
  private waveCooldown = 18;

  constructor(faction: Faction) {
    this.faction = faction;
  }

  public update(sim: GameSim, dt: number): void {
    if (sim.winner) return;
    this.timer += dt;
    this.waveCooldown -= dt;
    if (this.timer < 1.3) return;
    this.timer = 0;

    const econ = sim.economies[this.faction];
    const myUnits = sim.units.filter((u) => u.faction === this.faction && u.state !== 'dead');
    const myBuildings = sim.buildings.filter((b) => b.faction === this.faction);
    const base = myBuildings.find((b) => b.type === 'base');
    if (!base) return;

    const workers = myUnits.filter((u) => u.type === 'worker');
    const fighters = myUnits.filter((u) => u.type !== 'worker');
    const barracksList = myBuildings.filter((b) => b.type === 'barracks');
    const techList = myBuildings.filter((b) => b.type === 'tech');

    // 1. Keep workers busy mining Gold & Stone
    const idleWorkers = workers.filter((w) => w.state === 'idle');
    idleWorkers.forEach((w, idx) => {
      const wantStone = econ.stone < 180 || idx % 2 === 1;
      const targetKind = wantStone ? 'stone' : 'gold';
      const nodes = sim.resources
        .filter((r) => r.amount > 0 && r.kind === targetKind)
        .sort(
          (a, b) =>
            Math.hypot(a.x - base.x, a.z - base.z) - Math.hypot(b.x - base.x, b.z - base.z)
        );
      if (nodes[0]) {
        sim.executeCommand({
          type: 'GATHER',
          faction: this.faction,
          unitIds: [w.id],
          resourceId: nodes[0].id,
        });
      }
    });

    // 2. Train up to 5 workers
    if (workers.length < 5 && base.trainQueue.length < 2 && econ.gold >= UNIT_SPECS.worker.costGold) {
      sim.executeCommand({
        type: 'TRAIN',
        faction: this.faction,
        buildingId: base.id,
        unitType: 'worker',
      });
    }

    // 2.5. Build Houses (+10 pop) when close to population cap
    const unfinishedHouse = myBuildings.some((b) => b.type === 'house' && !b.built);
    if (
      !unfinishedHouse &&
      econ.pop + 2 >= econ.popMax &&
      econ.popMax < 120 &&
      econ.stone >= BUILDING_SPECS.house.costStone
    ) {
      const spot = this.findBuildSpotNear(sim, base.x, base.z, 'house');
      if (spot && workers[0]) {
        sim.executeCommand({
          type: 'BUILD',
          faction: this.faction,
          unitIds: [workers[0].id],
          buildingType: 'house',
          gx: spot.gx,
          gz: spot.gz,
        });
      }
    }

    // 3. Build Barracks (CAI / Facultad)
    if (
      barracksList.length < 2 &&
      (barracksList.length === 0 || sim.elapsed > 75) &&
      econ.stone >= BUILDING_SPECS.barracks.costStone &&
      econ.gold >= BUILDING_SPECS.barracks.costGold
    ) {
      const spot = this.findBuildSpotNear(sim, base.x, base.z, 'barracks');
      if (spot && workers[0]) {
        sim.executeCommand({
          type: 'BUILD',
          faction: this.faction,
          unitIds: [workers[0].id],
          buildingType: 'barracks',
          gx: spot.gx,
          gz: spot.gz,
        });
      }
    }

    // 4. Build Tech building (Armería / Caleta) once first barracks exists
    if (
      barracksList.some((b) => b.built) &&
      techList.length === 0 &&
      econ.gold >= BUILDING_SPECS.tech.costGold &&
      econ.stone >= BUILDING_SPECS.tech.costStone
    ) {
      const spot = this.findBuildSpotNear(sim, base.x, base.z, 'tech');
      if (spot && workers[0]) {
        sim.executeCommand({
          type: 'BUILD',
          faction: this.faction,
          unitIds: [workers[0].id],
          buildingType: 'tech',
          gx: spot.gx,
          gz: spot.gz,
        });
      }
    }

    // 4.5. Upgrade Main Base to Tier 2 & Tier 3 like AoE2!
    if (barracksList.some((b) => b.built) && econ.tier < 3 && base.upgradingToTier === null) {
      const nextTier = (econ.tier + 1) as 2 | 3;
      const tSpec = TIER_SPECS[nextTier];
      if (econ.gold >= tSpec.costGold && econ.stone >= tSpec.costStone) {
        sim.executeCommand({
          type: 'UPGRADE_BASE',
          faction: this.faction,
          buildingId: base.id,
        });
      }
    }

    // 5. Train Melee, Ranged & Tier 3 Siege Rams from built Barracks
    for (const bar of barracksList) {
      if (!bar.built || bar.trainQueue.length >= 2) continue;
      const meleeCount = fighters.filter((f) => f.type === 'melee').length;
      const rangedCount = fighters.filter((f) => f.type === 'ranged').length;
      const siegeCount = fighters.filter((f) => f.type === 'siege').length;
      const wantSiege = econ.tier >= 3 && siegeCount < 2 && fighters.length >= 4;
      const wantRanged = (econ.hasTech || econ.tier >= 2) && rangedCount <= meleeCount;

      if (
        wantSiege &&
        econ.gold >= UNIT_SPECS.siege.costGold &&
        econ.stone >= UNIT_SPECS.siege.costStone
      ) {
        sim.executeCommand({
          type: 'TRAIN',
          faction: this.faction,
          buildingId: bar.id,
          unitType: 'siege',
        });
      } else if (
        wantRanged &&
        econ.gold >= UNIT_SPECS.ranged.costGold &&
        econ.stone >= UNIT_SPECS.ranged.costStone
      ) {
        sim.executeCommand({
          type: 'TRAIN',
          faction: this.faction,
          buildingId: bar.id,
          unitType: 'ranged',
        });
      } else if (econ.gold >= UNIT_SPECS.melee.costGold && econ.stone >= UNIT_SPECS.melee.costStone) {
        sim.executeCommand({
          type: 'TRAIN',
          faction: this.faction,
          buildingId: bar.id,
          unitType: 'melee',
        });
      }
    }

    // 6. Defend if enemy near base
    const enemyNearBase = sim.units.find(
      (u) =>
        u.faction !== this.faction &&
        u.state !== 'dead' &&
        Math.hypot(u.x - base.x, u.z - base.z) < 22
    );
    if (enemyNearBase && fighters.length > 0) {
      sim.executeCommand({
        type: 'ATTACK_UNIT',
        faction: this.faction,
        unitIds: fighters.map((f) => f.id),
        targetId: enemyNearBase.id,
      });
      return;
    }

    // 7. Launch attack waves once squad >= 4
    if (fighters.length >= 4 && this.waveCooldown <= 0) {
      this.waveCooldown = 26;
      const enemyBase = sim.buildings.find((b) => b.faction !== this.faction && b.type === 'base');
      if (enemyBase) {
        sim.executeCommand({
          type: 'ATTACK_BUILDING',
          faction: this.faction,
          unitIds: fighters.map((f) => f.id),
          targetId: enemyBase.id,
        });
      }
    }
  }

  private findBuildSpotNear(
    sim: GameSim,
    wx: number,
    wz: number,
    type: 'house' | 'barracks' | 'tech'
  ): { gx: number; gz: number } | null {
    const center = worldToGrid(wx, wz);
    const dir = this.faction === 'police' ? 1 : -1;
    for (let r = 5; r <= 14; r += 2) {
      for (let dz = -r; dz <= r; dz += 2) {
        for (let dx = -r; dx <= r; dx += 2) {
          const gx = center.gx + dx * dir;
          const gz = center.gz + dz * dir;
          if (sim.canPlaceBuilding(gx, gz, type)) {
            return { gx, gz };
          }
        }
      }
    }
    return null;
  }
}
