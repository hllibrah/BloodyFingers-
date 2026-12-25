import * as THREE from 'three';
import { L } from '../core/i18n';
import type { IMiniGame, MiniGameContext } from '../core/types';
import { createPS1Material, groundObjectOnSurface } from '../scene/GeometryUtils';
import { Palette } from '../scene/Palette';
import { disposeObject3D } from './MiniGameProps';

type WireStage = 'arming' | 'tracing' | 'done';

interface WireSpark {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

const WIRE_MIN_X = -0.30;
const WIRE_MAX_X = 0.30;
const WIRE_SPAN = WIRE_MAX_X - WIRE_MIN_X;
const WIRE_Z = 0.06;
const WIRE_BASE_Y = 1.13;
const MAX_SHOCKS = 3;
const SAFE_CLEARANCE = 0.0205;

export class SteadyHandGame implements IMiniGame {
  public readonly id = 'steady_hand';
  public get nameTr(): string {
    return L('LIVE WIRE (STEADY HAND)', 'CANLI TEL (TİTREMEYEN EL)');
  }
  public get wheelLabelTr(): string {
    return L('LIVE WIRE', 'CANLI TEL');
  }
  public get ruleSummaryTr(): [string, string] {
    return [
      L(
        'CLICK the glowing gold START ring on the left, then guide the iron loop smoothly to FINISH.',
        'Soldaki altın BAŞLA halkasına TIKLA, ardından halkayı tele değdirmeden BİTİŞE götür.'
      ),
      L(
        '3 electric shocks or running out of time loses the round — keep a steady hand under tremor!',
        '3 elektrik çarpması veya süre bitimi turu kaybettirir — titremeye karşı elini sabit tut!'
      ),
    ];
  }

  private ctx: MiniGameContext | null = null;
  private propGroup: THREE.Group | null = null;
  private ringGroup: THREE.Group | null = null;
  private ringMat: THREE.MeshStandardMaterial | null = null;
  private startHaloMat: THREE.MeshStandardMaterial | null = null;
  private finishHaloMat: THREE.MeshStandardMaterial | null = null;
  private sparkGeo: THREE.BufferGeometry | null = null;
  private sparkMat: THREE.MeshStandardMaterial | null = null;
  private readonly sparks: WireSpark[] = [];

  private uiEl: HTMLElement | null = null;
  private statsEl: HTMLElement | null = null;
  private hintEl: HTMLElement | null = null;
  private readonly timers: number[] = [];

  private stage: WireStage = 'arming';
  private ended = false;
  private shocks = 0;
  private shockCooldown = 0;
  private stunTimer = 0;
  private timeLeft = 14.0;

  private ringX = -0.30;
  private ringY = WIRE_BASE_Y;
  private cursorX = -0.30;
  private cursorY = WIRE_BASE_Y;
  private rawCursorX = 99;
  private rawCursorY = 99;
  private hasPointer = false;

  // Randomized wire curve parameters
  private amp1 = 0.065;
  private freq1 = 15.0;
  private phase1 = 0;
  private amp2 = 0.032;
  private freq2 = 28.0;
  private phase2 = 1.2;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly wirePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -WIRE_Z);
  private readonly tmpIntersect = new THREE.Vector3();

  public setup(context: MiniGameContext): void {
    this.ctx = context;
    this.stage = 'arming';
    this.ended = false;
    this.shocks = 0;
    this.shockCooldown = 0;
    this.stunTimer = 0;
    this.sparks.length = 0;

    const sharpness = context.ai.getSharpness(context.publicState);
    this.timeLeft = Math.max(10.5, 15.0 - sharpness * 3.2);

    this.amp1 = 0.050 + Math.random() * 0.025;
    this.freq1 = 14 + Math.random() * 6;
    this.phase1 = Math.random() * Math.PI * 2;
    this.amp2 = 0.020 + Math.random() * 0.016;
    this.freq2 = 26 + Math.random() * 10;
    this.phase2 = Math.random() * Math.PI * 2;

    this.ringX = WIRE_MIN_X;
    this.ringY = this.getWireY(WIRE_MIN_X);
    this.cursorX = this.ringX;
    this.cursorY = this.ringY;
    this.rawCursorX = 99;
    this.rawCursorY = 99;
    this.hasPointer = false;

    const sm = context.sceneManager;
    this.propGroup = new THREE.Group();
    sm.scene.add(this.propGroup);

    const fillLight = new THREE.PointLight(Palette.LAMP_TUNGSTEN, 1.55, 2.4, 1.4);
    fillLight.position.set(0, 1.52, 0.44);
    this.propGroup.add(fillLight);

    const rustMat = createPS1Material({
      map: sm.textures.rustyMetal,
      roughness: 0.72,
      metalness: 0.62,
    });
    const wireMat = createPS1Material({
      color: 0xa48244,
      emissive: 0x382008,
      emissiveIntensity: 0.45,
      roughness: 0.38,
      metalness: 0.85,
    });

    // Two rusted support posts grounded cleanly onto tabletop (tableSurfaceY)
    const tableY = sm.room.tableSurfaceY;
    for (const sx of [WIRE_MIN_X, WIRE_MAX_X]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.018, WIRE_BASE_Y - tableY + 0.02, 7),
        rustMat
      );
      post.position.set(sx, (tableY + WIRE_BASE_Y) * 0.5, WIRE_Z);
      post.castShadow = true;
      this.propGroup.add(post);

