import * as THREE from 'three';
import { L } from '../core/i18n';
import type { IMiniGame, MiniGameContext } from '../core/types';
import {
  createContactShadowMesh,
  createPS1Material,
  easeInExpo,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  groundObjectOnSurface,
} from '../scene/GeometryUtils';
import { Palette } from '../scene/Palette';
import { disposeObject3D } from './MiniGameProps';

type CupsPhase =
  | 'waiting'
  | 'drop_cover'
  | 'shuffling'
  | 'picking'
  | 'reveal_pick'
  | 'done';

type MoveKind = 'swap' | 'feint' | 'cycle';

interface ShuffleMove {
  kind: MoveKind;
  slotA: number;
  slotB: number;
  dir: 1 | -1;
  duration: number;
  elapsed: number;
  arcZ: number;
  soundFired: boolean;
}

const TOTAL_ROUNDS = 3;
const CUP_Z = -0.14;
const SLOT_XS = [-0.24, 0.0, 0.24];
const LIFT_HEIGHT = 0.135;
const PICK_TIMEOUT_SEC = 5.0;

export class BloodCupsGame implements IMiniGame {
  public readonly id = 'blood_cups';
  public get nameTr(): string {
    return L('BLOOD CUPS (SHELL GAME)', 'ÜÇ BARDAK (BUL KARAYI)');
  }
  public get wheelLabelTr(): string {
    return L('BLOOD CUPS', 'ÜÇ BARDAK');
  }
  public get ruleSummaryTr(): [string, string] {
    return [
      L(
        'Press [SPACE] to start. Track the golden shell hidden under one of the 3 iron cups through rapid shuffles!',
        'Başlamak için [BOŞLUK] bas. 3 demir bardaktan birinin altına gizlenen altın mermiyi hızlı karıştırmalarda takip et!'
      ),
      L(
        'Find the shell across 3 faster rounds (1 wrong cup = out — watch out for fake-outs and lamp flickers!).',
        'Hızlanan 3 turda doğru bardağı bul (tek hata elenme — sahte hamlelere ve ışık titremelerine dikkat!).'
      ),
    ];
  }

  private ctx: MiniGameContext | null = null;
  private propGroup: THREE.Group | null = null;
  private readonly cups: THREE.Group[] = [];
  private readonly cupShadows: THREE.Mesh[] = [];
  private goldenShell: THREE.Group | null = null;

  private uiEl: HTMLElement | null = null;
  private startPromptEl: HTMLElement | null = null;
  private statsBadgeEl: HTMLElement | null = null;
  private feedbackEl: HTMLElement | null = null;
  private readonly roundDots: HTMLElement[] = [];
  private startBtn: HTMLButtonElement | null = null;
  private readonly pickBtns: HTMLButtonElement[] = [];
  private readonly timers: number[] = [];

  private phase: CupsPhase = 'waiting';
  private ended = false;
  private round = 1;
  private slotToCup: [number, number, number] = [0, 1, 2];
  private winningCupIndex = 1;
  private pickedCupIndex = 1;
  private tableY = 0.78;
  private cupRestY = 0.78;

  private phaseElapsed = 0;
  private pickTimeLeft = PICK_TIMEOUT_SEC;
  private moveQueue: ShuffleMove[] = [];
  private currentMove: ShuffleMove | null = null;
  private revealedOtherCup = false;

  private feedbackText = '';
  private feedbackColor = '#e4e2d6';
  private feedbackTimer = 0;

