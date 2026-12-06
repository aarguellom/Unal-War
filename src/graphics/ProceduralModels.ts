import * as THREE from 'three';
import {
  BuildingType,
  Faction,
  MAP_WORLD_SIZE,
  ResourceKind,
  UnitType,
  getPerimeterTreeCells,
  gridToWorld,
} from '../core/Config';

export interface UnitRig {
  root: THREE.Group;
  modelRoot: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  selectionRing: THREE.Mesh;
  hpBarGroup: THREE.Group;
  hpBarFill: THREE.Mesh;
  carryVisual: THREE.Mesh;
  flashMaterials: THREE.MeshStandardMaterial[];
  faction: Faction;
  type: UnitType;
  animPhase: number;
}

export interface BuildingRig {
  root: THREE.Group;
  structureGroup: THREE.Group;
  selectionRing: THREE.Mesh;
  hpBarGroup: THREE.Group;
  hpBarFill: THREE.Mesh;
  sirenBlue?: THREE.Mesh;
  sirenRed?: THREE.Mesh;
  sirenLight?: THREE.PointLight;
  beacon?: THREE.Mesh;
  flagMesh?: THREE.Mesh;
  floor2Group?: THREE.Group;
  floor3Group?: THREE.Group;
  roofGroup?: THREE.Group;
  floorStepHeight?: number;
  wallConnN?: THREE.Group;
  wallConnS?: THREE.Group;
  wallConnE?: THREE.Group;
  wallConnW?: THREE.Group;
  gatePivot?: THREE.Group;
  faction: Faction;
  type: BuildingType;
  size: number;
}

