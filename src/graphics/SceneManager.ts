import * as THREE from 'three';
import { BUILDING_SPECS, BuildingType, MAP_WORLD_SIZE, TILE_SIZE, gridToWorld } from '../core/Config';

export class SceneManager {
  public scene: THREE.Scene;
  public camera: THREE.OrthographicCamera;
  public renderer: THREE.WebGLRenderer;
  public raycaster = new THREE.Raycaster();

  public target = new THREE.Vector3(0, 0, 0);
  public zoom = 26;
  private readonly camOffset = new THREE.Vector3(36, 44, 36);

  private keys = new Set<string>();
  public ghostMesh: THREE.Mesh;
  private wallPreviewGroup = new THREE.Group();
  private wallPreviewPool: THREE.Mesh[] = [];

  constructor(container: HTMLElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x16202b);

    const aspect = window.innerWidth / window.innerHeight;
    this.camera = new THREE.OrthographicCamera(
      -this.zoom * aspect,
      this.zoom * aspect,
      this.zoom,
      -this.zoom,
      0.5,
      260
    );

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    // Rich Bogota afternoon daylight setup
    const hemi = new THREE.HemisphereLight(0xd9ecff, 0x3b4d38, 0.72);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff5e0, 1.55);
    sun.position.set(42, 68, 28);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 190;
    const d = 76;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    // Ghost building placement preview mesh
    this.ghostMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 2.2, 1),
      new THREE.MeshBasicMaterial({
        color: 0x3df578,
        transparent: true,
        opacity: 0.48,
        wireframe: false,
      })
    );
    this.ghostMesh.visible = false;
    this.scene.add(this.ghostMesh);
    this.scene.add(this.wallPreviewGroup);

    this.updateCameraPosition();

    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', (e) => {
      if ((document.activeElement as HTMLElement)?.tagName === 'INPUT') return;
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
    this.renderer.domElement.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom = THREE.MathUtils.clamp(this.zoom + e.deltaY * 0.02, 13, 44);
        this.onResize();
      },
      { passive: false }
    );
  }

  public centerOn(x: number, z: number): void {
    const lim = MAP_WORLD_SIZE * 0.46;
    this.target.x = THREE.MathUtils.clamp(x, -lim, lim);
    this.target.z = THREE.MathUtils.clamp(z, -lim, lim);
    this.updateCameraPosition();
  }

  public updateCamera(dt: number): void {
    const panSpeed = this.zoom * 1.45 * dt;
    // Screen-aligned isometric axes:
    // Right on screen = (+1, 0, -1), Up on screen = (-1, 0, -1)
    let moveRight = 0;
    let moveUp = 0;
    if (this.keys.has('d') || this.keys.has('arrowright')) moveRight += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) moveRight -= 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) moveUp += 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) moveUp -= 1;

    if (moveRight !== 0 || moveUp !== 0) {
      const dx = (moveRight - moveUp) * 0.7071 * panSpeed;
      const dz = (-moveRight - moveUp) * 0.7071 * panSpeed;
      this.centerOn(this.target.x + dx, this.target.z + dz);
    }
  }

  private updateCameraPosition(): void {
    this.camera.position.copy(this.target).add(this.camOffset);
    this.camera.lookAt(this.target);
  }

  private onResize = (): void => {
    const aspect = window.innerWidth / window.innerHeight;
    this.camera.left = -this.zoom * aspect;
    this.camera.right = this.zoom * aspect;
    this.camera.top = this.zoom;
    this.camera.bottom = -this.zoom;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  public screenToGround(clientX: number, clientY: number): THREE.Vector3 | null {
    const ndc = new THREE.Vector2(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(groundPlane, hit) ? hit : null;
  }

  public worldToScreen(worldPos: THREE.Vector3): { x: number; y: number } {
    const p = worldPos.clone().project(this.camera);
    return {
      x: (p.x * 0.5 + 0.5) * window.innerWidth,
      y: (-p.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  public updateGhostPreview(
    type: BuildingType | null,
    gx: number,
    gz: number,
    valid: boolean
  ): void {
    if (!type) {
      this.ghostMesh.visible = false;
      return;
    }
    const spec = BUILDING_SPECS[type];
    const worldSize = spec.size * TILE_SIZE * 0.96;
    const pos = gridToWorld(gx, gz, spec.size);
    this.ghostMesh.visible = true;
    this.ghostMesh.scale.set(
      worldSize,
      type === 'wall' ? 0.65 : type === 'gate' ? 1.05 : 1.25,
      worldSize
    );
    this.ghostMesh.position.set(
      pos.x,
      type === 'wall' ? 0.72 : type === 'gate' ? 1.15 : 1.4,
      pos.z
    );
    (this.ghostMesh.material as THREE.MeshBasicMaterial).color.setHex(
      valid ? 0x3df578 : 0xff4036
    );
  }

  public updateWallLinePreview(cells: { gx: number; gz: number; valid: boolean }[]): void {
    this.ghostMesh.visible = false;
    while (this.wallPreviewPool.length < cells.length) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(TILE_SIZE * 0.98, 1.35, TILE_SIZE * 0.98),
        new THREE.MeshBasicMaterial({ color: 0x3df578, transparent: true, opacity: 0.52 })
      );
      this.wallPreviewGroup.add(m);
      this.wallPreviewPool.push(m);
    }
    for (let i = 0; i < this.wallPreviewPool.length; i++) {
      const m = this.wallPreviewPool[i];
      if (i < cells.length) {
        const c = cells[i];
        const pos = gridToWorld(c.gx, c.gz, 1);
        m.visible = true;
        m.position.set(pos.x, 0.72, pos.z);
        (m.material as THREE.MeshBasicMaterial).color.setHex(c.valid ? 0x3df578 : 0xff4036);
      } else {
        m.visible = false;
      }
    }
  }

  public clearWallLinePreview(): void {
    for (const m of this.wallPreviewPool) {
      m.visible = false;
    }
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
