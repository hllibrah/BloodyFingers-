import * as THREE from 'three';
import { L } from '../core/i18n';
import type { IMiniGame, MiniGameContext, Side } from '../core/types';
import {
  applyDeterministicJitter,
  createContactShadowMesh,
  createPS1Material,
  easeInOutCubic,
  easeOutCubic,
} from '../scene/GeometryUtils';
import { Palette } from '../scene/Palette';
import { disposeObject3D } from './MiniGameProps';

type JengaPhase =
  | 'player_select'
  | 'player_pull'
  | 'extract_anim'
  | 'kefil_think'
  | 'kefil_pull'
  | 'collapsing'
  | 'done';

type RiskTier = 'safe' | 'risky' | 'critical';

interface TowerBlock {
  id: number;
  layer: number;
  slot: -1 | 0 | 1;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  basePos: THREE.Vector3;
  pullDir: THREE.Vector3;
  hoverOffset: number;
  // Rigid-body collapse physics fields
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  settled: boolean;
}

interface TowerEval {
  collapsed: boolean;
  baseInstability: number;
  tiltX: number;
  tiltZ: number;
}

const BLOCK_LEN = 0.135;
const BLOCK_W = 0.043;
const BLOCK_H = 0.025;
const SLOT_STEP = 0.0455;
const INITIAL_LAYERS = 9;

export class BoneTowerGame implements IMiniGame {
  public readonly id = 'bone_tower';
  public get nameTr(): string {
    return L('BONE TOWER (BALANCE)', 'KEMİK KULESİ (DENGE)');
  }
  public get wheelLabelTr(): string {
    return L('BONE TOWER', 'KEMİK KULESİ');
  }
  public get ruleSummaryTr(): [string, string] {
    return [
      L(
        'Take turns with the Guarantor pulling 3D blocks! Click a block, then press [SPACE] / click in the green steady zone to extract it cleanly.',
        'Kefil ile sırayla kuleden 3D blok çek! Bloğa tıkla, ardından ibre yeşil denge alanındayken [BOŞLUK] / tıkla yavaşça çıkar.'
      ),
      L(
        "Each removed block shifts the tower's weight and tilt (use [Q]/[E] to rotate view) — whoever collapses the tower loses!",
        'Her çekilen blok kulenin ağırlığını ve eğimini değiştirir ([Q]/[E] ile açıyı döndür) — kuleyi deviren kaybeder!'
      ),
    ];
  }

  private ctx: MiniGameContext | null = null;
  private propGroup: THREE.Group | null = null;
  private towerPivot: THREE.Group | null = null;
  private blocks: TowerBlock[] = [];

  private uiEl: HTMLElement | null = null;
  private turnBadgeEl: HTMLElement | null = null;
  private stabilityBadgeEl: HTMLElement | null = null;
  private riskBadgeEl: HTMLElement | null = null;
  private feedbackEl: HTMLElement | null = null;
  private pullBarWrapEl: HTMLElement | null = null;
  private pullCanvas: HTMLCanvasElement | null = null;
  private pullCtx: CanvasRenderingContext2D | null = null;
  private pullBtn: HTMLButtonElement | null = null;
  private rotLeftBtn: HTMLButtonElement | null = null;
  private rotRightBtn: HTMLButtonElement | null = null;
  private readonly timers: number[] = [];

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly tmpWorldPos = new THREE.Vector3();
  private readonly tmpStartWorld = new THREE.Vector3();

  private phase: JengaPhase = 'player_select';
  private ended = false;
  private blockTop = new THREE.Vector3(0, 0.87, 0.14);
  private tableSurfaceY = 0.78;

  private hoveredBlock: TowerBlock | null = null;
  private selectedBlock: TowerBlock | null = null;
  private kefilBlock: TowerBlock | null = null;

  private viewAngle = 0.52;
  private wobbleStress = 0;
  private structInstability = 0;
  private targetTiltX = 0;
  private targetTiltZ = 0;

  // Steady-pull timing bar state [-1 .. +1]
  private pullCursor = 0;
  private pullDirSign: 1 | -1 = 1;
  private pullSpeed = 2.1;
  private pullGreenHalf = 0.28;
  private pullAmberHalf = 0.56;

  private animElapsed = 0;
  private pullOriginPos = new THREE.Vector3();
  private pullOutPos = new THREE.Vector3();
  private placeTargetPos = new THREE.Vector3();
  private placeNewLayer = INITIAL_LAYERS;
  private placeNewSlot: -1 | 0 | 1 = 0;
  private animClinkFired = false;
  private clatterCooldown = 0;

  private feedbackText = '';
  private feedbackColor = '#e4e2d6';
  private feedbackTimer = 0;

