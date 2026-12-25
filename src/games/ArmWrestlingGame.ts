import * as THREE from 'three';
import { L } from '../core/i18n';
import type { IMiniGame, MiniGameContext, Side } from '../core/types';
import { createPS1Material } from '../scene/GeometryUtils';
import { Palette } from '../scene/Palette';
import { disposeObject3D } from './MiniGameProps';

type ArmPhase = 'waiting' | 'active' | 'pinned';

const UP_AXIS = new THREE.Vector3(0, 1, 0);

export class ArmWrestlingGame implements IMiniGame {
  public readonly id = 'arm_wrestling';
  public get nameTr(): string {
    return L('ARM WRESTLING', 'BİLEK GÜREŞİ');
  }
  public get wheelLabelTr(): string {
    return L('ARM WRESTLING', 'BİLEK GÜREŞİ');
  }
  public get ruleSummaryTr(): [string, string] {
    return [
      L(
        'Press [SPACE] to begin. Lock [SPACE] or [LEFT CLICK] while the needle is inside the yellow zone.',
        'Başlamak için [BOŞLUK] bas. İğne sarı hedefteyken [BOŞLUK] veya [SOL TIK] ile kilitle.'
      ),
      L(
        'White center "GREAT!" breaks Guarantor\'s surge; misses slam your wrist down.',
        'Beyaz merkez "MÜKEMMEL" Kefil\'in baskısını kırar; ıskalamak seni masaya yapıştırır.'
      ),
    ];
  }

  private ctx: MiniGameContext | null = null;
  private propGroup: THREE.Group | null = null;
  private grapplePivot: THREE.Group | null = null;
  private kefilWristMarker: THREE.Object3D | null = null;
  private playerWristMarker: THREE.Object3D | null = null;
  private playerForearmMesh: THREE.Mesh | null = null;
  private readonly pivotBasePos = new THREE.Vector3(0, 0.902, 0.14);
  private readonly pElbowWorld = new THREE.Vector3();
  private readonly tmpKefilWrist = new THREE.Vector3();
  private readonly tmpPlayerWrist = new THREE.Vector3();
  private readonly tmpForearmDir = new THREE.Vector3();
  private readonly tmpHandScreen = new THREE.Vector3();

  private uiEl: HTMLElement | null = null;
  private hudAnchorEl: HTMLElement | null = null;
  private startPromptEl: HTMLElement | null = null;
  private phaseBadgeEl: HTMLElement | null = null;
  private feedbackEl: HTMLElement | null = null;
  private gaugeMarkerEl: HTMLElement | null = null;
  private dialCanvas: HTMLCanvasElement | null = null;
  private dialCtx: CanvasRenderingContext2D | null = null;
  private hitBtn: HTMLButtonElement | null = null;
  private readonly timers: number[] = [];

  private phase: ArmPhase = 'waiting';
  // -1 = player wins (right pin), +1 = kefil wins (left pin)
  private progress = 0;
  private visualProgress = 0;
  private ended = false;

  // DBD / Outlast Trials circular skill-check state
  private needleAngle = -Math.PI / 2;
  private spinDir: 1 | -1 = 1;
  private angularSpeed = 4.0;
  private checkActive = false;
  private recoveryTimer = 0.22;
  private spawnNeedleAngle = -Math.PI / 2;
  private travelSinceSpawn = 0;
  private zoneStartOffset = 2.0;
  private zoneEndOffset = 2.55;
  private greatStartOffset = 2.2;
  private greatEndOffset = 2.35;
  private streak = 0;
  private hitsCompleted = 0;

  // Kefil surge & physical muscular counter-resistance
  private kefilSurgeRemaining = 0;
  private nextSurgeIn = 2.4;
  private kefilHeaveRemaining = 0;
  private nextHeaveIn = 1.4;
  private kefilRecoilTimer = 0;
  private shoveVelocity = 0;
  private resistancePulse = 0;
  private feedbackText = '';
  private feedbackColor = '#e4e4dc';
  private feedbackTimer = 0;