// Reusable procedural Canvas2D textures
function makeSignTexture(
  text: string,
  bgColor: string,
  fgColor: string,
  width = 256,
  height = 96
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, width - 8, height - 8);
  ctx.fillStyle = fgColor;
  ctx.font = '800 44px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, width / 2, height / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBrickTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c8b8a8';
  ctx.fillRect(0, 0, 256, 256);

  const rows = 12;
  const cols = 6;
  const rh = 256 / rows;
  const cw = 256 / cols;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const shade = ((r * 7 + c * 13) % 5) * 7 - 14;
      const red = Math.min(255, Math.max(0, 174 + shade));
      const green = Math.min(255, Math.max(0, 74 + Math.floor(shade * 0.5)));
      const blue = Math.min(255, Math.max(0, 52 + Math.floor(shade * 0.4)));
      ctx.fillStyle = `rgb(${red},${green},${blue})`;
      ctx.fillRect(c * cw + offset + 2, r * rh + 2, cw - 4, rh - 4);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeColombiaFlagTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 84;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fcd116';
  ctx.fillRect(0, 0, 128, 42);
  ctx.fillStyle = '#003893';
  ctx.fillRect(0, 42, 128, 21);
  ctx.fillStyle = '#ce1126';
  ctx.fillRect(0, 63, 128, 21);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMuralTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#efece6';
  ctx.fillRect(0, 0, 256, 192);
  // Stylized stencil silhouette inspired by Plaza Che iconic graphic wall
  ctx.fillStyle = '#1b1d22';
  ctx.beginPath();
  ctx.arc(128, 86, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d93829';
  ctx.fillRect(24, 146, 208, 16);
  ctx.fillStyle = '#f5c542';
  ctx.beginPath();
  ctx.arc(128, 52, 8, 0, Math.PI * 2);
  ctx.fill();
  // Text stripe
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 18px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('UNAL WAR • CIUDAD BLANCA', 128, 159);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTerrainTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Base Bogota savanna grass
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#5a7852');
  grad.addColorStop(0.5, '#628357');
  grad.addColorStop(1, '#587c4f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic ground variation tiles
  for (let i = 0; i < 420; i++) {
    const x = (i * 197) % size;
    const y = (i * 313) % size;
    const r = 18 + (i % 45);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(20,35,18,0.045)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Police concrete courtyard (NW corner)
  ctx.fillStyle = '#8b959e';
  ctx.fillRect(42, 42, 230, 230);
  ctx.strokeStyle = '#007a3d';
  ctx.lineWidth = 5;
  ctx.strokeRect(50, 50, 214, 214);

  // UNAL Plaza Che brick courtyard (SE corner)
  ctx.fillStyle = '#a4533c';
  ctx.fillRect(size - 272, size - 272, 230, 230);
  ctx.strokeStyle = '#e7dfd5';
  ctx.lineWidth = 5;
  ctx.strokeRect(size - 264, size - 264, 214, 214);

  // Diagonal Bogota Avenue (Avenida Calle 26 / NQS divider) from NE to SW
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-Math.PI / 4);
  // Sidewalks
  ctx.fillStyle = '#9aa3ab';
  ctx.fillRect(-size, -56, size * 2, 112);
  // Asphalt
  ctx.fillStyle = '#3a4048';
  ctx.fillRect(-size, -42, size * 2, 84);
  // Yellow double center dashed stripes
  ctx.strokeStyle = '#f2c138';
  ctx.lineWidth = 4;
  ctx.setLineDash([22, 18]);
  ctx.beginPath();
  ctx.moveTo(-size, 0);
  ctx.lineTo(size, 0);
  ctx.stroke();
  ctx.restore();

  // Connecting road between bases (NW to SE)
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#7e868d';
  ctx.fillRect(-size * 0.42, -24, size * 0.84, 48);
  ctx.fillStyle = '#4a5159';
  ctx.fillRect(-size * 0.42, -18, size * 0.84, 36);
  ctx.restore();

  // Subtle RTS grid lines
  ctx.strokeStyle = 'rgba(0,0,0,0.06)';
  ctx.lineWidth = 1;
  const step = size / 64;
  for (let i = 0; i <= 64; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * step);
    ctx.lineTo(size, i * step);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

let cachedPoliceSign: THREE.CanvasTexture | null = null;
let cachedCaiSign: THREE.CanvasTexture | null = null;
let cachedBrickTex: THREE.CanvasTexture | null = null;
let cachedFlagTex: THREE.CanvasTexture | null = null;
let cachedMuralTex: THREE.CanvasTexture | null = null;

function getSharedTextures() {
  if (!cachedPoliceSign) {
    cachedPoliceSign = makeSignTexture('POLICÍA', '#007a3d', '#ffffff');
    cachedCaiSign = makeSignTexture('CAI', '#007a3d', '#ffffff', 192, 72);
    cachedBrickTex = makeBrickTexture();
    cachedFlagTex = makeColombiaFlagTexture();
    cachedMuralTex = makeMuralTexture();
  }
  return {
    policeSign: cachedPoliceSign,
    caiSign: cachedCaiSign!,
    brickTex: cachedBrickTex!,
    flagTex: cachedFlagTex!,
    muralTex: cachedMuralTex!,
  };
}

function createHpBar(width: number, yPos: number): {
  group: THREE.Group;
  fill: THREE.Mesh;
} {
  const group = new THREE.Group();
  group.position.set(0, yPos, 0);

  const bgGeo = new THREE.PlaneGeometry(width + 0.12, 0.24);
  const bgMat = new THREE.MeshBasicMaterial({ color: 0x11161d, depthTest: false });
  const bg = new THREE.Mesh(bgGeo, bgMat);
  bg.renderOrder = 20;
  group.add(bg);

  const fillGeo = new THREE.PlaneGeometry(width, 0.15);
  fillGeo.translate(width * 0.5, 0, 0);
  const fillMat = new THREE.MeshBasicMaterial({ color: 0x35e06f, depthTest: false });
  const fill = new THREE.Mesh(fillGeo, fillMat);
  fill.position.set(-width * 0.5, 0, 0.01);
  fill.renderOrder = 21;
  group.add(fill);

  return { group, fill };
}

function enableShadows(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

export function createMapEnvironment(scene: THREE.Scene): THREE.Mesh {
  const groundGeo = new THREE.PlaneGeometry(MAP_WORLD_SIZE, MAP_WORLD_SIZE);
  const groundMat = new THREE.MeshStandardMaterial({
    map: makeTerrainTexture(),
    roughness: 0.92,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.name = 'GROUND';
  scene.add(ground);

  // Solid Bogota perimeter forest — 1-to-1 aligned with BLOCK_ALL grid cells (same hitbox as walls!)
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
  const foliageMat1 = new THREE.MeshStandardMaterial({ color: 0x2e5e32, roughness: 0.85, flatShading: true });
  const foliageMat2 = new THREE.MeshStandardMaterial({ color: 0x3b723b, roughness: 0.85, flatShading: true });

  const treeCells = getPerimeterTreeCells();
  treeCells.forEach((cell, idx) => {
    const pos = gridToWorld(cell.gx, cell.gz, 1);
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.35, 6), trunkMat);
    trunk.position.y = 0.68;
    tree.add(trunk);

    const hScale = 0.9 + ((cell.gx * 7 + cell.gz * 13) % 5) * 0.08;
    const crown = new THREE.Mesh(
      new THREE.ConeGeometry(1.02, 2.5 * hScale, 7),
      idx % 2 === 0 ? foliageMat1 : foliageMat2
    );
    crown.position.y = 1.2 + 1.25 * hScale;
    tree.add(crown);

    tree.position.set(pos.x, 0, pos.z);
    enableShadows(tree);
    scene.add(tree);
  });

  return ground;
}

export function createUnitRig(faction: Faction, type: UnitType): UnitRig {
  const root = new THREE.Group();
  const modelRoot = new THREE.Group();
  root.add(modelRoot);

  const flashMaterials: THREE.MeshStandardMaterial[] = [];
  const makeMat = (params: THREE.MeshStandardMaterialParameters) => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.72, ...params });
    flashMaterials.push(m);
    return m;
  };

  const skinMat = makeMat({ color: 0xe3b18a });
  const bootMat = makeMat({ color: 0x1d2024 });

  // Dedicated 3D Vehicle Rig for Tier 3 Siege Rams (Tanqueta ESMAD & Camión Ariete UNAL)
  if (type === 'siege') {
    const ringGeo = new THREE.RingGeometry(1.35, 1.65, 28);
    const ringMat = new THREE.MeshBasicMaterial({
      color: faction === 'police' ? 0x2df578 : 0xff5a45,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const selectionRing = new THREE.Mesh(ringGeo, ringMat);
    selectionRing.rotation.x = -Math.PI / 2;
    selectionRing.position.y = 0.06;
    selectionRing.visible = false;
    root.add(selectionRing);

    const torso = new THREE.Group(); // Main armored hull (lunges forward on ram!)
    const head = new THREE.Group(); // Turret / Roof rack
    const armL = new THREE.Group();
    const armR = new THREE.Group();
    const legL = new THREE.Group(); // Front axle wheels
    const legR = new THREE.Group(); // Rear axle wheels
    modelRoot.add(torso, legL, legR);
    torso.add(head, armL, armR);

    const tireMat = makeMat({ color: 0x181a1e, roughness: 0.9 });
    const hubMat = makeMat({ color: 0x8f9aa8, metalness: 0.65, roughness: 0.35 });

    // Front & rear heavy axles (rotate on drive!)
    legL.position.set(0, 0.44, 0.85);
    legR.position.set(0, 0.44, -0.85);
    for (const axle of [legL, legR]) {
      for (const sx of [-0.88, 0.88]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.32, 12), tireMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.x = sx;
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.35, 8), hubMat);
        hub.rotation.z = Math.PI / 2;
        hub.position.x = sx;
        axle.add(wheel, hub);
      }
    }

    if (faction === 'police') {
      // TANQUETA ESMAD / UNDMO
      const armorDark = makeMat({ color: 0x1d2530, metalness: 0.45, roughness: 0.48 });
      const armorBlue = makeMat({ color: 0x26394d, metalness: 0.4, roughness: 0.5 });
      const greenBand = makeMat({ color: 0x008a45, roughness: 0.5 });
      const yellowRam = makeMat({ color: 0xf5c542, roughness: 0.45 });
      const glassMat = makeMat({ color: 0x5ca4d6, roughness: 0.2, metalness: 0.5 });

      const hull = new THREE.Mesh(new THREE.BoxGeometry(1.68, 1.05, 2.55), armorDark);
      hull.position.set(0, 1.02, 0);
      const upperCab = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.65, 1.95), armorBlue);
      upperCab.position.set(0, 1.75, -0.15);
      const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.22, 2.35), greenBand);
      sideStripe.position.set(0, 1.05, 0);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.44, 0.12), glassMat);
      windshield.position.set(0, 1.74, 0.84);

      // Heavy front battering ram plow
      const plow = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.62, 0.42), armorDark);
      plow.position.set(0, 0.72, 1.46);
      const plowBlade = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.22, 0.46), yellowRam);
      plowBlade.position.set(0, 0.92, 1.5);

      // Headlights
      const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff5b8 });
      for (const lx of [-0.58, 0.58]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.1), lightMat);
        hl.position.set(lx, 1.24, 1.29);
        torso.add(hl);
      }

      // Top Water Cannon Turret + Police Beacon
      head.position.set(0, 2.1, 0.2);
      const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.28, 10), armorDark);
      const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.95, 8), hubMat);
      cannon.rotation.x = Math.PI / 2;
      cannon.position.set(0, 0.12, 0.48);
      const beaconB = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.2, 0.24),
        new THREE.MeshBasicMaterial({ color: 0x2b8cff })
      );
      beaconB.position.set(-0.22, 0.22, -0.45);
      const beaconR = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.2, 0.24),
        new THREE.MeshBasicMaterial({ color: 0xff3b30 })
      );
      beaconR.position.set(0.22, 0.22, -0.45);
      head.add(turretBase, cannon, beaconB, beaconR);

      torso.add(hull, upperCab, sideStripe, windshield, plow, plowBlade);
    } else {
      // CAMIÓN ARIETE UNAL (Improvised Armored Campus Battering Ram Truck)
      const steelMat = makeMat({ color: 0x2e3138, metalness: 0.55, roughness: 0.55 });
      const redMat = makeMat({ color: 0xb83025, roughness: 0.62 });
      const plateMat = makeMat({ color: 0x5c636e, metalness: 0.6, roughness: 0.45 });
      const woodMat = makeMat({ color: 0x7a4f2b, roughness: 0.85 });

      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.95, 2.6), steelMat);
      chassis.position.set(0, 0.96, 0);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.82, 1.7), redMat);
      cab.position.set(0, 1.72, -0.25);

      // Bolted side armor plates & tires
      const armorL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.85, 2.1), plateMat);
      armorL.position.set(-0.88, 1.25, -0.1);
      const armorR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.85, 2.1), plateMat);
      armorR.position.set(0.88, 1.25, -0.1);

      // Slotted armored windshield
      const slit = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 0.26, 0.12),
        makeMat({ color: 0x15181e })
      );
      slit.position.set(0, 1.78, 0.62);

      // Massive front steel I-beam battering ram + bolted tires!
      const ramBeam = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.48, 1.35), plateMat);
      ramBeam.position.set(0, 0.96, 1.58);
      const ramTip = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.56, 0.34), woodMat);
      ramTip.position.set(0, 0.96, 1.48);
      for (const tx of [-0.52, 0.52]) {
        const frontTire = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.13, 6, 10), tireMat);
        frontTire.position.set(tx, 0.96, 1.72);
        torso.add(frontTire);
      }

      // Roof rack + Crimson UNAL flag
      head.position.set(0, 2.18, -0.25);
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.18, 1.4), steelMat);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6), plateMat);
      pole.position.set(-0.5, 0.62, -0.45);
      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.45, 0.06),
        new THREE.MeshStandardMaterial({ color: 0xd93829 })
      );
      banner.position.set(-0.12, 0.95, -0.45);
      head.add(rack, pole, banner);

      torso.add(chassis, cab, armorL, armorR, slit, ramBeam, ramTip);
    }

    const carryVisual = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
    carryVisual.visible = false;
    torso.add(carryVisual);

    enableShadows(modelRoot);

    const hpBar = createHpBar(2.1, 3.05);
    hpBar.group.visible = false;
    root.add(hpBar.group);

    return {
      root,
      modelRoot,
      torso,
      head,
      armL,
      armR,
      legL,
      legR,
      selectionRing,
      hpBarGroup: hpBar.group,
      hpBarFill: hpBar.fill,
      carryVisual,
      flashMaterials,
      faction,
      type,
      animPhase: Math.random() * Math.PI * 2,
    };
  }

  // Selection Ring
  const ringGeo = new THREE.RingGeometry(0.75, 0.96, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: faction === 'police' ? 0x2df578 : 0xff5a45,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
  });
  const selectionRing = new THREE.Mesh(ringGeo, ringMat);
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.05;
  selectionRing.visible = false;
  root.add(selectionRing);

  // Legs
  const legColor = faction === 'police' ? 0x395130 : 0x385e8c;
  const legMat = makeMat({ color: legColor });

  const legL = new THREE.Group();
  legL.position.set(-0.2, 0.68, 0);
  const legLMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.66, 0.26), legMat);
  legLMesh.position.y = -0.33;
  const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.16, 0.32), bootMat);
  bootL.position.set(0, -0.6, 0.03);
  legL.add(legLMesh, bootL);

  const legR = new THREE.Group();
  legR.position.set(0.2, 0.68, 0);
  const legRMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.66, 0.26), legMat);
  legRMesh.position.y = -0.33;
  const bootR = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.16, 0.32), bootMat);
  bootR.position.set(0, -0.6, 0.03);
  legR.add(legRMesh, bootR);

  modelRoot.add(legL, legR);

  // Torso
  const torso = new THREE.Group();
  torso.position.set(0, 0.72, 0);
  modelRoot.add(torso);

  if (faction === 'police') {
    const shirtMat = makeMat({ color: 0x456338 });
    const torsoMesh = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 0.42), shirtMat);
    torsoMesh.position.y = 0.36;
    torso.add(torsoMesh);

    if (type !== 'worker') {
      // Iconic Colombian Police neon-lime reflective vest
      const vestMat = makeMat({ color: 0xb6eb28, emissive: 0x202e00, roughness: 0.45 });
      const vest = new THREE.Mesh(new THREE.BoxGeometry(0.73, 0.56, 0.46), vestMat);
      vest.position.y = 0.37;
      torso.add(vest);

      const stripeMat = makeMat({ color: 0x243b24 });
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.57, 0.48), stripeMat);
      stripe.position.y = 0.37;
      torso.add(stripe);
    }
  } else {
    // Rebel hoodie (black for fighters, grey/navy for worker)
    const hoodieMat = makeMat({ color: type === 'worker' ? 0x4a5568 : 0x22252b });
    const torsoMesh = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.74, 0.44), hoodieMat);
    torsoMesh.position.y = 0.37;
    torso.add(torsoMesh);

    // Backpack for worker/molotov
    if (type !== 'melee') {
      const packMat = makeMat({ color: type === 'worker' ? 0x8b4513 : 0x7c1d1d });
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.52, 0.22), packMat);
      pack.position.set(0, 0.38, -0.3);
      torso.add(pack);
    }
  }

  // Head
  const head = new THREE.Group();
  head.position.set(0, 0.76, 0);
  torso.add(head);

  const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), skinMat);
  headMesh.position.y = 0.25;
  head.add(headMesh);

  if (faction === 'police') {
    // Colombian Police cap / kepi
    const capMat = makeMat({ color: 0x3b5930 });
    const capTop = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.56), capMat);
    capTop.position.set(0, 0.54, 0);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.28), bootMat);
    visor.position.set(0, 0.46, 0.32);
    const badge = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.1, 0.05),
      makeMat({ color: 0xf5c542, metalness: 0.7 })
    );
    badge.position.set(0, 0.53, 0.29);
    head.add(capTop, visor, badge);
  } else if (type === 'worker') {
    // Student bandana / cap
    const hairMat = makeMat({ color: 0x221b17 });
    const hair = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.2, 0.54), hairMat);
    hair.position.set(0, 0.48, -0.02);
    head.add(hair);
  } else {
    // Iconic Encapuchado hood + cloth face mask
    const hoodColor = type === 'melee' ? 0x1e2127 : 0x6e1818;
    const hoodMat = makeMat({ color: hoodColor });
    const hoodShell = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.58, 0.58), hoodMat);
    hoodShell.position.set(0, 0.28, -0.02);
    head.add(hoodShell);

    const maskMat = makeMat({ color: type === 'melee' ? 0x6d747e : 0x2b2d34 });
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.28, 0.12), maskMat);
    mask.position.set(0, 0.15, 0.26);
    head.add(mask);
  }

  // Arms
  const armMat = makeMat({
    color: faction === 'police' ? 0x456338 : type === 'worker' ? 0x4a5568 : 0x22252b,
  });

  const armL = new THREE.Group();
  armL.position.set(-0.46, 0.64, 0);
  const armLMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.62, 0.22), armMat);
  armLMesh.position.y = -0.26;
  const handL = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.16, 0.19), skinMat);
  handL.position.y = -0.56;
  armL.add(armLMesh, handL);

  const armR = new THREE.Group();
  armR.position.set(0.46, 0.64, 0);
  const armRMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.62, 0.22), armMat);
  armRMesh.position.y = -0.26;
  const handR = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.16, 0.19), skinMat);
  handR.position.y = -0.56;
  armR.add(armRMesh, handR);

  torso.add(armL, armR);

  // Weapons / Tools attached to Right Hand
  if (type === 'worker') {
    // Pickaxe
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 0.95, 6),
      makeMat({ color: 0x7a4f2b })
    );
    handle.rotation.x = Math.PI / 2;
    handle.position.set(0, -0.56, 0.38);
    const pickHead = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.1, 0.12),
      makeMat({ color: 0x9aa4b2, metalness: 0.7, roughness: 0.35 })
    );
    pickHead.position.set(0, -0.56, 0.8);
    armR.add(handle, pickHead);
  } else if (faction === 'police' && type === 'melee') {
    // Black Police Bolillo / Tonfa
    const batonMat = makeMat({ color: 0x16191f, roughness: 0.4 });
    const baton = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.92, 8), batonMat);
    baton.rotation.x = Math.PI / 2;
    baton.position.set(0, -0.56, 0.42);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 6), batonMat);
    grip.position.set(0, -0.46, 0.16);
    armR.add(baton, grip);
  } else if (faction === 'police' && type === 'ranged') {
    // Service Pistol
    const gunMat = makeMat({ color: 0x222830, metalness: 0.65, roughness: 0.35 });
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.44), gunMat);
    slide.position.set(0, -0.52, 0.28);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 0.12), gunMat);
    handle.position.set(0, -0.62, 0.12);
    armR.add(slide, handle);
  } else if (faction === 'rebels' && type === 'melee') {
    // Gleaming Silver Machete
    const hilt = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.1, 0.24),
      makeMat({ color: 0x261a12 })
    );
    hilt.position.set(0, -0.56, 0.16);
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.16, 0.92),
      makeMat({ color: 0xd9e3ef, metalness: 0.85, roughness: 0.2 })
    );
    blade.position.set(0, -0.54, 0.72);
    armR.add(hilt, blade);
  } else if (faction === 'rebels' && type === 'ranged') {
    // Lit Molotov Cocktail Bottle
    const bottle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.11, 0.36, 8),
      makeMat({ color: 0x3b8c2a, roughness: 0.25 })
    );
    bottle.position.set(0, -0.54, 0.22);
    bottle.rotation.x = 0.4;
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.1, 0.24, 6),
      new THREE.MeshBasicMaterial({ color: 0xff7b1c })
    );
    flame.position.set(0, -0.32, 0.3);
    armR.add(bottle, flame);
  }

  // Carried resource nugget visual (visible when worker is returning Gold or Stone)
  const carryVisual = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.24, 0),
    new THREE.MeshStandardMaterial({ color: 0xf5c542, metalness: 0.6, roughness: 0.3 })
  );
  carryVisual.position.set(0, 0.42, 0.42);
  carryVisual.visible = false;
  torso.add(carryVisual);

  enableShadows(modelRoot);

  const hpBar = createHpBar(1.2, 2.35);
  hpBar.group.visible = false;
  root.add(hpBar.group);

  return {
    root,
    modelRoot,
    torso,
    head,
    armL,
    armR,
    legL,
    legR,
    selectionRing,
    hpBarGroup: hpBar.group,
    hpBarFill: hpBar.fill,
    carryVisual,
    flashMaterials,
    faction,
    type,
    animPhase: Math.random() * Math.PI * 2,
  };
}

