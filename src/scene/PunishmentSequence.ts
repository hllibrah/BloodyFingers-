import * as THREE from 'three';
import type { AudioManager } from '../audio/AudioManager';
import { L } from '../core/i18n';
import type { Side } from '../core/types';
import {
  applyDeterministicJitter,
  createPS1Material,
  easeInExpo,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
} from './GeometryUtils';
import { Palette } from './Palette';
import type { SceneManager } from './SceneManager';

interface DetachedFingerBody {
  mesh: THREE.Object3D;
  velocity: THREE.Vector3;
  angularVelocity: THREE.Vector3;
  settled: boolean;
  restSurfaceBias: number;
}

interface BloodParticle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  alive: boolean;
}

interface BloodStreak {
  x: number;
  y: number;
  w: number;
  speed: number;
  maxLen: number;
  drawnLen: number;
  color: string;
}

interface ActivePunishment {
  victim: Side;
  executioner: Side;
  fingerIndex: number;
  stage: 'approach' | 'raise' | 'wait_chop' | 'anticipation' | 'chop' | 'hit_stop' | 'embed_pause' | 'return';
  stageElapsed: number;
  impactFired: boolean;
  settleClinkFired: boolean;
  heartbeatTimer: number;
  startVictimPos: THREE.Vector3;
  startVictimRotY: number;
  targetVictimPos: THREE.Vector3;
  targetVictimRotY: number;
  startExecPos: THREE.Vector3;
  startExecRotY: number;
  jointWorldPos: THREE.Vector3;
  chopClicked: boolean;
  onImpact?: () => void;
  resolve: () => void;
}

interface ActiveFinisher {
  kind: 'player_defeat' | 'kefil_defeat';
  stage:
    | 'approach'
    | 'grab_yank'
    | 'grab_cleaver'
    | 'lunge_grab'
    | 'windup'
    | 'raise'
    | 'wait_chop'
    | 'strike'
    | 'head_fall'
    | 'aftermath';
  elapsed: number;
  heartbeatTimer: number;
  impactFired: boolean;
  headBounceFired: boolean;
  secondBounceFired: boolean;
  lungeChainPlayed: boolean;
  yankStarted: boolean;
  chopClicked: boolean;
  onYank?: () => void;
  onImpact?: () => void;
  startExecPos: THREE.Vector3;
  startExecRotY: number;
  startVictimPos: THREE.Vector3;
  startVictimRotY: number;
  resolve: () => void;
}

export class PunishmentSequence {
  private readonly sceneManager: SceneManager;
  private readonly audio: AudioManager;
  private readonly goreGroup = new THREE.Group();
  private readonly chopPromptEl: HTMLElement;
  private readonly bloodCanvas: HTMLCanvasElement;
  private readonly bloodCtx: CanvasRenderingContext2D;
  private readonly impactFlashEl: HTMLElement;

  private readonly detachedBodies: DetachedFingerBody[] = [];
  private readonly particles: BloodParticle[] = [];
  private readonly decals: THREE.Mesh[] = [];
  private readonly bloodStreaks: BloodStreak[] = [];

  private readonly particleGeo = new THREE.IcosahedronGeometry(0.0085, 0);
  private readonly particleMat = createPS1Material({
    color: Palette.BLOOD_FRESH,
    roughness: 0.28,
    metalness: 0.05,
  });

  private active: ActivePunishment | null = null;
  private finisher: ActiveFinisher | null = null;

  private spurtRemaining = 0;
  private spurtEmitTimer = 0;
  private spurtSourceMode: 'finger_stump' | 'kefil_wrist' = 'finger_stump';
  private spurtVictim: Side = 'player';
  private spurtFingerIndex = 0;
  private bloodCanvasActive = false;
  private impactFlashAlpha = 0;

  private readonly tmpStumpPos = new THREE.Vector3();
  private readonly tmpHandleWorld = new THREE.Vector3();
  private readonly tmpInstantJoint = new THREE.Vector3();
  private laughTimer: number | null = null;

  constructor(
    sceneManager: SceneManager,
    audio: AudioManager,
    uiContainer: HTMLElement
  ) {
    this.sceneManager = sceneManager;
    this.audio = audio;
    this.sceneManager.scene.add(this.goreGroup);

    this.impactFlashEl = document.createElement('div');
    this.impactFlashEl.className = 'pov-impact-flash';
    uiContainer.appendChild(this.impactFlashEl);

    this.bloodCanvas = document.createElement('canvas');
    this.bloodCanvas.width = 320;
    this.bloodCanvas.height = 180;
    this.bloodCanvas.className = 'pov-blood-canvas';
    this.bloodCanvas.style.display = 'none';
    this.bloodCtx = this.bloodCanvas.getContext('2d')!;
    uiContainer.appendChild(this.bloodCanvas);

    this.chopPromptEl = document.createElement('div');
    this.chopPromptEl.className = 'chop-prompt';
    this.chopPromptEl.textContent = L('[LEFT CLICK: CHOP FINGER]', '[SOL TIKLA: PARMAĞI KES]');
    this.chopPromptEl.style.display = 'none';
    uiContainer.appendChild(this.chopPromptEl);

    window.addEventListener('pointerdown', this.onWindowPointerDown);
  }

