import * as THREE from 'three';
import { MAP_GRID, MAP_WORLD_SIZE } from '../core/Config';
import { FireZoneSnapshot, ProjectileSnapshot, VFXEvent } from '../net/Protocol';

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  gravity: number;
}

interface TempEffect {
  obj: THREE.Object3D;
  life: number;
  maxLife: number;
  disposeGeo?: boolean;
  disposeMat?: boolean;
  onUpdate?: (t: number) => void;
}

const MAX_ACTIVE_PARTICLES = 140;

const FOG_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FOG_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uFogTex;
  uniform float uEnabled;
  varying vec2 vUv;

  void main() {
    if (uEnabled < 0.5) discard;
    vec2 sampleUv = vec2(vUv.x, 1.0 - vUv.y);
    float vis = texture2D(uFogTex, sampleUv).r;
    float alpha = 0.0;
    vec3 fogColor = vec3(0.05, 0.08, 0.12);
    if (vis > 0.72) {
      alpha = mix(0.42, 0.0, smoothstep(0.72, 0.98, vis));
    } else if (vis > 0.15) {
      alpha = mix(0.84, 0.42, smoothstep(0.15, 0.65, vis));
    } else {
      alpha = 0.84;
    }
    gl_FragColor = vec4(fogColor, alpha);
  }
`;

const FIRE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FIRE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec2 centered = vUv * 2.0 - 1.0;
    float dist = length(centered);
    if (dist > 1.0) discard;

    float angle = atan(centered.y, centered.x);
    float n1 = noise(centered * 4.5 + vec2(uTime * 1.4, -uTime * 1.9));
    float n2 = noise(vec2(angle * 2.5, dist * 5.0 - uTime * 3.2));
    float heat = (1.0 - dist) * 1.25 + (n1 * 0.45 + n2 * 0.35) - 0.35;

    if (heat < 0.08) discard;

    vec3 col = mix(vec3(0.85, 0.16, 0.02), vec3(1.0, 0.52, 0.06), smoothstep(0.1, 0.55, heat));
    col = mix(col, vec3(1.0, 0.94, 0.55), smoothstep(0.55, 0.95, heat));
    float alpha = smoothstep(0.08, 0.35, heat) * (1.0 - smoothstep(0.7, 1.0, dist)) * 0.92;
    gl_FragColor = vec4(col, alpha);
  }
`;

export class VFXManager {
  private scene: THREE.Scene;
  private particles: Particle[] = [];
  private freeParticleMeshes: THREE.Mesh[] = [];
  private tempEffects: TempEffect[] = [];
  private projectileMeshes = new Map<number, THREE.Object3D>();
  private firePools = new Map<number, THREE.Mesh>();

  // Fog of War shader resources
  public fogEnabled = true;
  private fogData: Uint8Array;
  private fogTexture: THREE.DataTexture;
  private fogMaterial: THREE.ShaderMaterial;
  private fogMesh: THREE.Mesh;

  // Shared pre-compiled GPU geometries & materials (ZERO per-throw allocations / shader stalls!)
  private particleGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  private particleMats = new Map<number, THREE.MeshBasicMaterial>();
  private orderRingGeo = new THREE.RingGeometry(0.35, 0.65, 24);
  private slashGeo = new THREE.RingGeometry(0.55, 1.3, 14, 1, -Math.PI * 0.42, Math.PI * 0.84);
  private shockRingGeo = new THREE.RingGeometry(0.8, 1.45, 24);
  private muzzleGeo = new THREE.SphereGeometry(0.26, 6, 6);
  private muzzleMat = new THREE.MeshBasicMaterial({ color: 0xfff08a });

  private molotovBottleGeo = new THREE.CylinderGeometry(0.09, 0.14, 0.42, 8);
  private molotovBottleMat = new THREE.MeshBasicMaterial({ color: 0x3b9c2a });
  private molotovFlameGeo = new THREE.SphereGeometry(0.18, 6, 6);
  private molotovFlameMat = new THREE.MeshBasicMaterial({ color: 0xff851b });
  private pistolGeo = new THREE.SphereGeometry(0.12, 6, 6);
  private pistolMat = new THREE.MeshBasicMaterial({ color: 0xfff07a });