export function createBuildingRig(faction: Faction, type: BuildingType, size: number): BuildingRig {
  const { policeSign, caiSign, brickTex, flagTex, muralTex } = getSharedTextures();
  const root = new THREE.Group();
  const structureGroup = new THREE.Group();
  root.add(structureGroup);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.72 });
  const greenPoliceMat = new THREE.MeshStandardMaterial({ color: 0x007a3d, roughness: 0.55 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x4b7fa8,
    roughness: 0.2,
    metalness: 0.45,
  });
  const darkRoofMat = new THREE.MeshStandardMaterial({ color: 0x4c545e, roughness: 0.85 });
  const brickMat = new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.88 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xd8d5ce, roughness: 0.85 });

  let sirenBlue: THREE.Mesh | undefined;
  let sirenRed: THREE.Mesh | undefined;
  let sirenLight: THREE.PointLight | undefined;
  let beacon: THREE.Mesh | undefined;
  let flagMesh: THREE.Mesh | undefined;
  let floor2Group: THREE.Group | undefined;
  let floor3Group: THREE.Group | undefined;
  let roofGroup: THREE.Group | undefined;
  let floorStepHeight: number | undefined;
  let wallConnN: THREE.Group | undefined;
  let wallConnS: THREE.Group | undefined;
  let wallConnE: THREE.Group | undefined;
  let wallConnW: THREE.Group | undefined;
  let gatePivot: THREE.Group | undefined;

  if (faction === 'police' && type === 'base') {
    // Estación de Policía Nacional (Tier 1 -> Tier 2: +1 piso -> Tier 3: Torre Comando + Helipuerto)
    const goldTrimMat = new THREE.MeshStandardMaterial({
      color: 0xf5c542,
      metalness: 0.72,
      roughness: 0.28,
    });
    floorStepHeight = 2.35;

    const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.4, 7.2), darkRoofMat);
    basePlinth.position.y = 0.2;
    structureGroup.add(basePlinth);

    const body = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.0, 5.4), whiteMat);
    body.position.set(0, 1.9, -0.3);
    structureGroup.add(body);

    // Institutional Green floor-1 crown
    const trim = new THREE.Mesh(new THREE.BoxGeometry(6.7, 0.55, 5.7), greenPoliceMat);
    trim.position.set(0, 3.55, -0.3);
    structureGroup.add(trim);

    // Entrance portico with "POLICÍA" sign
    const portico = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.0, 1.8), whiteMat);
    portico.position.set(0.8, 1.4, 2.6);
    structureGroup.add(portico);

    const door = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.6, 0.15), glassMat);
    door.position.set(0.8, 1.2, 3.52);
    structureGroup.add(door);

    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(3.3, 0.65, 0.25),
      new THREE.MeshStandardMaterial({ map: policeSign, roughness: 0.4 })
    );
    signBoard.position.set(0.8, 2.55, 3.5);
    structureGroup.add(signBoard);

    // Windows floor 1
    const winFront = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.9, 0.12), glassMat);
    winFront.position.set(-1.7, 2.1, 2.42);
    structureGroup.add(winFront);

    // --- TIER 2 EXTRA FLOOR (Piso 2) ---
    floor2Group = new THREE.Group();
    floor2Group.position.set(0, 3.82, -0.3);
    const f2Body = new THREE.Mesh(new THREE.BoxGeometry(5.9, 2.0, 4.9), whiteMat);
    f2Body.position.y = 1.0;
    const f2Glass = new THREE.Mesh(new THREE.BoxGeometry(6.05, 0.95, 5.05), glassMat);
    f2Glass.position.y = 1.05;
    const f2Trim = new THREE.Mesh(new THREE.BoxGeometry(6.25, 0.42, 5.25), greenPoliceMat);
    f2Trim.position.y = 2.16;
    floor2Group.add(f2Body, f2Glass, f2Trim);
    floor2Group.visible = false;
    floor2Group.scale.y = 0.05;
    structureGroup.add(floor2Group);

    // --- TIER 3 EXTRA FLOOR (Piso 3 Comando Metropolitano + Helipuerto) ---
    floor3Group = new THREE.Group();
    floor3Group.position.set(0, 6.17, -0.3);
    const f3Body = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.0, 4.3), whiteMat);
    f3Body.position.y = 1.0;
    const f3Glass = new THREE.Mesh(new THREE.BoxGeometry(5.36, 0.95, 4.46), glassMat);
    f3Glass.position.y = 1.05;
    const f3Trim = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.42, 4.7), greenPoliceMat);
    f3Trim.position.y = 2.16;
    const f3GoldBand = new THREE.Mesh(new THREE.BoxGeometry(5.68, 0.16, 4.78), goldTrimMat);
    f3GoldBand.position.y = 2.4;
    const radar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.18, 1.5, 8),
      new THREE.MeshStandardMaterial({ color: 0xd0d8e0, metalness: 0.7 })
    );
    radar.position.set(-1.9, 3.0, -1.2);
    const helipad = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.15, 24),
      new THREE.MeshBasicMaterial({ color: 0xf5c542, side: THREE.DoubleSide })
    );
    helipad.rotation.x = -Math.PI / 2;
    helipad.position.set(0.7, 2.52, -0.2);
    floor3Group.add(f3Body, f3Glass, f3Trim, f3GoldBand, radar, helipad);
    floor3Group.visible = false;
    floor3Group.scale.y = 0.05;
    structureGroup.add(floor3Group);

    // --- MOVABLE ROOF GROUP (Sirens + Flag rise automatically with each new floor!) ---
    roofGroup = new THREE.Group();
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.2, 0.45), darkRoofMat);
    barBase.position.set(-0.6, 3.92, -0.2);
    sirenBlue = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.26, 0.4),
      new THREE.MeshStandardMaterial({ color: 0x1d7bff, emissive: 0x1d7bff, emissiveIntensity: 1.5 })
    );
    sirenBlue.position.set(-0.92, 4.12, -0.2);
    sirenRed = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.26, 0.4),
      new THREE.MeshStandardMaterial({ color: 0xff2b2b, emissive: 0xff2b2b, emissiveIntensity: 1.5 })
    );
    sirenRed.position.set(-0.28, 4.12, -0.2);
    roofGroup.add(barBase, sirenBlue, sirenRed);

    sirenLight = new THREE.PointLight(0x2a7fff, 2.5, 11);
    sirenLight.position.set(-0.6, 4.8, -0.2);
    roofGroup.add(sirenLight);

    // Colombian Flagpole
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 2.8, 8),
      new THREE.MeshStandardMaterial({ color: 0xc0c8d0, metalness: 0.7 })
    );
    pole.position.set(2.1, 5.0, 1.2);
    flagMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.95),
      new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide })
    );
    flagMesh.position.set(2.85, 5.85, 1.2);
    roofGroup.add(pole, flagMesh);
    structureGroup.add(roofGroup);
  } else if (faction === 'police' && type === 'house') {
    // Casa / Alojamiento Policial (2x2 +10 Pop)
    const pad = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.25, 3.6), darkRoofMat);
    pad.position.y = 0.12;
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.75, 2.8), whiteMat);
    body.position.set(0, 1.12, 0);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.45, 1.15, 4), greenPoliceMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0, 2.55, 0);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.1, 0.12), darkRoofMat);
    door.position.set(0, 0.78, 1.42);
    for (const wx of [-0.88, 0.88]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.56, 0.12), glassMat);
      win.position.set(wx, 1.28, 1.42);
      structureGroup.add(win);
    }
    structureGroup.add(pad, body, roof, door);
  } else if (faction === 'police' && type === 'depot') {
    // Punto de Acopio Policial (2x2 supply depot for Gold & Stone)
    const pad = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.25, 3.6), darkRoofMat);
    pad.position.y = 0.12;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.28, 3.2), greenPoliceMat);
    roof.position.set(0, 2.35, 0);
    roof.rotation.z = 0.08;
    structureGroup.add(pad, roof);

    for (const sx of [-1.4, 1.4]) {
      for (const sz of [-1.25, 1.25]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.1, 0.16), whiteMat);
        post.position.set(sx, 1.2, sz);
        structureGroup.add(post);
      }
    }
    const crateGold = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 0.7, 0.9),
      new THREE.MeshStandardMaterial({ color: 0xf5c542, metalness: 0.55, roughness: 0.35 })
    );
    crateGold.position.set(-0.6, 0.6, 0.3);
    const crateStone = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 0.65, 0.95),
      new THREE.MeshStandardMaterial({ color: 0x9aa7b8, roughness: 0.8 })
    );
    crateStone.position.set(0.65, 0.55, -0.35);
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.42, 0.14),
      new THREE.MeshStandardMaterial({
        map: makeSignTexture('ACOPIO', '#007a3d', '#ffffff', 192, 64),
      })
    );
    banner.position.set(0, 2.42, 1.62);
    structureGroup.add(crateGold, crateStone, banner);
  } else if (faction === 'police' && type === 'barracks') {
    // Iconic Colombian Octagonal CAI!
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.5, 0.35, 8), greenPoliceMat);
    base.position.y = 0.18;
    const lowerWall = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.2, 1.45, 8), whiteMat);
    lowerWall.position.y = 1.08;
    const windows = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 1.25, 8), glassMat);
    windows.position.y = 2.4;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.45, 0.75, 8), greenPoliceMat);
    crown.position.y = 3.35;
    const roofCap = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.35, 0.2, 8), whiteMat);
    roofCap.position.y = 3.82;

    // CAI sign panels on front & side
    const caiSignMat = new THREE.MeshStandardMaterial({ map: caiSign, roughness: 0.4 });
    for (let i = 0; i < 4; i++) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 0.58), caiSignMat);
      const ang = (i * Math.PI) / 2;
      panel.position.set(Math.sin(ang) * 2.45, 3.35, Math.cos(ang) * 2.45);
      panel.rotation.y = ang;
      structureGroup.add(panel);
    }

    beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.4, 0.65, 10),
      new THREE.MeshStandardMaterial({ color: 0x00e5ff, emissive: 0x00d0ff, emissiveIntensity: 1.6 })
    );
    beacon.position.y = 4.25;
    // Soft additive halo sphere instead of a dynamic PointLight (prevents Three.js shader recompilation hitches!)
    const beaconHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.68, 8, 8),
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.25,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    beaconHalo.position.y = 4.35;

    structureGroup.add(base, lowerWall, windows, crown, roofCap, beacon, beaconHalo);
  } else if (faction === 'police' && type === 'tech') {
    // Armería / Puesto de Mando Táctico
    const pad = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.25, 5.2), darkRoofMat);
    pad.position.y = 0.12;
    const tentMat = new THREE.MeshStandardMaterial({ color: 0x3b5930, roughness: 0.8 });
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.8, 4), tentMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 3.1;
    structureGroup.add(pad, roof);

    for (const sx of [-1.9, 1.9]) {
      for (const sz of [-1.9, 1.9]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.3, 6), darkRoofMat);
        post.position.set(sx, 1.2, sz);
        structureGroup.add(post);
      }
    }
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 1.1), greenPoliceMat);
    crate1.position.set(-0.7, 0.7, 0.5);
    const crate2 = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.75, 1.0),
      new THREE.MeshStandardMaterial({ color: 0xb6eb28, roughness: 0.5 })
    );
    crate2.position.set(0.9, 0.6, -0.4);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 2.6, 6), whiteMat);
    antenna.position.set(1.8, 3.8, -1.6);
    structureGroup.add(crate1, crate2, antenna);
  } else if (faction === 'police' && type === 'wall') {
    // Seamless 4-way connected Police Steel Barrier / Valla (ZERO gaps between tiles!)
    const barMat = new THREE.MeshStandardMaterial({ color: 0x2b3440, metalness: 0.6, roughness: 0.4 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf5c542, roughness: 0.45 });

    // Central sturdy tactical pillar
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.38, 0.56), barMat);
    post.position.y = 0.69;
    const postCap = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.16, 0.6), greenPoliceMat);
    postCap.position.y = 1.42;
    structureGroup.add(post, postCap);

    const makePoliceArm = (rotY: number) => {
      const arm = new THREE.Group();
      arm.rotation.y = rotY;
      // Spans 1.08 from center (+0.54) so adjacent walls overlap slightly with ZERO gap!
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.08, 1.24, 0.44), barMat);
      frame.position.set(0.54, 0.62, 0);
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.28, 0.48), stripeMat);
      band.position.set(0.54, 0.88, 0);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.14, 0.48), greenPoliceMat);
      rail.position.set(0.54, 1.26, 0);
      arm.add(frame, band, rail);
      return arm;
    };

    wallConnE = makePoliceArm(0);
    wallConnW = makePoliceArm(Math.PI);
    wallConnN = makePoliceArm(Math.PI / 2);
    wallConnS = makePoliceArm(-Math.PI / 2);
    wallConnN.visible = false;
    wallConnS.visible = false;
    structureGroup.add(wallConnN, wallConnS, wallConnE, wallConnW);
  } else if (faction === 'police' && type === 'gate') {
    // Puerta / Talanguera Policial (lifts smoothly open for allied Police, locks out Rebels!)
    const barMat = new THREE.MeshStandardMaterial({ color: 0x2b3440, metalness: 0.6, roughness: 0.4 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf5c542, roughness: 0.45 });

    // Two side gateposts positioned at tile edges so they fuse directly with neighboring walls!
    for (const sx of [-0.9, 0.9]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 2.35, 0.56), whiteMat);
      pillar.position.set(sx, 1.18, 0);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.28, 0.62), greenPoliceMat);
      cap.position.set(sx, 2.42, 0);
      structureGroup.add(pillar, cap);
    }

    // Overhead police checkpoint arch
    const arch = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.34, 0.44), greenPoliceMat);
    arch.position.set(0, 2.32, 0);
    const gateSign = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.34, 0.48),
      new THREE.MeshStandardMaterial({
        map: makeSignTexture('PASO', '#007a3d', '#f5c542', 160, 48),
      })
    );
    gateSign.position.set(0, 2.32, 0);
    structureGroup.add(arch, gateSign);

    // Animated lifting boom barrier + armored gate leaf
    gatePivot = new THREE.Group();
    gatePivot.position.set(-0.78, 0.95, 0);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.24, 0.2), stripeMat);
    boom.position.set(0.8, 0, 0);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.68, 0.12), barMat);
    skirt.position.set(0.8, -0.42, 0);
    gatePivot.add(boom, skirt);
    structureGroup.add(gatePivot);
  } else if (faction === 'rebels' && type === 'base') {
    // Auditorio "Plaza Che" (Tier 1 -> Tier 2: +1 piso galería -> Tier 3: Torre Ciudadela UNAL)
    const goldTrimMat = new THREE.MeshStandardMaterial({
      color: 0xf5c542,
      metalness: 0.7,
      roughness: 0.3,
    });
    floorStepHeight = 2.2;

    const plaza = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.45, 7.4), brickMat);
    plaza.position.y = 0.22;
    structureGroup.add(plaza);

    // Lower brick base (Floor 1)
    const lower = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.5, 5.8), brickMat);
    lower.position.y = 1.15;
    structureGroup.add(lower);

    // Colorful student protest banners on ground level
    const bannerColors = [0xd93829, 0x8e24aa, 0xf5c542, 0x1e88e5];
    bannerColors.forEach((col, i) => {
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 1.2, 0.08),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 })
      );
      b.position.set(-1.8 + i * 1.2, 1.25, 3.0);
      structureGroup.add(b);
    });

    // --- TIER 2 EXTRA FLOOR (Galería Ciudad Blanca + ladrillo) ---
    floor2Group = new THREE.Group();
    floor2Group.position.set(0, 1.85, 0);
    const f2Core = new THREE.Mesh(new THREE.BoxGeometry(5.9, 1.95, 5.5), brickMat);
    f2Core.position.y = 0.98;
    const f2Glass = new THREE.Mesh(new THREE.BoxGeometry(6.05, 0.85, 5.65), glassMat);
    f2Glass.position.y = 1.0;
    const f2Slab = new THREE.Mesh(new THREE.BoxGeometry(6.35, 0.3, 5.95), whiteMat);
    f2Slab.position.y = 2.08;
    for (const cx of [-2.6, 0, 2.6]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.0, 0.32), whiteMat);
      col.position.set(cx, 1.0, 2.82);
      floor2Group.add(col);
    }
    floor2Group.add(f2Core, f2Glass, f2Slab);
    floor2Group.visible = false;
    floor2Group.scale.y = 0.05;
    structureGroup.add(floor2Group);

    // --- TIER 3 EXTRA FLOOR (Nivel Monumental Ciudadela UNAL) ---
    floor3Group = new THREE.Group();
    floor3Group.position.set(0, 4.05, 0);
    const f3Core = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.95, 5.1), whiteMat);
    f3Core.position.y = 0.98;
    const f3Glass = new THREE.Mesh(new THREE.BoxGeometry(5.65, 0.85, 5.25), glassMat);
    f3Glass.position.y = 1.0;
    const f3Band = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.25, 5.4), goldTrimMat);
    f3Band.position.y = 2.06;
    const rebelFlagPole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 3.0, 8),
      darkRoofMat
    );
    rebelFlagPole.position.set(-2.3, 3.4, 2.1);
    const rebelBanner = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.9),
      new THREE.MeshStandardMaterial({ color: 0xd93829, side: THREE.DoubleSide })
    );
    rebelBanner.position.set(-1.55, 4.3, 2.1);
    flagMesh = rebelBanner;
    floor3Group.add(f3Core, f3Glass, f3Band, rebelFlagPole, rebelBanner);
    floor3Group.visible = false;
    floor3Group.scale.y = 0.05;
    structureGroup.add(floor3Group);

    // --- MOVABLE VAULT ROOF GROUP (Rises smoothly as Floor 2 & Floor 3 appear!) ---
    roofGroup = new THREE.Group();
    const vaultGeo = new THREE.CylinderGeometry(2.85, 3.15, 6.2, 8, 1, false, 0, Math.PI);
    const vault = new THREE.Mesh(vaultGeo, whiteMat);
    vault.rotation.z = Math.PI / 2;
    vault.rotation.y = Math.PI / 2;
    vault.position.set(0, 1.7, 0);
    roofGroup.add(vault);

    const muralWall = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 2.5),
      new THREE.MeshStandardMaterial({ map: muralTex, roughness: 0.8 })
    );
    muralWall.position.set(0, 2.5, 3.12);
    roofGroup.add(muralWall);
    structureGroup.add(roofGroup);
  } else if (faction === 'rebels' && type === 'house') {
    // Casa / Residencia Estudiantil UNAL (2x2 +10 Pop)
    const pad = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.25, 3.6), concreteMat);
    pad.position.y = 0.12;
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.75, 2.7), brickMat);
    body.position.set(0, 1.12, -0.1);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(2.4, 1.1, 4),
      new THREE.MeshStandardMaterial({ color: 0x8f2d24, roughness: 0.8 })
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0, 2.52, -0.1);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.1, 0.12), darkRoofMat);
    door.position.set(-0.4, 0.78, 1.28);
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.6, 0.12), whiteMat);
    win.position.set(0.65, 1.28, 1.28);
    // Small colorful camp tent beside house
    const miniTent = new THREE.Mesh(
      new THREE.ConeGeometry(0.68, 0.75, 4),
      new THREE.MeshStandardMaterial({ color: 0xf5a623, roughness: 0.7 })
    );
    miniTent.rotation.y = Math.PI / 4;
    miniTent.position.set(1.15, 0.6, 1.15);
    structureGroup.add(pad, body, roof, door, win, miniTent);
  } else if (faction === 'rebels' && type === 'depot') {
    // Centro de Acopio UNAL (2x2 brick/wood supply camp for Gold & Stone)
    const pad = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.24, 3.6), brickMat);
    pad.position.y = 0.12;
    const tarp = new THREE.Mesh(
      new THREE.BoxGeometry(3.5, 0.22, 3.2),
      new THREE.MeshStandardMaterial({ color: 0x1e6091, roughness: 0.72 })
    );
    tarp.position.set(0, 2.28, 0);
    tarp.rotation.x = -0.1;
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5432, roughness: 0.85 });
    structureGroup.add(pad, tarp);

    for (const sx of [-1.4, 1.4]) {
      for (const sz of [-1.25, 1.25]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.15, 6), woodMat);
        post.position.set(sx, 1.15, sz);
        structureGroup.add(post);
      }
    }
    const goldSack = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.52, 0),
      new THREE.MeshStandardMaterial({ color: 0xf5c542, metalness: 0.5, roughness: 0.4 })
    );
    goldSack.position.set(-0.65, 0.65, 0.35);
    const stonePile = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.58, 0),
      new THREE.MeshStandardMaterial({ color: 0x9aa7b8, roughness: 0.85 })
    );
    stonePile.position.set(0.65, 0.65, -0.25);
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.42, 0.14),
      new THREE.MeshStandardMaterial({
        map: makeSignTexture('ACOPIO', '#b83227', '#ffffff', 192, 64),
      })
    );
    sign.position.set(0, 2.32, 1.62);
    structureGroup.add(goldSack, stonePile, sign);
  } else if (faction === 'rebels' && type === 'barracks') {
    // Facultad de Ladrillo UNAL + Cambuche + Llantas
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.3, 5.6), concreteMat);
    plinth.position.y = 0.15;
    const mainBlock = new THREE.Mesh(new THREE.BoxGeometry(4.8, 3.2, 3.6), brickMat);
    mainBlock.position.set(0, 1.85, -0.5);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(5.05, 0.35, 3.85), whiteMat);
    cornice.position.set(0, 3.55, -0.5);

    // Arched door & windows
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.75, 0.2), darkRoofMat);
    door.position.set(0, 1.15, 1.32);
    for (const wx of [-1.5, 1.5]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.9, 0.15), whiteMat);
      w.position.set(wx, 2.35, 1.32);
      structureGroup.add(w);
    }

    // Cambuche canopy tent in front right
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(1.25, 0.65, 4),
      new THREE.MeshStandardMaterial({ color: 0xe64a19, roughness: 0.65 })
    );
    canopy.rotation.y = Math.PI / 4;
    canopy.position.set(1.55, 1.8, 1.85);

    // Tire stack front left
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.9 });
    for (let t = 0; t < 3; t++) {
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.16, 6, 12), tireMat);
      tire.rotation.x = Math.PI / 2;
      tire.position.set(-1.75 + (t % 2) * 0.2, 0.36 + t * 0.3, 1.8);
      structureGroup.add(tire);
    }

    structureGroup.add(plinth, mainBlock, cornice, door, canopy);
  } else if (faction === 'rebels' && type === 'tech') {
    // Caleta / Laboratorio Artesanal
    const slab = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.28, 5.2), concreteMat);
    slab.position.y = 0.14;
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 0.25, 4.2),
      new THREE.MeshStandardMaterial({ color: 0x8f2424, roughness: 0.8 })
    );
    roof.position.set(0, 2.55, 0);
    roof.rotation.x = 0.12;
    structureGroup.add(slab, roof);

    for (const sx of [-1.9, 1.9]) {
      for (const sz of [-1.7, 1.7]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.4, 0.22), whiteMat);
        post.position.set(sx, 1.3, sz);
        structureGroup.add(post);
      }
    }
    const fuel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.45, 1.15, 10),
      new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.4 })
    );
    fuel.position.set(-0.9, 0.8, 0.4);
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.75, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x438a2e, roughness: 0.6 })
    );
    crate.position.set(0.85, 0.65, -0.3);
    structureGroup.add(fuel, crate);
  } else if (faction === 'rebels' && type === 'gate') {
    // Portón / Paso UNAL (swings open for allied Rebels, blocks Police!)
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x2b2d34, metalness: 0.6, roughness: 0.45 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc93026, roughness: 0.6 });

    for (const sx of [-0.9, 0.9]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 2.35, 0.56), brickMat);
      pillar.position.set(sx, 1.18, 0);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.26, 0.62), whiteMat);
      cap.position.set(sx, 2.42, 0);
      structureGroup.add(pillar, cap);
    }

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.32, 0.44), whiteMat);
    lintel.position.set(0, 2.34, 0);
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.34, 0.48),
      new THREE.MeshStandardMaterial({
        map: makeSignTexture('UNAL', '#b83227', '#ffffff', 160, 48),
      })
    );
    banner.position.set(0, 2.34, 0);
    structureGroup.add(lintel, banner);

    // Swinging iron campus gate leaf
    gatePivot = new THREE.Group();
    gatePivot.position.set(-0.78, 0, 0);
    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.62, 1.35, 0.18), steelMat);
    doorPanel.position.set(0.8, 0.72, 0);
    const redStripe = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.28, 0.22), redMat);
    redStripe.position.set(0.8, 0.95, 0);
    gatePivot.add(doorPanel, redStripe);
    structureGroup.add(gatePivot);
  } else {
    // Seamless 4-way connected Rebel Barricade / Barricada de Llantas (ZERO gaps!)
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.9 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5432, roughness: 0.85 });

    const centerPost = new THREE.Mesh(new THREE.BoxGeometry(0.54, 1.25, 0.54), woodMat);
    centerPost.position.y = 0.62;
    const centerTire = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.16, 6, 10), tireMat);
    centerTire.rotation.x = Math.PI / 2;
    centerTire.position.y = 1.25;
    structureGroup.add(centerPost, centerTire);

    const makeRebelArm = (rotY: number) => {
      const arm = new THREE.Group();
      arm.rotation.y = rotY;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(1.08, 1.05, 0.42), woodMat);
      plank.position.set(0.54, 0.55, 0);
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.15, 6, 10), tireMat);
      tire.position.set(0.54, 0.52, 0.26);
      arm.add(plank, tire);
      return arm;
    };

    wallConnE = makeRebelArm(0);
    wallConnW = makeRebelArm(Math.PI);
    wallConnN = makeRebelArm(Math.PI / 2);
    wallConnS = makeRebelArm(-Math.PI / 2);
    wallConnN.visible = false;
    wallConnS.visible = false;
    structureGroup.add(wallConnN, wallConnS, wallConnE, wallConnW);
  }

  enableShadows(structureGroup);

  const ringRadius = size * 1.15;
  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(ringRadius - 0.22, ringRadius, 32),
    new THREE.MeshBasicMaterial({
      color: faction === 'police' ? 0x2df578 : 0xff5a45,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
    })
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.06;
  selectionRing.visible = false;
  root.add(selectionRing);

  const hpBar = createHpBar(size * 1.15, type === 'wall' ? 1.8 : type === 'gate' ? 2.8 : 4.8);
  hpBar.group.visible = false;
  root.add(hpBar.group);

  return {
    root,
    structureGroup,
    selectionRing,
    hpBarGroup: hpBar.group,
    hpBarFill: hpBar.fill,
    sirenBlue,
    sirenRed,
    sirenLight,
    beacon,
    flagMesh,
    floor2Group,
    floor3Group,
    roofGroup,
    floorStepHeight,
    wallConnN,
    wallConnS,
    wallConnE,
    wallConnW,
    gatePivot,
    faction,
    type,
    size,
  };
}