  public setup(context: MiniGameContext): void {
    this.ctx = context;
    this.phase = 'player_select';
    this.ended = false;
    this.blocks = [];
    this.hoveredBlock = null;
    this.selectedBlock = null;
    this.kefilBlock = null;
    this.viewAngle = 0.52;
    this.wobbleStress = 0;
    this.structInstability = 0;
    this.targetTiltX = 0;
    this.targetTiltZ = 0;
    this.pullCursor = 0;
    this.pullDirSign = 1;
    this.animElapsed = 0;
    this.feedbackText = '';
    this.feedbackTimer = 0;

    const sm = context.sceneManager;
    this.blockTop.copy(sm.room.choppingBlockTop);
    this.tableSurfaceY = sm.room.tableSurfaceY;

    this.propGroup = new THREE.Group();
    sm.scene.add(this.propGroup);

    const lampFill = new THREE.PointLight(Palette.LAMP_TUNGSTEN, 1.48, 2.3, 1.4);
    lampFill.position.set(this.blockTop.x + 0.22, this.blockTop.y + 0.52, this.blockTop.z + 0.36);
    this.propGroup.add(lampFill);

    const shadow = createContactShadowMesh(0.11, 0.11, 0.44);
    shadow.position.set(this.blockTop.x, this.blockTop.y + 0.0016, this.blockTop.z);
    this.propGroup.add(shadow);

    this.towerPivot = new THREE.Group();
    this.towerPivot.position.copy(this.blockTop);
    this.propGroup.add(this.towerPivot);

    // 9 alternating layers (27 aged bone-wood Jenga blocks)
    const blockTints = [0xb39a76, 0x9e8462, 0xc2ab87, 0x8f7556];
    let idCounter = 0;

    for (let layer = 0; layer < INITIAL_LAYERS; layer++) {
      const alongZ = layer % 2 === 1;
      for (const slot of [-1, 0, 1] as const) {
        const seed = 700 + idCounter * 13;
        const geo = applyDeterministicJitter(
          new THREE.BoxGeometry(BLOCK_LEN, BLOCK_H, BLOCK_W, 2, 1, 1),
          0.0008,
          seed
        );
        const tint = blockTints[(layer + slot + 4) % blockTints.length];
        const mat = createPS1Material({
          map: sm.textures.tableWood,
          color: tint,
          roughness: 0.84,
          metalness: 0.04,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const basePos = this.slotToLocalPos(layer, slot);
        mesh.position.copy(basePos);
        mesh.rotation.y = alongZ ? Math.PI / 2 : 0;
        this.towerPivot.add(mesh);

        const block: TowerBlock = {
          id: idCounter++,
          layer,
          slot,
          mesh,
          mat,
          basePos: basePos.clone(),
          pullDir: new THREE.Vector3(),
          hoverOffset: 0,
          vel: new THREE.Vector3(),
          angVel: new THREE.Vector3(),
          settled: false,
        };
        mesh.userData.blockRef = block;
        this.blocks.push(block);
      }
    }

    this.recomputePullDirections('player');
    this.applyEval(this.evaluateTowerState());

    this.buildUI(context.uiContainer);
    this.refreshUI();
    this.drawPullMeter();

    sm.setLookModeLocked(true);
    context.setPeekHint(null);
    this.updateCameraFraming();
    context.setStatus(
      L(
        'BONE TOWER — CLICK A BLOCK TO PULL IT! ([Q]/[E] ROTATE VIEW)',
        'KEMİK KULESİ — ÇEKMEK İÇİN BİR BLOK SEÇ! ([Q]/[E] AÇIYI DÖNDÜRÜR)'
      )
    );

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerdown', this.onPointerDown);
    this.syncIsolatedState();
  }

  private slotToLocalPos(layer: number, slot: -1 | 0 | 1): THREE.Vector3 {
    const alongZ = layer % 2 === 1;
    const y = (layer + 0.5) * BLOCK_H;
    return alongZ
      ? new THREE.Vector3(slot * SLOT_STEP, y, 0)
      : new THREE.Vector3(0, y, slot * SLOT_STEP);
  }

  private getTopOccupiedLayer(): number {
    let maxL = 0;
    for (const b of this.blocks) {
      if (b.layer > maxL) maxL = b.layer;
    }
    return maxL;
  }

  private getMaxPullableLayer(): number {
    const topL = this.getTopOccupiedLayer();
    let topCount = 0;
    for (const b of this.blocks) {
      if (b.layer === topL) topCount++;
    }
    // Standard Jenga rule: cannot pull from an incomplete top layer OR the layer right beneath it
    return topCount < 3 ? topL - 2 : topL - 1;
  }

  private isBlockPullable(b: TowerBlock): boolean {
    return b.layer <= this.getMaxPullableLayer();
  }

  private recomputePullDirections(turn: Side): void {
    const xSign = turn === 'player' ? (this.viewAngle >= 0 ? 1 : -1) : -1;
    const zSign = turn === 'player' ? 1 : -1;
    for (const b of this.blocks) {
      const alongZ = b.layer % 2 === 1;
      b.pullDir.set(alongZ ? 0 : xSign, 0, alongZ ? zSign : 0);
    }
  }

  private getNextTopPlacement(): { layer: number; slot: -1 | 0 | 1 } {
    const topL = this.getTopOccupiedLayer();
    const occupied = new Set<number>();
    for (const b of this.blocks) {
      if (b.layer === topL) occupied.add(b.slot);
    }
    const preferredOrder: Array<-1 | 0 | 1> = [0, -1, 1];
    if (occupied.size < 3) {
      for (const s of preferredOrder) {
        if (!occupied.has(s)) {
          return { layer: topL, slot: s };
        }
      }
    }
    return { layer: topL + 1, slot: 0 };
  }

  private evaluateTowerState(ignoreBlockId = -1): TowerEval {
    const topL = this.getTopOccupiedLayer();
    let tiltX = 0;
    let tiltZ = 0;
    let baseInstability = 0;

    for (let layer = 0; layer < topL; layer++) {
      const remSlots: Array<-1 | 0 | 1> = [];
      for (const b of this.blocks) {
        if (b.id !== ignoreBlockId && b.layer === layer) {
          remSlots.push(b.slot);
        }
      }

      const layersAbove = Math.max(1, topL - layer);
      const weightFactor = 0.72 + layersAbove * 0.16;

      if (remSlots.length === 0) {
        return { collapsed: true, baseInstability: 100, tiltX, tiltZ };
      }

      const alongZ = layer % 2 === 1;
      if (remSlots.length === 1) {
        const only = remSlots[0];
        if (only !== 0) {
          // Single outer-edge support collapses if multiple layers sit above it
          if (layersAbove >= 2) {
            return { collapsed: true, baseInstability: 100, tiltX, tiltZ };
          }
          if (alongZ) tiltX += only * 0.16;
          else tiltZ += only * 0.16;
          baseInstability += 36;
        } else {
          // Single center pillar holds, but builds instability each time
          baseInstability += 10.5 * (0.85 + layersAbove * 0.08);
        }
      } else if (remSlots.length === 2) {
        const sum = remSlots[0] + remSlots[1];
        if (sum === 0) {
          // Two outer blocks bridging empty center
          baseInstability += 4.5;
        } else {
          // Asymmetric 2-block layer tilts toward the missing outer side
          if (alongZ) tiltX += sum * 0.018 * weightFactor;
          else tiltZ += sum * 0.018 * weightFactor;
          baseInstability += 8.5 * weightFactor;
        }
      }
    }

    const leanPenalty = (Math.abs(tiltX) + Math.abs(tiltZ)) * 82;
    return {
      collapsed: false,
      baseInstability: Math.min(99, baseInstability + leanPenalty),
      tiltX: THREE.MathUtils.clamp(tiltX, -0.20, 0.20),
      tiltZ: THREE.MathUtils.clamp(tiltZ, -0.20, 0.20),
    };
  }

  private applyEval(ev: TowerEval): void {
    this.structInstability = ev.baseInstability;
    this.targetTiltX = ev.tiltX;
    this.targetTiltZ = ev.tiltZ;
  }

  private getTotalInstability(): number {
    return Math.min(100, this.structInstability + this.wobbleStress);
  }

  private previewBlockRisk(block: TowerBlock): RiskTier {
    const ev = this.evaluateTowerState(block.id);
    if (ev.collapsed || ev.baseInstability + this.wobbleStress >= 92) {
      return 'critical';
    }
    const delta = ev.baseInstability - this.structInstability;
    if (delta >= 12 || ev.baseInstability + this.wobbleStress >= 68) {
      return 'risky';
    }
    return 'safe';
  }

  private buildUI(container: HTMLElement): void {
    this.uiEl = document.createElement('div');
    this.uiEl.className = 'mg-panel';

    const topRow = document.createElement('div');
    topRow.className = 'mg-row';

    this.turnBadgeEl = document.createElement('span');
    this.turnBadgeEl.className = 'mg-badge';

    this.stabilityBadgeEl = document.createElement('span');
    this.stabilityBadgeEl.className = 'mg-badge';

    this.riskBadgeEl = document.createElement('span');
    this.riskBadgeEl.className = 'mg-badge';
    this.riskBadgeEl.style.display = 'none';

    this.feedbackEl = document.createElement('span');
    this.feedbackEl.className = 'arm-feedback';

    topRow.append(
      this.turnBadgeEl,
      this.stabilityBadgeEl,
      this.riskBadgeEl,
      this.feedbackEl
    );

    this.pullBarWrapEl = document.createElement('div');
    this.pullBarWrapEl.className = 'fillet-bar-wrap';
    this.pullBarWrapEl.style.display = 'none';

    this.pullCanvas = document.createElement('canvas');
    this.pullCanvas.width = 320;
    this.pullCanvas.height = 46;
    this.pullCanvas.className = 'jenga-pull-canvas';
    this.pullCtx = this.pullCanvas.getContext('2d');
    this.pullBarWrapEl.appendChild(this.pullCanvas);

    const btnRow = document.createElement('div');
    btnRow.className = 'mg-row';

    this.rotLeftBtn = document.createElement('button');
    this.rotLeftBtn.type = 'button';
    this.rotLeftBtn.className = 'vhs-btn';
    this.rotLeftBtn.textContent = L('◀ ROTATE [Q]', '◀ DÖNDÜR [Q]');
    this.rotLeftBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.rotateView(-0.34);
    });

    this.pullBtn = document.createElement('button');
    this.pullBtn.type = 'button';
    this.pullBtn.className = 'vhs-btn vhs-btn-danger';
    this.pullBtn.textContent = L('[PULL BLOCK! (SPACE)]', '[BLOĞU ÇEK! (BOŞLUK)]');
    this.pullBtn.style.display = 'none';
    this.pullBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.commitPlayerPull();
    });

    this.rotRightBtn = document.createElement('button');
    this.rotRightBtn.type = 'button';
    this.rotRightBtn.className = 'vhs-btn';
    this.rotRightBtn.textContent = L('ROTATE [E] ▶', 'DÖNDÜR [E] ▶');
    this.rotRightBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.rotateView(0.34);
    });

    btnRow.append(this.rotLeftBtn, this.pullBtn, this.rotRightBtn);
    this.uiEl.append(topRow, this.pullBarWrapEl, btnRow);
    container.appendChild(this.uiEl);
  }

  private rotateView(delta: number): void {
    if (this.ended || this.phase === 'collapsing') return;
    this.viewAngle = THREE.MathUtils.clamp(this.viewAngle + delta, -0.88, 0.88);
    if (this.phase === 'player_select') {
      this.recomputePullDirections('player');
    }
    this.ctx?.audio.playVHSClick();
    this.updateCameraFraming();
  }

  private updateCameraFraming(): void {
    if (!this.ctx) return;
    const topL = this.getTopOccupiedLayer();
    const midY = this.blockTop.y + Math.min(0.24, Math.max(0.11, topL * BLOCK_H * 0.48));
    const camDist = 0.57;
    const camX = this.blockTop.x + Math.sin(this.viewAngle) * camDist;
    const camZ = this.blockTop.z + Math.cos(this.viewAngle) * camDist;
    this.ctx.sceneManager.setCameraTarget(
      new THREE.Vector3(camX, midY + 0.25, camZ),
      new THREE.Vector3(this.blockTop.x, midY, this.blockTop.z),
      5.5
    );
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.ended || !this.ctx) return;
    if (e.code === 'KeyQ') {
      e.preventDefault();
      this.rotateView(-0.34);
      return;
    }
    if (e.code === 'KeyE') {
      e.preventDefault();
      this.rotateView(0.34);
      return;
    }
    if (e.code === 'Space' && !e.repeat && this.phase === 'player_pull') {
      e.preventDefault();
      this.commitPlayerPull();
    }
  };

  private updateRayHover(clientX: number, clientY: number): void {
    if (!this.ctx || this.phase !== 'player_select' || this.ended) {
      this.hoveredBlock = null;
      return;
    }
    const sm = this.ctx.sceneManager;
    const rect = sm.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, sm.camera);

    const pullableMeshes: THREE.Mesh[] = [];
    for (const b of this.blocks) {
      if (this.isBlockPullable(b)) pullableMeshes.push(b.mesh);
    }

    const hits = this.raycaster.intersectObjects(pullableMeshes, false);
    const nextHover = hits.length > 0 ? (hits[0].object.userData.blockRef as TowerBlock) : null;
    if (nextHover !== this.hoveredBlock) {
      this.hoveredBlock = nextHover;
      sm.renderer.domElement.style.cursor = nextHover ? 'pointer' : 'default';
      this.refreshUI();
    }
  }

  private onPointerMove = (e: PointerEvent): void => {
    this.updateRayHover(e.clientX, e.clientY);
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.ended || !this.ctx) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;

    if (this.phase === 'player_pull') {
      this.commitPlayerPull();
      return;
    }

    if (this.phase !== 'player_select') return;
    this.updateRayHover(e.clientX, e.clientY);
    if (!this.hoveredBlock) return;

    this.selectBlockForPlayer(this.hoveredBlock);
  };

  private selectBlockForPlayer(block: TowerBlock): void {
    if (!this.ctx || this.phase !== 'player_select' || this.ended) return;
    this.selectedBlock = block;
    this.hoveredBlock = null;
    this.ctx.sceneManager.renderer.domElement.style.cursor = 'default';

    const risk = this.previewBlockRisk(block);
    const totalInst = this.getTotalInstability();
    const sharpness = this.ctx.ai.getSharpness(this.ctx.publicState);

    this.pullCursor = (Math.random() < 0.5 ? -1 : 1) * 0.92;
    this.pullDirSign = this.pullCursor < 0 ? 1 : -1;
    this.pullSpeed =
      1.95 +
      sharpness * 0.35 +
      (totalInst / 100) * 0.95 +
      (risk === 'critical' ? 0.55 : risk === 'risky' ? 0.25 : 0);
    this.pullGreenHalf = Math.max(
      0.13,
      0.29 - (totalInst / 100) * 0.08 - (risk === 'critical' ? 0.06 : risk === 'risky' ? 0.03 : 0)
    );
    this.pullAmberHalf = Math.min(0.68, this.pullGreenHalf + 0.24);

    this.phase = 'player_pull';
    this.ctx.audio.playVHSClick();
    this.ctx.setStatus(
      L(
        'STEADY! HIT [SPACE] / [LEFT CLICK] IN THE GREEN ZONE TO PULL!',
        'SABİT TUT! İBRE YEŞİLDEYKEN [BOŞLUK] / [SOL TIK] İLE BLOĞU ÇEK!'
      )
    );
    this.drawPullMeter();
    this.refreshUI();
  }

  private commitPlayerPull(): void {
    if (!this.ctx || this.phase !== 'player_pull' || !this.selectedBlock || this.ended) return;

    const absCur = Math.abs(this.pullCursor);
    const sm = this.ctx.sceneManager;
    if (absCur <= this.pullGreenHalf) {
      this.wobbleStress = Math.max(0, this.wobbleStress + 2.0);
      this.ctx.audio.playLockPinClick(true);
      this.setFeedback(L('CLEAN PULL!', 'TEMİZ ÇEKİŞ!'), '#9be07a', 0.65);
    } else if (absCur <= this.pullAmberHalf) {
      this.wobbleStress = Math.min(100, this.wobbleStress + 14.0);
      this.ctx.audio.playCupClink();
      sm.triggerShake(0.012, 0.12);
      this.setFeedback(L('SHAKY!', 'TİTREDİ!'), '#d9a74a', 0.70);
    } else {
      this.wobbleStress = Math.min(100, this.wobbleStress + 32.0);
      this.ctx.audio.playSkillCheckMiss();
      sm.triggerShake(0.024, 0.20);
      this.setFeedback(L('ROUGH SNAG!', 'SERT TAKILDI!'), '#ef5350', 0.85);
    }

    const block = this.selectedBlock;
    this.recomputePullDirections('player');
    this.pullOriginPos.copy(block.mesh.position);
    this.pullOutPos.copy(block.basePos).addScaledVector(block.pullDir, BLOCK_LEN + 0.03);
    const nextSlot = this.getNextTopPlacement();
    this.placeNewLayer = nextSlot.layer;
    this.placeNewSlot = nextSlot.slot;
    this.placeTargetPos.copy(this.slotToLocalPos(nextSlot.layer, nextSlot.slot));

    this.phase = 'extract_anim';
    this.animElapsed = 0;
    this.animClinkFired = false;
    this.ctx.audio.playCardSlide();
    this.refreshUI();
  }

  private chooseKefilBlock(): TowerBlock | null {
    if (!this.ctx) return null;
    const pullable = this.blocks.filter((b) => this.isBlockPullable(b));
    if (pullable.length === 0) return null;

    const sharpness = this.ctx.ai.getSharpness(this.ctx.publicState);
    const scored = pullable.map((b) => {
      const ev = this.evaluateTowerState(b.id);
      const jitter = (1 - sharpness) * (Math.random() * 24);
      const score = (ev.collapsed ? 500 : ev.baseInstability) + jitter;
      return { block: b, score };
    });
    scored.sort((a, b) => a.score - b.score);
    const topPool = Math.min(scored.length, sharpness >= 0.7 ? 2 : 4);
    return scored[Math.floor(Math.random() * topPool)].block;
  }

  private triggerCollapse(culprit: Side): void {
    if (!this.ctx || !this.towerPivot || this.ended) return;
    const sm = this.ctx.sceneManager;
    this.phase = 'collapsing';
    this.animElapsed = 0;
    this.clatterCooldown = 0;

    // Detach every block into world space with outward + lean-biased tumble velocity
    this.towerPivot.updateMatrixWorld(true);
    const leanDirX = Math.abs(this.targetTiltX) > 0.02 ? Math.sign(this.targetTiltX) : (Math.random() < 0.5 ? -1 : 1);
    const leanDirZ = Math.abs(this.targetTiltZ) > 0.02 ? Math.sign(this.targetTiltZ) : (Math.random() < 0.5 ? -1 : 1);

    for (const b of this.blocks) {
      const wp = new THREE.Vector3();
      const wq = new THREE.Quaternion();
      b.mesh.getWorldPosition(wp);
      b.mesh.getWorldQuaternion(wq);
      this.towerPivot.remove(b.mesh);
      this.propGroup?.add(b.mesh);
      b.mesh.position.copy(wp);
      b.mesh.quaternion.copy(wq);
      b.mat.emissive.setHex(0x000000);
      b.mat.emissiveIntensity = 0;

      const heightFrac = Math.min(1, b.layer / 10);
      b.vel.set(
        leanDirX * (0.25 + heightFrac * 0.55) + (Math.random() - 0.5) * 0.75,
        0.15 + Math.random() * 0.45,
        leanDirZ * (0.25 + heightFrac * 0.55) + (Math.random() - 0.5) * 0.75
      );
      b.angVel.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 14
      );
      b.settled = false;
    }

    this.ctx.audio.playHeadThud(0.85);
    this.ctx.audio.playDiceClack();
    sm.lamp.triggerImpactFlare(1.75, 0.24);
    sm.postProcessing.triggerDamageGlitch(0.75);
    sm.triggerShake(0.048, 0.42);
    sm.kefil.setLeaning(false);

    if (culprit === 'player') {
      sm.kefil.setLaughing(true);
      this.setFeedback(L('TOWER COLLAPSED!', 'KULE DEVRİLDİ!'), '#ef5350', 1.4);
      this.ctx.sayKefil(
        L('Steady hands, they said... lay yours on the block.', 'Ellerin titremeyecekti hani... kütüğe uzat.'),
        2.3
      );
      this.ctx.setStatus(L('YOU TOPPLED THE TOWER — YOU LOSE!', 'KULEYİ DEVİRDİN — KAYBETTİN!'));
    } else {
      sm.kefil.triggerTwitch();
      this.setFeedback(L('GUARANTOR CRASHED IT!', 'KEFİL DEVİRDİ!'), '#9be07a', 1.4);
      this.ctx.sayKefil(
        L('Tch—rigged wood! Take the round.', 'Tch—çürük tahta! Tur senin olsun.'),
        2.2
      );
      this.ctx.setStatus(
        L('THE GUARANTOR TOPPLED THE TOWER — YOU WIN!', 'KEFİL KULEYİ DEVİRDİ — KAZANDIN!')
      );
    }

    this.refreshUI();
    const t = window.setTimeout(() => {
      if (!this.ctx) return;
      this.ended = true;
      this.phase = 'done';
      this.ctx.sceneManager.kefil.setLaughing(false);
      this.ctx.finishRound(
        culprit,
        culprit === 'player'
          ? L('COLLAPSED THE BONE TOWER!', 'KEMİK KULESİNİ DEVİRDİN!')
          : L('OUTLASTED GUARANTOR IN BONE TOWER!', 'KEMİK KULESİNDE KEFİL KULEYİ DEVİRDİ!')
      );
    }, 1350);
    this.timers.push(t);
  }

  private setFeedback(text: string, color: string, duration = 0.75): void {
    this.feedbackText = text;
    this.feedbackColor = color;
    this.feedbackTimer = duration;
  }

  private syncIsolatedState(): void {
    if (!this.ctx) return;
    const isPlayerTurn =
      this.phase === 'player_select' || this.phase === 'player_pull' || this.phase === 'extract_anim';
    this.ctx.publicState.activeTurn = isPlayerTurn ? 'player' : 'kefil';
    this.ctx.publicState.miniGamePublic = {
      topLayer: this.getTopOccupiedLayer(),
      stabilityPct: Math.max(0, Math.round(100 - this.getTotalInstability())),
    };
    this.ctx.playerPrivateState.miniGamePrivate = {};
    this.ctx.aiPrivateState.miniGamePrivate = {};
  }

  private drawPullMeter(): void {
    const ctx = this.pullCtx;
    const canvas = this.pullCanvas;
    if (!ctx || !canvas) return;

    const w = canvas.width;
    const h = canvas.height;
    const padX = 14;
    const barW = w - padX * 2;
    const trackY = 12;
    const trackH = 22;

    ctx.clearRect(0, 0, w, h);

    // Crimson snag track
    ctx.fillStyle = '#470d0d';
    ctx.fillRect(padX, trackY, barW, trackH);

    // Amber caution band
    const amberW = barW * this.pullAmberHalf;
    ctx.fillStyle = '#5c4212';
    ctx.fillRect(w * 0.5 - amberW * 0.5, trackY + 1, amberW, trackH - 2);

    // Green clean-pull band
    const greenW = barW * this.pullGreenHalf;
    ctx.fillStyle = '#265c20';
    ctx.fillRect(w * 0.5 - greenW * 0.5, trackY + 1, greenW, trackH - 2);
    ctx.strokeStyle = '#9be07a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(w * 0.5 - greenW * 0.5, trackY + 1, greenW, trackH - 2);

    ctx.strokeStyle = '#606357';
    ctx.lineWidth = 2;
    ctx.strokeRect(padX, trackY, barW, trackH);

    // Sliding needle
    const nx = padX + (this.pullCursor * 0.5 + 0.5) * barW;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(nx - 2.5, trackY - 5, 5, trackH + 10);
  }

  private refreshUI(): void {
    if (
      !this.turnBadgeEl ||
      !this.stabilityBadgeEl ||
      !this.riskBadgeEl ||
      !this.feedbackEl ||
      !this.pullBarWrapEl ||
      !this.pullBtn ||
      !this.rotLeftBtn ||
      !this.rotRightBtn
    ) {
      return;
    }

    const stability = Math.max(0, Math.round(100 - this.getTotalInstability()));
    const isPlayer =
      this.phase === 'player_select' || this.phase === 'player_pull' || this.phase === 'extract_anim';
    this.turnBadgeEl.textContent =
      this.phase === 'collapsing' || this.phase === 'done'
        ? L('COLLAPSED!', 'DEVİRİLDİ!')
        : isPlayer
          ? L('YOUR TURN', 'SENİN SIRAN')
          : L("GUARANTOR'S TURN", 'KEFİLİN SIRASI');
    this.turnBadgeEl.classList.toggle('is-cursed', !isPlayer);

    this.stabilityBadgeEl.textContent = L(`STABILITY: ${stability}%`, `DENGE: %${stability}`);
    this.stabilityBadgeEl.classList.toggle('is-cursed', stability <= 35);

    if (this.phase === 'player_select' && this.hoveredBlock) {
      const risk = this.previewBlockRisk(this.hoveredBlock);
      this.riskBadgeEl.style.display = 'inline-block';
      this.riskBadgeEl.textContent =
        risk === 'critical'
          ? L('RISK: CRITICAL!', 'RİSK: KRİTİK!')
          : risk === 'risky'
            ? L('RISK: SHAKY', 'RİSK: RİSKLİ')
            : L('RISK: SAFE', 'RİSK: GÜVENLİ');
      this.riskBadgeEl.classList.toggle('is-cursed', risk === 'critical');
    } else {
      this.riskBadgeEl.style.display = 'none';
    }

    if (this.feedbackTimer > 0 && this.feedbackText) {
      this.feedbackEl.textContent = this.feedbackText;
      this.feedbackEl.style.color = this.feedbackColor;
      this.feedbackEl.style.display = 'inline-block';
    } else {
      this.feedbackEl.style.display = 'none';
    }

    const showPull = this.phase === 'player_pull';
    this.pullBarWrapEl.style.display = showPull ? 'flex' : 'none';
    this.pullBtn.style.display = showPull ? 'inline-block' : 'none';

    const rotDisabled = this.ended || this.phase === 'collapsing';
    this.rotLeftBtn.disabled = rotDisabled;
    this.rotRightBtn.disabled = rotDisabled;
  }

  public update(dt: number, elapsed: number): void {
    if (!this.ctx || !this.towerPivot) return;
    const sm = this.ctx.sceneManager;

    if (this.feedbackTimer > 0) {
      this.feedbackTimer = Math.max(0, this.feedbackTimer - dt);
      if (this.feedbackTimer <= 0) {
        this.refreshUI();
      }
    }

    // 1. Tower collapse rigid-body scatter physics
    if (this.phase === 'collapsing') {
      if (this.clatterCooldown > 0) this.clatterCooldown = Math.max(0, this.clatterCooldown - dt);
      for (const b of this.blocks) {
        if (b.settled) continue;
        b.vel.y -= 9.8 * dt;
        b.mesh.position.addScaledVector(b.vel, dt);
        b.mesh.rotation.x += b.angVel.x * dt;
        b.mesh.rotation.y += b.angVel.y * dt;
        b.mesh.rotation.z += b.angVel.z * dt;

        const overBlock =
          Math.abs(b.mesh.position.x - this.blockTop.x) < 0.22 &&
          Math.abs(b.mesh.position.z - this.blockTop.z) < 0.14;
        const floorY = (overBlock ? this.blockTop.y : this.tableSurfaceY) + BLOCK_H * 0.5;
        if (b.mesh.position.y <= floorY) {
          b.mesh.position.y = floorY;
          if (Math.abs(b.vel.y) > 0.45 && this.clatterCooldown <= 0) {
            this.ctx.audio.playDiceClack();
            this.clatterCooldown = 0.08;
          }
          b.vel.y = -b.vel.y * 0.30;
          b.vel.x *= 0.62;
          b.vel.z *= 0.62;
          b.angVel.multiplyScalar(0.55);
          if (Math.abs(b.vel.y) < 0.12 && Math.hypot(b.vel.x, b.vel.z) < 0.08) {
            b.settled = true;
          }
        }
      }
      return;
    }

    if (this.ended) return;

    // Gentle wobble stress decay + real 3D leaning + high-instability trembling sway
    this.wobbleStress = Math.max(0, this.wobbleStress - dt * 0.35);
    const totalInst = this.getTotalInstability();
    const swayGain = Math.max(0, (totalInst - 22) / 78) * 0.042;
    const swayX = Math.sin(elapsed * 4.8) * swayGain;
    const swayZ = Math.cos(elapsed * 3.9) * swayGain;
    this.towerPivot.rotation.z += (-(this.targetTiltX + swayX) - this.towerPivot.rotation.z) * Math.min(1, dt * 8);
    this.towerPivot.rotation.x += (this.targetTiltZ + swayZ - this.towerPivot.rotation.x) * Math.min(1, dt * 8);

    // Smooth hover slide & highlight per block
    for (const b of this.blocks) {
      if (b === this.selectedBlock || b === this.kefilBlock) continue;
      const isHov = this.phase === 'player_select' && b === this.hoveredBlock;
      const isSel = this.phase === 'player_pull' && b === this.selectedBlock;
      const targetHover = isHov || isSel ? 1 : 0;
      b.hoverOffset += (targetHover - b.hoverOffset) * Math.min(1, dt * 16);

      b.mesh.position.copy(b.basePos).addScaledVector(b.pullDir, b.hoverOffset * 0.011);
      if (isHov) {
        b.mat.emissive.setHex(0x8a6418);
        b.mat.emissiveIntensity = 0.65;
      } else {
        b.mat.emissive.setHex(0x000000);
        b.mat.emissiveIntensity = 0;
      }
    }

    // 2. Player turn phases
    if (this.phase === 'player_pull' && this.selectedBlock) {
      this.pullCursor += this.pullDirSign * this.pullSpeed * dt;
      if (this.pullCursor >= 1) {
        this.pullCursor = 1;
        this.pullDirSign = -1;
      } else if (this.pullCursor <= -1) {
        this.pullCursor = -1;
        this.pullDirSign = 1;
      }
      this.drawPullMeter();

      // Highlight selected block pulsing + move player's hand to grip it
      this.selectedBlock.mat.emissive.setHex(0xd9a74a);
      this.selectedBlock.mat.emissiveIntensity = 0.75 + Math.sin(elapsed * 12) * 0.25;
      this.selectedBlock.mesh.position
        .copy(this.selectedBlock.basePos)
        .addScaledVector(this.selectedBlock.pullDir, 0.018);

      this.towerPivot.updateMatrixWorld(true);
      this.selectedBlock.mesh.getWorldPosition(this.tmpWorldPos);
      sm.playerHand.group.position.set(
        this.tmpWorldPos.x + this.selectedBlock.pullDir.x * 0.06 + 0.02,
        Math.max(this.blockTop.y + 0.01, this.tmpWorldPos.y - 0.02),
        this.tmpWorldPos.z + this.selectedBlock.pullDir.z * 0.07 + 0.08
      );
      sm.playerHand.group.rotation.set(0.18, -0.15, 0);
      return;
    }

    if (this.phase === 'extract_anim' && this.selectedBlock) {
      const b = this.selectedBlock;
      this.animElapsed += dt;
      const totalDur = 0.62;
      const k = Math.min(1, this.animElapsed / totalDur);

      if (k < 0.48) {
        const sk = easeOutCubic(k / 0.48);
        b.mesh.position.lerpVectors(this.pullOriginPos, this.pullOutPos, sk);
      } else {
        const ak = easeInOutCubic((k - 0.48) / 0.52);
        b.mesh.position.lerpVectors(this.pullOutPos, this.placeTargetPos, ak);
        b.mesh.position.y += Math.sin(ak * Math.PI) * 0.055;
        const fromRot = b.layer % 2 === 1 ? Math.PI / 2 : 0;
        const toRot = this.placeNewLayer % 2 === 1 ? Math.PI / 2 : 0;
        b.mesh.rotation.y = THREE.MathUtils.lerp(fromRot, toRot, ak);
      }

      // Return player's hand smoothly after pull
      const hk = Math.min(1, k / 0.7);
      sm.playerHand.group.position.lerp(sm.playerHandRestPos, easeOutCubic(hk));
      sm.playerHand.group.rotation.y = THREE.MathUtils.lerp(
        sm.playerHand.group.rotation.y,
        sm.playerHandRestRotY,
        Math.min(1, dt * 8)
      );

      if (k >= 1) {
        if (!this.animClinkFired) {
          this.animClinkFired = true;
          this.ctx.audio.playDiceClack();
        }
        b.layer = this.placeNewLayer;
        b.slot = this.placeNewSlot;
        b.basePos.copy(this.placeTargetPos);
        b.mesh.position.copy(this.placeTargetPos);
        b.mesh.rotation.y = this.placeNewLayer % 2 === 1 ? Math.PI / 2 : 0;
        b.mat.emissive.setHex(0x000000);
        b.mat.emissiveIntensity = 0;
        b.hoverOffset = 0;
        this.selectedBlock = null;
        sm.playerHand.group.position.copy(sm.playerHandRestPos);
        sm.playerHand.group.rotation.set(0, sm.playerHandRestRotY, 0);

        const ev = this.evaluateTowerState();
        this.applyEval(ev);
        this.updateCameraFraming();

        if (ev.collapsed || this.getTotalInstability() >= 100) {
          this.triggerCollapse('player');
          return;
        }

        this.phase = 'kefil_think';
        this.animElapsed = 0;
        sm.kefil.setLeaning(true);
        this.recomputePullDirections('kefil');
        this.ctx.setStatus(L("GUARANTOR'S TURN — HE'S EYING A BLOCK...", 'KEFİLİN SIRASI — BİR BLOK SEÇİYOR...'));
        this.syncIsolatedState();
        this.refreshUI();
      }
      return;
    }

    // 3. Kefil AI turn phases
    if (this.phase === 'kefil_think') {
      this.animElapsed += dt;
      if (this.animElapsed >= 0.72) {
        const chosen = this.chooseKefilBlock();
        if (!chosen) {
          this.triggerCollapse('kefil');
          return;
        }
        this.kefilBlock = chosen;
        this.recomputePullDirections('kefil');
        this.pullOriginPos.copy(chosen.basePos);
        this.pullOutPos.copy(chosen.basePos).addScaledVector(chosen.pullDir, BLOCK_LEN + 0.03);
        const nextSlot = this.getNextTopPlacement();
        this.placeNewLayer = nextSlot.layer;
        this.placeNewSlot = nextSlot.slot;
        this.placeTargetPos.copy(this.slotToLocalPos(nextSlot.layer, nextSlot.slot));

        this.tmpStartWorld.copy(sm.kefilHand.group.position);
        this.phase = 'kefil_pull';
        this.animElapsed = 0;
        this.animClinkFired = false;
        this.ctx.audio.playCardSlide();
        this.ctx.setStatus(L('GUARANTOR IS PULLING A BLOCK...', 'KEFİL BLOĞU ÇEKİYOR...'));
      }
      return;
    }

    if (this.phase === 'kefil_pull' && this.kefilBlock) {
      const b = this.kefilBlock;
      this.animElapsed += dt;
      const totalDur = 0.96;
      const k = Math.min(1, this.animElapsed / totalDur);

      b.mat.emissive.setHex(0x8c1b1b);
      b.mat.emissiveIntensity = 0.55;

      if (k < 0.24) {
        const rk = easeOutCubic(k / 0.24);
        this.towerPivot.updateMatrixWorld(true);
        b.mesh.getWorldPosition(this.tmpWorldPos);
        sm.kefilHand.group.position.lerpVectors(
          this.tmpStartWorld,
          new THREE.Vector3(this.tmpWorldPos.x, this.tmpWorldPos.y - 0.015, this.tmpWorldPos.z - 0.08),
          rk
        );
      } else if (k < 0.62) {
        const pk = easeInOutCubic((k - 0.24) / 0.38);
        b.mesh.position.lerpVectors(this.pullOriginPos, this.pullOutPos, pk);
        this.towerPivot.updateMatrixWorld(true);
        b.mesh.getWorldPosition(this.tmpWorldPos);
        sm.kefilHand.group.position.set(this.tmpWorldPos.x, this.tmpWorldPos.y - 0.015, this.tmpWorldPos.z - 0.07);
      } else {
        const ak = easeInOutCubic((k - 0.62) / 0.38);
        b.mesh.position.lerpVectors(this.pullOutPos, this.placeTargetPos, ak);
        b.mesh.position.y += Math.sin(ak * Math.PI) * 0.055;
        const fromRot = b.layer % 2 === 1 ? Math.PI / 2 : 0;
        const toRot = this.placeNewLayer % 2 === 1 ? Math.PI / 2 : 0;
        b.mesh.rotation.y = THREE.MathUtils.lerp(fromRot, toRot, ak);
        sm.kefilHand.group.position.lerp(sm.kefilHandRestPos, easeOutCubic(ak));
      }

      if (k >= 1) {
        if (!this.animClinkFired) {
          this.animClinkFired = true;
          this.ctx.audio.playDiceClack();
        }
        const risk = this.previewBlockRisk(b);
        const sharpness = this.ctx.ai.getSharpness(this.ctx.publicState);
        // High instability or risky pulls can genuinely rattle Kefil's hand too
        const kefilErrBase =
          (risk === 'critical' ? 24 : risk === 'risky' ? 14 : 6) +
          (this.getTotalInstability() / 100) * 14 -
          sharpness * 5;
        this.wobbleStress = Math.min(100, this.wobbleStress + Math.max(2, kefilErrBase));

        b.layer = this.placeNewLayer;
        b.slot = this.placeNewSlot;
        b.basePos.copy(this.placeTargetPos);
        b.mesh.position.copy(this.placeTargetPos);
        b.mesh.rotation.y = this.placeNewLayer % 2 === 1 ? Math.PI / 2 : 0;
        b.mat.emissive.setHex(0x000000);
        b.mat.emissiveIntensity = 0;
        this.kefilBlock = null;
        sm.kefilHand.group.position.copy(sm.kefilHandRestPos);
        sm.kefilHand.group.rotation.set(0, sm.kefilHandRestRotY, 0);
        sm.kefil.setLeaning(false);

        const ev = this.evaluateTowerState();
        this.applyEval(ev);
        this.updateCameraFraming();

        if (ev.collapsed || this.getTotalInstability() >= 100) {
          this.triggerCollapse('kefil');
          return;
        }

        this.phase = 'player_select';
        this.recomputePullDirections('player');
        this.ctx.setStatus(
          L(
            'YOUR TURN — PICK A BLOCK CAREFULLY! ([Q]/[E] ROTATE VIEW)',
            'SENİN SIRAN — DİKKATLİCE BİR BLOK SEÇ! ([Q]/[E] AÇIYI DÖNDÜRÜR)'
          )
        );
        this.syncIsolatedState();
        this.refreshUI();
      }
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers.length = 0;
    this.blocks.length = 0;

    if (this.ctx) {
      const sm = this.ctx.sceneManager;
      sm.renderer.domElement.style.cursor = 'default';
      sm.kefil.setLeaning(false);
      sm.kefil.setLaughing(false);
      sm.resetHandPositionsOnly();
      sm.resetCameraTarget();
    }
    if (this.propGroup && this.ctx) {
      this.ctx.sceneManager.scene.remove(this.propGroup);
      disposeObject3D(this.propGroup);
      this.propGroup = null;
    }
    this.towerPivot = null;
    this.hoveredBlock = null;
    this.selectedBlock = null;
    this.kefilBlock = null;
    this.pullCanvas = null;
    this.pullCtx = null;
    this.uiEl?.remove();
    this.uiEl = null;
    this.ctx = null;
  }
}
