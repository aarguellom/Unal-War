export type Faction = 'police' | 'rebels';
export type UnitType = 'worker' | 'melee' | 'ranged' | 'siege';
export type BuildingType = 'base' | 'house' | 'depot' | 'barracks' | 'tech' | 'wall' | 'gate';
export type ResourceKind = 'gold' | 'stone';
export type UnitState = 'idle' | 'walk' | 'gather' | 'return' | 'build' | 'attack' | 'dead';

export const MAP_GRID = 64;
export const TILE_SIZE = 2.0; // World units per grid cell => 128 x 128 world
export const MAP_WORLD_SIZE = MAP_GRID * TILE_SIZE;
export const SIM_DT = 1 / 20; // 20 Hz simulation tick
export const MAX_POP_CAP = 120;

export interface UnitSpec {
  type: UnitType;
  names: Record<Faction, string>;
  desc: Record<Faction, string>;
  costGold: number;
  costStone: number;
  trainTime: number; // seconds
  maxHp: number;
  damage: number;
  range: number; // world units
  cooldown: number; // seconds
  speed: number; // world units/sec
  vision: number; // world units
  radius: number;
  requiresTech?: boolean;
  requiresTier?: 2 | 3;
  buildingsOnly?: boolean;
}

export interface BuildingSpec {
  type: BuildingType;
  names: Record<Faction, string>;
  desc: Record<Faction, string>;
  costGold: number;
  costStone: number;
  buildTime: number; // seconds with 1 worker
  maxHp: number;
  size: number; // grid cells (size x size)
  vision: number;
  popBonus: number;
  trainable: UnitType[];
}

export interface TierSpec {
  tier: 1 | 2 | 3;
  names: Record<Faction, string>;
  costGold: number;
  costStone: number;
  researchTime: number; // seconds
  baseHpBonus: number; // added when reaching this tier
  unitHpMult: number; // multiplier over base unit HP
  unitDmgMult: number; // multiplier over base unit Damage
}

export const TIER_SPECS: Record<1 | 2 | 3, TierSpec> = {
  1: {
    tier: 1,
    names: { police: 'Tier 1 • Estación Local', rebels: 'Tier 1 • Asamblea Base' },
    costGold: 0,
    costStone: 0,
    researchTime: 0,
    baseHpBonus: 0,
    unitHpMult: 1.0,
    unitDmgMult: 1.0,
  },
  2: {
    tier: 2,
    names: { police: 'Tier 2 • Comando Operativo', rebels: 'Tier 2 • Bloque Movilizado' },
    costGold: 200,
    costStone: 180,
    researchTime: 10,
    baseHpBonus: 600,
    unitHpMult: 1.25,
    unitDmgMult: 1.25,
  },
  3: {
    tier: 3,
    names: { police: 'Tier 3 • Comando Metropolitano', rebels: 'Tier 3 • Ciudadela UNAL' },
    costGold: 350,
    costStone: 320,
    researchTime: 14,
    baseHpBonus: 800,
    unitHpMult: 1.55,
    unitDmgMult: 1.55,
  },
};

export const UNIT_SPECS: Record<UnitType, UnitSpec> = {
  worker: {
    type: 'worker',
    names: {
      police: 'Auxiliar Logístico',
      rebels: 'Brigadista UNAL',
    },
    desc: {
      police: 'Recolecta Oro/Piedra y construye CAIs',
      rebels: 'Recolecta Oro/Piedra y construye Facultades',
    },
    costGold: 50,
    costStone: 0,
    trainTime: 4.5,
    maxHp: 65,
    damage: 5,
    range: 1.8,
    cooldown: 1.2,
    speed: 5.4,
    vision: 14,
    radius: 0.65,
  },
  melee: {
    type: 'melee',
    names: {
      police: 'Policía Bolillo',
      rebels: 'Capucho Machete',
    },
    desc: {
      police: 'Cuerpo a cuerpo resistente con bolillo tonfa',
      rebels: 'Cuerpo a cuerpo ágil con machete',
    },
    costGold: 60,
    costStone: 20,
    trainTime: 5.0,
    maxHp: 130,
    damage: 15,
    range: 2.1,
    cooldown: 0.95,
    speed: 5.8,
    vision: 15,
    radius: 0.72,
  },
  ranged: {
    type: 'ranged',
    names: {
      police: 'Policía Pistola',
      rebels: 'Capucho Molotov',
    },
    desc: {
      police: 'Disparo preciso de alto daño a distancia',
      rebels: 'Lanza Molotov en arco con fuego en área (AoE)',
    },
    costGold: 80,
    costStone: 30,
    trainTime: 6.0,
    maxHp: 80,
    damage: 17,
    range: 12.5,
    cooldown: 1.15,
    speed: 5.3,
    vision: 17,
    radius: 0.68,
    requiresTech: true,
  },
  siege: {
    type: 'siege',
    names: {
      police: 'Tanqueta ESMAD',
      rebels: 'Camión Ariete UNAL',
    },
    desc: {
      police: 'Blindado ariete (Tier 3): altísima vida, destroza estructuras (no daña tropas).',
      rebels: 'Ariete blindado (Tier 3): altísima vida, destroza estructuras (no daña tropas).',
    },
    costGold: 160,
    costStone: 110,
    trainTime: 8.5,
    maxHp: 440,
    damage: 72,
    range: 2.5,
    cooldown: 1.45,
    speed: 3.9,
    vision: 16,
    radius: 1.05,
    requiresTier: 3,
    buildingsOnly: true,
  },
};

