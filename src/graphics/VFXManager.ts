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
  scaleSpeed: number;
}

interface TempEffect {
  obj: THREE.Object3D;
  life: number;
  maxLife: number;
  onUpdate?: (t: number) => void;
}

interface FirePoolVisual {
  group: THREE.Group;
  mat: THREE.ShaderMaterial;
  light: THREE.PointLight;
}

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
    // vis: 0.0 = unexplored (deep night fog), ~0.5 = explored (shroud), 1.0 = visible (clear)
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
  private tempEffects: TempEffect[] = [];
  private projectileMeshes = new Map<number, THREE.Object3D>();
  private firePools = new Map<number, FirePoolVisual>();

  // Fog of War shader resources
  public fogEnabled = true;
  private fogData: Uint8Array;
  private fogTexture: THREE.DataTexture;
  private fogMaterial: THREE.ShaderMaterial;
  private fogMesh: THREE.Mesh;

  private particleGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);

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
    const geo = new THREE.RingGeometry(0.35, 0.65, 24);
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.14, z);
    this.scene.add(ring);

    this.tempEffects.push({
      obj: ring,
      life: 0.45,
      maxLife: 0.45,
      onUpdate: (t) => {
        const s = 0.7 + (1 - t) * 1.4;
        ring.scale.set(s, s, 1);
        mat.opacity = t;
      },
    });
  }

  public handleEvent(ev: VFXEvent): void {
    if (ev.type === 'slash') {
      // Sweeping silver/white melee slash arc!
      const arcGeo = new THREE.RingGeometry(0.55, 1.3, 14, 1, -Math.PI * 0.42, Math.PI * 0.84);
      const arcMat = new THREE.MeshBasicMaterial({
        color: ev.faction === 'police' ? 0xc2f0ff : 0xffffff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      });
      const arc = new THREE.Mesh(arcGeo, arcMat);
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
        onUpdate: (t) => {
          arc.scale.setScalar(1.0 + (1 - t) * 0.4);
          arcMat.opacity = t * 0.9;
        },
      });
      this.spawnBurst(ev.x, ev.y, ev.z, 0xffe484, 4, 3.2);
    } else if (ev.type === 'pistol' && ev.tx !== undefined && ev.tz !== undefined) {
      // Muzzle flash light + yellow tracer line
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
        onUpdate: (t) => {
          lineMat.opacity = t;
        },
      });

      const flash = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xfff08a })
      );
      flash.position.set(ev.x, ev.y, ev.z);
      this.scene.add(flash);
      this.tempEffects.push({ obj: flash, life: 0.08, maxLife: 0.08 });
    } else if (ev.type === 'molotov_impact') {
      // Big fire & smoke burst
      this.spawnBurst(ev.x, 0.5, ev.z, 0xff6b1a, 14, 5.5, 4.0);
      this.spawnBurst(ev.x, 0.8, ev.z, 0x2b2b2b, 8, 2.8, -1.5);
    } else if (ev.type === 'mine_spark') {
      this.spawnBurst(ev.x, ev.y, ev.z, ev.color ?? 0xf5c542, 5, 3.5);
    } else if (ev.type === 'build_dust') {
      this.spawnBurst(ev.x, ev.y, ev.z, 0xd8d2c5, 5, 2.6, 2.0);
    } else if (ev.type === 'build_complete') {
      this.spawnBurst(ev.x, ev.y, ev.z, 0x4ef28a, 12, 4.2, 3.0);
    } else if (ev.type === 'dropoff') {
      this.spawnBurst(ev.x, ev.y, ev.z, ev.color ?? 0xf5c542, 6, 2.6, 4.0);
    } else if (ev.type === 'tier_up') {
      // Celebratory golden AoE2 Age-Up fountain + expanding shockwave ring!
      this.spawnBurst(ev.x, ev.y, ev.z, 0xffd54f, 22, 6.2, 4.5);
      this.spawnBurst(ev.x, ev.y + 1.0, ev.z, 0xffffff, 12, 4.5, 2.0);
      const ringGeo = new THREE.RingGeometry(1.8, 2.5, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(ev.x, 0.25, ev.z);
      this.scene.add(ring);
      this.tempEffects.push({
        obj: ring,
        life: 0.95,
        maxLife: 0.95,
        onUpdate: (t) => {
          const s = 1.0 + (1 - t) * 3.2;
          ring.scale.set(s, s, 1);
          ringMat.opacity = t;
        },
      });
    } else if (ev.type === 'hit') {
      this.spawnBurst(ev.x, ev.y, ev.z, 0xff5242, 3, 2.5);
    } else if (ev.type === 'death') {
      this.spawnBurst(ev.x, ev.y, ev.z, 0xc93a2b, 8, 3.4);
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
    const mat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.particleGeo, mat);
      m.position.set(
        x + (Math.random() - 0.5) * 0.4,
        y + (Math.random() - 0.5) * 0.3,
        z + (Math.random() - 0.5) * 0.4
      );
      this.scene.add(m);
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.4 + Math.random() * 0.7);
      const life = 0.25 + Math.random() * 0.35;
      this.particles.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: 1.5 + Math.random() * speed * 0.65,
        vz: Math.sin(ang) * spd,
        life,
        maxLife: life,
        gravity,
        scaleSpeed: 1,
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
          const bottle = new THREE.Mesh(
            new THREE.CylinderGeometry(0.09, 0.14, 0.42, 8),
            new THREE.MeshStandardMaterial({ color: 0x3b8c2a, roughness: 0.25 })
          );
          const flame = new THREE.Mesh(
            new THREE.SphereGeometry(0.18, 6, 6),
            new THREE.MeshBasicMaterial({ color: 0xff851b })
          );
          flame.position.y = 0.26;
          g.add(bottle, flame);
          mesh = g;
        } else {
          mesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.12, 6, 6),
            new THREE.MeshBasicMaterial({ color: 0xfff07a })
          );
        }
        this.scene.add(mesh);
        this.projectileMeshes.set(p.id, mesh);
      }
      mesh.position.set(p.x, p.y, p.z);
      if (p.kind === 'molotov') {
        mesh.rotation.x += 0.32;
        mesh.rotation.z += 0.22;
        if (Math.random() < 0.55) {
          this.spawnBurst(p.x, p.y, p.z, 0xff7b1c, 1, 1.0, -2.0);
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
    const aliveIds = new Set<number>();
    for (const z of zones) {
      aliveIds.add(z.id);
      let visual = this.firePools.get(z.id);
      if (!visual) {
        const group = new THREE.Group();
        group.position.set(z.x, 0.12, z.z);

        const mat = new THREE.ShaderMaterial({
          vertexShader: FIRE_VERTEX_SHADER,
          fragmentShader: FIRE_FRAGMENT_SHADER,
          uniforms: { uTime: { value: globalTime } },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const disc = new THREE.Mesh(new THREE.PlaneGeometry(z.radius * 2.1, z.radius * 2.1), mat);
        disc.rotation.x = -Math.PI / 2;
        group.add(disc);

        const light = new THREE.PointLight(0xff6b1a, 2.8, z.radius * 3.5);
        light.position.y = 1.2;
        group.add(light);

        this.scene.add(group);
        visual = { group, mat, light };
        this.firePools.set(z.id, visual);
      }
      visual.mat.uniforms.uTime.value = globalTime;
      visual.light.intensity = 2.0 + Math.sin(globalTime * 18 + z.id) * 0.7;
      if (Math.random() < 0.28) {
        this.spawnBurst(
          z.x + (Math.random() - 0.5) * z.radius,
          0.35,
          z.z + (Math.random() - 0.5) * z.radius,
          Math.random() < 0.7 ? 0xff7315 : 0x303030,
          1,
          1.2,
          -3.2
        );
      }
    }

    for (const [id, vis] of this.firePools.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(vis.group);
        vis.mat.dispose();
        this.firePools.delete(id);
      }
    }
  }

  public update(dt: number): void {
    // Update particles
    const nextParticles: Particle[] = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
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

    // Update temp effects
    const nextEffects: TempEffect[] = [];
    for (const ef of this.tempEffects) {
      ef.life -= dt;
      if (ef.life <= 0) {
        this.scene.remove(ef.obj);
        continue;
      }
      ef.onUpdate?.(ef.life / ef.maxLife);
      nextEffects.push(ef);
    }
    this.tempEffects = nextEffects;
  }

  public clearDynamic(): void {
    for (const p of this.particles) this.scene.remove(p.mesh);
    this.particles = [];
    for (const e of this.tempEffects) this.scene.remove(e.obj);
    this.tempEffects = [];
    for (const m of this.projectileMeshes.values()) this.scene.remove(m);
    this.projectileMeshes.clear();
    for (const f of this.firePools.values()) {
      this.scene.remove(f.group);
      f.mat.dispose();
    }
    this.firePools.clear();
  }
}
