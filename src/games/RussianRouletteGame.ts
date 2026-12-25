import * as THREE from 'three';
import { L } from '../core/i18n';
import type { IMiniGame, MiniGameContext, Side } from '../core/types';
import {
  createContactShadowMesh,
  easeInOutCubic,
  easeOutCubic,
  groundObjectOnSurface,
} from '../scene/GeometryUtils';
import {
  createGripHandMesh,
  createRevolverModel,
  disposeObject3D,
  type RevolverRig,
} from './MiniGameProps';

interface AimSequence {
  shooter: Side;
  target: Side;
  targetFingerIndex: number;
  phase: 'aim' | 'hold' | 'fire_pause' | 'return';
  elapsed: number;
  startGunPos: THREE.Vector3;
  startGunQuat: THREE.Quaternion;
  aimGunPos: THREE.Vector3;
  aimGunQuat: THREE.Quaternion;
  startTargetHandPos: THREE.Vector3;
  startTargetHandRotY: number;
  exposedHandPos: THREE.Vector3;
  exposedHandRotY: number;
  startShooterHandPos: THREE.Vector3;
  startShooterHandRotY: number;
  restShooterHandPos: THREE.Vector3;
  restShooterHandRotY: number;
  restTargetHandPos: THREE.Vector3;
  restTargetHandRotY: number;
  restGunPos: THREE.Vector3;
  restGunQuat: THREE.Quaternion;
  shotFired: boolean;
  isLive: boolean;
}

export class RussianRouletteGame implements IMiniGame {
  private static lastLiveCount = -1;

  public readonly id = 'russian_roulette';
  public get nameTr(): string {
    return L('RUSSIAN ROULETTE (6-SHOT)', "RUS RULETİ (6'LI REVOLVER)");
  }
  public get wheelLabelTr(): string {
    return L('RUSSIAN ROULETTE', 'RUS RULETİ');
  }
  public get ruleSummaryTr(): [string, string] {
    return [
      L(
        '1–4 live shells load into the 6-shot cylinder; roulette continues until every live shell is fired.',
        '6’lı silindire 1–4 dolu mermi yüklenir; tüm dolu mermiler bitene kadar rulet devam eder.'
      ),
      L(
        'Shoot yourself: blank = extra turn. Every live round blows a finger clean off!',
        'Kendine sık: boş = ekstra hamle. Her dolu mermi bir parmağı anında koparır!'
      ),
    ];
  }

  private ctx: MiniGameContext | null = null;
  private propGroup: THREE.Group | null = null;
  private revolver: RevolverRig | null = null;
  private playerOffHandGrip: THREE.Group | null = null;
  private kefilOffHandGrip: THREE.Group | null = null;

  private uiEl: HTMLElement | null = null;
  private infoEl: HTMLElement | null = null;
  private shootSelfBtn: HTMLButtonElement | null = null;
  private shootKefilBtn: HTMLButtonElement | null = null;
  private readonly timers: number[] = [];

  private chambers: boolean[] = [];
  private currentIndex = 0;
  private liveCountTotal = 2;
  private shownBulletsLoaded = 0;
  private playerHitsTaken = 0;
  private kefilHitsTaken = 0;
  private turn: Side = 'player';
  private busy = true;

  private introStage: 'loading' | 'spinning' | 'ready' = 'loading';
  private spinVelocity = 0;
  private recoilTimer = 0;
  private flashTimer = 0;
  private targetTiltZ = 0;

  private readonly restGunPos = new THREE.Vector3(0, 0.85, -0.14);
  private readonly restGunEuler = new THREE.Euler(0, 0.55, 0);
  private aimSeq: AimSequence | null = null;
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpHandleWorld = new THREE.Vector3();

