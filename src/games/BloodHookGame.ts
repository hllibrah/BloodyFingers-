import * as THREE from 'three';
import { L } from '../core/i18n';
import type { IMiniGame, MiniGameContext } from '../core/types';
import {
  applyDeterministicJitter,
  createContactShadowMesh,
  createPS1Material,
} from '../scene/GeometryUtils';
import { Palette } from '../scene/Palette';
import { disposeObject3D } from './MiniGameProps';

type HookPhase = 'waiting' | 'active' | 'done';

// Normalized vat track local Y span inside propGroup (0..1 -> MIN..MAX meters above plinth)
const LIQUID_MIN_Y = 0.058;
const LIQUID_MAX_Y = 0.326;
const LIQUID_SPAN = LIQUID_MAX_Y - LIQUID_MIN_Y;
const WINCH_ANCHOR_Y = 0.425;

// Canvas layout dimensions (vertical Stardew-style gauge)
const CANVAS_W = 96;
const CANVAS_H = 292;
const TRACK_X = 10;
const TRACK_W = 46;
const METER_X = 66;
const METER_W = 18;
const TRACK_PAD_Y = 10;
const TRACK_H = CANVAS_H - TRACK_PAD_Y * 2;

export class BloodHookGame implements IMiniGame {
  public readonly id = 'blood_hook';

  public get nameTr(): string {
    return L('BLOOD HOOK (REEL)', 'KANLI KANCA (MAKARA)');
  }

  public get wheelLabelTr(): string {
    return L('BLOOD HOOK', 'KANLI KANCA');
  }

  public get ruleSummaryTr(): [string, string] {
    return [
      L(
        'Press [SPACE] to begin. Hold [SPACE] or [LEFT CLICK] to reel the cage up, release to let it sink.',
        'Başlamak için [BOŞLUK] bas. Kafesi yukarı çekmek için [BOŞLUK] veya [SOL TIK] basılı tut, bırakınca iner.'
      ),
      L(
        'Keep the writhing relic inside your green zone until the gauge hits 100%; if it drains to 0%, you lose!',
        'Kıvranan nesneyi yeşil bölgede tutup sayacı %100 yap; %0’a düşerse kaybedersin!'
      ),
    ];
  }

  private ctx: MiniGameContext | null = null;
  private propGroup: THREE.Group | null = null;
  private hookCageGroup: THREE.Group | null = null;
  private cageGlowMesh: THREE.Mesh | null = null;
  private cageGlowMat: THREE.MeshStandardMaterial | null = null;
  private targetRelicGroup: THREE.Group | null = null;
  private relicGlowMat: THREE.MeshStandardMaterial | null = null;
  private winchWheelGroup: THREE.Group | null = null;
  private chainMesh: THREE.Mesh | null = null;
  private vatLight: THREE.PointLight | null = null;

  private uiEl: HTMLElement | null = null;
  private startPromptEl: HTMLElement | null = null;
  private startBtnEl: HTMLButtonElement | null = null;
  private reelBtnEl: HTMLButtonElement | null = null;
  private pctBadgeEl: HTMLElement | null = null;
  private canvasCtx: CanvasRenderingContext2D | null = null;
  private readonly timers: number[] = [];

  private phase: HookPhase = 'waiting';
  private ended = false;

  // Stardew bar physics (normalized 0 = bottom, 1 = top)
  private barH = 0.25;
  private barY = 0.34;
  private barVel = 0;

  // Fish-like target relic AI
  private targetY = 0.46;
  private targetVel = 0;
  private targetGoalY = 0.46;
  private moveTimer = 0.65;

  // Catch progress 0..100
  private progress = 28;
  private isCaught = false;
  private spaceHeld = false;
  private pointerHeld = false;
  private buttonHeld = false;