      const baseFoot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.016, 0.06), rustMat);
      baseFoot.position.set(sx, tableY, WIRE_Z);
      baseFoot.castShadow = true;
      baseFoot.receiveShadow = true;
      this.propGroup.add(baseFoot);
      groundObjectOnSurface(baseFoot, tableY);
    }

    // Start (amber/gold) and Finish (green) end caps
    this.startHaloMat = createPS1Material({
      color: 0xd9a74a,
      emissive: 0xd9a74a,
      emissiveIntensity: 0.95,
      roughness: 0.4,
    });
    const startCap = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.005, 6, 12), this.startHaloMat);
    startCap.position.set(WIRE_MIN_X, this.getWireY(WIRE_MIN_X), WIRE_Z);
    this.propGroup.add(startCap);

    this.finishHaloMat = createPS1Material({
      color: 0x4caf50,
      emissive: 0x3b8c3f,
      emissiveIntensity: 0.95,
      roughness: 0.4,
    });
    const finishCap = new THREE.Mesh(
      new THREE.TorusGeometry(0.022, 0.005, 6, 12),
      this.finishHaloMat
    );
    finishCap.position.set(WIRE_MAX_X, this.getWireY(WIRE_MAX_X), WIRE_Z);
    this.propGroup.add(finishCap);

    // 3D bent copper live wire curve
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 56; i++) {
      const x = WIRE_MIN_X + (i / 56) * WIRE_SPAN;
      pts.push(new THREE.Vector3(x, this.getWireY(x), WIRE_Z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 64, 0.0055, 7, false);
    const tubeMesh = new THREE.Mesh(tubeGeo, wireMat);
    tubeMesh.castShadow = true;
    this.propGroup.add(tubeMesh);

    // Player's iron ring wand encircling the wire
    this.ringGroup = new THREE.Group();
    this.ringMat = createPS1Material({
      color: 0xc2c8c2,
      emissive: 0x000000,
      roughness: 0.30,
      metalness: 0.85,
    });
    const ringLoop = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.0046, 6, 16), this.ringMat);
    ringLoop.rotation.y = Math.PI / 2;
    this.ringGroup.add(ringLoop);

    const wandStem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.068, 6), rustMat);
    wandStem.position.set(0, -0.054, 0.018);
    wandStem.rotation.x = 0.42;
    this.ringGroup.add(wandStem);

    const wandGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.058, 7), rustMat);
    wandGrip.position.set(0, -0.088, 0.044);
    wandGrip.rotation.x = 0.42;
    this.ringGroup.add(wandGrip);

    this.ringGroup.position.set(this.ringX, this.ringY, WIRE_Z);
    this.propGroup.add(this.ringGroup);

    this.sparkGeo = new THREE.IcosahedronGeometry(0.006, 0);
    this.sparkMat = createPS1Material({
      color: 0xffe46b,
      emissive: 0xffaa00,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });

    this.buildUI(context.uiContainer);
    this.refreshUI();

    sm.setLookModeLocked(true);
    context.setPeekHint(null);
    sm.setCameraTarget(
      new THREE.Vector3(0.0, 1.15, 0.82),
      new THREE.Vector3(0.0, 1.10, WIRE_Z)
    );
    context.setStatus(
      L(
        'LIVE WIRE — CLICK THE GLOWING GOLD START CIRCLE TO BEGIN',
        'CANLI TEL — BAŞLAMAK İÇİN SOLDAKİ ALTIN HALKAYA TIKLA'
      )
    );

    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerdown', this.onPointerDown);
    this.syncIsolatedState();
  }

  private getWireY(x: number): number {
    const t = Math.max(0, Math.min(1, (x - WIRE_MIN_X) / WIRE_SPAN));
    const envelope = Math.sin(t * Math.PI); // 0 cleanly at both start and finish posts
    const wave =
      this.amp1 * Math.sin(this.freq1 * x + this.phase1) +
      this.amp2 * Math.sin(this.freq2 * x + this.phase2);
    return WIRE_BASE_Y + wave * envelope;
  }

  private buildUI(container: HTMLElement): void {
    this.uiEl = document.createElement('div');
    this.uiEl.className = 'mg-panel';

    this.statsEl = document.createElement('div');
    this.statsEl.className = 'mg-row';

    this.hintEl = document.createElement('div');
    this.hintEl.className = 'mg-label';

    this.uiEl.append(this.statsEl, this.hintEl);
    container.appendChild(this.uiEl);
  }

  private updateRayCursor(clientX: number, clientY: number): boolean {
    if (!this.ctx) return false;
    const rect = this.ctx.sceneManager.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.ctx.sceneManager.camera);
    if (this.raycaster.ray.intersectPlane(this.wirePlane, this.tmpIntersect)) {
      this.rawCursorX = this.tmpIntersect.x;
      this.rawCursorY = this.tmpIntersect.y;
      this.cursorX = THREE.MathUtils.clamp(this.tmpIntersect.x, WIRE_MIN_X - 0.02, WIRE_MAX_X + 0.02);
      this.cursorY = THREE.MathUtils.clamp(this.tmpIntersect.y, 1.005, 1.29);
      this.hasPointer = true;
      return true;
    }
    return false;
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (this.ended) return;
    this.updateRayCursor(e.clientX, e.clientY);
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || !this.ctx || this.ended || this.stage !== 'arming') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;

    this.updateRayCursor(e.clientX, e.clientY);
    if (!this.hasPointer) return;

    const startY = this.getWireY(WIRE_MIN_X);
    if (Math.hypot(this.rawCursorX - WIRE_MIN_X, this.rawCursorY - startY) <= 0.042) {
      this.stage = 'tracing';
      this.ringX = WIRE_MIN_X;
      this.ringY = startY;
      this.cursorX = this.ringX;
      this.cursorY = this.ringY;
      this.shockCooldown = 0.45;
      this.ctx.sceneManager.renderer.domElement.style.cursor = 'default';
      this.ctx.audio.playLockPinClick(true);
      this.ctx.setStatus(
        L(
          'CIRCUIT LIVE! GUIDE THE LOOP TO GREEN FINISH!',
          'DEVRE AKTİF! TELE DEĞMEDEN YEŞİL BİTİŞE GİT!'
        )
      );
      this.refreshUI();
    }
  };

  private spawnSparks(origin: THREE.Vector3): void {
    if (!this.propGroup || !this.sparkGeo || !this.sparkMat) return;
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(this.sparkGeo, this.sparkMat);
      m.position.copy(origin);
      this.propGroup.add(m);
      const a = Math.random() * Math.PI * 2;
      const spd = 0.4 + Math.random() * 0.9;
      this.sparks.push({
        mesh: m,
        vel: new THREE.Vector3(Math.cos(a) * spd, 0.45 + Math.random() * 0.8, Math.sin(a) * spd),
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
      });
    }
  }

  private syncIsolatedState(): void {
    if (!this.ctx) return;
    const pct = Math.max(0, Math.min(100, Math.round(((this.ringX - WIRE_MIN_X) / WIRE_SPAN) * 100)));
    this.ctx.publicState.activeTurn = 'player';
    this.ctx.publicState.miniGamePublic = {
      progressPct: pct,
      shocks: this.shocks,
      timeLeft: Number(this.timeLeft.toFixed(1)),
    };
    this.ctx.playerPrivateState.miniGamePrivate = {};
    this.ctx.aiPrivateState.miniGamePrivate = {};
  }

  private refreshUI(): void {
    if (!this.statsEl || !this.hintEl) return;
    const pct = Math.max(0, Math.min(100, Math.round(((this.ringX - WIRE_MIN_X) / WIRE_SPAN) * 100)));
    this.statsEl.innerHTML = L(
      `
      <span class="mg-badge">PROGRESS: ${pct}%</span>
      <span class="mg-badge ${this.shocks >= 2 ? 'is-cursed' : ''}">SHOCKS: ${this.shocks}/${MAX_SHOCKS}</span>
      <span class="mg-badge">TIME: ${Math.max(0, this.timeLeft).toFixed(1)}s</span>
    `,
      `
      <span class="mg-badge">İLERLEME: %${pct}</span>
      <span class="mg-badge ${this.shocks >= 2 ? 'is-cursed' : ''}">ÇARPILMA: ${this.shocks}/${MAX_SHOCKS}</span>
      <span class="mg-badge">SÜRE: ${Math.max(0, this.timeLeft).toFixed(1)}s</span>
    `
    );

    if (this.stage === 'arming') {
      this.hintEl.textContent = L(
        'CLICK THE LEFT GOLD CIRCLE TO START',
        'BAŞLAMAK İÇİN SOLDAKİ ALTIN HALKAYA TIKLA'
      );
    } else if (this.stage === 'tracing') {
      this.hintEl.textContent = L(
        'GUIDE THE RING SMOOTHLY RIGHT TO GREEN FINISH!',
        'HALKAYI SÜRTÜNMEDEN SAĞDAKİ YEŞİL BİTİŞE GÖTÜR!'
      );
    } else {
      this.hintEl.textContent = '';
    }
  }

  private finishOutcome(loser: 'player' | 'kefil', reason: string): void {
    if (!this.ctx || this.ended) return;
    this.ended = true;
    this.stage = 'done';
    this.refreshUI();
    const t = window.setTimeout(() => {
      if (!this.ctx) return;
      this.ctx.finishRound(loser, reason);
    }, 900);
    this.timers.push(t);
  }

  private positionPlayerHand(ringX: number, ringY: number): void {
    if (!this.ctx) return;
    const sm = this.ctx.sceneManager;
    const blockTop = sm.room.choppingBlockTop;
    const handX = ringX + 0.008;
    const handZ = WIRE_Z + 0.105;
    const overBlock = Math.abs(handX - blockTop.x) < 0.25 && Math.abs(handZ - blockTop.z) < 0.20;
    const minHandY = (overBlock ? blockTop.y : sm.room.tableSurfaceY) + 0.010;
    const handY = Math.max(minHandY, ringY - 0.106);
    sm.playerHand.group.position.set(handX, handY, handZ);
    sm.playerHand.group.rotation.set(0.14, -0.10, 0);
  }

  public update(dt: number, elapsed: number): void {
    if (!this.ctx || !this.ringGroup || !this.ringMat) return;

    // Update electric spark particles
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      s.vel.y -= 6.5 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      if (s.life >= s.maxLife) {
        this.propGroup?.remove(s.mesh);
        this.sparks.splice(i, 1);
      }
    }

    if (this.ended) return;

    const sm = this.ctx.sceneManager;

    if (this.stage === 'arming') {
      const startY = this.getWireY(WIRE_MIN_X);
      const hoveringStart =
        this.hasPointer &&
        Math.hypot(this.rawCursorX - WIRE_MIN_X, this.rawCursorY - startY) <= 0.042;
      if (this.startHaloMat) {
        this.startHaloMat.emissiveIntensity = hoveringStart ? 1.55 : 0.85;
      }
      sm.renderer.domElement.style.cursor = hoveringStart ? 'pointer' : 'default';
      this.ringGroup.position.set(WIRE_MIN_X, startY, WIRE_Z);
      this.positionPlayerHand(WIRE_MIN_X, startY);
      return;
    }

    if (this.stage !== 'tracing') return;

    const safeDt = Math.min(dt, 0.04);

    // Timer countdown
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.ctx.audio.playElectricZap();
      this.ctx.setStatus(L("TIME'S UP! CURRENT LOCKED!", 'SÜRE DOLDU! AKIMA KAPILDIN!'));
      this.finishOutcome('player', L('RAN OUT OF TIME ON LIVE WIRE!', 'CANLI TELDE SÜRE BİTTİ!'));
      return;
    }

    if (this.shockCooldown > 0) this.shockCooldown = Math.max(0, this.shockCooldown - dt);
    if (this.stunTimer > 0) this.stunTimer = Math.max(0, this.stunTimer - dt);

    // Move ring smoothly toward pointer with capped speed so player must trace curves honestly
    const sharpness = this.ctx.ai.getSharpness(this.ctx.publicState);
    if (this.hasPointer && this.stunTimer <= 0) {
      const dx = this.cursorX - this.ringX;
      const dy = this.cursorY - this.ringY;
      const dist = Math.hypot(dx, dy);
      const maxStep = 0.48 * safeDt;
      if (dist > 0.0001) {
        const step = Math.min(dist, maxStep);
        this.ringX += (dx / dist) * step;
        this.ringY += (dy / dist) * step;
      }
    }

    // Subtle adrenaline hand tremor forcing steady micro-control
    const tremorScale = 0.0020 + sharpness * 0.0018;
    const tremorY = Math.sin(elapsed * 29.0) * tremorScale;
    const wireY = this.getWireY(this.ringX);
    const visualY = this.ringY + tremorY;

    this.ringGroup.position.set(this.ringX, visualY, WIRE_Z);
    this.positionPlayerHand(this.ringX, visualY);

    // Check wire collision
    const err = Math.abs(visualY - wireY);
    if (err > SAFE_CLEARANCE && this.shockCooldown <= 0) {
      this.shocks++;
      this.shockCooldown = 0.65;
      this.stunTimer = 0.18;
      this.ringY = wireY; // recenter safely on wire after shock so player isn't trapped
      this.ringMat.emissive.setHex(0xff5500);
      this.ringMat.emissiveIntensity = 1.2;

      this.spawnSparks(new THREE.Vector3(this.ringX, wireY, WIRE_Z));
      this.ctx.audio.playElectricZap();
      sm.postProcessing.triggerDamageGlitch(0.55);
      sm.triggerShake(0.026, 0.22);

      if (this.shocks >= MAX_SHOCKS) {
        this.ctx.sayKefil(
          L('Hands shaking like a leaf. Put them on the block.', 'Ellerin yaprak gibi titriyor. Kütüğe uzat.'),
          2.2
        );
        this.ctx.setStatus(L('3 SHOCKS! VOLTAGE OVERLOAD!', '3 KEZ ÇARPILDIN! DEVRE YANDI!'));
        this.finishOutcome('player', L('ELECTROCUTED ON LIVE WIRE!', 'CANLI TELDE 3 KEZ ÇARPILDIN!'));
        return;
      }

      this.ctx.sayKefil(L('Careful... one more spark!', 'Dikkat et... bir kıvılcım daha!'), 1.8);
      this.ctx.setStatus(
        L(
          `ZAP! (${this.shocks}/${MAX_SHOCKS} SHOCKS) — STEADY YOURSELF!`,
          `ÇARPILDIN! (${this.shocks}/${MAX_SHOCKS}) — ELİNİ SABİT TUT!`
        )
      );
    } else if (this.shockCooldown <= 0.35) {
      this.ringMat.emissive.setHex(err > SAFE_CLEARANCE * 0.7 ? 0x664400 : 0x000000);
      this.ringMat.emissiveIntensity = err > SAFE_CLEARANCE * 0.7 ? 0.55 : 0;
    }

    // Check finish!
    if (this.ringX >= WIRE_MAX_X - 0.015) {
      this.ctx.audio.playSkillCheckHit(true);
      this.ctx.sayKefil(
        L('Not a single twitch... impressive.', 'Hiç titremedin... şaşırtıcı.'),
        2.0
      );
      this.ctx.setStatus(L('CIRCUIT CLEARED — YOU WIN!', 'HATTI TAMAMLADIN — KAZANDIN!'));
      this.finishOutcome('kefil', L('CLEARED THE LIVE WIRE!', 'CANLI TELİ BAŞARIYLA GEÇTİN!'));
      return;
    }

    this.syncIsolatedState();
    this.refreshUI();
  }

  public dispose(): void {
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers.length = 0;
    this.sparks.length = 0;

    if (this.ctx) {
      this.ctx.sceneManager.renderer.domElement.style.cursor = 'default';
      this.ctx.sceneManager.resetHandPositionsOnly();
      this.ctx.sceneManager.resetCameraTarget();
    }
    if (this.propGroup && this.ctx) {
      this.ctx.sceneManager.scene.remove(this.propGroup);
      disposeObject3D(this.propGroup);
      this.propGroup = null;
    }
    this.ringGroup = null;
    this.ringMat = null;
    this.startHaloMat = null;
    this.finishHaloMat = null;
    this.sparkGeo = null;
    this.sparkMat = null;
    this.uiEl?.remove();
    this.uiEl = null;
    this.ctx = null;
  }
}