  public setup(context: MiniGameContext): void {
    this.ctx = context;
    this.busy = true;
    this.turn = 'player';
    this.currentIndex = 0;
    this.shownBulletsLoaded = 0;
    this.playerHitsTaken = 0;
    this.kefilHitsTaken = 0;
    this.introStage = 'loading';
    this.recoilTimer = 0;
    this.flashTimer = 0;
    this.aimSeq = null;

    const pool = [1, 1, 2, 2, 2, 3, 3, 4].filter(
      (n) => n !== RussianRouletteGame.lastLiveCount
    );
    this.liveCountTotal = pool[Math.floor(Math.random() * pool.length)];
    RussianRouletteGame.lastLiveCount = this.liveCountTotal;
    this.chambers = [
      ...new Array<boolean>(this.liveCountTotal).fill(true),
      ...new Array<boolean>(6 - this.liveCountTotal).fill(false),
    ];
    for (let i = this.chambers.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.chambers[i], this.chambers[j]] = [this.chambers[j], this.chambers[i]];
    }

    const tableY = context.sceneManager.room.tableSurfaceY;

    this.propGroup = new THREE.Group();
    context.sceneManager.scene.add(this.propGroup);

    this.revolver = createRevolverModel(context.sceneManager.textures);
    this.revolver.clothPad.position.set(0, tableY, -0.14);
    this.propGroup.add(this.revolver.clothPad);
    groundObjectOnSurface(this.revolver.clothPad, tableY);

    const padBox = new THREE.Box3().setFromObject(this.revolver.clothPad);
    const padTopY = padBox.max.y;

    this.revolver.setChamberLoadVisual(0);
    this.revolver.root.position.set(0, padTopY + 0.08, -0.14);
    this.revolver.root.rotation.copy(this.restGunEuler);
    this.targetTiltZ = 0.65;
    this.revolver.gunBody.rotation.z = this.targetTiltZ;
    this.propGroup.add(this.revolver.root);
    // Ground revolver cleanly onto padTopY at zero roll so restGunPos never clips pad when closed
    this.revolver.gunBody.rotation.z = 0;
    groundObjectOnSurface(this.revolver.root, padTopY);
    this.restGunPos.copy(this.revolver.root.position);
    this.revolver.gunBody.rotation.z = this.targetTiltZ;

    const gunShadow = createContactShadowMesh(0.16, 0.12, 0.36);
    gunShadow.position.set(0, padTopY + 0.0014, -0.14);
    this.propGroup.add(gunShadow);

    // Off-hand grips used only when shooting one's own table-resting hand
    this.playerOffHandGrip = createGripHandMesh('player', context.sceneManager.textures);
    this.kefilOffHandGrip = createGripHandMesh('kefil', context.sceneManager.textures);
    this.playerOffHandGrip.visible = false;
    this.kefilOffHandGrip.visible = false;
    this.revolver.gunBody.add(this.playerOffHandGrip, this.kefilOffHandGrip);

    this.syncIsolatedState();
    this.buildUI(context.uiContainer);
    this.refreshUI();

    context.sceneManager.setLookModeLocked(true);
    context.setPeekHint(null);
    context.sceneManager.setCameraTarget(
      new THREE.Vector3(0.06, 1.16, 0.34),
      new THREE.Vector3(0, 0.88, -0.14)
    );
    context.setStatus(L('LOADING SHELLS INTO THE CYLINDER...', 'MERMİLER HAZNEYE YÜKLENİYOR...'));

