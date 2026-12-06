import * as THREE from 'three';
import { BuildingRig, UnitRig } from './ProceduralModels';
import { BuildingSnapshot, UnitSnapshot } from '../net/Protocol';

export function animateUnitRig(
  rig: UnitRig,
  snap: UnitSnapshot,
  dt: number,
  globalTime: number,
  cameraQuaternion: THREE.Quaternion
): void {
  rig.animPhase += dt;

  // Smooth position & rotation interpolation (important for 20Hz P2P snapshots at 60 FPS!)
  const lerpAlpha = Math.min(1, dt * 14);
  rig.root.position.x = THREE.MathUtils.lerp(rig.root.position.x, snap.x, lerpAlpha);
  rig.root.position.z = THREE.MathUtils.lerp(rig.root.position.z, snap.z, lerpAlpha);

  // Shortest-angle rotation lerp
  let diff = snap.rotY - rig.modelRoot.rotation.y;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  rig.modelRoot.rotation.y += diff * Math.min(1, dt * 15);

  // Hit flash red/white emissive tint
  const flash = snap.hitFlash;
  for (const m of rig.flashMaterials) {
    if (flash > 0.05) {
      m.emissive.setRGB(flash * 0.75, flash * 0.18, flash * 0.18);
    } else {
      m.emissive.setRGB(0, 0, 0);
    }
  }

  // Carried resource nugget
  if (snap.carryAmount > 0 && snap.carryType) {
    rig.carryVisual.visible = true;
    const mat = rig.carryVisual.material as THREE.MeshStandardMaterial;
    mat.color.setHex(snap.carryType === 'gold' ? 0xffcf33 : 0xa5b1c2);
  } else {
    rig.carryVisual.visible = false;
  }

  // HP Bar billboard & scale
  const hpRatio = Math.max(0, Math.min(1, snap.hp / snap.maxHp));
  rig.hpBarGroup.visible = snap.state !== 'dead' && (hpRatio < 0.99 || rig.selectionRing.visible);
  if (rig.hpBarGroup.visible) {
    rig.hpBarGroup.quaternion.copy(cameraQuaternion);
    rig.hpBarFill.scale.x = Math.max(0.01, hpRatio);
    const fillMat = rig.hpBarFill.material as THREE.MeshBasicMaterial;
    if (hpRatio > 0.55) fillMat.color.setHex(0x35e06f);
    else if (hpRatio > 0.25) fillMat.color.setHex(0xf5c542);
    else fillMat.color.setHex(0xff473d);
  }

  // Dedicated Vehicle Animation for Tier 3 Siege Rams (Tanqueta ESMAD & Camión Ariete UNAL)
  if (rig.type === 'siege') {
    rig.modelRoot.rotation.x = 0;
    rig.modelRoot.rotation.z = 0;
    rig.modelRoot.position.y = 0;
    rig.torso.position.set(0, 0, 0);
    rig.torso.rotation.set(0, 0, 0);

    if (snap.state === 'dead') {
      rig.modelRoot.rotation.z = 0.55;
      rig.modelRoot.position.y = -0.25;
      return;
    }

    if (snap.state === 'walk') {
      // Heavy rolling wheels + diesel engine rumble
      rig.legL.rotation.x += dt * 7.5;
      rig.legR.rotation.x += dt * 7.5;
      rig.torso.position.y = Math.sin(globalTime * 28) * 0.03;
    } else if (snap.state === 'attack' || snap.attackAnim > 0.05) {
      // Explosive Battering Ram lunge!
      const a = snap.attackAnim; // 1 -> 0
      if (a > 0.62) {
        const p = (1 - a) / 0.38;
        rig.torso.position.z = THREE.MathUtils.lerp(0, -0.42, p);
        rig.torso.rotation.x = -0.07 * p;
      } else {
        const p = (0.62 - a) / 0.62;
        const slam = Math.sin(Math.min(1, p * 1.4) * Math.PI);
        rig.torso.position.z = THREE.MathUtils.lerp(-0.42, 0.68, slam);
        rig.torso.rotation.x = 0.06 * slam;
      }
    } else {
      // Idle diesel hum
      rig.torso.position.y = Math.sin(globalTime * 16) * 0.015;
    }
    return;
  }

  // Reset base pose offsets
  rig.modelRoot.rotation.x = 0;
  rig.modelRoot.position.y = 0;
  rig.torso.rotation.y = 0;
  rig.torso.position.y = 0.72;

  if (snap.state === 'dead') {
    rig.modelRoot.rotation.x = THREE.MathUtils.lerp(rig.modelRoot.rotation.x, -Math.PI / 2, 0.9);
    rig.modelRoot.position.y = 0.25;
    rig.armL.rotation.x = -0.6;
    rig.armR.rotation.x = -0.8;
    rig.legL.rotation.x = 0.2;
    rig.legR.rotation.x = -0.2;
    return;
  }

  const t = globalTime + rig.animPhase * 0.2;

  if (snap.state === 'walk' || snap.state === 'return') {
    const stride = Math.sin(t * 13);
    rig.legL.rotation.x = stride * 0.62;
    rig.legR.rotation.x = -stride * 0.62;
    rig.armL.rotation.x = -stride * 0.52;
    rig.armR.rotation.x = stride * 0.52;
    rig.modelRoot.position.y = Math.abs(stride) * 0.08;
  } else if (snap.state === 'gather' || snap.state === 'build') {
    rig.legL.rotation.x = 0.1;
    rig.legR.rotation.x = -0.1;
    const chop = Math.sin(t * 10);
    rig.armR.rotation.x = -1.15 + chop * 0.95;
    rig.armL.rotation.x = -0.45;
    rig.torso.rotation.y = chop * 0.18;
  } else if (snap.state === 'attack' || snap.attackAnim > 0.05) {
    rig.legL.rotation.x = 0.22;
    rig.legR.rotation.x = -0.22;
    const a = snap.attackAnim; // 1 -> 0 over swing

    if (rig.type === 'ranged' && rig.faction === 'police') {
      // Pistol aim & crisp recoil kick
      const recoil = a > 0.65 ? (a - 0.65) * 1.4 : 0;
      rig.armR.rotation.x = -1.52 - recoil;
      rig.armL.rotation.x = -1.25;
      rig.torso.rotation.y = 0.12;
    } else if (rig.type === 'ranged' && rig.faction === 'rebels') {
      // Molotov overhand lob windup & release
      const swing = a > 0.5 ? -2.4 + (1 - a) * 2.0 : -0.7;
      rig.armR.rotation.x = swing;
      rig.armL.rotation.x = -0.5;
      rig.torso.rotation.y = a > 0.5 ? -0.35 : 0.35;
    } else {
      // Melee Bolillo / Machete powerful overhead slash!
      if (a > 0.65) {
        // Anticipation raise
        const p = (1 - a) / 0.35;
        rig.armR.rotation.x = THREE.MathUtils.lerp(-0.5, -2.35, p);
        rig.torso.rotation.y = -0.35 * p;
      } else {
        // Explosive downward strike
        const p = (0.65 - a) / 0.65;
        rig.armR.rotation.x = THREE.MathUtils.lerp(-2.35, 0.55, Math.min(1, p * 1.45));
        rig.torso.rotation.y = THREE.MathUtils.lerp(-0.35, 0.42, Math.min(1, p * 1.45));
      }
      rig.armL.rotation.x = -0.45;
    }
  } else {
    // Idle breathing
    rig.legL.rotation.x = 0;
    rig.legR.rotation.x = 0;
    rig.armL.rotation.x = Math.sin(t * 2.5) * 0.06;
    rig.armR.rotation.x = -Math.sin(t * 2.5) * 0.06;
    rig.torso.position.y = 0.72 + Math.sin(t * 3.0) * 0.025;
  }
}