  // Shared pre-compiled GLSL Fire Pool shader + ONE persistent PointLight (NEVER added/removed!)
  private fireDiscGeo = new THREE.PlaneGeometry(2.1, 2.1);
  private fireShaderMat: THREE.ShaderMaterial;
  private firePointLight: THREE.PointLight;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Initialize Fog of War Shader Plane
    this.fogData = new Uint8Array(MAP_GRID * MAP_GRID);
    this.fogTexture = new THREE.DataTexture(
      this.fogData,
      MAP_GRID,
      MAP_GRID,
      THREE.RedFormat,
      THREE.UnsignedByteType
    );
    this.fogTexture.magFilter = THREE.LinearFilter;
    this.fogTexture.minFilter = THREE.LinearFilter;
    this.fogTexture.needsUpdate = true;

    this.fogMaterial = new THREE.ShaderMaterial({
      vertexShader: FOG_VERTEX_SHADER,
      fragmentShader: FOG_FRAGMENT_SHADER,
      uniforms: {
        uFogTex: { value: this.fogTexture },
        uEnabled: { value: 1.0 },
      },
      transparent: true,
      depthWrite: false,
    });

    this.fogMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(MAP_WORLD_SIZE, MAP_WORLD_SIZE),
      this.fogMaterial
    );
    this.fogMesh.rotation.x = -Math.PI / 2;
    this.fogMesh.position.y = 0.09;
    this.fogMesh.renderOrder = 8;
    this.scene.add(this.fogMesh);

    // Pre-compile shared GLSL Fire Pool shader once at startup (tiny hidden warmup mesh)
    this.fireShaderMat = new THREE.ShaderMaterial({
      vertexShader: FIRE_VERTEX_SHADER,
      fragmentShader: FIRE_FRAGMENT_SHADER,
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const warmupFire = new THREE.Mesh(this.fireDiscGeo, this.fireShaderMat);
    warmupFire.position.set(0, -20, 0);
    warmupFire.scale.setScalar(0.001);
    warmupFire.frustumCulled = false;
    this.scene.add(warmupFire);

    // Persistent pooled fire PointLight: always in scene from frame 0 so NUM_POINT_LIGHTS never changes!
    this.firePointLight = new THREE.PointLight(0xff6b1a, 0, 12);
    this.firePointLight.position.set(0, -10, 0);
    this.scene.add(this.firePointLight);
  }

  private getParticleMat(color: number): THREE.MeshBasicMaterial {
    let mat = this.particleMats.get(color);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color });
      this.particleMats.set(color, mat);
    }
    return mat;
  }

  public setFogEnabled(enabled: boolean): void {
    this.fogEnabled = enabled;
    this.fogMaterial.uniforms.uEnabled.value = enabled ? 1.0 : 0.0;
    this.fogMesh.visible = enabled;
  }

  public updateFogTexture(explored: Uint8Array, visible: Uint8Array): void {
    for (let i = 0; i < this.fogData.length; i++) {
      this.fogData[i] = visible[i] > 0 ? 255 : explored[i];
    }
    this.fogTexture.needsUpdate = true;
  }

  public spawnOrderMarker(x: number, z: number, color: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    const ring = new THREE.Mesh(this.orderRingGeo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.14, z);
    this.scene.add(ring);

    this.tempEffects.push({
      obj: ring,
      life: 0.45,
      maxLife: 0.45,
      disposeMat: true,
      onUpdate: (t) => {
        const s = 0.7 + (1 - t) * 1.4;
        ring.scale.set(s, s, 1);
        mat.opacity = t;
      },
    });
  }

  public handleEvent(ev: VFXEvent): void {
    if (ev.type === 'slash') {
      const arcMat = new THREE.MeshBasicMaterial({
        color: ev.faction === 'police' ? 0xc2f0ff : 0xffffff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      });
      const arc = new THREE.Mesh(this.slashGeo, arcMat);
      arc.rotation.x = -Math.PI / 2;
      if (ev.tx !== undefined && ev.tz !== undefined) {
        arc.rotation.z = -Math.atan2(ev.tz - ev.z, ev.tx - ev.x);
      }
      arc.position.set(ev.x, ev.y, ev.z);
      this.scene.add(arc);

      this.tempEffects.push({
        obj: arc,
        life: 0.18,
        maxLife: 0.18,
        disposeMat: true,
        onUpdate: (t) => {
          arc.scale.setScalar(1.0 + (1 - t) * 0.4);
          arcMat.opacity = t * 0.9;
        },
      });
      this.spawnBurst(ev.x, ev.y, ev.z, 0xffe484, 4, 3.2);
    } else if (ev.type === 'siege_ram') {
      this.spawnBurst(ev.x, ev.y, ev.z, 0xd4cfc7, 12, 5.6, 10.0);
      this.spawnBurst(ev.x, ev.y + 0.3, ev.z, 0xffae34, 8, 4.6, 6.0);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffc857,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      });
      const ring = new THREE.Mesh(this.shockRingGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(ev.x, 0.22, ev.z);
      this.scene.add(ring);
      this.tempEffects.push({
        obj: ring,
        life: 0.36,
        maxLife: 0.36,
        disposeMat: true,
        onUpdate: (t) => {
          const s = 0.8 + (1 - t) * 2.1;
          ring.scale.set(s, s, 1);
          ringMat.opacity = t * 0.9;
        },
      });
    } else if (ev.type === 'pistol' && ev.tx !== undefined && ev.tz !== undefined) {
      const pts = [new THREE.Vector3(ev.x, ev.y, ev.z), new THREE.Vector3(ev.tx, 1.35, ev.tz)];
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0.95,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      this.scene.add(line);
      this.tempEffects.push({
        obj: line,
        life: 0.12,
        maxLife: 0.12,
        disposeGeo: true,
        disposeMat: true,
        onUpdate: (t) => {
          lineMat.opacity = t;
        },
      });

      const flash = new THREE.Mesh(this.muzzleGeo, this.muzzleMat);
      flash.position.set(ev.x, ev.y, ev.z);
      this.scene.add(flash);
      this.tempEffects.push({ obj: flash, life: 0.08, maxLife: 0.08 });
    } else if (ev.type === 'molotov_impact') {
      this.spawnBurst(ev.x, 0.5, ev.z, 0xff6b1a, 12, 5.2, 4.0);
      this.spawnBurst(ev.x, 0.8, ev.z, 0x2b2b2b, 6, 2.6, -1.5);
    } else if (ev.type === 'mine_spark') {
      this.spawnBurst(ev.x, ev.y, ev.z, ev.color ?? 0xf5c542, 4, 3.4);
    } else if (ev.type === 'build_dust') {
      this.spawnBurst(ev.x, ev.y, ev.z, 0xd8d2c5, 4, 2.5, 2.0);
    } else if (ev.type === 'build_complete') {
      this.spawnBurst(ev.x, ev.y, ev.z, 0x4ef28a, 10, 4.0, 3.0);
    } else if (ev.type === 'dropoff') {
      this.spawnBurst(ev.x, ev.y, ev.z, ev.color ?? 0xf5c542, 5, 2.5, 4.0);
    } else if (ev.type === 'tier_up') {
      this.spawnBurst(ev.x, ev.y, ev.z, 0xffd54f, 18, 6.0, 4.5);
      this.spawnBurst(ev.x, ev.y + 1.0, ev.z, 0xffffff, 10, 4.2, 2.0);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
      });
      const ring = new THREE.Mesh(this.shockRingGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(ev.x, 0.25, ev.z);
      this.scene.add(ring);
      this.tempEffects.push({
        obj: ring,
        life: 0.95,
        maxLife: 0.95,
        disposeMat: true,
        onUpdate: (t) => {
          const s = 1.6 + (1 - t) * 4.5;
          ring.scale.set(s, s, 1);
          ringMat.opacity = t;
        },
      });
    } else if (ev.type === 'hit') {
      this.spawnBurst(ev.x, ev.y, ev.z, 0xff5242, 3, 2.4);
    } else if (ev.type === 'death') {
      this.spawnBurst(ev.x, ev.y, ev.z, 0xc93a2b, 7, 3.2);
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    color: number,
    count: number,
    speed: number,
    gravity = 9.0
  ): void {
    const mat = this.getParticleMat(color);
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_ACTIVE_PARTICLES) break;
      let m = this.freeParticleMeshes.pop();
      if (!m) {
        m = new THREE.Mesh(this.particleGeo, mat);
        this.scene.add(m);
      } else {
        m.material = mat;
        m.visible = true;
      }
      m.scale.setScalar(1);
      m.position.set(
        x + (Math.random() - 0.5) * 0.4,
        y + (Math.random() - 0.5) * 0.3,
        z + (Math.random() - 0.5) * 0.4
      );
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.4 + Math.random() * 0.7);
      const life = 0.24 + Math.random() * 0.32;
      this.particles.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: 1.5 + Math.random() * speed * 0.65,
        vz: Math.sin(ang) * spd,
        life,
        maxLife: life,
        gravity,
      });
    }
  }

  public syncProjectiles(projectiles: ProjectileSnapshot[]): void {
    const aliveIds = new Set<number>();
    for (const p of projectiles) {
      aliveIds.add(p.id);
      let mesh = this.projectileMeshes.get(p.id);
      if (!mesh) {
        if (p.kind === 'molotov') {
          const g = new THREE.Group();
          const bottle = new THREE.Mesh(this.molotovBottleGeo, this.molotovBottleMat);
          const flame = new THREE.Mesh(this.molotovFlameGeo, this.molotovFlameMat);
          flame.position.y = 0.26;
          g.add(bottle, flame);
          mesh = g;
        } else {
          mesh = new THREE.Mesh(this.pistolGeo, this.pistolMat);
        }
        this.scene.add(mesh);
        this.projectileMeshes.set(p.id, mesh);
      }
      mesh.position.set(p.x, p.y, p.z);
      if (p.kind === 'molotov') {
        mesh.rotation.x += 0.32;
        mesh.rotation.z += 0.22;
        if (Math.random() < 0.38) {
          this.spawnBurst(p.x, p.y, p.z, 0xff7b1c, 1, 0.9, -2.0);
        }
      }
    }

    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(mesh);
        this.projectileMeshes.delete(id);
      }
    }
  }

  public syncFireZones(zones: FireZoneSnapshot[], globalTime: number): void {
    this.fireShaderMat.uniforms.uTime.value = globalTime;

    const aliveIds = new Set<number>();
    for (const z of zones) {
      aliveIds.add(z.id);
      let disc = this.firePools.get(z.id);
      if (!disc) {
        // Reuses ONE pre-compiled GLSL ShaderMaterial + ONE PlaneGeometry => ZERO GPU stalls!
        disc = new THREE.Mesh(this.fireDiscGeo, this.fireShaderMat);
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(z.x, 0.13, z.z);
        disc.scale.set(z.radius, z.radius, 1);
        this.scene.add(disc);
        this.firePools.set(z.id, disc);
      }
      if (Math.random() < 0.2) {
        this.spawnBurst(
          z.x + (Math.random() - 0.5) * z.radius,
          0.35,
          z.z + (Math.random() - 0.5) * z.radius,
          Math.random() < 0.7 ? 0xff7315 : 0x303030,
          1,
          1.1,
          -3.0
        );
      }
    }

    for (const [id, disc] of this.firePools.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(disc);
        this.firePools.delete(id);
      }
    }

    // Reposition our single persistent fire PointLight without ever adding/removing lights!
    if (zones.length > 0) {
      const latest = zones[zones.length - 1];
      this.firePointLight.position.set(latest.x, 1.3, latest.z);
      this.firePointLight.intensity = 2.4 + Math.sin(globalTime * 18) * 0.6;
    } else {
      this.firePointLight.intensity = 0;
    }
  }

  public update(dt: number): void {
    const nextParticles: Particle[] = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        this.freeParticleMeshes.push(p.mesh);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      const t = p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.1, t));
      nextParticles.push(p);
    }
    this.particles = nextParticles;

    const nextEffects: TempEffect[] = [];
    for (const ef of this.tempEffects) {
      ef.life -= dt;
      if (ef.life <= 0) {
        this.scene.remove(ef.obj);
        if (ef.disposeGeo) (ef.obj as THREE.Mesh | THREE.Line).geometry?.dispose();
        if (ef.disposeMat) {
          const mat = (ef.obj as THREE.Mesh | THREE.Line).material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat?.dispose();
        }
        continue;
      }
      ef.onUpdate?.(ef.life / ef.maxLife);
      nextEffects.push(ef);
    }
    this.tempEffects = nextEffects;
  }

  public clearDynamic(): void {
    for (const p of this.particles) {
      p.mesh.visible = false;
      this.freeParticleMeshes.push(p.mesh);
    }
    this.particles = [];
    for (const e of this.tempEffects) {
      this.scene.remove(e.obj);
      if (e.disposeGeo) (e.obj as THREE.Mesh | THREE.Line).geometry?.dispose();
      if (e.disposeMat) {
        const mat = (e.obj as THREE.Mesh | THREE.Line).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      }
    }
    this.tempEffects = [];
    for (const m of this.projectileMeshes.values()) this.scene.remove(m);
    this.projectileMeshes.clear();
    for (const d of this.firePools.values()) this.scene.remove(d);
    this.firePools.clear();
    this.firePointLight.intensity = 0;
  }
}