    this.playOpeningLoadSequence();
  }

  private playOpeningLoadSequence(): void {
    if (!this.ctx) return;

    for (let i = 0; i < this.liveCountTotal; i++) {
      const t = window.setTimeout(() => {
        if (!this.ctx || !this.revolver) return;
        this.shownBulletsLoaded = i + 1;
        this.revolver.setChamberLoadVisual(this.shownBulletsLoaded);
        this.ctx.audio.playBulletLoad();
        this.ctx.setStatus(
          L(
            `SHELL LOADED (${this.shownBulletsLoaded} / ${this.liveCountTotal} LIVE)`,
            `MERMİ YÜKLENDİ (${this.shownBulletsLoaded} / ${this.liveCountTotal} DOLU)`
          )
        );
        this.refreshUI();
      }, 400 + i * 420);
      this.timers.push(t);
    }

    const spinStartDelay = 400 + this.liveCountTotal * 420 + 260;
    const tSpin = window.setTimeout(() => {
      if (!this.ctx) return;
      this.introStage = 'spinning';
      this.targetTiltZ = 0;
      this.spinVelocity = 28;
      this.ctx.audio.playRevolverSpin();
      this.ctx.setStatus(
        L(
          `SPINNING CYLINDER (${this.liveCountTotal} LIVE / ${6 - this.liveCountTotal} BLANK)...`,
          `SİLİNDİR DÖNDÜRÜLÜYOR (${this.liveCountTotal} DOLU / ${6 - this.liveCountTotal} BOŞ)...`
        )
      );
    }, spinStartDelay);
    this.timers.push(tSpin);

    const readyDelay = spinStartDelay + 1050;
    const tReady = window.setTimeout(() => {
      if (!this.ctx) return;
      this.introStage = 'ready';
      this.busy = false;
      this.ctx.sceneManager.resetCameraTarget();
      this.refreshUI();
      this.ctx.setStatus(
        L('YOUR TURN — WHOSE FINGER TAKES THE SHOT?', 'SIRAN SENDE — HANGİ PARMAĞA SIKACAKSIN?')
      );
    }, readyDelay);
    this.timers.push(tReady);
  }

  private getRemainingCounts(): { chambersLeft: number; liveLeft: number; blankLeft: number } {
    const rest = this.chambers.slice(this.currentIndex);
    const liveLeft = rest.filter(Boolean).length;
    return {
      chambersLeft: rest.length,
      liveLeft,
      blankLeft: rest.length - liveLeft,
    };
  }

  private syncIsolatedState(): void {
    if (!this.ctx) return;
    const counts = this.getRemainingCounts();
    this.ctx.publicState.activeTurn = this.turn;
    this.ctx.publicState.miniGamePublic = {
      chambersLeft: counts.chambersLeft,
      liveLeft: counts.liveLeft,
      blankLeft: counts.blankLeft,
    };
    this.ctx.playerPrivateState.miniGamePrivate = {};
    this.ctx.aiPrivateState.miniGamePrivate = {};
  }

  private buildUI(container: HTMLElement): void {
    this.uiEl = document.createElement('div');
    this.uiEl.className = 'mg-panel';

    this.infoEl = document.createElement('div');
    this.infoEl.className = 'mg-row';

    const btnRow = document.createElement('div');
    btnRow.className = 'mg-row';

    this.shootSelfBtn = document.createElement('button');
    this.shootSelfBtn.type = 'button';
    this.shootSelfBtn.className = 'vhs-btn';
    this.shootSelfBtn.textContent = L(
      '[SHOOT OWN FINGER (BLANK = EXTRA TURN)]',
      '[KENDİ PARMAĞINA SIK (BOŞ = EKSTRA HAMLE)]'
    );
    this.shootSelfBtn.addEventListener('click', () => {
      if (this.turn === 'player' && !this.busy) {
        this.pullTrigger('player', 'player');
      }
    });

    this.shootKefilBtn = document.createElement('button');
    this.shootKefilBtn.type = 'button';
    this.shootKefilBtn.className = 'vhs-btn vhs-btn-danger';
    this.shootKefilBtn.textContent = L(
      "[SHOOT GUARANTOR'S FINGER]",
      "[KEFİL'İN PARMAĞINA SIK]"
    );
    this.shootKefilBtn.addEventListener('click', () => {
      if (this.turn === 'player' && !this.busy) {
        this.pullTrigger('player', 'kefil');
      }
    });

    btnRow.append(this.shootSelfBtn, this.shootKefilBtn);
    this.uiEl.append(this.infoEl, btnRow);
    container.appendChild(this.uiEl);
  }

  private refreshUI(): void {
    if (!this.infoEl || !this.shootSelfBtn || !this.shootKefilBtn) return;
    const { chambersLeft, liveLeft, blankLeft } = this.getRemainingCounts();
    const shownLive = this.introStage === 'loading' ? this.shownBulletsLoaded : liveLeft;
    const prob = chambersLeft > 0 ? Math.round((liveLeft / chambersLeft) * 100) : 0;

    this.infoEl.innerHTML = L(
      `
      <span class="mg-badge">CHAMBERS LEFT: ${chambersLeft}/6</span>
      <span class="mg-badge is-cursed">LIVE: ${shownLive}</span>
      <span class="mg-badge">BLANK: ${blankLeft}</span>
      <span class="mg-label">ODDS: ${prob}%</span>
    `,
      `
      <span class="mg-badge">KALAN HAZNE: ${chambersLeft}/6</span>
      <span class="mg-badge is-cursed">DOLU: ${shownLive}</span>
      <span class="mg-badge">BOŞ: ${blankLeft}</span>
      <span class="mg-label">OLASILIK: %${prob}</span>
    `
    );

    const canAct = this.introStage === 'ready' && this.turn === 'player' && !this.busy;
    this.shootSelfBtn.disabled = !canAct;
    this.shootKefilBtn.disabled = !canAct;
  }

  private attachRealShooterHandToGrip(shooter: Side): void {
    if (!this.ctx || !this.revolver) return;
    const sm = this.ctx.sceneManager;
    const hand = shooter === 'player' ? sm.playerHand : sm.kefilHand;
    this.revolver.root.updateMatrixWorld(true);
    this.revolver.gunBody.updateMatrixWorld(true);

    // Grip base in gunBody local coords
    this.tmpHandleWorld.set(0, -0.018, -0.092).applyMatrix4(this.revolver.gunBody.matrixWorld);
    hand.group.position.set(
      this.tmpHandleWorld.x,
      this.tmpHandleWorld.y,
      this.tmpHandleWorld.z
    );
    hand.group.rotation.y = this.revolver.root.rotation.y;
  }

  private pullTrigger(shooter: Side, target: Side): void {
    if (!this.ctx || !this.revolver || this.busy || this.aimSeq) return;
    this.busy = true;
    this.refreshUI();

    const sm = this.ctx.sceneManager;
    const targetHand = target === 'player' ? sm.playerHand : sm.kefilHand;
    const shooterHand = shooter === 'player' ? sm.playerHand : sm.kefilHand;
    const targetFingerIndex = targetHand.getNextIntactFingerIndex();
    if (targetFingerIndex < 0) return;

    const exposedHandPos =
      target === 'player'
        ? new THREE.Vector3(-0.04, sm.playerHandRestPos.y, 0.35)
        : new THREE.Vector3(0.04, sm.kefilHandRestPos.y, -0.21);
    const exposedHandRotY = target === 'player' ? 0 : Math.PI;

    // Predict exact world position of target finger knuckle once exposed
    const prevPos = targetHand.group.position.clone();
    const prevRotY = targetHand.group.rotation.y;
    targetHand.group.position.copy(exposedHandPos);
    targetHand.group.rotation.y = exposedHandRotY;
    targetHand.group.updateMatrixWorld(true);
    targetHand.getFingerJointWorldPosition(targetFingerIndex, this.tmpVec);
    const fingerWorldTarget = this.tmpVec.clone();
    targetHand.group.position.copy(prevPos);
    targetHand.group.rotation.y = prevRotY;
    targetHand.group.updateMatrixWorld(true);

    targetHand.setTremble(1.0);

    // Place revolver ~0.24m back & up from target finger so barrel points point-blank at the knuckle
    const aimGunPos =
      shooter === 'player'
        ? new THREE.Vector3(
            fingerWorldTarget.x + 0.13,
            fingerWorldTarget.y + 0.16,
            fingerWorldTarget.z + 0.22
          )
        : new THREE.Vector3(
            fingerWorldTarget.x - 0.13,
            fingerWorldTarget.y + 0.16,
            fingerWorldTarget.z - 0.22
          );

    const dummy = new THREE.Object3D();
    dummy.position.copy(aimGunPos);
    dummy.lookAt(fingerWorldTarget);
    const aimGunQuat = dummy.quaternion.clone();

    const restGunQuat = new THREE.Quaternion().setFromEuler(this.restGunEuler);

    // Show off-hand grip only when shooting one's own table-resting hand
    if (this.playerOffHandGrip && this.kefilOffHandGrip) {
      this.playerOffHandGrip.visible = shooter === 'player' && target === 'player';
      this.kefilOffHandGrip.visible = shooter === 'kefil' && target === 'kefil';
    }

    // Frame from the opposite lateral flank with >0.55m clearance so camera never clips inside the gun or hand
    const camPos =
      shooter === 'player'
        ? new THREE.Vector3(
            fingerWorldTarget.x - 0.34,
            1.24,
            fingerWorldTarget.z + 0.48
          )
        : new THREE.Vector3(
            fingerWorldTarget.x + 0.34,
            1.26,
            fingerWorldTarget.z + 0.48
          );
    const camLook =
      shooter === 'player'
        ? new THREE.Vector3(
            fingerWorldTarget.x + 0.03,
            fingerWorldTarget.y + 0.04,
            fingerWorldTarget.z + 0.04
          )
        : new THREE.Vector3(
            fingerWorldTarget.x - 0.03,
            fingerWorldTarget.y + 0.04,
            fingerWorldTarget.z - 0.04
          );
    sm.setCameraTarget(camPos, camLook);

    this.ctx.setStatus(
      target === 'player'
        ? L('BARREL PRESSED AGAINST YOUR FINGER...', 'NAMLU PARMAĞINA DOĞRULTULDU...')
        : L(
            "BARREL PRESSED AGAINST GUARANTOR'S FINGER...",
            "NAMLU KEFİL'İN PARMAĞINA DOĞRULTULDU..."
          )
    );

    const isLive = this.chambers[this.currentIndex] ?? false;

    this.aimSeq = {
      shooter,
      target,
      targetFingerIndex,
      phase: 'aim',
      elapsed: 0,
      startGunPos: this.revolver.root.position.clone(),
      startGunQuat: this.revolver.root.quaternion.clone(),
      aimGunPos,
      aimGunQuat,
      startTargetHandPos: prevPos,
      startTargetHandRotY: prevRotY,
      exposedHandPos,
      exposedHandRotY,
      startShooterHandPos: shooterHand.group.position.clone(),
      startShooterHandRotY: shooterHand.group.rotation.y,
      restShooterHandPos:
        shooter === 'player' ? sm.playerHandRestPos.clone() : sm.kefilHandRestPos.clone(),
      restShooterHandRotY:
        shooter === 'player' ? sm.playerHandRestRotY : sm.kefilHandRestRotY,
      restTargetHandPos:
        target === 'player' ? sm.playerHandRestPos.clone() : sm.kefilHandRestPos.clone(),
      restTargetHandRotY:
        target === 'player' ? sm.playerHandRestRotY : sm.kefilHandRestRotY,
      restGunPos: this.restGunPos.clone(),
      restGunQuat,
      shotFired: false,
      isLive,
    };
  }

  private scheduleKefilTurn(): void {
    const sharpness = this.ctx ? this.ctx.ai.getSharpness(this.ctx.publicState) : 0.2;
    const thinkMs = 950 + Math.round(sharpness * 350);

    const t = window.setTimeout(() => {
      if (!this.ctx || this.turn !== 'kefil' || this.busy) return;

      // Strictly isolated AI decision from publicState counts ONLY
      const chambersLeft = Number(this.ctx.publicState.miniGamePublic.chambersLeft ?? 1);
      const liveLeft = Number(this.ctx.publicState.miniGamePublic.liveLeft ?? 1);

      const shootSelf = this.ctx.ai.decideRouletteShootSelf(
        this.ctx.publicState,
        this.ctx.aiPrivateState,
        chambersLeft,
        liveLeft
      );

      if (shootSelf) {
        this.ctx.sayKefil(
          sharpness >= 0.6
            ? L(
                'Blank odds are high. I will take the shot myself to keep pressure.',
                'Boş ihtimali yüksek. Önce kendime sıkıp turu tutuyorum.'
              )
            : L('Testing my luck on my own finger...', 'Şansımı kendi parmağımda deniyorum...'),
          2.2
        );
        this.pullTrigger('kefil', 'kefil');
      } else {
        this.ctx.sayKefil(
          L(
            'Let us see which finger this shell tears off.',
            'Bakalım bu kurşun hangi parmağını koparacak.'
          ),
          2.0
        );
        this.pullTrigger('kefil', 'player');
      }
    }, thinkMs);
    this.timers.push(t);
  }

  private updateAimSequence(dt: number): void {
    const seq = this.aimSeq;
    if (!seq || !this.ctx || !this.revolver) return;

    seq.elapsed += dt;
    const sm = this.ctx.sceneManager;
    const targetHand = seq.target === 'player' ? sm.playerHand : sm.kefilHand;
    const shooterHand = seq.shooter === 'player' ? sm.playerHand : sm.kefilHand;

    // 1. Move target hand into firing spot & aim revolver point-blank at finger (0.65s)
    if (seq.phase === 'aim') {
      const k = Math.min(1, seq.elapsed / 0.65);
      const ease = easeOutCubic(k);

      targetHand.group.position.lerpVectors(seq.startTargetHandPos, seq.exposedHandPos, ease);
      targetHand.group.rotation.y = THREE.MathUtils.lerp(
        seq.startTargetHandRotY,
        seq.exposedHandRotY,
        ease
      );

      this.revolver.root.position.lerpVectors(seq.startGunPos, seq.aimGunPos, ease);
      this.revolver.root.quaternion.slerpQuaternions(seq.startGunQuat, seq.aimGunQuat, ease);

      if (seq.shooter !== seq.target) {
        this.revolver.root.updateMatrixWorld(true);
        this.revolver.gunBody.updateMatrixWorld(true);
        this.tmpHandleWorld.set(0, -0.018, -0.092).applyMatrix4(this.revolver.gunBody.matrixWorld);
        shooterHand.group.position.lerpVectors(seq.startShooterHandPos, this.tmpHandleWorld, ease);
        shooterHand.group.rotation.y = THREE.MathUtils.lerp(
          seq.startShooterHandRotY,
          this.revolver.root.rotation.y,
          ease
        );
      }

      if (k >= 1) {
        seq.phase = 'hold';
        seq.elapsed = 0;
      }
      return;
    }

    // 2. Tense trembling hold before trigger pull (0.45s)
    if (seq.phase === 'hold') {
      if (seq.shooter !== seq.target) {
        this.attachRealShooterHandToGrip(seq.shooter);
      }
      if (seq.elapsed < 0.45) return;

      // PULL TRIGGER!
      this.currentIndex++;
      this.revolver.cylinder.rotation.z += Math.PI / 3;
      seq.shotFired = true;

      if (seq.isLive) {
        this.ctx.audio.playTriggerFire();
        this.ctx.sceneManager.lamp.triggerImpactFlare(1.85, 0.22);
        this.recoilTimer = 0.32;
        this.flashTimer = 0.14;
        if (seq.target === 'player') {
          this.playerHitsTaken++;
        } else {
          this.kefilHitsTaken++;
        }

        // Point-blank gunshot blows the exact aimed finger off right on the table!
        this.ctx.severFingerInstant(seq.target);
        this.syncIsolatedState();
        this.refreshUI();

        const { liveLeft } = this.getRemainingCounts();
        const playerAlive = sm.playerHand.getIntactCount();
        const kefilAlive = sm.kefilHand.getIntactCount();
        const matchOver = playerAlive <= 0 || kefilAlive <= 0;

        if (matchOver || liveLeft <= 0) {
          const roundLoser: Side =
            playerAlive <= 0
              ? 'player'
              : kefilAlive <= 0
              ? 'kefil'
              : this.playerHitsTaken > this.kefilHitsTaken
              ? 'player'
              : this.kefilHitsTaken > this.playerHitsTaken
              ? 'kefil'
              : seq.target;

          const statusTr = matchOver
            ? seq.target === 'player'
              ? L('BANG! YOUR FINGER WAS BLOWN OFF!', 'PATLAMA! PARMAĞIN KOPARILDI!')
              : L("BANG! GUARANTOR'S FINGER BLOWN OFF!", "PATLAMA! KEFİL'İN PARMAĞI KOPARILDI!")
            : L(
                `ALL LIVE SHELLS SPENT! (YOU -${this.playerHitsTaken} / GUARANTOR -${this.kefilHitsTaken})`,
                `TÜM DOLU MERMİLER BİTTİ! (SEN -${this.playerHitsTaken} / KEFİL -${this.kefilHitsTaken})`
              );

          const summaryTr = matchOver
            ? seq.target === 'player'
              ? L('LIVE ROUND BLEW YOUR FINGER OFF!', 'DOLU HAZNE PARMAĞINI KOPARDI!')
              : seq.shooter === 'kefil'
              ? L('GUARANTOR SHOT HIS OWN FINGER!', 'KEFİL KENDİ PARMAĞINI VURDU!')
              : L("YOU SHOT GUARANTOR'S FINGER!", "KEFİL'İN PARMAĞINI VURDUN!")
            : statusTr;

          this.ctx.setStatus(statusTr);
          this.aimSeq = null;
          this.ctx.finishRound(roundLoser, summaryTr, { alreadySevered: true });
          return;
        }

        // Live shells still remain in the cylinder — roulette continues!
        this.ctx.setStatus(
          seq.target === 'player'
            ? L(
                `BANG! FINGER BLOWN OFF — ${liveLeft} LIVE LEFT!`,
                `PATLAMA! PARMAĞIN KOPTU — ${liveLeft} DOLU MERMİ KALDI!`
              )
            : L(
                `BANG! GUARANTOR'S FINGER BLOWN OFF — ${liveLeft} LIVE LEFT!`,
                `PATLAMA! KEFİL'İN PARMAĞI KOPTU — ${liveLeft} DOLU MERMİ KALDI!`
              )
        );
        this.ctx.sayKefil(
          seq.target === 'kefil'
            ? L('Ghhk—still rounds left in the drum!', 'Ahh—silindirde hâlâ dolu mermi var!')
            : L('One less finger. Still more live brass to burn...', 'Bir parmak eksildi. İçeride hâlâ dolu mermi var...'),
          2.0
        );
        seq.phase = 'fire_pause';
        seq.elapsed = 0;
        return;
      }

      // Blank click!
      this.ctx.audio.playTriggerEmpty();
      this.syncIsolatedState();
      this.refreshUI();

      const extraTurn = seq.shooter === seq.target;
      this.ctx.setStatus(
        extraTurn
          ? L(
              `BLANK CLICK (*CLICK*) — ${
                seq.shooter === 'player' ? 'YOU EARNED AN EXTRA TURN!' : 'GUARANTOR SHOOTS AGAIN!'
              }`,
              `BOŞ TETİK (*TIK*) — ${
                seq.shooter === 'player' ? 'EKSTRA HAMLE KAZANDIN!' : 'KEFİL TEKRAR OYNUYOR!'
              }`
            )
          : L('BLANK CLICK (*CLICK*) — TURN PASSES.', 'BOŞ TETİK (*TIK*) — SIRA GEÇTİ.')
      );
      seq.phase = 'fire_pause';
      seq.elapsed = 0;
      return;
    }

    // 3. Brief pause after trigger pull (longer after live recoil/gore)
    if (seq.phase === 'fire_pause') {
      const pauseDur = seq.isLive ? 1.05 : 0.55;
      if (seq.elapsed >= pauseDur) {
        seq.phase = 'return';
        seq.elapsed = 0;
        if (this.playerOffHandGrip) this.playerOffHandGrip.visible = false;
        if (this.kefilOffHandGrip) this.kefilOffHandGrip.visible = false;
        sm.resetCameraTarget();
      }
      return;
    }

    // 4. Return gun to cloth pad and hands to resting positions (0.6s)
    const k = Math.min(1, seq.elapsed / 0.6);
    const ease = easeInOutCubic(k);

    this.revolver.root.position.lerpVectors(seq.aimGunPos, seq.restGunPos, ease);
    this.revolver.root.quaternion.slerpQuaternions(seq.aimGunQuat, seq.restGunQuat, ease);

    targetHand.group.position.lerpVectors(seq.exposedHandPos, seq.restTargetHandPos, ease);
    targetHand.group.rotation.y = THREE.MathUtils.lerp(
      seq.exposedHandRotY,
      seq.restTargetHandRotY,
      ease
    );

    if (seq.shooter !== seq.target) {
      shooterHand.group.position.lerpVectors(seq.aimGunPos, seq.restShooterHandPos, ease);
      shooterHand.group.rotation.y = THREE.MathUtils.lerp(
        this.revolver.root.rotation.y,
        seq.restShooterHandRotY,
        ease
      );
    }

    if (k >= 1) {
      this.revolver.root.position.copy(seq.restGunPos);
      this.revolver.root.quaternion.copy(seq.restGunQuat);
      sm.resetHandPositionsOnly();

      const extraTurn = !seq.isLive && seq.shooter === seq.target;
      const nextTurn: Side = extraTurn
        ? seq.shooter
        : seq.shooter === 'player'
        ? 'kefil'
        : 'player';
      this.turn = nextTurn;
      this.aimSeq = null;
      this.busy = false;
      this.syncIsolatedState();
      this.refreshUI();

      if (this.turn === 'kefil') {
        this.scheduleKefilTurn();
      } else {
        this.ctx.setStatus(
          L('YOUR TURN — WHOSE FINGER TAKES THE SHOT?', 'SIRAN SENDE — HANGİ PARMAĞA SIKACAKSIN?')
        );
      }
    }
  }

  public update(dt: number): void {
    if (!this.revolver) return;

    this.updateAimSequence(dt);

    if (this.spinVelocity > 0.05) {
      this.revolver.cylinder.rotation.z += this.spinVelocity * dt;
      this.spinVelocity *= Math.max(0, 1 - dt * 3.2);
    }

    this.revolver.gunBody.rotation.z +=
      (this.targetTiltZ - this.revolver.gunBody.rotation.z) * Math.min(1, dt * 8);

    if (this.recoilTimer > 0) {
      this.recoilTimer = Math.max(0, this.recoilTimer - dt);
      this.revolver.gunBody.rotation.x = -Math.sin((this.recoilTimer / 0.32) * Math.PI) * 0.42;
    } else {
      this.revolver.gunBody.rotation.x = 0;
    }

    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      this.revolver.muzzleFlash.intensity = 9.5;
    } else {
      this.revolver.muzzleFlash.intensity = 0;
    }
  }

  public dispose(): void {
    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers.length = 0;
    this.aimSeq = null;

    if (this.ctx) {
      this.ctx.sceneManager.resetHandPositionsOnly();
      this.ctx.sceneManager.resetCameraTarget();
    }
    if (this.propGroup && this.ctx) {
      this.ctx.sceneManager.scene.remove(this.propGroup);
      disposeObject3D(this.propGroup);
      this.propGroup = null;
    }
    this.revolver = null;
    this.playerOffHandGrip = null;
    this.kefilOffHandGrip = null;
    this.uiEl?.remove();
    this.uiEl = null;
    this.ctx = null;
  }
}
