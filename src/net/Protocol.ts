import { BuildingType, Faction, ResourceKind, UnitState, UnitType } from '../core/Config';

export type GameCommand =
  | { type: 'MOVE'; faction: Faction; unitIds: number[]; x: number; z: number }
  | { type: 'ATTACK_UNIT'; faction: Faction; unitIds: number[]; targetId: number }
  | { type: 'ATTACK_BUILDING'; faction: Faction; unitIds: number[]; targetId: number }
  | { type: 'GATHER'; faction: Faction; unitIds: number[]; resourceId: number }
  | {
      type: 'BUILD';
      faction: Faction;
      unitIds: number[];
      buildingType: BuildingType;
      gx: number;
      gz: number;
    }
  | {
      type: 'BUILD_WALL_LINE';
      faction: Faction;
      unitIds: number[];
      cells: { gx: number; gz: number }[];
    }
  | { type: 'REPAIR_BUILD'; faction: Faction; unitIds: number[]; buildingId: number }
  | { type: 'TRAIN'; faction: Faction; buildingId: number; unitType: UnitType }
  | { type: 'UPGRADE_BASE'; faction: Faction; buildingId: number };

export interface PlayerEconomy {
  gold: number;
  stone: number;
  pop: number;
  popMax: number;
  hasTech: boolean;
  tier: 1 | 2 | 3;
}

export interface UnitSnapshot {
  id: number;
  faction: Faction;
  type: UnitType;
  x: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  state: UnitState;
  carryType: ResourceKind | null;
  carryAmount: number;
  attackAnim: number; // 0..1 countdown when attacking
  hitFlash: number; // 0..1 countdown when damaged
}

export interface BuildingSnapshot {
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
  trainProgress: number; // 0..1
  tier: 1 | 2 | 3;
  upgradingToTier: 2 | 3 | null;
  upgradeProgress: number; // 0..1
}

export interface ResourceSnapshot {
  id: number;
  kind: ResourceKind;
  gx: number;
  gz: number;
  x: number;
  z: number;
  amount: number;
  maxAmount: number;
}

export interface ProjectileSnapshot {
  id: number;
  faction: Faction;
  kind: 'pistol' | 'molotov';
  x: number;
  y: number;
  z: number;
  progress: number;
}

export interface FireZoneSnapshot {
  id: number;
  faction: Faction;
  x: number;
  z: number;
  radius: number;
  remaining: number;
}

export interface VFXEvent {
  id: number;
  type:
    | 'slash'
    | 'siege_ram'
    | 'pistol'
    | 'molotov_impact'
    | 'mine_spark'
    | 'hit'
    | 'build_dust'
    | 'build_complete'
    | 'unit_trained'
    | 'dropoff'
    | 'tier_up'
    | 'death';
  x: number;
  y: number;
  z: number;
  tx?: number;
  tz?: number;
  faction?: Faction;
  color?: number;
}

export interface GameSnapshot {
  tick: number;
  elapsed: number;
  winner: Faction | null;
  economies: Record<Faction, PlayerEconomy>;
  units: UnitSnapshot[];
  buildings: BuildingSnapshot[];
  resources: ResourceSnapshot[];
  projectiles: ProjectileSnapshot[];
  fireZones: FireZoneSnapshot[];
  vfxEvents: VFXEvent[];
}

export type NetPacket =
  | { kind: 'HELLO'; guestName?: string }
  | { kind: 'START'; hostFaction: Faction; guestFaction: Faction }
  | { kind: 'CMD'; command: GameCommand }
  | { kind: 'SNAPSHOT'; snapshot: GameSnapshot };
