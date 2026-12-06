import * as THREE from 'three';
import { BUILDING_SPECS, BuildingType, Faction, UnitType } from '../core/Config';
import { createBuildingRig, createUnitRig } from './ProceduralModels';

export class IconRenderer {
  private cache = new Map<string, string>();
  private initialized = false;

  public init(): void {
    if (this.initialized) return;
    this.initialized = true;

    const size = 144;
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(size, size);
    renderer.setPixelRatio(1);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xfffaf0, 0x4b5563, 1.05);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff6e5, 1.55);
    key.position.set(12, 22, 14);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xcde2ff, 0.55);
    rim.position.set(-14, 10, -10);
    scene.add(rim);

    const camera = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.1, 100);

    const captureObject = (obj: THREE.Object3D, yawOffset = 0): string => {
      const holder = new THREE.Group();
      obj.rotation.y = yawOffset;
      holder.add(obj);
      scene.add(holder);

      // Compute tight bounding box to auto-frame every model cleanly at ~85% of icon
      const box = new THREE.Box3().setFromObject(holder);
      const center = box.getCenter(new THREE.Vector3());
      const dims = box.getSize(new THREE.Vector3());
      const radius = Math.max(dims.x, dims.y, dims.z) * 0.54;

      const d = Math.max(1.1, radius);
      camera.left = -d;
      camera.right = d;
      camera.top = d;
      camera.bottom = -d;
      camera.position.set(center.x + 14, center.y + 12.5, center.z + 14);
      camera.lookAt(center);
      camera.updateProjectionMatrix();

      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/png');

      scene.remove(holder);
      return url;
    };

    const factions: Faction[] = ['police', 'rebels'];
    const buildingTypes: BuildingType[] = [
      'base',
      'house',
      'depot',
      'barracks',
      'tech',
      'wall',
      'gate',
    ];
    const unitTypes: UnitType[] = ['worker', 'melee', 'ranged', 'siege'];

    for (const f of factions) {
      for (const bt of buildingTypes) {
        const rig = createBuildingRig(f, bt, BUILDING_SPECS[bt].size);
        rig.selectionRing.visible = false;
        rig.hpBarGroup.visible = false;
        // Show standalone wall with both E/W arms for a clear icon
        if (bt === 'wall' && rig.wallConnE && rig.wallConnW) {
          rig.wallConnE.visible = true;
          rig.wallConnW.visible = true;
        }
        this.cache.set(`b:${f}:${bt}`, captureObject(rig.structureGroup, bt === 'gate' ? 0.15 : 0));
      }

      for (const ut of unitTypes) {
        const rig = createUnitRig(f, ut);
        rig.selectionRing.visible = false;
        rig.hpBarGroup.visible = false;
        // Slight heroic 3/4 pose for units
        if (ut === 'ranged' && f === 'police') {
          rig.armR.rotation.x = -1.4;
          rig.armL.rotation.x = -1.1;
        } else if (ut === 'ranged' && f === 'rebels') {
          rig.armR.rotation.x = -2.0;
        } else if (ut === 'melee') {
          rig.armR.rotation.x = -0.9;
        }
        this.cache.set(`u:${f}:${ut}`, captureObject(rig.modelRoot, 0.25));
      }
    }

    // Free temporary WebGL context immediately
    renderer.dispose();
  }

  public getBuildingIcon(faction: Faction, type: BuildingType): string {
    return this.cache.get(`b:${faction}:${type}`) ?? '';
  }

  public getUnitIcon(faction: Faction, type: UnitType): string {
    return this.cache.get(`u:${faction}:${type}`) ?? '';
  }
}