  public setup(context: MiniGameContext): void {
    this.ctx = context;
    this.phase = 'waiting';
    this.progress = 0;
    this.visualProgress = 0;
    this.ended = false;

    this.needleAngle = -Math.PI / 2;
    this.spinDir = 1;
    this.angularSpeed = 2.8;
    this.checkActive = false;
    this.recoveryTimer = 0.28;
    this.streak = 0;
    this.hitsCompleted = 0;
    this.kefilSurgeRemaining = 0;
    this.nextSurgeIn = 3.2 + Math.random() * 1.2;
    this.kefilHeaveRemaining = 0;
    this.nextHeaveIn = 1.3 + Math.random() * 0.7;
    this.kefilRecoilTimer = 0;
    this.shoveVelocity = 0;
    this.resistancePulse = 0;
    this.feedbackText = '';
    this.feedbackTimer = 0;

    const sm = context.sceneManager;
    // Hide the open-fingered resting hands and render a dedicated interlocked clasped-fist rig
    sm.playerHand.group.visible = false;
    sm.kefilHand.group.visible = false;
    sm.kefilHand.group.rotation.set(0, 0, 0);

    const blockTop = sm.room.choppingBlockTop;
    this.pivotBasePos.set(blockTop.x, blockTop.y + 0.036, blockTop.z);

    // True left-vs-left planted elbows: Player's left elbow near-left, Kefil's left elbow far-right
    this.pElbowWorld.set(blockTop.x - 0.026, this.pivotBasePos.y, blockTop.z + 0.072);
    const kElbowWorld = new THREE.Vector3(
      blockTop.x + 0.026,
      this.pivotBasePos.y,
      blockTop.z - 0.072
    );
    sm.kefil.setArmWrestleElbowWorldPos(kElbowWorld);

    this.propGroup = new THREE.Group();
    sm.scene.add(this.propGroup);

    // Local warm fill light aimed at the camera-facing side of the clasped fists so they never turn into a dark silhouette
    const claspFillLight = new THREE.PointLight(Palette.LAMP_TUNGSTEN, 1.85, 2.2, 1.4);
    claspFillLight.position.set(0.14, blockTop.y + 0.46, blockTop.z + 0.46);
    this.propGroup.add(claspFillLight);

    const matMaterial = createPS1Material({ color: 0x221c17, roughness: 0.94 });
    const winStopMat = createPS1Material({ color: 0x8f6b29, roughness: 0.72, metalness: 0.35 });
    const loseStopMat = createPS1Material({ color: Palette.BLOOD_FRESH, roughness: 0.65, metalness: 0.2 });

    // Leather elbow pad flush on top of chopping block
    const elbowPad = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.010, 0.22), matMaterial);
    elbowPad.position.set(blockTop.x, blockTop.y + 0.005, blockTop.z);
    elbowPad.receiveShadow = true;
    this.propGroup.add(elbowPad);

    // Authentic left-hand pin sides: Kefil slams Player's left arm LEFT (red); Player slams Kefil RIGHT (gold)
    const loseStopper = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.022, 0.20), loseStopMat);
    loseStopper.position.set(blockTop.x - 0.19, blockTop.y + 0.011, blockTop.z);
    loseStopper.castShadow = true;
    this.propGroup.add(loseStopper);

    const winStopper = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.022, 0.20), winStopMat);
    winStopper.position.set(blockTop.x + 0.19, blockTop.y + 0.011, blockTop.z);
    winStopper.castShadow = true;
    this.propGroup.add(winStopper);

    // Materials for interlocked rig
    const playerSkinMat = createPS1Material({
      map: sm.textures.playerSkin,
      roughness: 0.86,
      metalness: 0.03,
    });
    const kefilSkinMat = createPS1Material({
      map: sm.textures.kefilSkin,
      roughness: 0.88,
      metalness: 0.03,
    });
    const playerSleeveMat = createPS1Material({
      color: 0x20221e,
      roughness: 0.94,
    });
    const rustMat = createPS1Material({
      map: sm.textures.rustyMetal,
      roughness: 0.78,
      metalness: 0.45,
    });
    const bandageMat = createPS1Material({
      map: sm.textures.dirtyBandage,
      roughness: 0.94,
    });
    const bloodMat = createPS1Material({
      map: sm.textures.freshBlood,
      roughness: 0.35,
      metalness: 0.08,
    });
    const boneMat = createPS1Material({ color: 0xc2b9a5, roughness: 0.65 });
    const nailMat = createPS1Material({ color: 0x2f2924, roughness: 0.72 });

    const addLimbSegment = (
      parent: THREE.Object3D,
      start: THREE.Vector3,
      end: THREE.Vector3,
      rTop: number,
      rBot: number,
      mat: THREE.Material
    ): void => {
      const dir = new THREE.Vector3().subVectors(end, start);
      const len = dir.length();
      if (len < 0.001) return;
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, 7), mat);
      mesh.position.copy(start).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    };

    // Continuous player left elbow joint + upper arm extending from planted elbow toward off-camera left shoulder
    const pShoulderWorld = new THREE.Vector3(blockTop.x - 0.34, blockTop.y - 0.05, blockTop.z + 0.56);
    const pMidWorld = new THREE.Vector3().lerpVectors(this.pElbowWorld, pShoulderWorld, 0.44);

    const pElbow = new THREE.Mesh(new THREE.IcosahedronGeometry(0.039, 1), playerSkinMat);
    pElbow.position.copy(this.pElbowWorld);
    pElbow.castShadow = true;
    this.propGroup.add(pElbow);

    addLimbSegment(this.propGroup, this.pElbowWorld, pMidWorld, 0.036, 0.042, playerSkinMat);
    addLimbSegment(this.propGroup, pMidWorld, pShoulderWorld, 0.045, 0.056, playerSleeveMat);

    // Live player forearm aligned dynamically between stationary pElbowWorld and rotating playerWristMarker
    this.playerForearmMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.039, 1.0, 7),
      playerSkinMat
    );
    this.playerForearmMesh.castShadow = true;
    this.playerForearmMesh.receiveShadow = true;
    this.propGroup.add(this.playerForearmMesh);

    // Interlocked Clasp Pivot centered at the elbow pad
    this.grapplePivot = new THREE.Group();
    this.grapplePivot.position.copy(this.pivotBasePos);
    this.propGroup.add(this.grapplePivot);

    // Marker on Player's left wrist so his forearm anchors seamlessly onto planted left elbow
    this.playerWristMarker = new THREE.Object3D();
    this.playerWristMarker.position.set(-0.019, 0.198, 0.018);
    this.grapplePivot.add(this.playerWristMarker);

    // Heavy rusty handcuff on Player's left wrist (-X side)
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.041, 0.030, 8), rustMat);
    cuff.position.set(-0.020, 0.172, 0.028);
    cuff.rotation.x = 0.24;
    cuff.castShadow = true;
    this.grapplePivot.add(cuff);

    const cuffLock = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.024, 0.024), rustMat);
    cuffLock.position.set(-0.058, 0.172, 0.028);
    this.grapplePivot.add(cuffLock);

    // Sculpted curled left hands pressed palm-to-palm (Player -X facing +X, Kefil +X facing -X)
    const pPalm = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.088, 0.086), playerSkinMat);
    pPalm.position.set(-0.018, 0.246, 0.006);
    pPalm.castShadow = true;
    pPalm.receiveShadow = true;
    this.grapplePivot.add(pPalm);

    const kWristWrap = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.044, 0.062), bandageMat);
    kWristWrap.position.set(0.019, 0.194, -0.020);
    kWristWrap.castShadow = true;
    this.grapplePivot.add(kWristWrap);

    const kPalm = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.088, 0.086), kefilSkinMat);
    kPalm.position.set(0.018, 0.246, -0.006);
    kPalm.castShadow = true;
    kPalm.receiveShadow = true;
    this.grapplePivot.add(kPalm);

    // Marker where KefilModel's live forearm attaches seamlessly into his bandaged left wrist
    this.kefilWristMarker = new THREE.Object3D();
    this.kefilWristMarker.position.set(0.019, 0.184, -0.024);
    this.grapplePivot.add(this.kefilWristMarker);

    const addBloodyStump = (x: number, y: number, z: number): void => {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0095, 0.014, 6), bloodMat);
      cap.position.set(x, y, z);
      cap.rotation.z = Math.PI / 2;
      this.grapplePivot!.add(cap);

      const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.016, 5), boneMat);
      bone.position.set(x, y, z);
      bone.rotation.z = Math.PI / 2;
      this.grapplePivot!.add(bone);
    };

    const pFingers = context.publicState.playerFingers;
    const kFingers = context.publicState.kefilFingers;
    const fingerYs = [0.278, 0.258, 0.238, 0.218]; // Index (1), Middle (2), Ring (3), Pinky (4)
    const fingerRadii = [0.0095, 0.010, 0.0092, 0.008];

    // Kefil's 4 curled left-hand fingers wrapping across near (+Z) side tightly onto the back (-X) of Player's hand
    for (let i = 0; i < 4; i++) {
      const fIdx = i + 1;
      const fy = fingerYs[i];
      const fr = fingerRadii[i];
      if (!kFingers[fIdx]) {
        addBloodyStump(0.018, fy, 0.041);
        continue;
      }

      // Proximal segment bridging from Kefil's near knuckle edge (+Z) across Player's knuckles
      addLimbSegment(
        this.grapplePivot,
        new THREE.Vector3(0.020, fy, 0.042),
        new THREE.Vector3(-0.024, fy - 0.002, 0.052),
        fr,
        fr * 0.94,
        kefilSkinMat
      );
      // Distal curled segment gripping tightly onto the back (-X) of Player's hand
      addLimbSegment(
        this.grapplePivot,
        new THREE.Vector3(-0.024, fy - 0.002, 0.052),
        new THREE.Vector3(-0.040, fy - 0.005, 0.014),
        fr * 0.9,
        fr * 0.78,
        kefilSkinMat
      );
      const nail = new THREE.Mesh(new THREE.BoxGeometry(0.005, fr * 1.1, 0.010), nailMat);
      nail.position.set(-0.041, fy - 0.005, 0.015);
      this.grapplePivot.add(nail);
    }

    // Player's 4 curled left-hand fingers wrapping around the far (-Z) side tightly onto the back (+X) of Kefil's hand
    for (let i = 0; i < 4; i++) {
      const fIdx = i + 1;
      const fy = fingerYs[i];
      const fr = fingerRadii[i];
      if (!pFingers[fIdx]) {
        addBloodyStump(-0.018, fy, -0.041);
        continue;
      }

      addLimbSegment(
        this.grapplePivot,
        new THREE.Vector3(-0.020, fy, -0.042),
        new THREE.Vector3(0.024, fy - 0.002, -0.052),
        fr,
        fr * 0.94,
        playerSkinMat
      );
      addLimbSegment(
        this.grapplePivot,
        new THREE.Vector3(0.024, fy - 0.002, -0.052),
        new THREE.Vector3(0.040, fy - 0.005, -0.014),
        fr * 0.9,
        fr * 0.78,
        playerSkinMat
      );
    }

    // Player's left thumb (index 0) locking over the top ridge toward Kefil's side (+X)
    if (pFingers[0]) {
      addLimbSegment(
        this.grapplePivot,
        new THREE.Vector3(-0.024, 0.278, 0.036),
        new THREE.Vector3(0.004, 0.298, 0.012),
        0.0115,
        0.010,
        playerSkinMat
      );
      addLimbSegment(
        this.grapplePivot,
        new THREE.Vector3(0.004, 0.298, 0.012),
        new THREE.Vector3(0.026, 0.289, -0.012),
        0.0098,
        0.0085,
        playerSkinMat
      );
    } else {
      addBloodyStump(-0.024, 0.282, 0.032);
    }

    // Kefil's left thumb (index 0) locking over the top ridge toward Player's side (-X)
    if (kFingers[0]) {
      addLimbSegment(
        this.grapplePivot,
        new THREE.Vector3(0.024, 0.278, -0.036),
        new THREE.Vector3(-0.004, 0.297, -0.010),
        0.0115,
        0.010,
        kefilSkinMat
      );
      addLimbSegment(
        this.grapplePivot,
        new THREE.Vector3(-0.004, 0.297, -0.010),
        new THREE.Vector3(-0.026, 0.288, 0.014),
        0.0098,
        0.0085,
        kefilSkinMat
      );
    } else {
      addBloodyStump(0.024, 0.282, -0.032);
    }

    this.buildUI(context.uiContainer);
    this.refreshUI();
    this.updateHandsAtPivot(0);
    this.drawDial();

    sm.setLookModeLocked(true);
    context.setPeekHint(null);
    sm.setCameraTarget(
      new THREE.Vector3(0.14, 1.16, 0.66),
      new THREE.Vector3(0.0, 0.95, 0.10)
    );
    context.setStatus(
      L(
        'ARM WRESTLING — PRESS [SPACE] TO START!',
        'BİLEK GÜREŞİ — BAŞLAMAK İÇİN [BOŞLUK] (SPACE) TUŞUNA BAS!'
      )
    );

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('pointerdown', this.onPointerDown);
    this.syncIsolatedState();
  }

  private buildUI(container: HTMLElement): void {
    this.uiEl = document.createElement('div');
    this.uiEl.className = 'arm-hand-overlay';

    this.hudAnchorEl = document.createElement('div');
    this.hudAnchorEl.className = 'arm-dial-anchor';

    this.startPromptEl = document.createElement('div');
    this.startPromptEl.className = 'mg-start-prompt';
    this.startPromptEl.textContent = L(
      'PRESS [SPACE] TO START',
      'BAŞLAMAK İÇİN [BOŞLUK] (SPACE) BAS'
    );

    const topRow = document.createElement('div');
    topRow.className = 'mg-row';

    this.phaseBadgeEl = document.createElement('span');
    this.phaseBadgeEl.className = 'mg-badge';
    this.feedbackEl = document.createElement('span');
    this.feedbackEl.className = 'arm-feedback';
    topRow.append(this.phaseBadgeEl, this.feedbackEl);

    const dialWrap = document.createElement('div');
    dialWrap.className = 'arm-skill-wrap';
    this.dialCanvas = document.createElement('canvas');
    this.dialCanvas.width = 190;
    this.dialCanvas.height = 190;
    this.dialCanvas.className = 'arm-skill-canvas';
    this.dialCtx = this.dialCanvas.getContext('2d');
    dialWrap.appendChild(this.dialCanvas);

    const gaugeRow = document.createElement('div');
    gaugeRow.className = 'mg-row arm-gauge-row';

    const leftLbl = document.createElement('span');
    leftLbl.className = 'mg-label';
    leftLbl.textContent = L('GUARANTOR', 'KEFİL');

    const gaugeTrack = document.createElement('div');
    gaugeTrack.className = 'arm-gauge';
    const centerTick = document.createElement('div');
    centerTick.className = 'arm-gauge-center';
    gaugeTrack.appendChild(centerTick);

    this.gaugeMarkerEl = document.createElement('div');
    this.gaugeMarkerEl.className = 'arm-gauge-marker';
    gaugeTrack.appendChild(this.gaugeMarkerEl);

    const rightLbl = document.createElement('span');
    rightLbl.className = 'mg-label';
    rightLbl.textContent = L('YOU', 'SEN');
    gaugeRow.append(leftLbl, gaugeTrack, rightLbl);

    this.hudAnchorEl.append(this.startPromptEl, topRow, dialWrap, gaugeRow);

    const btnRow = document.createElement('div');
    btnRow.className = 'mg-row arm-action-dock';
    this.hitBtn = document.createElement('button');
    this.hitBtn.type = 'button';
    this.hitBtn.className = 'vhs-btn vhs-btn-danger';
    this.hitBtn.textContent = L('[LOCK! (SPACE / CLICK)]', '[KİLİTLE! (BOŞLUK / SOL TIK)]');
    this.hitBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.phase === 'waiting') {
        this.beginActivePlay();
        return;
      }
      this.triggerSkillCheckPress();
    });
    btnRow.appendChild(this.hitBtn);

    this.uiEl.append(this.hudAnchorEl, btnRow);
    container.appendChild(this.uiEl);
  }

  private beginActivePlay(): void {
    if (!this.ctx || this.phase !== 'waiting' || this.ended) return;
    this.phase = 'active';
    this.ctx.audio.playVHSClick();
    this.ctx.sceneManager.kefil.setLeaning(true);
    this.ctx.setStatus(
      L(
        'GO! LOCK [SPACE] / [LEFT CLICK] IN THE YELLOW ZONE!',
        'BAŞLA! SARI ALANDA [BOŞLUK] / [SOL TIK] İLE DİREN!'
      )
    );
    this.spawnNextCheck();
    this.drawDial();
    this.refreshUI();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat || e.code !== 'Space') return;
    e.preventDefault();
    if (this.phase === 'waiting') {
      this.beginActivePlay();
      return;
    }
    this.triggerSkillCheckPress();
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.phase !== 'active') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    this.triggerSkillCheckPress();
  };

  private getDynamicLevel(): number {
    if (!this.ctx) return 0.35;
    const sharpness = this.ctx.ai.getSharpness(this.ctx.publicState);
    const advantageFactor = Math.max(0, -this.progress);
    const comebackRelief = Math.max(0, (this.progress - 0.30) / 0.70);
    return Math.max(
      0,
      Math.min(
        1,
        0.25 +
          sharpness * 0.25 +
          advantageFactor * 0.36 +
          Math.min(0.28, this.streak * 0.07) +
          (this.kefilSurgeRemaining > 0 ? 0.28 : 0) -
          (this.kefilRecoilTimer > 0 ? 0.28 : 0) -
          comebackRelief * 0.22
      )
    );
  }

  private getIntensityLabel(): { label: string; isOverdrive: boolean } {
    if (this.kefilRecoilTimer > 0) {
      return { label: L('BREATHER!', 'AÇIK VERDİ!'), isOverdrive: false };
    }
    const lvl = this.getDynamicLevel();
    if (this.kefilSurgeRemaining > 0 || lvl >= 0.72) {
      return { label: L('OVERDRIVE!', 'KRİTİK BASKI!'), isOverdrive: true };
    }
    if (lvl >= 0.48) {
      return { label: L('HIGH', 'YÜKSEK'), isOverdrive: false };
    }
    return { label: L('STEADY', 'ORTA'), isOverdrive: false };
  }

  private spawnNextCheck(): void {
    if (!this.ctx || this.phase !== 'active' || this.ended) return;

    const dyn = this.getDynamicLevel();
    const flipChance = 0.15 + dyn * 0.30;
    if (this.hitsCompleted >= 1 && Math.random() < flipChance) {
      this.spinDir = this.spinDir === 1 ? -1 : 1;
      this.setFeedback(L('REVERSED!', 'YÖN DEĞİŞTİ!'), '#d9a74a', 0.55);
    }

    const zoneArc = Math.max(0.43, 0.74 - dyn * 0.30);
    const greatArc = Math.max(0.13, 0.22 - dyn * 0.08);
    this.angularSpeed = 3.25 + dyn * 1.95;

    this.spawnNeedleAngle = this.needleAngle;
    this.travelSinceSpawn = 0;
    this.zoneStartOffset = 1.38 + Math.random() * 1.22;
    this.zoneEndOffset = this.zoneStartOffset + zoneArc;

    const midOffset = (this.zoneStartOffset + this.zoneEndOffset) * 0.5;
    this.greatStartOffset = midOffset - greatArc * 0.5;
    this.greatEndOffset = midOffset + greatArc * 0.5;
    this.checkActive = true;

    this.ctx.audio.playSkillCheckCue();
    this.refreshUI();
  }

  private setFeedback(text: string, color: string, duration = 0.75): void {
    this.feedbackText = text;
    this.feedbackColor = color;
    this.feedbackTimer = duration;
  }

  private triggerSkillCheckPress(): void {
    if (!this.ctx || this.phase !== 'active' || this.ended) return;
    if (!this.checkActive) {
      this.applyMissPenalty(L('TOO EARLY!', 'ERKEN BASTIN!'));
      return;
    }

    this.checkActive = false;
    this.hitsCompleted++;

    if (
      this.travelSinceSpawn >= this.greatStartOffset &&
      this.travelSinceSpawn <= this.greatEndOffset
    ) {
      // Critical white sweet-spot: snaps through Kefil's brace & slams his arm toward the pad
      this.streak++;
      this.shoveVelocity = Math.min(this.shoveVelocity, 0) - 1.88;
      this.kefilSurgeRemaining = 0;
      this.kefilHeaveRemaining = 0;
      this.kefilRecoilTimer = 1.15;
      this.resistancePulse = 1.0;
      this.ctx.sceneManager.kefil.setLeaning(false);
      this.ctx.sceneManager.kefil.triggerTwitch();
      this.ctx.sceneManager.triggerShake(0.025, 0.18);
      this.ctx.audio.playSkillCheckHit(true);
      this.setFeedback(L('GREAT!', 'MÜKEMMEL!'), '#ffffff', 0.85);
      this.ctx.setStatus(
        L('CRITICAL HIT! YOU BROKE HIS GRIP!', 'KRİTİK HAMLE! KEFİLİN DİRENCİNİ KIRDIN!')
      );
    } else if (
      this.travelSinceSpawn >= this.zoneStartOffset - 0.04 &&
      this.travelSinceSpawn <= this.zoneEndOffset + 0.04
    ) {
      this.streak++;
      const bracing = this.kefilSurgeRemaining > 0 || this.kefilHeaveRemaining > 0;
      const impulse = bracing ? -1.00 : this.progress < -0.50 ? -1.10 : -1.30;
      this.shoveVelocity = Math.min(0, this.shoveVelocity * 0.35) + impulse;
      this.resistancePulse = bracing ? 1.0 : 0.55;

      // Kefil immediately braces for a muscular counter-heave when pushed past center
      if (this.progress < -0.15 && this.kefilRecoilTimer <= 0) {
        this.nextHeaveIn = Math.min(this.nextHeaveIn, 0.68);
      }

      this.ctx.sceneManager.triggerShake(bracing ? 0.016 : 0.011, 0.10);
      this.ctx.audio.playSkillCheckHit(false);
      this.setFeedback(
        bracing ? L('BRACED!', 'DİRENİYOR!') : L('GOOD!', 'İYİ!'),
        '#d9a74a',
        0.7
      );
      this.ctx.setStatus(
        bracing
          ? L(
              "HE'S BRACING HARD! HIT WHITE CENTER TO BREAK HIM!",
              'SERT DİRENİYOR! KIRMAK İÇİN BEYAZ MERKEZİ VUR!'
            )
          : L('CLEAN HIT — KEEP PUSHING!', 'BAŞARILI HAMLE — DİRENİŞİ KIRMAYA DEVAM ET!')
      );
    } else {
      this.applyMissPenalty(L('MISS!', 'ISKA!'));
      return;
    }

    const dyn = this.getDynamicLevel();
    this.recoveryTimer = Math.max(0.13, 0.24 - dyn * 0.10);
    this.syncIsolatedState();
    this.refreshUI();
  }

  private applyMissPenalty(label: string): void {
    if (!this.ctx) return;
    const sharpness = this.ctx.ai.getSharpness(this.ctx.publicState);
    this.checkActive = false;
    this.streak = 0;
    this.shoveVelocity = Math.min(
      0.95,
      Math.max(this.shoveVelocity * 0.35, 0) + (0.64 + sharpness * 0.16)
    );
    this.resistancePulse = 0.85;
    this.recoveryTimer = 0.28;

    this.ctx.audio.playSkillCheckMiss();
    this.ctx.sceneManager.postProcessing.triggerDamageGlitch(0.45);
    this.ctx.sceneManager.triggerShake(0.026, 0.18);
    this.ctx.sceneManager.kefil.setLeaning(true);
    this.setFeedback(label, '#ef5350', 0.85);
    this.ctx.setStatus(
      L(
        `${label} GUARANTOR CRUSHES DOWN!`,
        `${label} KEFİL KOLUNU EZERCESİNE YÜKLENDİ!`
      )
    );
    this.syncIsolatedState();
    this.refreshUI();

    if (this.progress >= 1) {
      this.finishPin('kefil');
    }
  }

  private syncIsolatedState(): void {
    if (!this.ctx) return;
    this.ctx.publicState.activeTurn = 'player';
    this.ctx.publicState.miniGamePublic = {
      progress: Number(this.progress.toFixed(2)),
      streak: this.streak,
    };
    this.ctx.playerPrivateState.miniGamePrivate = {};
    this.ctx.aiPrivateState.miniGamePrivate = {};
  }

  private refreshUI(): void {
    if (!this.gaugeMarkerEl || !this.phaseBadgeEl || !this.hitBtn || !this.feedbackEl) return;
    const pct = Math.max(0, Math.min(100, ((-this.progress + 1) * 0.5) * 100));
    this.gaugeMarkerEl.style.left = `${pct.toFixed(1)}%`;
    const heavingOrSurging =
      this.kefilSurgeRemaining > 0 || this.kefilHeaveRemaining > 0;
    this.gaugeMarkerEl.style.background = heavingOrSurging
      ? '#ff3b3b'
      : this.kefilRecoilTimer > 0
        ? '#d9a74a'
        : '#c81919';

    if (this.feedbackTimer > 0 && this.feedbackText) {
      this.feedbackEl.textContent = this.feedbackText;
      this.feedbackEl.style.color = this.feedbackColor;
      this.feedbackEl.style.display = 'inline-block';
    } else {
      this.feedbackEl.style.display = 'none';
    }

    if (this.startPromptEl) {
      this.startPromptEl.style.display = this.phase === 'waiting' ? 'inline-block' : 'none';
    }

    if (this.phase === 'waiting') {
      this.phaseBadgeEl.textContent = L('WAITING FOR [SPACE]', '[BOŞLUK] BEKLENİYOR');
      this.phaseBadgeEl.classList.remove('is-cursed');
      this.hitBtn.textContent = L('[START (SPACE)]', '[BAŞLA (BOŞLUK)]');
      this.hitBtn.disabled = false;
    } else if (this.phase === 'pinned') {
      this.phaseBadgeEl.textContent =
        this.progress < 0 ? L('PINNED HIM!', 'YATIRDIN!') : L('WRIST PINNED!', 'BİLEĞİN DÜŞTÜ!');
      this.hitBtn.textContent = L('[LOCK! (SPACE / CLICK)]', '[KİLİTLE! (BOŞLUK / SOL TIK)]');
      this.hitBtn.disabled = true;
    } else if (this.kefilSurgeRemaining > 0) {
      const dirArrow = this.spinDir === 1 ? '►' : '◄';
      this.phaseBadgeEl.textContent = L(
        `SURGE! ${dirArrow}   STREAK: ${this.streak}`,
        `KEFİL YÜKLENİYOR! ${dirArrow}   SERİ: ${this.streak}`
      );
      this.phaseBadgeEl.classList.add('is-cursed');
      this.hitBtn.textContent = L('[LOCK! (SPACE / CLICK)]', '[KİLİTLE! (BOŞLUK / SOL TIK)]');
      this.hitBtn.disabled = false;
    } else {
      const dirArrow = this.spinDir === 1 ? '►' : '◄';
      const tier = this.getIntensityLabel();
      this.phaseBadgeEl.textContent = `${tier.label} ${dirArrow}   ${L('STREAK', 'SERİ')}: ${this.streak}`;
      this.phaseBadgeEl.classList.toggle('is-cursed', tier.isOverdrive || this.checkActive);
      this.hitBtn.textContent = L('[LOCK! (SPACE / CLICK)]', '[KİLİTLE! (BOŞLUK / SOL TIK)]');
      this.hitBtn.disabled = false;
    }
  }

  private drawDial(): void {
    const ctx = this.dialCtx;
    const canvas = this.dialCanvas;
    if (!ctx || !canvas) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const rad = 72;
    const surging = this.kefilSurgeRemaining > 0;

    ctx.clearRect(0, 0, w, h);

    // Lightly translucent backing disk so clasped hands show cleanly behind the ring
    ctx.beginPath();
    ctx.arc(cx, cy, rad + 12, 0, Math.PI * 2);
    ctx.fillStyle = surging ? 'rgba(44, 6, 6, 0.34)' : 'rgba(8, 10, 8, 0.24)';
    ctx.fill();
    ctx.lineWidth = surging ? 2.5 : 1.5;
    ctx.strokeStyle = surging ? 'rgba(210, 30, 30, 0.72)' : 'rgba(180, 182, 165, 0.34)';
    ctx.stroke();

    // Base ring track
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(24, 28, 22, 0.52)';
    ctx.stroke();

    // 12 degree tick marks around track
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (rad - 9), cy + Math.sin(a) * (rad - 9));
      ctx.lineTo(cx + Math.cos(a) * (rad + 9), cy + Math.sin(a) * (rad + 9));
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(130, 134, 118, 0.50)';
      ctx.stroke();
    }

    // Target zone & critical sweet-spot
    if (this.phase === 'active' && this.checkActive) {
      const aStart = this.spawnNeedleAngle + this.spinDir * this.zoneStartOffset;
      const aEnd = this.spawnNeedleAngle + this.spinDir * this.zoneEndOffset;
      const gStart = this.spawnNeedleAngle + this.spinDir * this.greatStartOffset;
      const gEnd = this.spawnNeedleAngle + this.spinDir * this.greatEndOffset;
      const anticlockwise = this.spinDir === -1;

      ctx.beginPath();
      ctx.arc(cx, cy, rad, aStart, aEnd, anticlockwise);
      ctx.lineWidth = 13;
      ctx.strokeStyle = 'rgba(217, 167, 74, 0.88)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, rad, gStart, gEnd, anticlockwise);
      ctx.lineWidth = 15;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.stroke();
    }

    // Spinning Needle
    const nx = cx + Math.cos(this.needleAngle) * (rad + 11);
    const ny = cy + Math.sin(this.needleAngle) * (rad + 11);
    const bx = cx + Math.cos(this.needleAngle) * (rad - 15);
    const by = cy + Math.sin(this.needleAngle) * (rad - 15);

    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(nx, ny);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(232, 38, 38, 0.95)';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(nx, ny);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 218, 218, 0.95)';
    ctx.stroke();

    // Center prompt with crisp dark outline for contrast over translucent backing
    ctx.font = 'bold 13px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const topText = this.phase === 'waiting' ? '[SPACE]' : this.phase === 'active' ? '[SPACE]' : L('DONE', 'BİTTİ');
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.80)';
    ctx.strokeText(topText, cx, cy - 7);
    ctx.fillStyle = this.phase === 'active' ? '#f2f0e6' : '#f5cf6b';
    ctx.fillText(topText, cx, cy - 7);

    const tier = this.getIntensityLabel();
    const bottomText =
      this.phase === 'waiting'
        ? L('START', 'BAŞLA')
        : surging || tier.isOverdrive
          ? tier.label
          : this.spinDir === 1
            ? L('CW ►', 'SAAT ►')
            : L('◄ CCW', '◄ TERS');
    ctx.font = 'bold 11px "Courier New", monospace';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.80)';
    ctx.strokeText(bottomText, cx, cy + 12);
    ctx.fillStyle = tier.isOverdrive ? '#ff7676' : this.kefilRecoilTimer > 0 ? '#9be07a' : '#e6b85a';
    ctx.fillText(bottomText, cx, cy + 12);
  }

  private updateHandsAtPivot(elapsed: number): void {
    if (!this.ctx || !this.grapplePivot || !this.kefilWristMarker) return;
    const sm = this.ctx.sceneManager;
    const rotZ = this.visualProgress * 1.12;
    const advantageFactor = Math.max(0, -this.progress);
    const heavyClash =
      this.kefilSurgeRemaining > 0 || this.kefilHeaveRemaining > 0 || this.resistancePulse > 0.1;
    const strainAmp =
      this.phase === 'active'
        ? (heavyClash ? 0.032 : 0.016) + advantageFactor * 0.012 + this.resistancePulse * 0.018
        : 0;
    const strain = this.phase === 'active' ? Math.sin(elapsed * 46.0) * strainAmp : 0;
    const angle = rotZ + strain;

    const jitterScale = heavyClash ? 0.0055 : 0.0022;
    const jitterX = this.phase === 'active' ? Math.sin(elapsed * 58.0) * jitterScale : 0;
    this.grapplePivot.position.set(
      this.pivotBasePos.x + jitterX,
      this.pivotBasePos.y,
      this.pivotBasePos.z
    );
    this.grapplePivot.rotation.set(0, 0, angle);
    this.grapplePivot.updateMatrixWorld(true);

    // Align player's live forearm cleanly between planted left elbow and rotating left wrist
    if (this.playerWristMarker && this.playerForearmMesh) {
      this.playerWristMarker.getWorldPosition(this.tmpPlayerWrist);
      this.tmpForearmDir.subVectors(this.tmpPlayerWrist, this.pElbowWorld);
      const len = this.tmpForearmDir.length();
      if (len >= 0.001) {
        this.playerForearmMesh.visible = true;
        this.playerForearmMesh.position
          .copy(this.pElbowWorld)
          .addScaledVector(this.tmpForearmDir, 0.5);
        this.playerForearmMesh.scale.set(1, len, 1);
        this.playerForearmMesh.quaternion.setFromUnitVectors(
          UP_AXIS,
          this.tmpForearmDir.normalize()
        );
      } else {
        this.playerForearmMesh.visible = false;
      }
    }

    // Sync KefilModel's live forearm directly onto Kefil's bandaged wrist inside grapplePivot
    this.kefilWristMarker.getWorldPosition(this.tmpKefilWrist);
    sm.kefilHand.group.rotation.set(0, 0, 0);
    sm.kefilHand.group.position.set(
      this.tmpKefilWrist.x,
      this.tmpKefilWrist.y - 0.022,
      this.tmpKefilWrist.z - 0.052
    );

    // Project smooth clasped-hand position onto screen for translucent over-hand HUD anchor
    if (this.hudAnchorEl) {
      const followRotZ = rotZ * 0.45;
      this.tmpHandScreen.set(
        this.pivotBasePos.x - Math.sin(followRotZ) * 0.24,
        this.pivotBasePos.y + Math.cos(followRotZ) * 0.24,
        this.pivotBasePos.z
      );
      this.tmpHandScreen.project(sm.camera);
      const sx = THREE.MathUtils.clamp((this.tmpHandScreen.x * 0.5 + 0.5) * 100, 22, 78);
      const sy = THREE.MathUtils.clamp((-this.tmpHandScreen.y * 0.5 + 0.5) * 100, 28, 64);
      this.hudAnchorEl.style.left = `${sx.toFixed(2)}%`;
      this.hudAnchorEl.style.top = `${sy.toFixed(2)}%`;
    }
  }

  private finishPin(winner: Side): void {
    if (!this.ctx || this.ended) return;
    this.ended = true;
    this.phase = 'pinned';
    this.checkActive = false;
    this.kefilSurgeRemaining = 0;
    this.progress = winner === 'player' ? -1 : 1;
    this.visualProgress = this.progress;
    this.updateHandsAtPivot(0);
    this.drawDial();
    this.refreshUI();

    this.ctx.audio.playHeadThud(0.85);
    this.ctx.sceneManager.triggerShake(0.032, 0.35);
    this.ctx.sceneManager.kefil.setLeaning(false);

    const loser: Side = winner === 'player' ? 'kefil' : 'player';
    this.ctx.setStatus(
      winner === 'player'
        ? L('YOU SLAMMED HIS ARM DOWN!', 'KEFİLİN KOLUNU MASAYA YATIRDIN!')
        : L('YOUR WRIST COLLAPSED!', 'BİLEĞİN BÜKÜLDÜ!')
    );

    const t = window.setTimeout(() => {
      if (!this.ctx) return;
      this.ctx.finishRound(
        loser,
        winner === 'player'
          ? L('WON ARM WRESTLING!', 'BİLEK GÜREŞİNİ KAZANDIN!')
          : L('LOST ARM WRESTLING!', 'BİLEK GÜREŞİNDE YENİLDİN!')
      );
    }, 950);
    this.timers.push(t);
  }

  public update(dt: number, elapsed: number): void {
    if (!this.ctx || this.ended) return;

    if (this.feedbackTimer > 0) {
      this.feedbackTimer = Math.max(0, this.feedbackTimer - dt);
      if (this.feedbackTimer <= 0) {
        this.refreshUI();
      }
    }

    if (this.phase === 'waiting') {
      this.needleAngle += this.spinDir * 1.4 * dt;
      this.updateHandsAtPivot(elapsed);
      this.drawDial();
      return;
    }

    if (this.phase !== 'active') return;

    const sharpness = this.ctx.ai.getSharpness(this.ctx.publicState);

    if (this.resistancePulse > 0) {
      this.resistancePulse = Math.max(0, this.resistancePulse - dt * 2.8);
    }

    if (this.kefilRecoilTimer > 0) {
      this.kefilRecoilTimer = Math.max(0, this.kefilRecoilTimer - dt);
      if (this.kefilRecoilTimer <= 0 && this.kefilSurgeRemaining <= 0) {
        this.ctx.sceneManager.kefil.setLeaning(true);
      }
    }

    // Periodic Kefil power surges & short muscular counter-heaves
    const advantageFactor = Math.max(0, -this.progress);
    if (this.kefilSurgeRemaining > 0) {
      this.kefilSurgeRemaining = Math.max(0, this.kefilSurgeRemaining - dt);
      if (this.kefilSurgeRemaining <= 0) {
        this.nextSurgeIn =
          Math.max(2.1, 3.8 - sharpness * 0.8 - advantageFactor * 0.9) + Math.random() * 0.9;
      }
    } else {
      this.nextSurgeIn -= dt;
      if (this.nextSurgeIn <= 0) {
        this.kefilSurgeRemaining = 1.48;
        this.ctx.audio.playChainRattle();
        this.ctx.sceneManager.kefil.setLeaning(true);
        this.ctx.sayKefil(
          L('Your arm is giving out... just let go!', 'Kolun bükülüyor... bırak artık!'),
          2.0
        );
        this.ctx.setStatus(
          L('GUARANTOR IS SURGING AT FULL FORCE!', 'KEFİL TÜM GÜCÜYLE YÜKLENİYOR!')
        );
      }
    }

    // Active muscular counter-heaves clawing the wrist back toward center
    if (this.kefilHeaveRemaining > 0) {
      this.kefilHeaveRemaining = Math.max(0, this.kefilHeaveRemaining - dt);
      if (this.kefilHeaveRemaining <= 0) {
        this.nextHeaveIn =
          Math.max(1.15, 2.2 - sharpness * 0.5 - advantageFactor * 0.6) + Math.random() * 0.7;
      }
    } else if (this.kefilRecoilTimer <= 0) {
      this.nextHeaveIn -= dt;
      if (this.nextHeaveIn <= 0) {
        this.kefilHeaveRemaining = 0.54;
        this.resistancePulse = 0.9;
        this.ctx.audio.playHeadThud(0.28);
        this.ctx.sceneManager.triggerShake(0.013, 0.13);
        this.ctx.sceneManager.kefil.setLeaning(true);
      }
    }

    // Advance circular skill-check needle monotonically
    const deltaAngle = this.angularSpeed * dt;
    this.needleAngle += this.spinDir * deltaAngle;

    if (this.checkActive) {
      this.travelSinceSpawn += deltaAngle;
      if (this.travelSinceSpawn > this.zoneEndOffset + 0.06) {
        this.applyMissPenalty(L('MISSED!', 'KAÇIRDIN!'));
        if (this.ended) return;
      }
    } else {
      this.recoveryTimer -= dt;
      if (this.recoveryTimer <= 0) {
        this.spawnNextCheck();
      }
    }

    // Smooth shove impulse + non-linear final-inch resistance + muscular counter-heaves
    const shoveStep = this.shoveVelocity * dt;
    this.shoveVelocity *= Math.max(0, 1 - dt * 5.2);

    const recoilDamp = this.kefilRecoilTimer > 0 ? 0.45 : 1.0;
    const wallResistance =
      advantageFactor > 0.45 ? Math.pow((advantageFactor - 0.45) / 0.55, 1.5) * 0.105 : 0;
    const baselinePush =
      (0.132 + sharpness * 0.068 + advantageFactor * 0.060 + wallResistance) * recoilDamp;
    const surgePush = this.kefilSurgeRemaining > 0 ? 0.132 + sharpness * 0.045 : 0;
    const heavePush =
      this.kefilHeaveRemaining > 0 ? 0.185 + sharpness * 0.068 + advantageFactor * 0.075 : 0;

    this.progress = Math.max(
      -1,
      Math.min(1, this.progress + shoveStep + (baselinePush + surgePush + heavePush) * dt)
    );
    this.visualProgress += (this.progress - this.visualProgress) * Math.min(1, dt * 13);

    this.updateHandsAtPivot(elapsed);
    this.drawDial();
    this.refreshUI();

    if (this.progress <= -1) {
      this.finishPin('player');
    } else if (this.progress >= 1) {
      this.finishPin('kefil');
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('pointerdown', this.onPointerDown);
    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers.length = 0;

    if (this.ctx) {
      const sm = this.ctx.sceneManager;
      sm.playerHand.group.visible = true;
      sm.kefilHand.group.visible = true;
      sm.playerHand.group.rotation.order = 'XYZ';
      sm.kefilHand.group.rotation.order = 'XYZ';
      sm.kefil.setArmWrestleElbowWorldPos(null);
      sm.kefil.setLeaning(false);
      sm.resetHandPositionsOnly();
      sm.resetCameraTarget();
    }
    if (this.propGroup && this.ctx) {
      this.ctx.sceneManager.scene.remove(this.propGroup);
      disposeObject3D(this.propGroup);
      this.propGroup = null;
    }
    this.grapplePivot = null;
    this.kefilWristMarker = null;
    this.playerWristMarker = null;
    this.playerForearmMesh = null;
    this.dialCanvas = null;
    this.dialCtx = null;
    this.hudAnchorEl = null;
    this.startPromptEl = null;
    this.uiEl?.remove();
    this.uiEl = null;
    this.ctx = null;
  }
}