export const BUILDING_SPECS: Record<BuildingType, BuildingSpec> = {
  base: {
    type: 'base',
    names: {
      police: 'Estación de Policía',
      rebels: 'Auditorio Plaza Che',
    },
    desc: {
      police: 'Base Principal. Recibe recursos y crea Auxiliares.',
      rebels: 'Base Principal UNAL. Recibe recursos y crea Brigadistas.',
    },
    costGold: 0,
    costStone: 0,
    buildTime: 10,
    maxHp: 1600,
    size: 4,
    vision: 24,
    popBonus: 10,
    trainable: ['worker'],
  },
  house: {
    type: 'house',
    names: {
      police: 'Casa / Alojamiento',
      rebels: 'Casa / Residencia',
    },
    desc: {
      police: 'Aumenta población máxima en +10 (máx. 120).',
      rebels: 'Aumenta población máxima en +10 (máx. 120).',
    },
    costGold: 0,
    costStone: 50,
    buildTime: 4.0,
    maxHp: 320,
    size: 2,
    vision: 10,
    popBonus: 10,
    trainable: [],
  },
  depot: {
    type: 'depot',
    names: {
      police: 'Punto de Acopio',
      rebels: 'Centro de Acopio',
    },
    desc: {
      police: 'Entrega Oro y Piedra cerca de minas.',
      rebels: 'Entrega Oro y Piedra cerca de minas.',
    },
    costGold: 0,
    costStone: 70,
    buildTime: 4.0,
    maxHp: 380,
    size: 2,
    vision: 12,
    popBonus: 0,
    trainable: [],
  },
  barracks: {
    type: 'barracks',
    names: {
      police: 'CAI Policial',
      rebels: 'Facultad / Cambuche',
    },
    desc: {
      police: 'Entrena Bolillo, Pistola y Tanqueta (Tier 3).',
      rebels: 'Entrena Machete, Molotov y Ariete (Tier 3).',
    },
    costGold: 40,
    costStone: 140,
    buildTime: 7.0,
    maxHp: 750,
    size: 3,
    vision: 18,
    popBonus: 5,
    trainable: ['melee', 'ranged', 'siege'],
  },
  tech: {
    type: 'tech',
    names: {
      police: 'Armería / Mando',
      rebels: 'Caleta / Lab',
    },
    desc: {
      police: 'Entrena Pistola, Tanqueta y da +20% daño.',
      rebels: 'Entrena Molotov, Ariete y da +20% daño.',
    },
    costGold: 100,
    costStone: 100,
    buildTime: 8.0,
    maxHp: 550,
    size: 3,
    vision: 16,
    popBonus: 5,
    trainable: ['ranged', 'siege'],
  },
  wall: {
    type: 'wall',
    names: {
      police: 'Valla / Retén',
      rebels: 'Barricada',
    },
    desc: {
      police: 'Arrastra para crear vallas pegadas.',
      rebels: 'Arrastra para crear barricada.',
    },
    costGold: 0,
    costStone: 20,
    buildTime: 2.0,
    maxHp: 300,
    size: 1,
    vision: 8,
    popBonus: 0,
    trainable: [],
  },
  gate: {
    type: 'gate',
    names: {
      police: 'Puerta / Paso',
      rebels: 'Portón UNAL',
    },
    desc: {
      police: 'Solo pasan aliados. Pon libre o en valla.',
      rebels: 'Solo pasan aliados. Pon libre o en valla.',
    },
    costGold: 0,
    costStone: 45,
    buildTime: 3.0,
    maxHp: 460,
    size: 1,
    vision: 10,
    popBonus: 0,
    trainable: [],
  },
};

export const FACTION_META: Record<
  Faction,
  { name: string; shortName: string; primaryHex: string; colorInt: number }
> = {
  police: {
    name: 'POLICÍA NACIONAL',
    shortName: 'Policía',
    primaryHex: '#00994d',
    colorInt: 0x00a854,
  },
  rebels: {
    name: 'ENCAPUCHADOS UNAL',
    shortName: 'Encapuchados',
    primaryHex: '#d93829',
    colorInt: 0xe03d2e,
  },
};

export function gridToWorld(gx: number, gz: number, size = 1): { x: number; z: number } {
  return {
    x: (gx + size * 0.5) * TILE_SIZE - MAP_WORLD_SIZE * 0.5,
    z: (gz + size * 0.5) * TILE_SIZE - MAP_WORLD_SIZE * 0.5,
  };
}

export function worldToGrid(x: number, z: number): { gx: number; gz: number } {
  const gx = Math.floor((x + MAP_WORLD_SIZE * 0.5) / TILE_SIZE);
  const gz = Math.floor((z + MAP_WORLD_SIZE * 0.5) / TILE_SIZE);
  return {
    gx: Math.max(0, Math.min(MAP_GRID - 1, gx)),
    gz: Math.max(0, Math.min(MAP_GRID - 1, gz)),
  };
}

/**
 * Shared perimeter forest grid cells used by BOTH GameSim (solid BLOCK_ALL hitboxes
 * identical to walls) and ProceduralModels (3D tree rendering) so enemies can NEVER
 * walk through trees to bypass walls!
 */
export function getPerimeterTreeCells(): { gx: number; gz: number }[] {
  const cells: { gx: number; gz: number }[] = [];
  for (let i = 0; i < MAP_GRID; i++) {
    cells.push({ gx: i, gz: 0 });
    cells.push({ gx: i, gz: MAP_GRID - 1 });
  }
  for (let i = 1; i < MAP_GRID - 1; i++) {
    cells.push({ gx: 0, gz: i });
    cells.push({ gx: MAP_GRID - 1, gz: i });
  }
  return cells;
}