  private bounceSfxCooldown = 0;
  private tickSfxCooldown = 0;
  private winchAngle = 0;
  private missShakePhase = 0;
  private outcomeLift = 0;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code !== 'Space' || !this.ctx || this.ended) return;
    e.preventDefault();
    if (this.phase === 'waiting') {
      if (!e.repeat) {
        this.beginActivePhase(true);
      }
      return;
    }
    if (this.phase === 'active') {
      this.spaceHeld = true;
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      this.spaceHeld = false;
    }
  };

  private readonly onWindowPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || !this.ctx || this.ended) return;
    const target = e.target as HTMLElement | null;
    if (
      target?.closest('.peek-btn') ||
      target?.closest('.menu-btn') ||
      target?.closest('.hud-btn') ||
      target?.closest('.practice-bar') ||
      target?.closest('.tutorial-overlay') ||
      target?.closest('.hook-start-btn')
    ) {
      return;
    }
    if (this.phase === 'active') {
      this.pointerHeld = true;
    }
  };

  private readonly onWindowPointerUp = (): void => {
    this.pointerHeld = false;
    this.buttonHeld = false;
  };

  private readonly onWindowBlur = (): void => {
    this.spaceHeld = false;
    this.pointerHeld = false;
    this.buttonHeld = false;
  };

  public setup(context: MiniGameContext): void {
    this.ctx = context;
    this.phase = 'waiting';
    this.ended = false;

    const sharpness = context.ai.getSharpness(context.publicState);
    this.barH = Math.max(0.20, 0.27 - sharpness * 0.05);
    this.barY = 0.34;
    this.barVel = 0;

    this.targetY = 0.46;
    this.targetVel = 0;
    this.targetGoalY = 0.46;
    this.moveTimer = 0.55;

    this.progress = 28;
    this.isCaught = true;
    this.spaceHeld = false;
    this.pointerHeld = false;
    this.buttonHeld = false;
    this.bounceSfxCooldown = 0;
    this.tickSfxCooldown = 0;
    this.winchAngle = 0;
    this.missShakePhase = 0;
    this.outcomeLift = 0;

    const sm = context.sceneManager;
    const tableY = sm.room.tableSurfaceY;

    // Tuck resting hand off the table surface during the specimen vat trial
    sm.playerHand.group.visible = false;
    sm.kefil.setLeaning(false);

    this.propGroup = new THREE.Group();
    this.propGroup.position.set(-0.05, tableY, 0.08);
    sm.scene.add(this.propGroup);

    this.buildSpecimenVatProps(this.propGroup, sm.textures.rustyMetal);
    this.updatePropsFromState(0, 0);

    sm.setCameraTarget(
      new THREE.Vector3(0.08, 1.13, 0.62),
      new THREE.Vector3(0.0, 0.96, 0.08),
      5.5
    );

    this.buildUI(context.uiContainer);
    this.drawGauge();
    this.refreshUI();

    context.setStatus(
      L(
        'PRESS [SPACE] TO BEGIN — KEEP THE RELIC INSIDE THE GREEN ZONE!',
        'BAŞLAMAK İÇİN [BOŞLUK] BAS — NESNEYİ YEŞİL BÖLGEDE TUT!'
      )
    );

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('pointerdown', this.onWindowPointerDown);
    window.addEventListener('pointerup', this.onWindowPointerUp);
    window.addEventListener('pointercancel', this.onWindowPointerUp);
    window.addEventListener('blur', this.onWindowBlur);

    this.syncIsolatedState();
  }

  private buildSpecimenVatProps(root: THREE.Group, rustyTex: THREE.CanvasTexture): void {
    const rustMat = createPS1Material({
      map: rustyTex,
      color: 0x625d56,
      roughness: 0.78,
      metalness: 0.52,
    });
    const brassMat = createPS1Material({
      color: 0xa6853c,
      roughness: 0.45,
      metalness: 0.75,
    });
    const darkIronMat = createPS1Material({
      color: 0x262823,
      roughness: 0.65,
      metalness: 0.62,
    });

    // Contact shadow grounded directly on tabletop
    const shadow = createContactShadowMesh(0.15, 0.15, 0.58);
    shadow.position.set(0, 0.002, 0);
    root.add(shadow);

    // Heavy iron plinth resting cleanly on y = 0
    const plinth = new THREE.Mesh(
      applyDeterministicJitter(new THREE.CylinderGeometry(0.086, 0.096, 0.036, 12), 0.0012, 811),
      rustMat
    );
    plinth.position.y = 0.018;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    root.add(plinth);

    // Plinth brass trim collar
    const bottomRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.005, 6, 14),
      brassMat
    );
    bottomRim.rotation.x = Math.PI / 2;
    bottomRim.position.y = 0.038;
    root.add(bottomRim);

    const topRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.0055, 6, 14),
      brassMat
    );
    topRim.rotation.x = Math.PI / 2;
    topRim.position.y = 0.346;
    root.add(topRim);

    // Murky crimson liquid inside the glass vat
    const liquidMat = new THREE.MeshStandardMaterial({
      color: 0x3b0c0c,
      emissive: 0x160303,
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.05,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    const liquidMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.066, 0.066, 0.292, 12),
      liquidMat
    );
    liquidMesh.position.y = 0.19;
    root.add(liquidMesh);

    // Outer translucent glass cylinder
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x9eb0a5,
      roughness: 0.18,
      metalness: 0.14,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const glassMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.073, 0.073, 0.312, 14, 1, true),
      glassMat
    );
    glassMesh.position.y = 0.192;
    root.add(glassMesh);

    // 3 vertical protective iron cage ribs around the glass vat
    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3 + 0.35;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.314, 0.008), darkIronMat);
      rib.position.set(Math.cos(ang) * 0.078, 0.192, Math.sin(ang) * 0.078);
      rib.castShadow = true;
      root.add(rib);
    }

    // Overhead iron gantry posts & top beam
    const gantryHeight = 0.405;
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(0.012, gantryHeight, 0.012),
        rustMat
      );
      post.position.set(side * 0.095, 0.032 + gantryHeight * 0.5, 0);
      post.castShadow = true;
      root.add(post);
    }
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.214, 0.014, 0.018), rustMat);
    crossBeam.position.set(0, 0.032 + gantryHeight, 0);
    crossBeam.castShadow = true;
    root.add(crossBeam);

    // Spinning winch wheel at top gantry center
    const winchGroup = new THREE.Group();
    winchGroup.position.set(0, WINCH_ANCHOR_Y, 0.022);
    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.005, 6, 12), brassMat);
    winchGroup.add(wheelRim);
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.044, 6), darkIronMat);
    axle.rotation.x = Math.PI / 2;
    axle.position.z = -0.014;
    winchGroup.add(axle);
    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.005, 0.004), darkIronMat);
      spoke.rotation.z = (i * Math.PI) / 4;
      winchGroup.add(spoke);
    }
    const crankPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.024, 6),
      rustMat
    );
    crankPin.rotation.x = Math.PI / 2;
    crankPin.position.set(0.032, 0, 0.014);
    winchGroup.add(crankPin);
    root.add(winchGroup);
    this.winchWheelGroup = winchGroup;

    // Chain connecting winch down to grapple cage
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 1, 5), darkIronMat);
    root.add(chain);
    this.chainMesh = chain;

    // Player Grapple Cage inside vat (scaled vertically to match barH)
    const cageGroup = new THREE.Group();
    const cageSpanM = this.barH * LIQUID_SPAN;
    const cageTopRing = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.0035, 5, 12), brassMat);
    cageTopRing.rotation.x = Math.PI / 2;
    cageTopRing.position.y = cageSpanM * 0.5;
    cageGroup.add(cageTopRing);

    const cageBotRing = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.0035, 5, 12), brassMat);
    cageBotRing.rotation.x = Math.PI / 2;
    cageBotRing.position.y = -cageSpanM * 0.5;
    cageGroup.add(cageBotRing);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.004, cageSpanM, 0.004), darkIronMat);
      bar.position.set(Math.cos(a) * 0.051, 0, Math.sin(a) * 0.051);
      cageGroup.add(bar);
    }

    const glowMat = new THREE.MeshStandardMaterial({
      color: 0x4caf50,
      emissive: 0x2e8b3c,
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const glowCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.048, Math.max(0.02, cageSpanM - 0.006), 10),
      glowMat
    );
    cageGroup.add(glowCyl);
    this.cageGlowMat = glowMat;
    this.cageGlowMesh = glowCyl;

    root.add(cageGroup);
    this.hookCageGroup = cageGroup;

    // Writhing Relic Target (cursed golden-crimson blood key / leech idol)
    const relicGroup = new THREE.Group();
    const relicMat = new THREE.MeshStandardMaterial({
      color: 0xf5cf6b,
      emissive: 0xd94b28,
      emissiveIntensity: 0.9,
      roughness: 0.3,
      metalness: 0.85,
    });
    this.relicGlowMat = relicMat;

    const ringHead = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0038, 6, 10), relicMat);
    ringHead.position.y = 0.012;
    relicGroup.add(ringHead);

    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.028, 0.005), relicMat);
    shaft.position.y = -0.006;
    relicGroup.add(shaft);

    const tooth1 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.0045, 0.004), relicMat);
    tooth1.position.set(0.007, -0.014, 0);
    relicGroup.add(tooth1);

    const tooth2 = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.0045, 0.004), relicMat);
    tooth2.position.set(0.005, -0.007, 0);
    relicGroup.add(tooth2);

    const heartOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.0075, 7, 6),
      createPS1Material({
        color: Palette.BLOOD_FRESH,
        emissive: 0xc62828,
        emissiveIntensity: 1.0,
        roughness: 0.3,
      })
    );
    heartOrb.position.set(0, 0.012, 0);
    relicGroup.add(heartOrb);

    root.add(relicGroup);
    this.targetRelicGroup = relicGroup;

    // Local vat illumination
    const light = new THREE.PointLight(0x6ad66e, 0.65, 0.75, 1.8);
    light.position.set(0, 0.21, 0.11);
    root.add(light);
    this.vatLight = light;
  }

  private buildUI(container: HTMLElement): void {
    this.uiEl = document.createElement('div');
    this.uiEl.className = 'hook-overlay';

    // Vertical Stardew-style gauge anchored right-of-center beside the 3D vat
    const sidePanel = document.createElement('div');
    sidePanel.className = 'hook-side-panel';

    const sideHeader = document.createElement('div');
    sideHeader.className = 'hook-side-header';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'mg-label';
    titleSpan.textContent = L('CATCH', 'AV');

    this.pctBadgeEl = document.createElement('span');
    this.pctBadgeEl.className = 'mg-badge';
    this.pctBadgeEl.textContent = '28%';

    sideHeader.append(titleSpan, this.pctBadgeEl);

    const canvas = document.createElement('canvas');
    canvas.className = 'hook-canvas';
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    this.canvasCtx = canvas.getContext('2d');

    sidePanel.append(sideHeader, canvas);

    // Bottom compact dock for start prompt and mouse hold button
    const dock = document.createElement('div');
    dock.className = 'mg-panel hook-bottom-dock';

    this.startPromptEl = document.createElement('div');
    this.startPromptEl.className = 'mg-start-prompt';
    this.startPromptEl.textContent = L(
      'PRESS [SPACE] TO START',
      'BAŞLAMAK İÇİN [BOŞLUK] (SPACE) BAS'
    );

    const btnRow = document.createElement('div');
    btnRow.className = 'mg-row';

    this.startBtnEl = document.createElement('button');
    this.startBtnEl.type = 'button';
    this.startBtnEl.className = 'vhs-btn vhs-btn-danger hook-start-btn';
    this.startBtnEl.textContent = L('[START (SPACE)]', '[BAŞLA (SPACE)]');
    this.startBtnEl.addEventListener('click', () => {
      if (this.phase === 'waiting') {
        this.beginActivePhase(false);
      }
    });

    this.reelBtnEl = document.createElement('button');
    this.reelBtnEl.type = 'button';
    this.reelBtnEl.className = 'vhs-btn hook-reel-btn';
    this.reelBtnEl.textContent = L('[HOLD: SPACE / CLICK TO REEL]', '[BASILI TUT: BOŞLUK / TIK İLE ÇEK]');
    this.reelBtnEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.phase !== 'active' || this.ended) return;
      e.preventDefault();
      this.buttonHeld = true;
    });
    this.reelBtnEl.addEventListener('pointerup', () => {
      this.buttonHeld = false;
    });
    this.reelBtnEl.addEventListener('pointerleave', () => {
      this.buttonHeld = false;
    });

    btnRow.append(this.startBtnEl, this.reelBtnEl);
    dock.append(this.startPromptEl, btnRow);

    this.uiEl.append(sidePanel, dock);
    container.appendChild(this.uiEl);
  }

  private beginActivePhase(holdFromSpace: boolean): void {
    if (!this.ctx || this.phase !== 'waiting') return;
    this.phase = 'active';
    this.spaceHeld = holdFromSpace;
    this.ctx.audio.playVHSClick();
    this.ctx.setStatus(
      L(
        'HOLD [SPACE] OR [LEFT CLICK] TO LIFT — KEEP THE RELIC INSIDE THE ZONE!',
        'YÜKSELTMEK İÇİN [BOŞLUK] VEYA [SOL TIK] BASILI TUT — NESNEYİ BÖLGEDE TUT!'
      )
    );
    this.refreshUI();
  }

  private scheduleTimer(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      if (!this.ctx) return;
      fn();
    }, ms);
    this.timers.push(id);
  }

  private pickNextTargetManeuver(sharpness: number): void {
    const progressFactor = this.progress / 100;
    const agility = 1 + sharpness * 0.45 + progressFactor * 0.3;
    const roll = Math.random();

    let nextGoal = this.targetY;
    let duration = 0.65;

    if (roll < 0.28) {
      // Hover / small drift around current depth
      nextGoal = this.targetY + (Math.random() - 0.5) * 0.22;
      duration = 0.46 + Math.random() * 0.4;
    } else if (roll < 0.65) {
      // Brisk dart upward or downward
      const dir = this.targetY > 0.55 ? -1 : this.targetY < 0.42 ? 1 : Math.random() < 0.5 ? 1 : -1;
      nextGoal = this.targetY + dir * (0.26 + Math.random() * 0.26);
      duration = 0.48 + Math.random() * 0.42;
    } else if (roll < 0.85) {
      // Sudden plunge to bottom or rocket to top
      const goTop = this.targetY < 0.48 ? Math.random() < 0.72 : Math.random() < 0.28;
      nextGoal = goTop ? 0.78 + Math.random() * 0.15 : 0.07 + Math.random() * 0.15;
      duration = 0.55 + Math.random() * 0.4;
    } else {
      // Quick feint reversal to test player's feathering
      const dir = this.targetVel >= 0 ? -1 : 1;
      nextGoal = this.targetY + dir * (0.18 + Math.random() * 0.16);
      duration = 0.30 + Math.random() * 0.22;
    }

    this.targetGoalY = Math.max(0.06, Math.min(0.94, nextGoal));
    this.moveTimer = Math.max(0.24, duration / agility);
  }

  private updatePropsFromState(dt: number, elapsed: number): void {
    if (!this.hookCageGroup || !this.targetRelicGroup || !this.winchWheelGroup || !this.chainMesh) {
      return;
    }

    const barCenterNorm = this.barY + this.barH * 0.5;
    const cageCenterY = LIQUID_MIN_Y + barCenterNorm * LIQUID_SPAN;
    const cageSpanM = this.barH * LIQUID_SPAN;

    this.hookCageGroup.position.set(0, cageCenterY, 0);

    // Subtle miss jitter when relic slips outside the cage
    if (this.phase === 'active' && !this.isCaught) {
      this.missShakePhase += dt * 42;
      this.hookCageGroup.position.x = Math.sin(this.missShakePhase) * 0.0022;
    }

    // Target relic world height inside the liquid (+ victory yank upward if won)
    const relicY =
      LIQUID_MIN_Y + this.targetY * LIQUID_SPAN + this.outcomeLift * 0.16;
    this.targetRelicGroup.position.set(
      Math.sin(elapsed * 5.2) * 0.004,
      relicY + Math.sin(elapsed * 7.5) * 0.003,
      Math.cos(elapsed * 4.4) * 0.004
    );
    this.targetRelicGroup.rotation.y = elapsed * 2.4 + this.targetVel * 1.4;
    this.targetRelicGroup.rotation.z = Math.sin(elapsed * 6.5) * 0.14 - this.targetVel * 0.25;

    // Chain stretched from top winch pulley down to the top ring of the grapple cage
    const cageTopY = cageCenterY + cageSpanM * 0.5;
    const chainLen = Math.max(0.015, WINCH_ANCHOR_Y - cageTopY);
    this.chainMesh.scale.set(1, chainLen, 1);
    this.chainMesh.position.set(0, cageTopY + chainLen * 0.5, 0);

    // Spin overhead winch pulley wheel proportional to bar velocity
    const activeSpin =
      this.phase === 'active'
        ? this.barVel * 7.5 + (this.spaceHeld || this.pointerHeld || this.buttonHeld ? 3.2 : 0)
        : 0;
    this.winchAngle += activeSpin * dt;
    this.winchWheelGroup.rotation.z = this.winchAngle;

    // Color shifts on cage glow & local vat light
    if (this.cageGlowMat && this.vatLight && this.cageGlowMesh && this.relicGlowMat) {
      if (this.isCaught) {
        this.cageGlowMat.color.setHex(0x52d166);
        this.cageGlowMat.emissive.setHex(0x288c3a);
        this.cageGlowMat.opacity = 0.38;
        this.vatLight.color.setHex(0x6ad66e);
        this.relicGlowMat.emissive.setHex(0xf5cf6b);
      } else {
        this.cageGlowMat.color.setHex(0xa83232);
        this.cageGlowMat.emissive.setHex(0x7a0808);
        this.cageGlowMat.opacity = 0.26;
        this.vatLight.color.setHex(0xd93030);
        this.relicGlowMat.emissive.setHex(0xe53935);
      }
      this.cageGlowMesh.rotation.y = elapsed * 1.2;
    }
  }

  private drawGauge(): void {
    const g = this.canvasCtx;
    if (!g) return;

    g.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle horizontal shake when draining outside the catch zone
    const shakeX =
      this.phase === 'active' && !this.isCaught ? Math.round(Math.sin(this.missShakePhase) * 1.6) : 0;

    // Dark iron outer frame
    g.fillStyle = '#090b08';
    g.fillRect(0, 0, CANVAS_W, CANVAS_H);
    g.strokeStyle = '#3f4438';
    g.lineWidth = 2;
    g.strokeRect(1, 1, CANVAS_W - 2, CANVAS_H - 2);

    // --- Left Column: Liquid Vat Track ---
    const tx = TRACK_X + shakeX;
    g.fillStyle = '#180909';
    g.fillRect(tx, TRACK_PAD_Y, TRACK_W, TRACK_H);

    // Depth hash marks
    g.fillStyle = '#3c1b1b';
    for (let i = 1; i < 8; i++) {
      const yTick = TRACK_PAD_Y + Math.round((TRACK_H * i) / 8);
      g.fillRect(tx + 3, yTick, 7, 2);
      g.fillRect(tx + TRACK_W - 10, yTick, 7, 2);
    }

    // Track crisp border
    g.strokeStyle = this.isCaught ? '#4f8f46' : '#7a2525';
    g.lineWidth = 2;
    g.strokeRect(tx, TRACK_PAD_Y, TRACK_W, TRACK_H);

    // Player Stardew Catch Bar (bottom=0 -> y = TRACK_PAD_Y + TRACK_H, top=1 -> y = TRACK_PAD_Y)
    const barPxH = Math.max(18, Math.round(this.barH * TRACK_H));
    const barTopPx = TRACK_PAD_Y + Math.round((1 - (this.barY + this.barH)) * TRACK_H);

    g.fillStyle = this.isCaught ? 'rgba(84, 209, 98, 0.72)' : 'rgba(156, 114, 48, 0.56)';
    g.fillRect(tx + 4, barTopPx, TRACK_W - 8, barPxH);

    // Inner bright highlight core
    g.fillStyle = this.isCaught ? 'rgba(182, 255, 186, 0.35)' : 'rgba(220, 178, 92, 0.22)';
    g.fillRect(tx + 8, barTopPx + 3, TRACK_W - 16, Math.max(4, barPxH - 6));

    // Crisp Stardew bar outline
    g.strokeStyle = this.isCaught ? '#c8ffca' : '#d9a74a';
    g.lineWidth = 2;
    g.strokeRect(tx + 4, barTopPx, TRACK_W - 8, barPxH);

    // Target Relic Icon (golden key / crimson core)
    const targetPxY = TRACK_PAD_Y + Math.round((1 - this.targetY) * TRACK_H);
    const targetCenterX = tx + TRACK_W * 0.5;

    // Outer glow aura
    g.fillStyle = this.isCaught ? 'rgba(245, 207, 107, 0.34)' : 'rgba(235, 55, 55, 0.42)';
    g.fillRect(targetCenterX - 11, targetPxY - 10, 22, 20);

    // Relic diamond/key silhouette
    g.fillStyle = '#f5cf6b';
    g.fillRect(targetCenterX - 7, targetPxY - 7, 14, 14);
    g.fillStyle = '#b71c1c';
    g.fillRect(targetCenterX - 3, targetPxY - 3, 6, 6);
    g.strokeStyle = '#1b0d09';
    g.lineWidth = 2;
    g.strokeRect(targetCenterX - 7, targetPxY - 7, 14, 14);

    // --- Right Column: Catch Progress Meter (0..100 bottom->top) ---
    g.fillStyle = '#10120e';
    g.fillRect(METER_X, TRACK_PAD_Y, METER_W, TRACK_H);

    const fillRatio = Math.max(0, Math.min(1, this.progress / 100));
    const fillPxH = Math.round(fillRatio * (TRACK_H - 4));
    const fillY = TRACK_PAD_Y + TRACK_H - 2 - fillPxH;

    let meterColor = '#c62828';
    if (this.progress >= 70) {
      meterColor = '#5fd16d';
    } else if (this.progress >= 35) {
      meterColor = '#d9a74a';
    }

    if (fillPxH > 0) {
      g.fillStyle = meterColor;
      g.fillRect(METER_X + 2, fillY, METER_W - 4, fillPxH);
      // Top bright lip
      g.fillStyle = '#f5f2e6';
      g.fillRect(METER_X + 2, fillY, METER_W - 4, 2);
    }

    g.strokeStyle = '#5c6050';
    g.lineWidth = 2;
    g.strokeRect(METER_X, TRACK_PAD_Y, METER_W, TRACK_H);
  }

  private refreshUI(): void {
    if (this.pctBadgeEl) {
      const pct = Math.round(this.progress);
      this.pctBadgeEl.textContent = `${pct}%`;
      this.pctBadgeEl.classList.toggle('is-cursed', pct < 25);
    }
    if (this.startPromptEl) {
      this.startPromptEl.style.display = this.phase === 'waiting' ? 'block' : 'none';
    }
    if (this.startBtnEl) {
      this.startBtnEl.style.display = this.phase === 'waiting' ? 'inline-block' : 'none';
    }
    if (this.reelBtnEl) {
      this.reelBtnEl.style.display = this.phase === 'active' ? 'inline-block' : 'none';
      const holding = this.spaceHeld || this.pointerHeld || this.buttonHeld;
      this.reelBtnEl.classList.toggle('vhs-btn-danger', holding);
    }
  }

  private syncIsolatedState(): void {
    if (!this.ctx) return;
    this.ctx.publicState.activeTurn = 'player';
    this.ctx.publicState.miniGamePublic = {
      progressPct: Math.round(this.progress),
      caught: this.isCaught,
    };
    this.ctx.playerPrivateState.miniGamePrivate = {};
    this.ctx.aiPrivateState.miniGamePrivate = {};
  }

  private finishRound(loser: 'player' | 'kefil', summaryTr: string): void {
    if (this.ended || !this.ctx) return;
    this.ended = true;
    this.phase = 'done';
    this.spaceHeld = false;
    this.pointerHeld = false;
    this.buttonHeld = false;

    const sm = this.ctx.sceneManager;
    if (loser === 'kefil') {
      this.outcomeLift = 1;
      this.ctx.audio.playSkillCheckHit(true);
      this.ctx.audio.playChainRattle();
      sm.kefil.triggerTwitch();
      sm.triggerShake(0.022, 0.22);
      this.ctx.setStatus(L('RELIC HOOKED! YOU WIN!', 'NESNEYİ ÇEKTİN! KAZANDIN!'));
    } else {
      this.ctx.audio.playChainRattle();
      this.ctx.audio.playSkillCheckMiss();
      sm.postProcessing.triggerDamageGlitch(0.55);
      sm.triggerShake(0.032, 0.25);
      sm.kefil.setLeaning(true);
      this.ctx.setStatus(L('THE LINE SNAPPED! YOU LOST!', 'HALAT KOPTU! KAYBETTİN!'));
    }

    this.drawGauge();
    this.refreshUI();
    this.syncIsolatedState();

    this.scheduleTimer(() => {
      this.ctx?.finishRound(loser, summaryTr);
    }, 1200);
  }

  public update(dt: number, elapsed: number): void {
    if (!this.ctx) return;
    const clampedDt = Math.min(dt, 0.05);

    if (this.phase === 'waiting') {
      this.updatePropsFromState(clampedDt, elapsed);
      this.drawGauge();
      return;
    }

    if (this.phase === 'done' || this.ended) {
      if (this.outcomeLift > 0) {
        this.updatePropsFromState(clampedDt, elapsed);
      }
      return;
    }

    const sharpness = this.ctx.ai.getSharpness(this.ctx.publicState);
    const holding = this.spaceHeld || this.pointerHeld || this.buttonHeld;

    this.bounceSfxCooldown = Math.max(0, this.bounceSfxCooldown - clampedDt);
    this.tickSfxCooldown = Math.max(0, this.tickSfxCooldown - clampedDt);

    // 1. Authentic Stardew bar physics (thrust, gravity, fluid drag, bottom bounce)
    if (holding) {
      this.barVel += 2.85 * clampedDt;
    } else {
      this.barVel -= 2.45 * clampedDt;
    }
    this.barVel *= Math.exp(-0.55 * clampedDt);
    this.barVel = Math.max(-1.55, Math.min(1.55, this.barVel));
    this.barY += this.barVel * clampedDt;

    const maxBarY = 1 - this.barH;
    if (this.barY >= maxBarY) {
      this.barY = maxBarY;
      if (this.barVel > 0) this.barVel = 0;
    } else if (this.barY <= 0) {
      this.barY = 0;
      if (this.barVel < -0.32) {
        this.barVel = -this.barVel * 0.42;
        if (this.bounceSfxCooldown <= 0) {
          this.ctx.audio.playCupClink();
          this.bounceSfxCooldown = 0.18;
        }
      } else {
        this.barVel = 0;
      }
    }

    // 2. Alive fish-like target relic AI
    this.moveTimer -= clampedDt;
    if (this.moveTimer <= 0) {
      this.pickNextTargetManeuver(sharpness);
    }
    const maxTargetSpeed = 0.66 + sharpness * 0.34 + (this.progress / 100) * 0.24;
    const desiredVel = Math.max(
      -maxTargetSpeed,
      Math.min(maxTargetSpeed, (this.targetGoalY - this.targetY) * 5.2)
    );
    this.targetVel += (desiredVel - this.targetVel) * Math.min(1, clampedDt * 6.5);
    this.targetY = Math.max(0.06, Math.min(0.94, this.targetY + this.targetVel * clampedDt));

    // 3. Catch overlap & progress fill/drain
    this.isCaught =
      this.targetY >= this.barY - 0.018 && this.targetY <= this.barY + this.barH + 0.018;

    if (this.isCaught) {
      this.progress = Math.min(100, this.progress + 14.2 * clampedDt);
      if (this.tickSfxCooldown <= 0) {
        this.ctx.audio.playWheelTick();
        this.tickSfxCooldown = 0.16;
      }
    } else {
      this.progress = Math.max(0, this.progress - (10.2 + sharpness * 2.6) * clampedDt);
    }

    this.ctx.sceneManager.kefil.setLeaning(!this.isCaught && this.progress < 32);

    this.updatePropsFromState(clampedDt, elapsed);
    this.drawGauge();
    this.refreshUI();
    this.syncIsolatedState();

    if (this.progress >= 100) {
      this.finishRound(
        'kefil',
        L('You reeled the blood relic clean out of the vat.', 'Kanlı kalıntıyı hazneden çekip çıkardın.')
      );
    } else if (this.progress <= 0) {
      this.finishRound(
        'player',
        L('The relic slipped free and snapped the iron line.', 'Kalıntı elinden kayıp demir halatı kopardı.')
      );
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointerdown', this.onWindowPointerDown);
    window.removeEventListener('pointerup', this.onWindowPointerUp);
    window.removeEventListener('pointercancel', this.onWindowPointerUp);
    window.removeEventListener('blur', this.onWindowBlur);

    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers.length = 0;

    if (this.ctx) {
      const sm = this.ctx.sceneManager;
      sm.playerHand.group.visible = true;
      sm.kefil.setLeaning(false);
      sm.resetHandPositionsOnly();
      sm.resetCameraTarget();
      if (this.propGroup) {
        sm.scene.remove(this.propGroup);
        disposeObject3D(this.propGroup);
      }
    }

    this.propGroup = null;
    this.hookCageGroup = null;
    this.cageGlowMesh = null;
    this.cageGlowMat = null;
    this.targetRelicGroup = null;
    this.relicGlowMat = null;
    this.winchWheelGroup = null;
    this.chainMesh = null;
    this.vatLight = null;
    this.canvasCtx = null;
    this.startPromptEl = null;
    this.startBtnEl = null;
    this.reelBtnEl = null;
    this.pctBadgeEl = null;
    this.uiEl?.remove();
    this.uiEl = null;
    this.ctx = null;
  }
}