  public setup(context: MiniGameContext): void {
    this.ctx = context;
    this.phase = 'waiting';
    this.ended = false;
    this.round = 1;
    this.slotToCup = [0, 1, 2];
    this.winningCupIndex = 1;
    this.pickedCupIndex = 1;
    this.phaseElapsed = 0;
    this.pickTimeLeft = PICK_TIMEOUT_SEC;
    this.moveQueue = [];
    this.currentMove = null;
    this.revealedOtherCup = false;
    this.feedbackText = '';
    this.feedbackTimer = 0;
    this.cups.length = 0;
    this.cupShadows.length = 0;
    this.roundDots.length = 0;
    this.pickBtns.length = 0;

    const sm = context.sceneManager;
    this.tableY = sm.room.tableSurfaceY;

    this.propGroup = new THREE.Group();
    sm.scene.add(this.propGroup);

    const lampFill = new THREE.PointLight(Palette.LAMP_TUNGSTEN, 1.45, 2.2, 1.4);
    lampFill.position.set(0.0, this.tableY + 0.56, 0.24);
    this.propGroup.add(lampFill);

    const ironMat = createPS1Material({
      map: sm.textures.rustyMetal,
      roughness: 0.72,
      metalness: 0.66,
    });
    const brassMat = createPS1Material({
      color: 0xc99a3a,
      emissive: 0x3b2806,
      emissiveIntensity: 0.35,
      roughness: 0.38,
      metalness: 0.82,
    });
    const shellGoldMat = createPS1Material({
      color: 0xf0c24d,
      emissive: 0x996d1e,
      emissiveIntensity: 0.9,
      roughness: 0.26,
      metalness: 0.88,
    });
    const shellTipMat = createPS1Material({
      color: Palette.BLOOD_FRESH,
      emissive: 0x610909,
      emissiveIntensity: 0.5,
      roughness: 0.32,
      metalness: 0.25,
    });

    // Golden brass bullet/shell placed underneath the winning cup
    this.goldenShell = new THREE.Group();
    const casing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.015, 0.030, 10),
      shellGoldMat
    );
    casing.position.y = 0.015;
    casing.castShadow = true;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.018, 10), shellTipMat);
    tip.position.y = 0.038;
    tip.castShadow = true;
    this.goldenShell.add(casing, tip);
    this.goldenShell.position.set(SLOT_XS[1], this.tableY, CUP_Z);
    this.propGroup.add(this.goldenShell);
    groundObjectOnSurface(this.goldenShell, this.tableY);

    // 3 heavy rusted iron cups grounded cleanly on tableSurfaceY
    const bodyGeo = new THREE.CylinderGeometry(0.044, 0.058, 0.115, 12);
    const bandGeo = new THREE.TorusGeometry(0.048, 0.004, 5, 12);
    const botBandGeo = new THREE.TorusGeometry(0.058, 0.0045, 5, 12);
    const knobGeo = new THREE.CylinderGeometry(0.012, 0.016, 0.018, 8);

    for (let i = 0; i < 3; i++) {
      const cup = new THREE.Group();

      const body = new THREE.Mesh(bodyGeo, ironMat);
      body.position.y = 0.0575;
      body.castShadow = true;
      body.receiveShadow = true;
      cup.add(body);

      const topBand = new THREE.Mesh(bandGeo, brassMat);
      topBand.rotation.x = Math.PI / 2;
      topBand.position.y = 0.106;
      cup.add(topBand);

      const botBand = new THREE.Mesh(botBandGeo, brassMat);
      botBand.rotation.x = Math.PI / 2;
      botBand.position.y = 0.008;
      cup.add(botBand);

      const knob = new THREE.Mesh(knobGeo, brassMat);
      knob.position.y = 0.122;
      knob.castShadow = true;
      cup.add(knob);

      cup.position.set(SLOT_XS[i], this.tableY, CUP_Z);
      this.propGroup.add(cup);
      this.cupRestY = groundObjectOnSurface(cup, this.tableY);
      this.cups.push(cup);

      const shadow = createContactShadowMesh(0.068, 0.068, 0.44);
      shadow.position.set(SLOT_XS[i], this.tableY + 0.0016, CUP_Z);
      this.propGroup.add(shadow);
      this.cupShadows.push(shadow);
    }

    // Start with the center cup raised so the player sees the golden shell clearly
    this.cups[this.winningCupIndex].position.y = this.cupRestY + LIFT_HEIGHT;
    this.updateShadowForCup(this.winningCupIndex);

    this.buildUI(context.uiContainer);
    this.refreshUI();

    sm.setLookModeLocked(true);
    context.setPeekHint(null);
    sm.setCameraTarget(
      new THREE.Vector3(0.0, 1.24, 0.46),
      new THREE.Vector3(0.0, 0.82, CUP_Z)
    );
    context.setStatus(
      L(
        'BLOOD CUPS — REMEMBER THE CENTER CUP! PRESS [SPACE] TO START!',
        'ÜÇ BARDAK — ORTADAKİ MERMİYİ AKLINDA TUT! BAŞLAMAK İÇİN [BOŞLUK] (SPACE) BAS!'
      )
    );

    window.addEventListener('keydown', this.onKeyDown);
    this.syncIsolatedState();
  }

  private buildUI(container: HTMLElement): void {
    this.uiEl = document.createElement('div');
    this.uiEl.className = 'mg-panel';

    this.startPromptEl = document.createElement('div');
    this.startPromptEl.className = 'mg-start-prompt';
    this.startPromptEl.textContent = L(
      'PRESS [SPACE] TO START',
      'BAŞLAMAK İÇİN [BOŞLUK] (SPACE) BAS'
    );

    const topRow = document.createElement('div');
    topRow.className = 'mg-row';

    this.statsBadgeEl = document.createElement('span');
    this.statsBadgeEl.className = 'mg-badge';

    const dotsWrap = document.createElement('div');
    dotsWrap.className = 'cups-round-dots';
    for (let i = 0; i < TOTAL_ROUNDS; i++) {
      const dot = document.createElement('span');
      dot.className = 'cups-dot';
      dot.textContent = `${i + 1}`;
      dotsWrap.appendChild(dot);
      this.roundDots.push(dot);
    }

    this.feedbackEl = document.createElement('span');
    this.feedbackEl.className = 'arm-feedback';

    topRow.append(this.statsBadgeEl, dotsWrap, this.feedbackEl);

    const btnRow = document.createElement('div');
    btnRow.className = 'mg-row';

    this.startBtn = document.createElement('button');
    this.startBtn.type = 'button';
    this.startBtn.className = 'vhs-btn vhs-btn-danger';
    this.startBtn.textContent = L('[START (SPACE)]', '[BAŞLA (BOŞLUK)]');
    this.startBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.beginDropCover();
    });
    btnRow.appendChild(this.startBtn);

    const slotLabels = [
      L('[1: LEFT CUP]', '[1: SOL BARDAK]'),
      L('[2: CENTER CUP]', '[2: ORTA BARDAK]'),
      L('[3: RIGHT CUP]', '[3: SAĞ BARDAK]'),
    ];
    for (let slot = 0; slot < 3; slot++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vhs-btn';
      btn.textContent = slotLabels[slot];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.phase !== 'picking' || this.ended) return;
        this.pickCup(this.slotToCup[slot]);
      });
      btnRow.appendChild(btn);
      this.pickBtns.push(btn);
    }

    this.uiEl.append(this.startPromptEl, topRow, btnRow);
    container.appendChild(this.uiEl);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat || this.ended) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (this.phase === 'waiting') {
        this.beginDropCover();
      }
      return;
    }

    if (this.phase !== 'picking') return;
    let slot = -1;
    if (e.code === 'Digit1' || e.code === 'Numpad1') slot = 0;
    else if (e.code === 'Digit2' || e.code === 'Numpad2') slot = 1;
    else if (e.code === 'Digit3' || e.code === 'Numpad3') slot = 2;

    if (slot >= 0) {
      e.preventDefault();
      this.pickCup(this.slotToCup[slot]);
    }
  };

  private beginDropCover(): void {
    if (!this.ctx || this.phase !== 'waiting' || this.ended) return;
    this.phase = 'drop_cover';
    this.phaseElapsed = 0;
    this.ctx.audio.playVHSClick();
    this.ctx.setStatus(
      L('EYES ON THE CUPS...', 'GÖZÜNÜ BARDAKLARDAN AYIRMA...')
    );
    this.refreshUI();
  }

  private buildShuffleQueue(round: number): ShuffleMove[] {
    if (!this.ctx) return [];
    const sharpness = this.ctx.ai.getSharpness(this.ctx.publicState);
    const aiSpeedMult = Math.max(0.84, 1 - sharpness * 0.12);

    const count = round === 1 ? 8 : round === 2 ? 11 : 14;
    const startDur = (round === 1 ? 0.36 : round === 2 ? 0.25 : 0.185) * aiSpeedMult;
    const endDur = (round === 1 ? 0.28 : round === 2 ? 0.19 : 0.145) * aiSpeedMult;

    const queue: ShuffleMove[] = [];
    let lastSignature = '';

    for (let i = 0; i < count; i++) {
      const k = count > 1 ? i / (count - 1) : 1;
      const duration = THREE.MathUtils.lerp(startDur, endDur, k);

      let kind: MoveKind = 'swap';
      if (round >= 2) {
        const roll = Math.random();
        if (roll < 0.22 && i < count - 1) kind = 'feint';
        else if (roll < 0.42) kind = 'cycle';
      }

      if (kind === 'cycle') {
        const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        queue.push({
          kind: 'cycle',
          slotA: 0,
          slotB: 2,
          dir,
          duration: duration * 1.18,
          elapsed: 0,
          arcZ: 0.082,
          soundFired: false,
        });
        lastSignature = '';
        continue;
      }

      // Pick 2 distinct slots (avoiding immediate identical swap repetition)
      let slotA = Math.floor(Math.random() * 3);
      let slotB = (slotA + 1 + Math.floor(Math.random() * 2)) % 3;
      if (slotA > slotB) [slotA, slotB] = [slotB, slotA];
      const sig = `${slotA}_${slotB}_${kind}`;
      if (sig === lastSignature && kind === 'swap') {
        slotA = (slotA + 1) % 3;
        slotB = (slotA + 1) % 3;
        if (slotA > slotB) [slotA, slotB] = [slotB, slotA];
      }
      lastSignature = `${slotA}_${slotB}_${kind}`;

      const wideSpan = slotB - slotA === 2;
      queue.push({
        kind,
        slotA,
        slotB,
        dir: Math.random() < 0.5 ? 1 : -1,
        duration: wideSpan ? duration * 1.12 : duration,
        elapsed: 0,
        arcZ: wideSpan ? 0.088 : 0.068,
        soundFired: false,
      });
    }

    return queue;
  }

  private getSlotOfCup(cupIndex: number): number {
    return this.slotToCup.indexOf(cupIndex);
  }

  private updateShadowForCup(cupIndex: number): void {
    const cup = this.cups[cupIndex];
    const shadow = this.cupShadows[cupIndex];
    if (!cup || !shadow) return;
    shadow.position.set(cup.position.x, this.tableY + 0.0016, cup.position.z);
    const liftFrac = THREE.MathUtils.clamp((cup.position.y - this.cupRestY) / LIFT_HEIGHT, 0, 1);
    if (shadow.material instanceof THREE.MeshBasicMaterial) {
      shadow.material.opacity = 0.44 * (1 - liftFrac * 0.72);
    }
  }

  private enterPickingPhase(): void {
    if (!this.ctx || this.ended) return;
    const sm = this.ctx.sceneManager;
    this.phase = 'picking';
    this.phaseElapsed = 0;
    this.pickTimeLeft = PICK_TIMEOUT_SEC;

    sm.kefil.setLeaning(false);
    sm.clearInteractables();
    for (let i = 0; i < this.cups.length; i++) {
      const cupIdx = i;
      sm.registerInteractable({
        id: `blood_cup_${cupIdx}`,
        object: this.cups[cupIdx],
        baseY: this.cupRestY,
        onClick: () => {
          this.pickCup(cupIdx);
        },
      });
    }

    this.ctx.setStatus(
      L(
        `ROUND ${this.round}/${TOTAL_ROUNDS} — PICK THE CUP! ([1][2][3] OR CLICK)`,
        `TUR ${this.round}/${TOTAL_ROUNDS} — DOĞRU BARDAĞI SEÇ! ([1][2][3] VEYA TIKLA)`
      )
    );
    this.syncIsolatedState();
    this.refreshUI();
  }

  private pickCup(cupIdx: number): void {
    if (!this.ctx || this.phase !== 'picking' || this.ended) return;
    const sm = this.ctx.sceneManager;
    sm.clearInteractables();

    this.pickedCupIndex = cupIdx;
    this.phase = 'reveal_pick';
    this.phaseElapsed = 0;
    this.revealedOtherCup = false;

    const correct = cupIdx === this.winningCupIndex;
    if (this.goldenShell) {
      const winSlot = this.getSlotOfCup(this.winningCupIndex);
      this.goldenShell.position.set(SLOT_XS[winSlot], this.tableY, CUP_Z);
      this.goldenShell.visible = true;
    }

    if (correct) {
      this.ctx.audio.playSkillCheckHit(true);
      this.setFeedback(
        this.round >= TOTAL_ROUNDS
          ? L('FOUND ALL 3!', 'ÜÇÜNÜ DE BULDUN!')
          : L(`ROUND ${this.round} CLEAR!`, `${this.round}. TUR TEMİZ!`),
        '#9be07a',
        0.9
      );
      this.ctx.setStatus(
        this.round >= TOTAL_ROUNDS
          ? L('SHARP EYES — YOU FOUND THE SHELL!', 'KESKİN GÖZLER — MERMİYİ BULDUN!')
          : L('CORRECT! WATCH CLOSELY — IT GETS FASTER!', 'DOĞRU! DİKKAT ET — DAHA HIZLANIYOR!')
      );
    } else {
      this.ctx.audio.playSkillCheckMiss();
      sm.postProcessing.triggerDamageGlitch(0.65);
      sm.triggerShake(0.032, 0.25);
      this.setFeedback(L('EMPTY CUP!', 'BOŞ BARDAK!'), '#ef5350', 1.1);
      this.ctx.sayKefil(
        L('Lost track already? Hand on the block.', 'Şimdiden mi kaybettin? Elini kütüğe uzat.'),
        2.1
      );
      this.ctx.setStatus(L('WRONG CUP — EMPTY!', 'YANLIŞ BARDAK — BOŞ ÇIKTI!'));
    }

    this.refreshUI();
  }

  private setFeedback(text: string, color: string, duration = 0.8): void {
    this.feedbackText = text;
    this.feedbackColor = color;
    this.feedbackTimer = duration;
  }

  private syncIsolatedState(): void {
    if (!this.ctx) return;
    this.ctx.publicState.activeTurn = 'player';
    this.ctx.publicState.miniGamePublic = {
      round: this.round,
      totalRounds: TOTAL_ROUNDS,
      phase: this.phase,
    };
    this.ctx.playerPrivateState.miniGamePrivate = {};
    this.ctx.aiPrivateState.miniGamePrivate = {};
  }

  private refreshUI(): void {
    if (!this.statsBadgeEl || !this.feedbackEl || !this.startPromptEl || !this.startBtn) return;

    this.startPromptEl.style.display = this.phase === 'waiting' ? 'inline-block' : 'none';
    this.startBtn.style.display = this.phase === 'waiting' ? 'inline-block' : 'none';

    for (let i = 0; i < this.pickBtns.length; i++) {
      this.pickBtns[i].style.display = this.phase === 'waiting' ? 'none' : 'inline-block';
      this.pickBtns[i].disabled = this.phase !== 'picking' || this.ended;
    }

    for (let i = 0; i < this.roundDots.length; i++) {
      const rNum = i + 1;
      const dot = this.roundDots[i];
      dot.classList.toggle('is-cleared', rNum < this.round);
      dot.classList.toggle('is-current', rNum === this.round);
    }

    if (this.phase === 'waiting') {
      this.statsBadgeEl.textContent = L(
        `WAITING FOR [SPACE]   |   ROUNDS: ${TOTAL_ROUNDS}`,
        `[BOŞLUK] BEKLENİYOR   |   TUR: 1/${TOTAL_ROUNDS}`
      );
      this.statsBadgeEl.classList.remove('is-cursed');
    } else if (this.phase === 'picking') {
      this.statsBadgeEl.textContent = L(
        `ROUND ${this.round}/${TOTAL_ROUNDS}   |   PICK: ${Math.max(0, this.pickTimeLeft).toFixed(1)}s`,
        `TUR ${this.round}/${TOTAL_ROUNDS}   |   SEÇİM: ${Math.max(0, this.pickTimeLeft).toFixed(1)}s`
      );
      this.statsBadgeEl.classList.toggle('is-cursed', this.pickTimeLeft <= 1.8);
    } else {
      this.statsBadgeEl.textContent = L(
        `ROUND ${this.round}/${TOTAL_ROUNDS}   |   TRACK THE SHELL`,
        `TUR ${this.round}/${TOTAL_ROUNDS}   |   MERMİYİ TAKİP ET`
      );
      this.statsBadgeEl.classList.remove('is-cursed');
    }

    if (this.feedbackTimer > 0 && this.feedbackText) {
      this.feedbackEl.textContent = this.feedbackText;
      this.feedbackEl.style.color = this.feedbackColor;
      this.feedbackEl.style.display = 'inline-block';
    } else {
      this.feedbackEl.style.display = 'none';
    }
  }

  private finishOutcome(winner: 'player' | 'kefil', reason: string): void {
    if (!this.ctx || this.ended) return;
    this.ended = true;
    this.phase = 'done';
    this.ctx.sceneManager.clearInteractables();
    this.refreshUI();

    const loser = winner === 'player' ? 'kefil' : 'player';
    const t = window.setTimeout(() => {
      if (!this.ctx) return;
      this.ctx.finishRound(loser, reason);
    }, 950);
    this.timers.push(t);
  }

  public update(dt: number, elapsed: number): void {
    if (!this.ctx || this.ended) return;
    const sm = this.ctx.sceneManager;

    if (this.feedbackTimer > 0) {
      this.feedbackTimer = Math.max(0, this.feedbackTimer - dt);
      if (this.feedbackTimer <= 0) {
        this.refreshUI();
      }
    }

    if (this.phase === 'waiting') {
      // Subtle idle bob on the raised center cup so player spots the golden shell clearly
      const winCup = this.cups[this.winningCupIndex];
      if (winCup) {
        winCup.position.y = this.cupRestY + LIFT_HEIGHT + Math.sin(elapsed * 3.0) * 0.005;
        this.updateShadowForCup(this.winningCupIndex);
      }
      return;
    }

    this.phaseElapsed += dt;

    if (this.phase === 'drop_cover') {
      const k = Math.min(1, this.phaseElapsed / 0.48);
      const drop = easeInExpo(k);
      const winCup = this.cups[this.winningCupIndex];
      if (winCup) {
        winCup.position.y = THREE.MathUtils.lerp(this.cupRestY + LIFT_HEIGHT, this.cupRestY, drop);
        this.updateShadowForCup(this.winningCupIndex);
      }

      if (k >= 1) {
        if (this.goldenShell) this.goldenShell.visible = false;
        this.ctx.audio.playCupSlam();
        sm.triggerShake(0.012, 0.09);
        sm.kefil.setLeaning(true);
        this.moveQueue = this.buildShuffleQueue(this.round);
        this.currentMove = this.moveQueue.shift() ?? null;
        this.phase = 'shuffling';
        this.phaseElapsed = 0;
        this.ctx.setStatus(
          L(
            `ROUND ${this.round}/${TOTAL_ROUNDS} — SHUFFLING CUPS...`,
            `TUR ${this.round}/${TOTAL_ROUNDS} — BARDAKLAR KARIŞIYOR...`
          )
        );
        this.refreshUI();
      }
      return;
    }

    if (this.phase === 'shuffling') {
      // Round 3 added tension: Kefil twitches and overhead lamp occasionally flickers
      if (this.round >= 3 && Math.random() < dt * 1.45) {
        sm.lamp.triggerImpactFlare(1.6, 0.14);
        sm.kefil.triggerTwitch();
      }

      if (!this.currentMove) {
        this.enterPickingPhase();
        return;
      }

      const m = this.currentMove;
      m.elapsed += dt;
      const k = Math.min(1, m.elapsed / m.duration);

      if (!m.soundFired) {
        m.soundFired = true;
        if (m.kind === 'feint') this.ctx.audio.playCupClink();
        else if (m.kind === 'cycle') this.ctx.audio.playCupShake();
        else this.ctx.audio.playCardSlide();
      }

      if (m.kind === 'cycle') {
        const ease = easeInOutCubic(k);
        // Right shift (dir = 1): 0->1, 1->2, 2->0; Left shift (dir = -1): 1->0, 2->1, 0->2
        for (let slot = 0; slot < 3; slot++) {
          const cupIdx = this.slotToCup[slot];
          const cup = this.cups[cupIdx];
          const nextSlot = m.dir === 1 ? (slot + 1) % 3 : (slot + 2) % 3;
          const x = THREE.MathUtils.lerp(SLOT_XS[slot], SLOT_XS[nextSlot], ease);
          const wrapLong = Math.abs(nextSlot - slot) === 2;
          const arcSign = wrapLong ? -1 : 1;
          const z = CUP_Z + arcSign * Math.sin(k * Math.PI) * m.arcZ;
          cup.position.set(x, this.cupRestY, z);
          this.updateShadowForCup(cupIdx);
        }

        if (k >= 1) {
          if (m.dir === 1) {
            this.slotToCup = [this.slotToCup[2], this.slotToCup[0], this.slotToCup[1]];
          } else {
            this.slotToCup = [this.slotToCup[1], this.slotToCup[2], this.slotToCup[0]];
          }
          for (let s = 0; s < 3; s++) {
            const c = this.cups[this.slotToCup[s]];
            c.position.set(SLOT_XS[s], this.cupRestY, CUP_Z);
            this.updateShadowForCup(this.slotToCup[s]);
          }
          this.currentMove = this.moveQueue.shift() ?? null;
        }
        return;
      }

      const cupAIdx = this.slotToCup[m.slotA];
      const cupBIdx = this.slotToCup[m.slotB];
      const cupA = this.cups[cupAIdx];
      const cupB = this.cups[cupBIdx];
      const xA = SLOT_XS[m.slotA];
      const xB = SLOT_XS[m.slotB];

      if (m.kind === 'feint') {
        // Fake-out: dart 44% across arc then snap straight back without swapping!
        const outPhase = k < 0.5 ? easeOutCubic(k / 0.5) : 1 - easeInOutCubic((k - 0.5) / 0.5);
        const reach = outPhase * 0.44;
        cupA.position.set(
          THREE.MathUtils.lerp(xA, xB, reach),
          this.cupRestY,
          CUP_Z + m.dir * Math.sin(reach * Math.PI) * m.arcZ
        );
        cupB.position.set(
          THREE.MathUtils.lerp(xB, xA, reach),
          this.cupRestY,
          CUP_Z - m.dir * Math.sin(reach * Math.PI) * m.arcZ
        );
        this.updateShadowForCup(cupAIdx);
        this.updateShadowForCup(cupBIdx);

        if (k >= 1) {
          cupA.position.set(xA, this.cupRestY, CUP_Z);
          cupB.position.set(xB, this.cupRestY, CUP_Z);
          this.updateShadowForCup(cupAIdx);
          this.updateShadowForCup(cupBIdx);
          this.currentMove = this.moveQueue.shift() ?? null;
        }
        return;
      }

      // Standard curved 2-cup swap
      const ease = easeInOutCubic(k);
      cupA.position.set(
        THREE.MathUtils.lerp(xA, xB, ease),
        this.cupRestY,
        CUP_Z + m.dir * Math.sin(k * Math.PI) * m.arcZ
      );
      cupB.position.set(
        THREE.MathUtils.lerp(xB, xA, ease),
        this.cupRestY,
        CUP_Z - m.dir * Math.sin(k * Math.PI) * m.arcZ
      );
      this.updateShadowForCup(cupAIdx);
      this.updateShadowForCup(cupBIdx);

      if (k >= 1) {
        this.slotToCup[m.slotA] = cupBIdx;
        this.slotToCup[m.slotB] = cupAIdx;
        cupA.position.set(xB, this.cupRestY, CUP_Z);
        cupB.position.set(xA, this.cupRestY, CUP_Z);
        this.updateShadowForCup(cupAIdx);
        this.updateShadowForCup(cupBIdx);
        this.currentMove = this.moveQueue.shift() ?? null;
      }
      return;
    }

    if (this.phase === 'picking') {
      // Keep shadows matched if hover lifts a cup slightly
      for (let i = 0; i < this.cups.length; i++) {
        this.updateShadowForCup(i);
      }

      this.pickTimeLeft -= dt;
      this.refreshUI();
      if (this.pickTimeLeft <= 0) {
        this.pickTimeLeft = 0;
        // Out of time -> force pick a wrong cup
        const wrongSlot = [0, 1, 2].find((s) => this.slotToCup[s] !== this.winningCupIndex) ?? 0;
        this.pickCup(this.slotToCup[wrongSlot]);
      }
      return;
    }

    if (this.phase === 'reveal_pick') {
      const k = Math.min(1, this.phaseElapsed / 0.42);
      const lift = easeOutBack(k, 1.05);
      const pickedCup = this.cups[this.pickedCupIndex];
      if (pickedCup) {
        pickedCup.position.y = THREE.MathUtils.lerp(
          this.cupRestY,
          this.cupRestY + LIFT_HEIGHT,
          lift
        );
        this.updateShadowForCup(this.pickedCupIndex);
      }

      const correct = this.pickedCupIndex === this.winningCupIndex;
      if (!correct && this.phaseElapsed >= 0.32) {
        if (!this.revealedOtherCup) {
          this.revealedOtherCup = true;
          this.ctx.audio.playCupClink();
        }
        const ok = Math.min(1, (this.phaseElapsed - 0.32) / 0.38);
        const winCup = this.cups[this.winningCupIndex];
        if (winCup) {
          winCup.position.y = THREE.MathUtils.lerp(
            this.cupRestY,
            this.cupRestY + LIFT_HEIGHT,
            easeOutBack(ok, 1.05)
          );
          this.updateShadowForCup(this.winningCupIndex);
        }
      }

      if (correct && this.phaseElapsed >= 1.15) {
        if (this.round >= TOTAL_ROUNDS) {
          this.ctx.sayKefil(
            L('Sharp eyes... even under my lamp.', 'Gözlerin keskinmiş... ışığıma rağmen takip ettin.'),
            2.1
          );
          this.finishOutcome('player', L('FOUND THE SHELL IN BLOOD CUPS!', 'ÜÇ BARDAKTA MERMİYİ BULDUN!'));
        } else {
          this.round++;
          this.phase = 'drop_cover';
          this.phaseElapsed = 0;
          this.refreshUI();
        }
        return;
      }

      if (!correct && this.phaseElapsed >= 1.25) {
        this.finishOutcome('kefil', L('PICKED AN EMPTY CUP!', 'ÜÇ BARDAKTA YANILDI!'));
      }
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers.length = 0;
    this.cups.length = 0;
    this.cupShadows.length = 0;
    this.roundDots.length = 0;
    this.pickBtns.length = 0;

    if (this.ctx) {
      const sm = this.ctx.sceneManager;
      sm.clearInteractables();
      sm.kefil.setLeaning(false);
      sm.resetCameraTarget();
    }
    if (this.propGroup && this.ctx) {
      this.ctx.sceneManager.scene.remove(this.propGroup);
      disposeObject3D(this.propGroup);
      this.propGroup = null;
    }
    this.goldenShell = null;
    this.startPromptEl = null;
    this.statsBadgeEl = null;
    this.feedbackEl = null;
    this.startBtn = null;
    this.uiEl?.remove();
    this.uiEl = null;
    this.ctx = null;
  }
}