export function createResourceNodeMesh(kind: ResourceKind): THREE.Group {
  const group = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({
    color: kind === 'gold' ? 0x75644e : 0x8d97a4,
    roughness: 0.88,
    flatShading: true,
  });

  const offsets = [
    { x: 0, y: 0.85, z: 0, s: 1.25 },
    { x: -0.9, y: 0.55, z: 0.55, s: 0.85 },
    { x: 0.85, y: 0.6, z: 0.45, s: 0.9 },
    { x: 0.15, y: 0.55, z: -0.9, s: 0.88 },
    { x: -0.65, y: 0.42, z: -0.65, s: 0.72 },
  ];

  offsets.forEach((o, i) => {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(o.s, 0), baseMat);
    rock.position.set(o.x, o.y, o.z);
    rock.rotation.set(i * 0.7, i * 1.1, i * 0.4);
    rock.scale.set(1.0, 0.85, 1.0);
    group.add(rock);
  });

  if (kind === 'gold') {
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xffcf33,
      emissive: 0x6b4700,
      emissiveIntensity: 0.55,
      metalness: 0.85,
      roughness: 0.22,
      flatShading: true,
    });
    const veins = [
      { x: 0.35, y: 1.45, z: 0.45, s: 0.38 },
      { x: -0.55, y: 1.05, z: 0.85, s: 0.32 },
      { x: 0.95, y: 1.0, z: -0.1, s: 0.34 },
      { x: -0.25, y: 1.25, z: -0.55, s: 0.3 },
      { x: 0.65, y: 0.72, z: 0.95, s: 0.28 },
    ];
    for (const v of veins) {
      const nugget = new THREE.Mesh(new THREE.OctahedronGeometry(v.s, 0), goldMat);
      nugget.position.set(v.x, v.y, v.z);
      group.add(nugget);
    }
  } else {
    // Lighter highlight boulders for stone quarry
    const lightRockMat = new THREE.MeshStandardMaterial({
      color: 0xb2bcc8,
      roughness: 0.82,
      flatShading: true,
    });
    const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), lightRockMat);
    cap.position.set(0.1, 1.5, 0.15);
    group.add(cap);
  }

  enableShadows(group);
  return group;
}