  private onWindowPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    if (
      this.active &&
      this.active.victim === 'kefil' &&
      this.active.stage === 'wait_chop'
    ) {
      this.active.chopClicked = true;
    }
    if (
      this.finisher &&
      this.finisher.kind === 'kefil_defeat' &&
      this.finisher.stage === 'wait_chop'
    ) {
      this.finisher.chopClicked = true;
    }
  };

  public isRunning(): boolean {
    return this.active !== null || this.finisher !== null;
  }

  public play(
    victim: Side,
    fingerIndex: number,
    onImpact?: () => void
  ): Promise<void> {
    if (this.isRunning()) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const executioner: Side = victim === 'player' ? 'kefil' : 'player';
      const victimHand =
        victim === 'player'
          ? this.sceneManager.playerHand
          : this.sceneManager.kefilHand;
      const execHand =
        executioner === 'player'
          ? this.sceneManager.playerHand
          : this.sceneManager.kefilHand;

      const blockTop = this.sceneManager.room.choppingBlockTop;
      const fingerOffset = victimHand.getFingerLocalOffset(fingerIndex);

      const targetVictimPos =
        victim === 'player'
          ? new THREE.Vector3(
              blockTop.x - fingerOffset.x,
              blockTop.y + 0.001,
              blockTop.z - fingerOffset.z
            )
          : new THREE.Vector3(
              blockTop.x + fingerOffset.x,
              blockTop.y + 0.001,
              blockTop.z + fingerOffset.z
            );

      const targetVictimRotY = victim === 'player' ? 0 : Math.PI;

      this.sceneManager.setHoverPaused(true);
      victimHand.setTremble(1.0);
      execHand.setTremble(0.18);
      if (victim === 'player') {
        this.sceneManager.kefil.setLeaning(true);
      }

      this.sceneManager.room.cleaverGroup.rotation.order = 'YXZ';

      this.sceneManager.setCameraTarget(
        new THREE.Vector3(0.18, 1.11, 0.52),
        new THREE.Vector3(blockTop.x, blockTop.y + 0.02, blockTop.z),
        4.2
      );

      this.chopPromptEl.textContent = L('[LEFT CLICK: CHOP FINGER]', '[SOL TIKLA: PARMAĞI KES]');

      this.active = {
        victim,
        executioner,
        fingerIndex,
        stage: 'approach',
        stageElapsed: 0,
        impactFired: false,
        settleClinkFired: false,
        heartbeatTimer: 0,
        startVictimPos: victimHand.group.position.clone(),
        startVictimRotY: victimHand.group.rotation.y,
        targetVictimPos,
        targetVictimRotY,
        startExecPos: execHand.group.position.clone(),
        startExecRotY: execHand.group.rotation.y,
        jointWorldPos: new THREE.Vector3(blockTop.x, blockTop.y + 0.02, blockTop.z),
        chopClicked: false,
        onImpact,
        resolve,
      };
    });
  }

  /**
   * Player defeated (0 fingers): Kefil grabs the cleaver, lunges forward, and decapitates the player!
   */
  public playFinisherPlayerDefeat(): Promise<void> {
    if (this.isRunning()) return Promise.resolve();

    return new Promise((resolve) => {
      const sm = this.sceneManager;
      sm.setHoverPaused(true);
      sm.setLookModeLocked(true);
      sm.kefil.setLeaning(true);
      sm.kefil.setLaughing(true);
      sm.kefil.setFinisherLunge(0, 0);
      sm.room.cleaverGroup.rotation.order = 'YXZ';

      sm.setCameraLerpSpeed(5.0);
      sm.setCameraRoll(0);
      sm.setCameraTarget(
        new THREE.Vector3(0, 1.38, 0.98),
        new THREE.Vector3(0, 1.24, -0.45)
      );
      this.audio.playHeartbeat(1.25);

      this.finisher = {
        kind: 'player_defeat',
        stage: 'approach',
        elapsed: 0,
        heartbeatTimer: 0.38,
        impactFired: false,
        headBounceFired: false,
        secondBounceFired: false,
        lungeChainPlayed: false,
        yankStarted: false,
        chopClicked: false,
        startExecPos: sm.kefilHand.group.position.clone(),
        startExecRotY: sm.kefilHand.group.rotation.y,
        startVictimPos: sm.playerHand.group.position.clone(),
        startVictimRotY: sm.playerHand.group.rotation.y,
        resolve,
      };
    });
  }

  /**
   * Player victorious (Kefil last finger / 0 fingers): About to chop his last finger,
   * the player grabs Kefil's hand, yanks his arm across the table, and severs his wrist!
   */
  public playFinisherKefilDefeat(options?: {
    onYank?: () => void;
    onImpact?: () => void;
  }): Promise<void> {
    if (this.isRunning()) return Promise.resolve();

    return new Promise((resolve) => {
      const sm = this.sceneManager;
      const blockTop = sm.room.choppingBlockTop;
      sm.setHoverPaused(true);
      sm.setLookModeLocked(true);
      sm.kefilHand.setTremble(1.0);
      sm.room.cleaverGroup.rotation.order = 'YXZ';

      sm.setCameraTarget(
        new THREE.Vector3(0.22, 1.14, 0.56),
        new THREE.Vector3(0, blockTop.y + 0.02, blockTop.z - 0.03),
        4.5
      );

      this.chopPromptEl.textContent = L('[LEFT CLICK: SEVER WRIST!]', '[SOL TIKLA: BİLEĞİNİ KES!]');

      this.finisher = {
        kind: 'kefil_defeat',
        stage: 'approach',
        elapsed: 0,
        heartbeatTimer: 0,
        impactFired: false,
        headBounceFired: false,
        secondBounceFired: false,
        lungeChainPlayed: false,
        yankStarted: false,
        chopClicked: false,
        onYank: options?.onYank,
        onImpact: options?.onImpact,
        startExecPos: sm.playerHand.group.position.clone(),
        startExecRotY: sm.playerHand.group.rotation.y,
        startVictimPos: sm.kefilHand.group.position.clone(),
        startVictimRotY: sm.kefilHand.group.rotation.y,
        resolve,
      };
    });
  }

  private triggerPOVBloodSplatter(directionalSlash = false): void {
    const ctx = this.bloodCtx;
    const w = this.bloodCanvas.width;
    const h = this.bloodCanvas.height;
    ctx.clearRect(0, 0, w, h);
    this.bloodStreaks.length = 0;

    if (directionalSlash) {
      // Thick diagonal arterial spray band from upper-right (0.88, 0.14) to lower-left (0.12, 0.86)
      const x0 = w * 0.88;
      const y0 = h * 0.14;
      const x1 = w * 0.12;
      const y1 = h * 0.86;
      const bandSteps = 34;

      for (let s = 0; s < bandSteps; s++) {
        const t = s / (bandSteps - 1);
        const bx = THREE.MathUtils.lerp(x0, x1, t) + (Math.random() - 0.5) * 18;
        const by = THREE.MathUtils.lerp(y0, y1, t) + (Math.random() - 0.5) * 14;
        const coreSize = 10 + Math.random() * 20;

        // Fresh crimson outer blotch + dark coagulated core
        ctx.fillStyle = 'rgba(136, 6, 6, 0.86)';
        ctx.fillRect(
          Math.floor(bx - coreSize * 0.65),
          Math.floor(by - coreSize * 0.45),
          Math.ceil(coreSize * 1.3),
          Math.ceil(coreSize * 0.9)
        );
        ctx.fillStyle = 'rgba(62, 2, 2, 0.94)';
        ctx.fillRect(
          Math.floor(bx - coreSize * 0.35),
          Math.floor(by - coreSize * 0.28),
          Math.ceil(coreSize * 0.7),
          Math.ceil(coreSize * 0.56)
        );

        // Fine mist droplets around the cut vector
        for (let m = 0; m < 4; m++) {
          const mx = bx + (Math.random() - 0.5) * 58;
          const my = by + (Math.random() - 0.5) * 44;
          const mr = 2 + Math.random() * 5;
          ctx.fillStyle = Math.random() < 0.6 ? 'rgba(122, 4, 4, 0.82)' : 'rgba(54, 2, 2, 0.88)';
          ctx.fillRect(Math.floor(mx), Math.floor(my), Math.ceil(mr), Math.ceil(mr));
        }

        if (s % 2 === 0 || this.bloodStreaks.length < 34) {
          this.bloodStreaks.push({
            x: Math.floor(bx + (Math.random() - 0.5) * 16),
            y: Math.floor(by),
            w: 2 + Math.floor(Math.random() * 4),
            speed: 38 + Math.random() * 88,
            maxLen: 42 + Math.random() * 115,
            drawnLen: 0,
            color: Math.random() < 0.68 ? 'rgba(116,4,4,0.88)' : 'rgba(56,2,2,0.92)',
          });
        }
      }
    }

    // Scattered organic blood blotches across the rest of the lens
    const scatterCount = directionalSlash ? 32 : 42;
    for (let i = 0; i < scatterCount; i++) {
      const cx = Math.random() * w;
      const cy = Math.random() * (h * 0.85);
      const rad = 6 + Math.random() * 26;
      ctx.fillStyle = Math.random() < 0.65 ? 'rgba(122,4,4,0.88)' : 'rgba(65,3,3,0.92)';
      ctx.fillRect(
        Math.floor(cx - rad / 2),
        Math.floor(cy - rad / 2),
        Math.ceil(rad),
        Math.ceil(rad * 0.78)
      );

      for (let j = 0; j < 4; j++) {
        const ox = cx + (Math.random() - 0.5) * rad * 1.6;
        const oy = cy + (Math.random() - 0.5) * rad * 1.6;
        const sr = 2 + Math.random() * 7;
        ctx.fillRect(Math.floor(ox), Math.floor(oy), Math.ceil(sr), Math.ceil(sr));
      }

      if (this.bloodStreaks.length < (directionalSlash ? 34 : 24)) {
        this.bloodStreaks.push({
          x: Math.floor(cx + (Math.random() - 0.5) * 8),
          y: Math.floor(cy),
          w: 2 + Math.floor(Math.random() * 4),
          speed: 35 + Math.random() * 75,
          maxLen: 35 + Math.random() * 110,
          drawnLen: 0,
          color: Math.random() < 0.7 ? 'rgba(110,4,4,0.85)' : 'rgba(58,3,3,0.9)',
        });
      }
    }

    // Vignette red bleed around edges
    const grad = ctx.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, w * 0.65);
    grad.addColorStop(0, 'rgba(90,2,2,0.22)');
    grad.addColorStop(1, 'rgba(70,2,2,0.86)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    this.bloodCanvas.style.display = 'block';
    this.bloodCanvasActive = true;
  }

  private updateBloodCanvas(dt: number): void {
    if (!this.bloodCanvasActive) return;
    const ctx = this.bloodCtx;
    for (const s of this.bloodStreaks) {
      if (s.drawnLen >= s.maxLen) continue;
      const step = s.speed * dt;
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x, Math.floor(s.y + s.drawnLen), s.w, Math.ceil(step) + 1);
      s.drawnLen += step;
    }
  }

  private getCleaverYaw(victim: Side): number {
    return victim === 'player' ? -Math.PI / 2 : Math.PI / 2;
  }

  private attachExecHandToCleaverHandle(execHandSide: Side): void {
    const execHand =
      execHandSide === 'player'
        ? this.sceneManager.playerHand
        : this.sceneManager.kefilHand;
    const cleaver = this.sceneManager.room.cleaverGroup;
    cleaver.updateMatrixWorld(true);

    this.tmpHandleWorld.set(0, 0.115, -0.155).applyMatrix4(cleaver.matrixWorld);
    execHand.group.position.set(
      this.tmpHandleWorld.x + (execHandSide === 'kefil' ? 0.03 : -0.03),
      this.tmpHandleWorld.y - 0.025,
      this.tmpHandleWorld.z + (execHandSide === 'player' ? 0.04 : -0.03)
    );
    execHand.group.rotation.y =
      execHandSide === 'kefil' ? Math.PI + 0.85 : -0.85;
  }

  private spawnImpactGore(impactPos: THREE.Vector3): void {
    for (let i = 0; i < 32; i++) {
      this.spawnBloodParticle(impactPos, 0.55 + Math.random() * 1.5, 0.9 + Math.random() * 1.9);
    }

    const blockTop = this.sceneManager.room.choppingBlockTop;
    const tableSurfaceY = this.sceneManager.room.tableSurfaceY;
    const isOverBlock = (x: number, z: number): boolean =>
      Math.abs(x - blockTop.x) < 0.21 && Math.abs(z - blockTop.z) < 0.14;

    const mainY = isOverBlock(impactPos.x, impactPos.z)
      ? blockTop.y + 0.002 + this.decals.length * 0.0002
      : tableSurfaceY + 0.004 + this.decals.length * 0.0002;

    this.addBloodDecal(
      impactPos.x + (Math.random() - 0.5) * 0.04,
      mainY,
      impactPos.z + (Math.random() - 0.5) * 0.04,
      0.046 + Math.random() * 0.036,
      Palette.BLOOD_FRESH
    );

    for (let s = 0; s < 3; s++) {
      const dx = (Math.random() - 0.5) * 0.28;
      const dz = (Math.random() - 0.5) * 0.24;
      const sx = impactPos.x + dx;
      const sz = impactPos.z + dz;
      const sy = isOverBlock(sx, sz)
        ? blockTop.y + 0.0018
        : tableSurfaceY + 0.003 + this.decals.length * 0.0001;
      this.addBloodDecal(
        sx,
        sy,
        sz,
        0.016 + Math.random() * 0.024,
        s % 2 === 0 ? Palette.BLOOD_FRESH : Palette.BLOOD_DRIED
      );
    }
  }

  public triggerInstantSever(
    victim: Side,
    fingerIndex: number,
    onImpact?: () => void
  ): void {
    const victimHand =
      victim === 'player'
        ? this.sceneManager.playerHand
        : this.sceneManager.kefilHand;

    victimHand.group.updateMatrixWorld(true);
    victimHand.getFingerJointWorldPosition(fingerIndex, this.tmpInstantJoint);

    const detached = victimHand.severFinger(fingerIndex);
    if (detached) {
      this.goreGroup.add(detached);
      const sideThrow = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.4);
      const dirZ = victim === 'player' ? -0.35 : 0.42;
      this.detachedBodies.push({
        mesh: detached,
        velocity: new THREE.Vector3(sideThrow, 1.05 + Math.random() * 0.4, dirZ),
        angularVelocity: new THREE.Vector3(
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 18
        ),
        settled: false,
        restSurfaceBias: 0.009,
      });
    }

    this.spurtSourceMode = 'finger_stump';
    this.spurtVictim = victim;
    this.spurtFingerIndex = fingerIndex;
    this.spurtRemaining = 0.85;
    this.spurtEmitTimer = 0;

    this.spawnImpactGore(this.tmpInstantJoint);
    this.sceneManager.postProcessing.triggerDamageGlitch(0.85);
    this.sceneManager.triggerShake(0.06, 0.65);

    this.audio.playBloodSpurt();
    this.audio.playScream(victim);

    if (victim === 'player') {
      this.sceneManager.kefil.setLaughing(true);
      if (this.laughTimer !== null) window.clearTimeout(this.laughTimer);
      this.laughTimer = window.setTimeout(() => {
        this.sceneManager.kefil.setLaughing(false);
        this.laughTimer = null;
      }, 1200);
    } else {
      this.sceneManager.kefil.triggerTwitch();
    }

    onImpact?.();
  }

  private spawnBloodParticle(
    origin: THREE.Vector3,
    horizSpeed: number,
    upSpeed: number
  ): void {
    const mesh = new THREE.Mesh(this.particleGeo, this.particleMat);
    mesh.position.copy(origin);
    const scale = 0.55 + Math.random() * 1.05;
    mesh.scale.setScalar(scale);
    mesh.castShadow = false;
    this.goreGroup.add(mesh);

    const angle = Math.random() * Math.PI * 2;
    const velocity = new THREE.Vector3(
      Math.cos(angle) * horizSpeed,
      upSpeed,
      Math.sin(angle) * horizSpeed
    );

    this.particles.push({ mesh, velocity, alive: true });
  }

  private addBloodDecal(
    x: number,
    y: number,
    z: number,
    radius: number,
    colorHex: number
  ): void {
    const geo = applyDeterministicJitter(
      new THREE.CircleGeometry(radius, 7),
      radius * 0.22,
      Math.floor(Math.random() * 9999)
    );
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.38,
      metalness: 0.05,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const decal = new THREE.Mesh(geo, mat);
    decal.rotation.x = -Math.PI / 2;
    decal.rotation.z = Math.random() * Math.PI * 2;
    decal.position.set(x, y, z);
    decal.receiveShadow = true;
    this.goreGroup.add(decal);
    this.decals.push(decal);
  }

  private updateGorePhysics(dt: number): void {
    const blockTopY = this.sceneManager.room.choppingBlockTop.y;
    const tableSurfaceY = this.sceneManager.room.tableSurfaceY;
    const tableTopY = tableSurfaceY + 0.008;

    // Continuous arterial blood fountain (either from finger stump or severed Kefil wrist)
    if (this.spurtRemaining > 0) {
      this.spurtRemaining = Math.max(0, this.spurtRemaining - dt);
      this.spurtEmitTimer -= dt;
      if (this.spurtEmitTimer <= 0) {
        this.spurtEmitTimer = 0.036;
        if (this.spurtSourceMode === 'kefil_wrist') {
          this.sceneManager.kefil.getSeveredWristWorldPos(this.tmpStumpPos);
        } else {
          const victimHand =
            this.spurtVictim === 'player'
              ? this.sceneManager.playerHand
              : this.sceneManager.kefilHand;
          victimHand.getFingerStumpWorldPosition(this.spurtFingerIndex, this.tmpStumpPos);
        }

        const pulse = 0.65 + Math.abs(Math.sin(this.spurtRemaining * 15.0)) * 1.1;
        const burstCount = this.spurtSourceMode === 'kefil_wrist' ? 4 : 2;
        for (let k = 0; k < burstCount; k++) {
          this.spawnBloodParticle(
            this.tmpStumpPos,
            (0.28 + Math.random() * 0.72) * pulse,
            (0.55 + Math.random() * 0.95) * pulse
          );
        }
      }
    }

    // Detached fingers / severed hand tumble physics
    for (const body of this.detachedBodies) {
      if (body.settled) continue;

      body.velocity.y -= 9.8 * dt;
      body.mesh.position.addScaledVector(body.velocity, dt);
      body.mesh.rotation.x += body.angularVelocity.x * dt;
      body.mesh.rotation.y += body.angularVelocity.y * dt;
      body.mesh.rotation.z += body.angularVelocity.z * dt;

      const overBlock =
        Math.abs(body.mesh.position.x) < 0.21 &&
        Math.abs(body.mesh.position.z - 0.14) < 0.14;
      const surfaceY = (overBlock ? blockTopY : tableTopY) + body.restSurfaceBias;

      if (body.mesh.position.y <= surfaceY) {
        body.mesh.position.y = surfaceY;
        if (Math.abs(body.velocity.y) > 0.28) {
          body.velocity.y = -body.velocity.y * 0.38;
          body.velocity.x *= 0.72;
          body.velocity.z *= 0.72;
          body.angularVelocity.multiplyScalar(0.65);
        } else {
          body.velocity.y = 0;
          body.velocity.x *= Math.max(0, 1 - dt * 5.5);
          body.velocity.z *= Math.max(0, 1 - dt * 5.5);
          body.angularVelocity.multiplyScalar(Math.max(0, 1 - dt * 6.5));
          if (
            body.velocity.lengthSq() < 0.0008 &&
            body.angularVelocity.lengthSq() < 0.02
          ) {
            body.settled = true;
          }
        }
      }
    }

    for (const p of this.particles) {
      if (!p.alive) continue;
      p.velocity.y -= 9.8 * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);

      const overBlock =
        Math.abs(p.mesh.position.x) < 0.21 &&
        Math.abs(p.mesh.position.z - 0.14) < 0.14;
      const floorY = overBlock ? blockTopY + 0.002 : tableSurfaceY + 0.003;

      if (p.mesh.position.y <= floorY) {
        p.mesh.position.y = floorY;
        p.mesh.scale.set(1.4, 0.22, 1.4);
        p.alive = false;
      }
    }
  }

  private updateFinisher(dt: number): void {
    const fin = this.finisher;
    if (!fin) return;

    fin.elapsed += dt;
    const sm = this.sceneManager;
    const cleaver = sm.room.cleaverGroup;
    const blockTop = sm.room.choppingBlockTop;

    if (fin.kind === 'player_defeat') {
      // KEFIL FINISHES PLAYER: surges across table, pins player, draws cleaver back,
      // executes diagonal decapitation slash, and sends POV head tumbling & bouncing onto table!
      const liftPos = new THREE.Vector3(0.36, 1.24, 0.30);
      const windupPos = new THREE.Vector3(0.42, 1.56, 0.44);
      const slashApexPos = new THREE.Vector3(0.04, 1.33, 0.90);
      const slashFollowPos = new THREE.Vector3(-0.42, 1.06, 0.70);

      if (fin.stage === 'approach') {
        fin.heartbeatTimer -= dt;
        if (fin.heartbeatTimer <= 0) {
          this.audio.playHeartbeat(1.25);
          fin.heartbeatTimer = 0.38;
        }

        const k = Math.min(1, fin.elapsed / 0.62);
        const ease = easeOutCubic(k);
        sm.kefil.setFinisherLunge(ease * 0.35, 0);

        cleaver.updateMatrixWorld(true);
        this.tmpHandleWorld.set(0, 0.115, -0.155).applyMatrix4(cleaver.matrixWorld);
        const grabPos = new THREE.Vector3(
          this.tmpHandleWorld.x + 0.03,
          this.tmpHandleWorld.y - 0.025,
          this.tmpHandleWorld.z - 0.03
        );
        sm.kefilHand.group.position.lerpVectors(fin.startExecPos, grabPos, ease);
        sm.kefilHand.group.rotation.y = THREE.MathUtils.lerp(
          fin.startExecRotY,
          Math.PI + 0.85,
          ease
        );
        if (k >= 1) {
          fin.stage = 'lunge_grab';
          fin.elapsed = 0;
        }
        return;
      }

      if (fin.stage === 'lunge_grab') {
        if (!fin.lungeChainPlayed) {
          fin.lungeChainPlayed = true;
          this.audio.playChainRattle();
        }
        fin.heartbeatTimer -= dt;
        if (fin.heartbeatTimer <= 0) {
          this.audio.playHeartbeat(1.3);
          fin.heartbeatTimer = 0.34;
        }

        const k = Math.min(1, fin.elapsed / 0.62);
        const ease = easeInOutCubic(k);
        sm.kefil.setFinisherLunge(0.35 + ease * 0.65, ease);

        cleaver.position.lerpVectors(sm.cleaverRestPos, liftPos, ease);
        cleaver.rotation.set(
          THREE.MathUtils.lerp(sm.cleaverRestRot.x, -0.35, ease),
          THREE.MathUtils.lerp(sm.cleaverRestRot.y, -0.40, ease),
          THREE.MathUtils.lerp(sm.cleaverRestRot.z, -0.58, ease)
        );
        this.attachExecHandToCleaverHandle('kefil');

        sm.setCameraTarget(
          new THREE.Vector3(0.02 + Math.sin(fin.elapsed * 2.8) * 0.005, 1.33, 1.09),
          new THREE.Vector3(0, 1.32, -0.14),
          5.2
        );
        if (Math.random() < 0.35) {
          sm.triggerShake(0.012, 0.08);
        }

        if (k >= 1) {
          fin.stage = 'windup';
          fin.elapsed = 0;
          this.audio.playHeartbeat(1.4);
        }
        return;
      }

      if (fin.stage === 'windup') {
        const pullDur = 0.42;
        const totalDur = 0.72;
        const pullK = Math.min(1, fin.elapsed / pullDur);
        const ease = easeInOutCubic(pullK);
        sm.kefil.setFinisherLunge(1.0, 1.0);

        cleaver.position.lerpVectors(liftPos, windupPos, ease);
        if (fin.elapsed > pullDur) {
          const tremble = Math.sin(fin.elapsed * 44.0) * 0.008;
          cleaver.position.x += tremble;
          cleaver.position.y += tremble * 0.7;
        }
        cleaver.rotation.set(
          THREE.MathUtils.lerp(-0.35, -0.45, ease),
          THREE.MathUtils.lerp(-0.40, -0.52, ease),
          THREE.MathUtils.lerp(-0.58, -1.08, ease)
        );
        this.attachExecHandToCleaverHandle('kefil');

        sm.setCameraTarget(
          new THREE.Vector3(0.02 + Math.sin(fin.elapsed * 3.4) * 0.006, 1.33, 1.09),
          new THREE.Vector3(0.08, 1.38, -0.05),
          4.8
        );

        if (fin.elapsed >= totalDur) {
          fin.stage = 'strike';
          fin.elapsed = 0;
          this.audio.playCleaverSwing();
        }
        return;
      }

      if (fin.stage === 'strike') {
        const k = Math.min(1, fin.elapsed / 0.19);
        const s = easeInExpo(k);
        const inv = 1 - s;

        // Quadratic Bezier curved diagonal slash across camera/neck
        cleaver.position.set(
          inv * inv * windupPos.x + 2 * inv * s * slashApexPos.x + s * s * slashFollowPos.x,
          inv * inv * windupPos.y + 2 * inv * s * slashApexPos.y + s * s * slashFollowPos.y,
          inv * inv * windupPos.z + 2 * inv * s * slashApexPos.z + s * s * slashFollowPos.z
        );
        cleaver.rotation.set(
          THREE.MathUtils.lerp(-0.45, 0.32, s),
          THREE.MathUtils.lerp(-0.52, 0.85, s),
          THREE.MathUtils.lerp(-1.08, -1.38, s)
        );
        this.attachExecHandToCleaverHandle('kefil');

        if (k >= 0.56 && !fin.impactFired) {
          fin.impactFired = true;
          this.audio.playCleaverImpact();
          this.audio.playBloodSpurt();
          this.audio.playScream('player');
          sm.postProcessing.triggerDamageGlitch(1.65);
          sm.lamp.triggerImpactFlare(2.1, 0.28);
          sm.triggerShake(0.14, 0.55);
          this.impactFlashAlpha = 0.94;
          this.impactFlashEl.style.opacity = '0.94';
          this.triggerPOVBloodSplatter(true);

          for (let i = 0; i < 42; i++) {
            this.spawnBloodParticle(
              new THREE.Vector3(
                (Math.random() - 0.5) * 0.28,
                1.18 + Math.random() * 0.24,
                0.72 + Math.random() * 0.16
              ),
              0.45 + Math.random() * 1.25,
              0.35 + Math.random() * 1.15
            );
          }
        }

        if (k >= 1) {
          fin.stage = 'head_fall';
          fin.elapsed = 0;
          sm.setCameraLerpSpeed(16.0);
          sm.kefil.setLaughing(false);
        }
        return;
      }

      if (fin.stage === 'head_fall') {
        if (fin.elapsed < 0.42) {
          const fk = Math.min(1, fin.elapsed / 0.42);
          const g = fk * fk;
          const easeX = 1 - Math.pow(1 - fk, 2);
          sm.setCameraTarget(
            new THREE.Vector3(
              THREE.MathUtils.lerp(0.02, 0.26, easeX),
              THREE.MathUtils.lerp(1.33, 0.86, g),
              THREE.MathUtils.lerp(1.09, 0.62, easeX)
            ),
            new THREE.Vector3(
              THREE.MathUtils.lerp(0.02, -0.20, easeX),
              THREE.MathUtils.lerp(1.30, 0.90, g),
              THREE.MathUtils.lerp(-0.14, -0.05, easeX)
            )
          );
          sm.setCameraRoll(THREE.MathUtils.lerp(0, 1.18, g));
          return;
        }

        if (!fin.headBounceFired) {
          fin.headBounceFired = true;
          this.audio.playHeadThud(1.0);
          sm.triggerShake(0.06, 0.28);
          sm.postProcessing.triggerDamageGlitch(0.65);
        }

        const bk = Math.min(1, (fin.elapsed - 0.42) / 0.53);
        const bounce = Math.sin(bk * Math.PI) * 0.042 * (1 - bk * 0.45);
        const easeRoll = 1 - Math.pow(1 - bk, 2);

        sm.setCameraTarget(
          new THREE.Vector3(
            THREE.MathUtils.lerp(0.26, 0.33, easeRoll),
            0.842 + bounce,
            THREE.MathUtils.lerp(0.62, 0.52, easeRoll)
          ),
          new THREE.Vector3(
            THREE.MathUtils.lerp(-0.20, -0.32, easeRoll),
            THREE.MathUtils.lerp(0.90, 0.98, easeRoll),
            THREE.MathUtils.lerp(-0.05, -0.34, easeRoll)
          )
        );
        sm.setCameraRoll(THREE.MathUtils.lerp(1.18, 1.46, easeRoll));

        if (bk >= 0.85 && !fin.secondBounceFired) {
          fin.secondBounceFired = true;
          this.audio.playHeadThud(0.42);
          sm.triggerShake(0.02, 0.14);
        }

        // Kefil eases back slightly while lowering the dripping cleaver and staring down
        sm.kefil.setFinisherLunge(1 - bk * 0.38, 0);
        cleaver.position.lerpVectors(
          slashFollowPos,
          new THREE.Vector3(-0.24, 0.98, 0.34),
          easeRoll
        );
        cleaver.rotation.set(
          THREE.MathUtils.lerp(0.32, -0.18, easeRoll),
          THREE.MathUtils.lerp(0.85, 0.22, easeRoll),
          THREE.MathUtils.lerp(-1.38, -0.55, easeRoll)
        );
        this.attachExecHandToCleaverHandle('kefil');

        if (fin.elapsed >= 1.15) {
          fin.stage = 'aftermath';
          fin.elapsed = 0;
        }
        return;
      }

      if (fin.stage === 'aftermath') {
        if (fin.elapsed >= 1.35) {
          sm.kefil.setLeaning(false);
          sm.kefil.setLaughing(false);
          sm.setHoverPaused(false);
          const done = fin.resolve;
          this.finisher = null;
          done();
        }
      }
      return;
    }

    // PLAYER FINISHES KEFIL: About to take last finger -> grabs Kefil's hand, yanks arm forward, severs wrist!
    const fingerApproachPos = new THREE.Vector3(0.0, blockTop.y + 0.001, blockTop.z - 0.14);
    const wristTargetPos = new THREE.Vector3(0.0, blockTop.y + 0.001, blockTop.z + 0.035);
    const grabStartPos = new THREE.Vector3(0.02, blockTop.y + 0.045, fingerApproachPos.z + 0.09);
    const clampStartPos = new THREE.Vector3(0.01, blockTop.y + 0.028, fingerApproachPos.z + 0.04);
    const clampEndPos = new THREE.Vector3(0.01, blockTop.y + 0.028, wristTargetPos.z + 0.04);
    const raisedPos = new THREE.Vector3(-0.06, blockTop.y + 0.34, blockTop.z);
    const chopImpactPos = new THREE.Vector3(-0.02, blockTop.y - 0.006, blockTop.z);

    cleaver.updateMatrixWorld(true);
    this.tmpHandleWorld.set(0, 0.115, -0.155).applyMatrix4(cleaver.matrixWorld);
    const cleaverGrabPos = new THREE.Vector3(
      this.tmpHandleWorld.x - 0.03,
      this.tmpHandleWorld.y - 0.025,
      this.tmpHandleWorld.z + 0.04
    );

    if (fin.stage === 'approach') {
      const k = Math.min(1, fin.elapsed / 0.72);
      const ease = easeInOutCubic(k);

      sm.kefilHand.group.position.lerpVectors(fin.startVictimPos, fingerApproachPos, ease);
      sm.kefilHand.group.rotation.y = THREE.MathUtils.lerp(fin.startVictimRotY, Math.PI, ease);

      sm.playerHand.group.position.lerpVectors(fin.startExecPos, grabStartPos, ease);
      sm.playerHand.group.rotation.y = THREE.MathUtils.lerp(fin.startExecRotY, 0.05, ease);

      if (k >= 1) {
        fin.stage = 'grab_yank';
        fin.elapsed = 0;
      }
      return;
    }

    if (fin.stage === 'grab_yank') {
      if (fin.elapsed < 0.18) {
        const ck = easeOutCubic(fin.elapsed / 0.18);
        sm.playerHand.group.position.lerpVectors(grabStartPos, clampStartPos, ck);
        sm.playerHand.group.rotation.y = THREE.MathUtils.lerp(0.05, 0.12, ck);
        return;
      }

      if (!fin.yankStarted) {
        fin.yankStarted = true;
        this.audio.playHeadThud(0.45);
        this.audio.playChainRattle();
        sm.kefil.triggerTwitch();
        sm.kefilHand.setTremble(1.35);
        sm.triggerShake(0.018, 0.24);
        fin.onYank?.();
      }

      const yk = Math.min(1, (fin.elapsed - 0.18) / 0.60);
      const ease = easeOutCubic(yk);
      sm.kefilHand.group.position.lerpVectors(fingerApproachPos, wristTargetPos, ease);
      sm.kefilHand.group.rotation.y = Math.PI;
      sm.playerHand.group.position.lerpVectors(clampStartPos, clampEndPos, ease);
      sm.kefil.setFinisherLunge(ease * 0.26, 0);

      if (yk >= 1) {
        fin.stage = 'grab_cleaver';
        fin.elapsed = 0;
      }
      return;
    }

    if (fin.stage === 'grab_cleaver') {
      const k = Math.min(1, fin.elapsed / 0.42);
      const ease = easeInOutCubic(k);
      sm.kefilHand.group.position.copy(wristTargetPos);
      sm.playerHand.group.position.lerpVectors(clampEndPos, cleaverGrabPos, ease);
      sm.playerHand.group.rotation.y = THREE.MathUtils.lerp(0.12, -0.85, ease);

      if (k >= 1) {
        fin.stage = 'raise';
        fin.elapsed = 0;
      }
      return;
    }

    if (fin.stage === 'raise') {
      const k = Math.min(1, fin.elapsed / 0.52);
      const ease = easeOutBack(k, 1.05);
      cleaver.position.lerpVectors(sm.cleaverRestPos, raisedPos, ease);
      cleaver.rotation.set(
        THREE.MathUtils.lerp(sm.cleaverRestRot.x, -0.66, ease),
        THREE.MathUtils.lerp(sm.cleaverRestRot.y, Math.PI / 2, ease),
        THREE.MathUtils.lerp(sm.cleaverRestRot.z, 0, ease)
      );
      this.attachExecHandToCleaverHandle('player');
      if (k >= 1) {
        fin.stage = 'wait_chop';
        fin.elapsed = 0;
        this.chopPromptEl.style.display = 'block';
      }
      return;
    }

    if (fin.stage === 'wait_chop') {
      const hoverTremble = Math.sin(fin.elapsed * 28.0) * 0.005;
      cleaver.position.set(raisedPos.x, raisedPos.y + hoverTremble, raisedPos.z);
      cleaver.rotation.set(-0.66, Math.PI / 2, 0);
      this.attachExecHandToCleaverHandle('player');
      sm.setCameraTarget(
        new THREE.Vector3(0.22 + Math.sin(fin.elapsed * 2.5) * 0.005, 1.14, 0.56),
        new THREE.Vector3(0, blockTop.y + 0.02, blockTop.z - 0.03),
        4.5
      );

      if (fin.chopClicked || fin.elapsed >= 2.1) {
        this.chopPromptEl.style.display = 'none';
        fin.stage = 'strike';
        fin.elapsed = 0;
        this.audio.playCleaverSwing();
      }
      return;
    }

    if (fin.stage === 'strike') {
      const k = Math.min(1, fin.elapsed / 0.12);
      const strike = easeInExpo(k);
      cleaver.position.lerpVectors(raisedPos, chopImpactPos, strike);
      cleaver.rotation.set(THREE.MathUtils.lerp(-0.66, 0.08, strike), Math.PI / 2, 0);
      this.attachExecHandToCleaverHandle('player');

      if (k >= 1 && !fin.impactFired) {
        fin.impactFired = true;
        this.audio.playCleaverImpact();
        this.audio.playBloodSpurt();
        this.audio.playScream('kefil');
        sm.postProcessing.triggerDamageGlitch(0.95);
        sm.lamp.triggerImpactFlare(2.1, 0.28);
        sm.triggerShake(0.068, 0.7);

        // Sever Kefil's wrist: Kefil clutches his bleeding stump, detached palm tumbles across table!
        sm.kefil.setFinisherLunge(0, 0);
        sm.kefil.setWristSeveredMode(true);
        sm.kefil.triggerTwitch();

        this.detachedBodies.push({
          mesh: sm.kefilHand.group,
          velocity: new THREE.Vector3(0.45, 0.95, 0.35),
          angularVelocity: new THREE.Vector3(7, 11, -9),
          settled: false,
          restSurfaceBias: 0.015,
        });

        this.spurtSourceMode = 'kefil_wrist';
        this.spurtRemaining = 2.25;
        this.spurtEmitTimer = 0;

        this.spawnImpactGore(new THREE.Vector3(blockTop.x, blockTop.y + 0.02, blockTop.z));
        fin.onImpact?.();

        // Frame Kefil reeling back clutching his bleeding arm
        sm.setCameraTarget(
          new THREE.Vector3(0, 1.36, 0.84),
          new THREE.Vector3(0, 1.04, -0.52)
        );

        fin.stage = 'aftermath';
        fin.elapsed = 0;
      }
      return;
    }

    if (fin.stage === 'aftermath') {
      // Return player's hand & cleaver back cleanly while Kefil writhes clutching his arm
      const k = Math.min(1, fin.elapsed / 0.65);
      const ease = easeInOutCubic(k);
      if (k < 1) {
        cleaver.position.lerpVectors(chopImpactPos, sm.cleaverRestPos, ease);
        cleaver.rotation.set(
          THREE.MathUtils.lerp(0.08, sm.cleaverRestRot.x, ease),
          THREE.MathUtils.lerp(Math.PI / 2, sm.cleaverRestRot.y, ease),
          THREE.MathUtils.lerp(0, sm.cleaverRestRot.z, ease)
        );
        sm.playerHand.group.position.lerpVectors(
          new THREE.Vector3(-0.08, blockTop.y + 0.1, blockTop.z),
          sm.playerHandRestPos,
          ease
        );
        sm.playerHand.group.rotation.y = THREE.MathUtils.lerp(-0.85, sm.playerHandRestRotY, ease);
      }

      if (fin.elapsed >= 2.45) {
        sm.setHoverPaused(false);
        const done = fin.resolve;
        this.finisher = null;
        done();
      }
    }
  }

  public update(dt: number): void {
    this.updateGorePhysics(dt);
    this.updateBloodCanvas(dt);

    if (this.impactFlashAlpha > 0) {
      this.impactFlashAlpha = Math.max(0, this.impactFlashAlpha - dt / 0.16);
      this.impactFlashEl.style.opacity = this.impactFlashAlpha.toFixed(3);
    }

    if (this.finisher) {
      this.updateFinisher(dt);
      return;
    }

    const job = this.active;
    if (!job) return;

    job.stageElapsed += dt;

    const victimHand =
      job.victim === 'player'
        ? this.sceneManager.playerHand
        : this.sceneManager.kefilHand;
    const execHand =
      job.executioner === 'player'
        ? this.sceneManager.playerHand
        : this.sceneManager.kefilHand;
    const cleaver = this.sceneManager.room.cleaverGroup;
    const blockTop = this.sceneManager.room.choppingBlockTop;
    const cleaverYaw = this.getCleaverYaw(job.victim);

    if (
      job.stage === 'approach' ||
      job.stage === 'raise' ||
      job.stage === 'wait_chop'
    ) {
      job.heartbeatTimer -= dt;
      if (job.heartbeatTimer <= 0) {
        this.audio.playHeartbeat(1.18);
        job.heartbeatTimer = 0.42;
      }
    }

    if (job.stage === 'approach') {
      const k = Math.min(1, job.stageElapsed / 0.85);
      const ease = easeInOutCubic(k);

      victimHand.group.position.lerpVectors(
        job.startVictimPos,
        job.targetVictimPos,
        ease
      );
      victimHand.group.rotation.y = THREE.MathUtils.lerp(
        job.startVictimRotY,
        job.targetVictimRotY,
        ease
      );

      cleaver.updateMatrixWorld(true);
      this.tmpHandleWorld.set(0, 0.115, -0.155).applyMatrix4(cleaver.matrixWorld);
      const grabPos = new THREE.Vector3(
        this.tmpHandleWorld.x + (job.executioner === 'kefil' ? 0.03 : -0.03),
        this.tmpHandleWorld.y - 0.025,
        this.tmpHandleWorld.z + (job.executioner === 'player' ? 0.04 : -0.03)
      );
      const grabRotY = job.executioner === 'kefil' ? Math.PI + 0.85 : -0.85;

      execHand.group.position.lerpVectors(job.startExecPos, grabPos, ease);
      execHand.group.rotation.y = THREE.MathUtils.lerp(
        job.startExecRotY,
        grabRotY,
        ease
      );

      if (k >= 1) {
        victimHand.group.updateMatrixWorld(true);
        victimHand.getFingerJointWorldPosition(job.fingerIndex, job.jointWorldPos);
        job.stage = 'raise';
        job.stageElapsed = 0;
      }
      return;
    }

    victimHand.group.position.copy(job.targetVictimPos);
    victimHand.group.rotation.y = job.targetVictimRotY;

    const signX = job.victim === 'player' ? 1 : -1;
    const raisedPos = new THREE.Vector3(
      job.jointWorldPos.x + signX * 0.06,
      blockTop.y + 0.31,
      job.jointWorldPos.z
    );
    const chopImpactPos = new THREE.Vector3(
      job.jointWorldPos.x + signX * 0.02,
      blockTop.y - 0.004,
      job.jointWorldPos.z
    );

    if (job.stage === 'raise') {
      const k = Math.min(1, job.stageElapsed / 0.6);
      const ease = easeOutBack(k, 1.05);

      cleaver.position.lerpVectors(this.sceneManager.cleaverRestPos, raisedPos, ease);
      cleaver.rotation.set(
        THREE.MathUtils.lerp(this.sceneManager.cleaverRestRot.x, -0.58, ease),
        THREE.MathUtils.lerp(this.sceneManager.cleaverRestRot.y, cleaverYaw, ease),
        THREE.MathUtils.lerp(this.sceneManager.cleaverRestRot.z, 0, ease)
      );
      this.attachExecHandToCleaverHandle(job.executioner);

      if (k >= 1) {
        job.stage = 'wait_chop';
        job.stageElapsed = 0;
        if (job.victim === 'kefil') {
          this.chopPromptEl.style.display = 'block';
        }
      }
      return;
    }

    if (job.stage === 'wait_chop') {
      const hoverTremble = Math.sin(job.stageElapsed * 28.0) * 0.005;
      cleaver.position.set(raisedPos.x, raisedPos.y + hoverTremble, raisedPos.z);
      cleaver.rotation.set(-0.58, cleaverYaw, 0);
      this.attachExecHandToCleaverHandle(job.executioner);

      // Subtle handheld camera breath & tension sway during hold
      this.sceneManager.setCameraTarget(
        new THREE.Vector3(
          0.18 + Math.sin(job.stageElapsed * 2.6) * 0.005,
          1.11 + Math.cos(job.stageElapsed * 1.9) * 0.003,
          0.52
        ),
        new THREE.Vector3(blockTop.x, blockTop.y + 0.02, blockTop.z),
        4.2
      );

      // Dramatic pause (0.58s) before Kefil commits, or player click / 1.85s timeout
      const readyToChop =
        job.victim === 'player'
          ? job.stageElapsed >= 0.58
          : job.chopClicked || job.stageElapsed >= 1.85;

      if (readyToChop) {
        this.chopPromptEl.style.display = 'none';
        job.stage = 'anticipation';
        job.stageElapsed = 0;
        this.audio.playCleaverSwing();
      }
      return;
    }

    const anticPos = new THREE.Vector3(
      raisedPos.x,
      raisedPos.y + 0.045,
      raisedPos.z
    );

    if (job.stage === 'anticipation') {
      const k = Math.min(1, job.stageElapsed / 0.12);
      const ease = easeOutCubic(k);
      cleaver.position.lerpVectors(raisedPos, anticPos, ease);
      cleaver.rotation.set(
        THREE.MathUtils.lerp(-0.58, -0.73, ease),
        cleaverYaw,
        0
      );
      this.attachExecHandToCleaverHandle(job.executioner);

      if (k >= 1) {
        job.stage = 'chop';
        job.stageElapsed = 0;
      }
      return;
    }

    if (job.stage === 'chop') {
      const k = Math.min(1, job.stageElapsed / 0.13);
      const strike = easeInExpo(k);

      cleaver.position.lerpVectors(anticPos, chopImpactPos, strike);
      cleaver.rotation.set(
        THREE.MathUtils.lerp(-0.73, 0.06, strike),
        cleaverYaw,
        0
      );
      this.attachExecHandToCleaverHandle(job.executioner);

      if (k >= 1 && !job.impactFired) {
        job.impactFired = true;
        cleaver.position.copy(chopImpactPos);
        cleaver.rotation.set(0.06, cleaverYaw, 0);
        this.attachExecHandToCleaverHandle(job.executioner);

        const detached = victimHand.severFinger(job.fingerIndex);
        if (detached) {
          this.goreGroup.add(detached);
          const sideThrow = (Math.random() < 0.5 ? -1 : 1) * (0.28 + Math.random() * 0.35);
          const dirZ = job.victim === 'player' ? -0.35 : 0.45;
          this.detachedBodies.push({
            mesh: detached,
            velocity: new THREE.Vector3(sideThrow, 0.88 + Math.random() * 0.4, dirZ),
            angularVelocity: new THREE.Vector3(
              (Math.random() - 0.5) * 16,
              (Math.random() - 0.5) * 14,
              (Math.random() - 0.5) * 16
            ),
            settled: false,
            restSurfaceBias: 0.009,
          });
        }

        this.spurtSourceMode = 'finger_stump';
        this.spurtVictim = job.victim;
        this.spurtFingerIndex = job.fingerIndex;
        this.spurtRemaining = 0.85;
        this.spurtEmitTimer = 0;

        this.spawnImpactGore(job.jointWorldPos);
        this.sceneManager.postProcessing.triggerDamageGlitch(0.85);
        this.sceneManager.lamp.triggerImpactFlare(1.85, 0.24);
        this.sceneManager.triggerShake(0.068, 0.65);

        this.audio.playCleaverImpact();
        this.audio.playBloodSpurt();
        this.audio.playScream(job.victim);

        if (job.victim === 'player') {
          this.sceneManager.kefil.setLaughing(true);
        } else {
          this.sceneManager.kefil.triggerTwitch();
        }

        job.onImpact?.();
        job.stage = 'hit_stop';
        job.stageElapsed = 0;
      }
      return;
    }

    if (job.stage === 'hit_stop') {
      cleaver.position.copy(chopImpactPos);
      cleaver.rotation.set(0.06, cleaverYaw, 0);
      this.attachExecHandToCleaverHandle(job.executioner);
      if (job.stageElapsed >= 0.06) {
        job.stage = 'embed_pause';
        job.stageElapsed = 0;
      }
      return;
    }

    if (job.stage === 'embed_pause') {
      if (job.stageElapsed >= 0.34) {
        job.stage = 'return';
        job.stageElapsed = 0;
      }
      return;
    }

    const k = Math.min(1, job.stageElapsed / 1.12);
    const ease = easeInOutCubic(k);

    const restVictimPos =
      job.victim === 'player'
        ? this.sceneManager.playerHandRestPos
        : this.sceneManager.kefilHandRestPos;
    const restVictimRotY =
      job.victim === 'player'
        ? this.sceneManager.playerHandRestRotY
        : this.sceneManager.kefilHandRestRotY;

    const restExecPos =
      job.executioner === 'player'
        ? this.sceneManager.playerHandRestPos
        : this.sceneManager.kefilHandRestPos;
    const restExecRotY =
      job.executioner === 'player'
        ? this.sceneManager.playerHandRestRotY
        : this.sceneManager.kefilHandRestRotY;

    if (k < 0.55) {
      const ck = k / 0.55;
      const ce = easeInOutCubic(ck);
      cleaver.position.lerpVectors(chopImpactPos, this.sceneManager.cleaverRestPos, ce);
      cleaver.rotation.set(
        THREE.MathUtils.lerp(0.06, this.sceneManager.cleaverRestRot.x, ce),
        THREE.MathUtils.lerp(cleaverYaw, this.sceneManager.cleaverRestRot.y, ce),
        THREE.MathUtils.lerp(0, this.sceneManager.cleaverRestRot.z, ce)
      );
      this.attachExecHandToCleaverHandle(job.executioner);
    } else {
      if (!job.settleClinkFired) {
        job.settleClinkFired = true;
        this.audio.playCupClink();
      }
      const settleAge = k - 0.55;
      const settleBounce =
        settleAge < 0.16
          ? Math.abs(Math.sin(settleAge * 44.0)) * Math.exp(-settleAge * 20.0) * 0.006
          : 0;
      cleaver.position.set(
        this.sceneManager.cleaverRestPos.x,
        this.sceneManager.cleaverRestPos.y + settleBounce,
        this.sceneManager.cleaverRestPos.z
      );
      cleaver.rotation.copy(this.sceneManager.cleaverRestRot);
      const rk = (k - 0.55) / 0.45;
      const re = easeInOutCubic(rk);
      cleaver.updateMatrixWorld(true);
      this.tmpHandleWorld.set(0, 0.115, -0.155).applyMatrix4(cleaver.matrixWorld);
      const releasePos = new THREE.Vector3(
        this.tmpHandleWorld.x + (job.executioner === 'kefil' ? 0.03 : -0.03),
        this.tmpHandleWorld.y - 0.025,
        this.tmpHandleWorld.z + (job.executioner === 'player' ? 0.04 : -0.03)
      );
      const releaseRotY = job.executioner === 'kefil' ? Math.PI + 0.85 : -0.85;
      execHand.group.position.lerpVectors(releasePos, restExecPos, re);
      execHand.group.rotation.y = THREE.MathUtils.lerp(releaseRotY, restExecRotY, re);
    }

    victimHand.group.position.lerpVectors(job.targetVictimPos, restVictimPos, ease);
    victimHand.group.rotation.y = THREE.MathUtils.lerp(
      job.targetVictimRotY,
      restVictimRotY,
      ease
    );
    victimHand.setTremble(THREE.MathUtils.lerp(1.0, 0.14, ease));

    if (k > 0.25) {
      this.sceneManager.resetCameraTarget();
    }

    if (k >= 1) {
      cleaver.position.copy(this.sceneManager.cleaverRestPos);
      cleaver.rotation.copy(this.sceneManager.cleaverRestRot);
      victimHand.group.position.copy(restVictimPos);
      victimHand.group.rotation.y = restVictimRotY;
      victimHand.setTremble(victimHand.getIntactCount() <= 2 ? 0.35 : 0.1);

      execHand.group.position.copy(restExecPos);
      execHand.group.rotation.y = restExecRotY;
      execHand.setTremble(execHand.getIntactCount() <= 2 ? 0.35 : 0.08);

      this.sceneManager.kefil.setLeaning(false);
      this.sceneManager.kefil.setLaughing(false);
      this.sceneManager.resetCameraTarget();
      this.sceneManager.setHoverPaused(false);

      const finish = job.resolve;
      this.active = null;
      finish();
    }
  }

  public resetGore(): void {
    this.spurtRemaining = 0;
    this.active = null;
    this.finisher = null;
    this.chopPromptEl.style.display = 'none';
    this.bloodCanvasActive = false;
    this.bloodStreaks.length = 0;
    this.bloodCtx.clearRect(0, 0, this.bloodCanvas.width, this.bloodCanvas.height);
    this.bloodCanvas.style.display = 'none';
    this.impactFlashAlpha = 0;
    this.impactFlashEl.style.opacity = '0';
    this.sceneManager.kefil.setFinisherLunge(0, 0);
    this.sceneManager.kefil.setWristSeveredMode(false);

    if (this.laughTimer !== null) {
      window.clearTimeout(this.laughTimer);
      this.laughTimer = null;
    }

    for (const body of this.detachedBodies) {
      // Only remove detached finger groups added into goreGroup (kefilHand stays in scene)
      if (body.mesh.parent === this.goreGroup) {
        this.goreGroup.remove(body.mesh);
      }
    }
    this.detachedBodies.length = 0;

    for (const p of this.particles) {
      this.goreGroup.remove(p.mesh);
    }
    this.particles.length = 0;

    for (const d of this.decals) {
      this.goreGroup.remove(d);
      d.geometry.dispose();
      if (d.material instanceof THREE.Material) {
        d.material.dispose();
      }
    }
    this.decals.length = 0;
  }

  public dispose(): void {
    window.removeEventListener('pointerdown', this.onWindowPointerDown);
    this.resetGore();
    this.chopPromptEl.remove();
    this.bloodCanvas.remove();
    this.impactFlashEl.remove();
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.sceneManager.scene.remove(this.goreGroup);
  }
}