export function animateBuildingRig(
  rig: BuildingRig,
  snap: BuildingSnapshot,
  globalTime: number,
  cameraQuaternion: THREE.Quaternion,
  gateOpen = false
): void {
  // Construction rising animation (scales smoothly from 0.22 to 1.0 while being built)
  const scaleY = snap.built ? 1.0 : 0.22 + snap.buildProgress * 0.78;
  rig.structureGroup.scale.y = scaleY;

  // Animated Gate opening for allied units (lifts police boom barrier / swings rebel campus gate)
  if (rig.type === 'gate' && rig.gatePivot) {
    if (rig.faction === 'police') {
      const targetZ = gateOpen ? 1.32 : 0;
      rig.gatePivot.rotation.z = THREE.MathUtils.lerp(rig.gatePivot.rotation.z, targetZ, 0.18);
    } else {
      const targetY = gateOpen ? 1.4 : 0;
      rig.gatePivot.rotation.y = THREE.MathUtils.lerp(rig.gatePivot.rotation.y, targetY, 0.18);
    }
  }

  // Dynamic Base Multi-Floor Growth (Tier 1 -> Tier 2: +1 floor -> Tier 3: +2 floors!)
  if (rig.type === 'base' && rig.roofGroup && rig.floorStepHeight) {
    const extraFloors = Math.max(0, snap.tier - 1);
    const targetRoofY = extraFloors * rig.floorStepHeight;
    rig.roofGroup.position.y = THREE.MathUtils.lerp(rig.roofGroup.position.y, targetRoofY, 0.14);

    if (rig.floor2Group) {
      if (snap.tier >= 2) {
        rig.floor2Group.visible = true;
        rig.floor2Group.scale.y = THREE.MathUtils.lerp(rig.floor2Group.scale.y, 1.0, 0.14);
      } else {
        rig.floor2Group.visible = false;
        rig.floor2Group.scale.y = 0.05;
      }
    }
    if (rig.floor3Group) {
      if (snap.tier >= 3) {
        rig.floor3Group.visible = true;
        rig.floor3Group.scale.y = THREE.MathUtils.lerp(rig.floor3Group.scale.y, 1.0, 0.14);
      } else {
        rig.floor3Group.visible = false;
        rig.floor3Group.scale.y = 0.05;
      }
    }
    rig.hpBarGroup.position.y = 4.9 + extraFloors * rig.floorStepHeight;
  }

  // Dynamic Police Siren & CAI Beacon flashing
  if (rig.sirenBlue && rig.sirenRed && rig.sirenLight && snap.built) {
    const phase = Math.floor(globalTime * 5) % 2 === 0;
    (rig.sirenBlue.material as THREE.MeshStandardMaterial).emissiveIntensity = phase ? 2.2 : 0.2;
    (rig.sirenRed.material as THREE.MeshStandardMaterial).emissiveIntensity = phase ? 0.2 : 2.2;
    rig.sirenLight.color.setHex(phase ? 0x1d7bff : 0xff2b2b);
  }
  if (rig.beacon && snap.built) {
    const pulse = 0.8 + Math.sin(globalTime * 6) * 0.7;
    (rig.beacon.material as THREE.MeshStandardMaterial).emissiveIntensity = pulse;
    if (rig.sirenLight) rig.sirenLight.intensity = 1.2 + pulse;
  }
  if (rig.flagMesh && snap.built) {
    rig.flagMesh.rotation.y = Math.sin(globalTime * 4.5) * 0.22;
  }

  // HP Bar
  const hpRatio = Math.max(0, Math.min(1, snap.hp / snap.maxHp));
  rig.hpBarGroup.visible = !snap.built || hpRatio < 0.99 || rig.selectionRing.visible;
  if (rig.hpBarGroup.visible) {
    rig.hpBarGroup.quaternion.copy(cameraQuaternion);
    rig.hpBarFill.scale.x = Math.max(0.01, hpRatio);
    const fillMat = rig.hpBarFill.material as THREE.MeshBasicMaterial;
    if (!snap.built) fillMat.color.setHex(0x61b5ff);
    else if (hpRatio > 0.55) fillMat.color.setHex(0x35e06f);
    else if (hpRatio > 0.25) fillMat.color.setHex(0xf5c542);
    else fillMat.color.setHex(0xff473d);
  }
}
