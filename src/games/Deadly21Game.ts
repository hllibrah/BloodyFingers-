import * as THREE from 'three';
import { L } from '../core/i18n';
import type { IMiniGame, MiniGameContext, Side } from '../core/types';
import { easeOutCubic } from '../scene/GeometryUtils';
import {
  createCardBackTexture,
  createCardFrontTexture,
  createCardMesh,
  disposeObject3D,
} from './MiniGameProps';

interface FlyingCard {
  mesh: THREE.Mesh;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startRotX: number;
  endRotX: number;
  elapsed: number;
  duration: number;
  onArrive: () => void;
}

export class Deadly21Game implements IMiniGame {
  public readonly id = 'deadly_21';
  public get nameTr(): string {
    return L('DEADLY 21 (BLOOD BLACKJACK)', 'ÖLÜMCÜL 21 (KANLI BLACKJACK)');
  }
  public get wheelLabelTr(): string {
    return L('DEADLY 21', 'ÖLÜMCÜL 21');
  }
  public get ruleSummaryTr(): [string, string] {
    return [
      L(
        'Press [S] to read your cards, [W] to look at the table; get closest to 21 without busting.',
        "[S] ile elindeki kartları oku, [W] ile masaya dön; 21'i geçmeden en yakını yap."
      ),
      L(
        'First card is hidden; click the deck or buttons to "HIT" or "STAND".',
        'İlk kart gizlidir; masadaki desteye tıklayıp "KART ÇEK" veya "KAL" seç.'
      ),
    ];
  }

  private ctx: MiniGameContext | null = null;
  private propGroup: THREE.Group | null = null;
  private playerHandGroup: THREE.Group | null = null;
  private tablePropsGroup: THREE.Group | null = null;
  private uiEl: HTMLElement | null = null;
  private infoEl: HTMLElement | null = null;
  private hitBtn: HTMLButtonElement | null = null;
  private standBtn: HTMLButtonElement | null = null;
  private readonly timers: number[] = [];

  private deck: number[] = [];
  private playerCards: number[] = [];
  private kefilCards: number[] = [];
  private playerStood = false;
  private kefilStood = false;
  private turn: Side = 'player';
  private revealAll = false;
  private busy = true;

  private backTex: THREE.CanvasTexture | null = null;
  private readonly numTextures = new Map<number, THREE.CanvasTexture>();
  private readonly flyingCards: FlyingCard[] = [];
  private readonly deckPos = new THREE.Vector3();
  private tableSurfaceY = 0.78;

  public setup(context: MiniGameContext): void {
    this.ctx = context;
    this.flyingCards.length = 0;

    this.backTex = createCardBackTexture();
    const valLabel = L('VALUE', 'DEĞER');
    for (let v = 1; v <= 11; v++) {
      this.numTextures.set(
        v,
        createCardFrontTexture(String(v), valLabel, v >= 10 ? '#8c0808' : '#1b1713', false)
      );
    }

    const tableY = context.sceneManager.room.tableSurfaceY;
    this.tableSurfaceY = tableY;
    this.deckPos.set(-0.46, tableY + 0.0025, -0.06);

    this.propGroup = new THREE.Group();
    this.playerHandGroup = new THREE.Group();
    this.tablePropsGroup = new THREE.Group();
    this.playerHandGroup.position.set(0, tableY + 0.03, 0.45);
    this.playerHandGroup.rotation.x = 0.34;
    this.propGroup.add(this.playerHandGroup, this.tablePropsGroup);
    context.sceneManager.scene.add(this.propGroup);

    this.buildUI(context.uiContainer);
    this.dealFreshRound();
  }

  private dealFreshRound(): void {
    if (!this.ctx) return;
    this.deck = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    for (let i = this.deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]];
    }

    const pInit = [this.deck.pop()!, this.deck.pop()!];
    const kInit = [this.deck.pop()!, this.deck.pop()!];
    this.playerCards = [];
    this.kefilCards = [];
    this.playerStood = false;
    this.kefilStood = false;
    this.turn = 'player';
    this.revealAll = false;
    this.busy = true;

    this.ctx.sceneManager.setLookModeLocked(true);
    this.ctx.setPeekHint(null);
    this.rebuildTable();
    this.refreshUI();
    this.ctx.setStatus(L('DEALING CARDS FROM THE DECK...', 'DESTEDEN KARTLAR DAĞITILIYOR...'));

    const sequence: Array<{ to: Side; val: number; faceDown: boolean; destX: number }> = [
      { to: 'player', val: pInit[0], faceDown: false, destX: -0.07 },
      { to: 'kefil', val: kInit[0], faceDown: true, destX: -0.075 },
      { to: 'player', val: pInit[1], faceDown: false, destX: 0.07 },
      { to: 'kefil', val: kInit[1], faceDown: false, destX: 0.075 },
    ];

    let arrivedCount = 0;

    sequence.forEach((step, idx) => {
      const t = window.setTimeout(() => {
        if (!this.ctx || !this.propGroup || !this.backTex) return;
        this.ctx.audio.playCardSlide();
        const flyer = createCardMesh(this.numTextures.get(step.val)!, this.backTex);
        const endPos =
          step.to === 'player'
            ? new THREE.Vector3(step.destX, this.tableSurfaceY + 0.035, 0.44)
            : new THREE.Vector3(step.destX, this.tableSurfaceY + 0.005, -0.22);
        const endRotX = step.to === 'player' ? 0.34 : step.faceDown ? Math.PI : 0.24;
        this.propGroup.add(flyer);
        this.flyingCards.push({
          mesh: flyer,
          startPos: this.deckPos.clone().add(new THREE.Vector3(0, 0.02, 0)),
          endPos,
          startRotX: Math.PI,
          endRotX,
          elapsed: 0,
          duration: 0.24,
          onArrive: () => {
            if (step.to === 'player') this.playerCards.push(step.val);
            else this.kefilCards.push(step.val);
            this.syncIsolatedState();
            this.rebuildTable();
            this.refreshUI();

            arrivedCount++;
            if (arrivedCount === sequence.length && this.ctx) {
              this.busy = false;
              this.ctx.sceneManager.setLookModeLocked(false);
              this.ctx.setPeekHint(L('CHECK HAND', 'ELİNE BAK'));
              this.rebuildTable();
              this.refreshUI();
              this.ctx.setStatus(
                L(
                  'YOUR TURN — PRESS [S] TO CHECK CARDS, THEN HIT OR STAND',
                  'SIRAN SENDE — [S] İLE KARTLARINA BAK, KART ÇEK VEYA KAL'
                )
              );
            }
          },
        });
      }, idx * 240);
      this.timers.push(t);
    });
  }

  private sumCards(cards: number[]): number {
    return cards.reduce((a, b) => a + b, 0);
  }

  private syncIsolatedState(): void {
    if (!this.ctx) return;
    this.ctx.publicState.activeTurn = this.turn;
    this.ctx.publicState.miniGamePublic = {
      playerVisible: this.playerCards.slice(1),
      kefilVisible: this.kefilCards.slice(1),
      playerCardCount: this.playerCards.length,
      kefilCardCount: this.kefilCards.length,
      playerStood: this.playerStood,
      kefilStood: this.kefilStood,
      deckRemaining: this.deck.length,
    };
    this.ctx.playerPrivateState.miniGamePrivate = {
      holeCard: this.playerCards[0] ?? 0,
    };
    this.ctx.aiPrivateState.miniGamePrivate = {
      holeCard: this.kefilCards[0] ?? 0,
    };
  }

  private buildUI(container: HTMLElement): void {
    this.uiEl = document.createElement('div');
    this.uiEl.className = 'mg-panel';

    this.infoEl = document.createElement('div');
    this.infoEl.className = 'mg-row';

    const btnRow = document.createElement('div');
    btnRow.className = 'mg-row';

    this.hitBtn = document.createElement('button');
    this.hitBtn.type = 'button';
    this.hitBtn.className = 'vhs-btn';
    this.hitBtn.textContent = L('[HIT]', '[KART ÇEK]');
    this.hitBtn.addEventListener('click', () => this.onPlayerHit());

    this.standBtn = document.createElement('button');
    this.standBtn.type = 'button';
    this.standBtn.className = 'vhs-btn vhs-btn-danger';
    this.standBtn.textContent = L('[STAND]', '[KAL]');
    this.standBtn.addEventListener('click', () => this.onPlayerStand());

    btnRow.append(this.hitBtn, this.standBtn);
    this.uiEl.append(this.infoEl, btnRow);
    container.appendChild(this.uiEl);
  }

  private clearGroup(g: THREE.Group | null): void {
    if (!g) return;
    while (g.children.length > 0) {
      const child = g.children[0];
      g.remove(child);
      disposeObject3D(child);
    }
  }

  private rebuildTable(): void {
    if (!this.ctx || !this.playerHandGroup || !this.tablePropsGroup || !this.backTex) return;
    this.ctx.sceneManager.clearInteractables();
    this.clearGroup(this.playerHandGroup);
    this.clearGroup(this.tablePropsGroup);

    // 1. Draw deck stack at left-mid table (clickable on player turn!)
    if (this.deck.length > 0) {
      const deckGroup = new THREE.Group();
      deckGroup.position.copy(this.deckPos);
      const layers = Math.min(4, this.deck.length);
      for (let i = 0; i < layers; i++) {
        const card = createCardMesh(this.numTextures.get(1)!, this.backTex);
        card.position.y = i * 0.0055;
        card.rotation.x = Math.PI;
        deckGroup.add(card);
      }
      this.tablePropsGroup.add(deckGroup);

      if (this.turn === 'player' && !this.busy && !this.revealAll) {
        this.ctx.sceneManager.registerInteractable({
          id: 'deadly21_deck',
          object: deckGroup,
          baseY: deckGroup.position.y,
          onClick: () => this.onPlayerHit(),
        });
      }
    }

    // 2. Player's cards inside playerHandGroup (y = i * 0.006 prevents Z-fighting!)
    const pCount = this.playerCards.length;
    for (let i = 0; i < pCount; i++) {
      const val = this.playerCards[i];
      const mesh = createCardMesh(this.numTextures.get(val)!, this.backTex);
      const offset = i - (pCount - 1) / 2;
      mesh.position.set(offset * 0.138, i * 0.006, Math.abs(offset) * 0.01);
      mesh.rotation.y = -offset * 0.07;
      this.playerHandGroup.add(mesh);

      this.ctx.sceneManager.registerInteractable({
        id: `deadly21_pcard_${i}`,
        object: mesh,
        baseY: mesh.position.y,
        onClick: () => this.ctx?.sceneManager.toggleLookMode(),
      });
    }

    // 3. Kefil's cards on the mid-back table (index 0 face-down until showdown!)
    const kCount = this.kefilCards.length;
    for (let i = 0; i < kCount; i++) {
      const val = this.kefilCards[i];
      const mesh = createCardMesh(this.numTextures.get(val)!, this.backTex);
      const offset = i - (kCount - 1) / 2;
      if (i === 0 && !this.revealAll) {
        mesh.position.set(offset * 0.145, this.tableSurfaceY + 0.0025, -0.22);
        mesh.rotation.x = Math.PI;
      } else {
        mesh.position.set(offset * 0.145, this.tableSurfaceY + 0.024, -0.22);
        mesh.rotation.x = 0.24;
      }
      this.tablePropsGroup.add(mesh);
    }
  }

  private refreshUI(): void {
    if (!this.infoEl || !this.hitBtn || !this.standBtn) return;
    const pSum = this.sumCards(this.playerCards);
    const kShown = this.revealAll
      ? `${this.kefilCards.join(' + ')} = ${this.sumCards(this.kefilCards)}`
      : `? + ${this.kefilCards.slice(1).join(' + ') || '...'}`;

    this.infoEl.innerHTML = L(
      `
      <span class="mg-badge">GUARANTOR SHOWING: ${kShown}</span>
      <span class="mg-label">DECK: ${this.deck.length}</span>
    `,
      `
      <span class="mg-badge">KEFİL AÇIK: ${kShown}</span>
      <span class="mg-label">DESTE: ${this.deck.length}</span>
    `
    );

    const canAct = this.turn === 'player' && !this.busy && !this.revealAll;
    this.hitBtn.disabled = !canAct || this.playerStood || pSum >= 21 || this.deck.length === 0;
    this.standBtn.disabled = !canAct || this.playerStood;
  }

  private animateDrawCard(to: Side, val: number, onDone: () => void): void {
    if (!this.propGroup || !this.backTex) {
      onDone();
      return;
    }
    const flyer = createCardMesh(this.numTextures.get(val)!, this.backTex);
    const endPos =
      to === 'player'
        ? new THREE.Vector3(0.09, this.tableSurfaceY + 0.06, 0.45)
        : new THREE.Vector3(0.14, this.tableSurfaceY + 0.024, -0.22);
    const endRotX = to === 'player' ? 0.34 : 0.24;
    this.propGroup.add(flyer);
    this.flyingCards.push({
      mesh: flyer,
      startPos: this.deckPos.clone().add(new THREE.Vector3(0, 0.02, 0)),
      endPos,
      startRotX: Math.PI,
      endRotX,
      elapsed: 0,
      duration: 0.26,
      onArrive: onDone,
    });
  }

  private onPlayerHit(): void {
    if (!this.ctx || this.turn !== 'player' || this.busy || this.revealAll) return;
    if (this.deck.length === 0 || this.playerStood) return;

    this.busy = true;
    this.refreshUI();
    this.ctx.audio.playCardSlide();
    const drawn = this.deck.pop()!;

    this.animateDrawCard('player', drawn, () => {
      if (!this.ctx) return;
      this.playerCards.push(drawn);
      const total = this.sumCards(this.playerCards);

      if (total > 21) {
        this.playerStood = true;
        this.ctx.setStatus(
          L(
            `DREW [${drawn}] — TOTAL ${total} (BUSTED OVER 21!)`,
            `KART [${drawn}] ÇEKTİN — TOPLAM ${total} (21'İ GEÇTİN!)`
          )
        );
      } else if (total === 21) {
        this.playerStood = true;
        this.ctx.setStatus(
          L(`DREW [${drawn}] — EXACTLY 21!`, `KART [${drawn}] ÇEKTİN — TAM 21!`)
        );
      } else {
        this.ctx.setStatus(
          L(
            `DREW [${drawn}] — PRESS [S] TO CHECK HAND`,
            `KART [${drawn}] ÇEKTİN — [S] İLE ELİNE BAK`
          )
        );
      }

      this.syncIsolatedState();
      this.rebuildTable();
      this.refreshUI();
      this.advanceTurnAfterAction();
    });
  }

  private onPlayerStand(): void {
    if (!this.ctx || this.turn !== 'player' || this.busy || this.revealAll) return;
    this.busy = true;
    this.playerStood = true;
    this.ctx.sceneManager.setLookMode('opponent');
    this.ctx.audio.playVHSClick();
    this.ctx.setStatus(L('YOU CHOSE TO STAND.', 'KALMAYA KARAR VERDİN.'));
    this.syncIsolatedState();
    this.rebuildTable();
    this.refreshUI();
    this.advanceTurnAfterAction();
  }

  private advanceTurnAfterAction(): void {
    const t = window.setTimeout(() => {
      if (!this.ctx) return;

      if ((this.playerStood && this.kefilStood) || this.deck.length === 0) {
        this.resolveShowdown();
        return;
      }

      if (this.turn === 'player') {
        if (!this.kefilStood) {
          this.turn = 'kefil';
          this.busy = false;
          this.rebuildTable();
          this.refreshUI();
          this.scheduleKefilTurn();
        } else {
          this.busy = false;
          this.rebuildTable();
          this.refreshUI();
        }
      } else {
        if (!this.playerStood) {
          this.turn = 'player';
          this.busy = false;
          this.rebuildTable();
          this.refreshUI();
          this.ctx.setStatus(
            L('YOUR TURN — HIT OR STAND', 'SIRAN SENDE — KART ÇEK VEYA KAL')
          );
        } else {
          this.busy = false;
          this.scheduleKefilTurn();
        }
      }
    }, 850);
    this.timers.push(t);
  }

  private scheduleKefilTurn(): void {
    if (!this.ctx || this.kefilStood) return;
    this.ctx.setStatus(L('GUARANTOR IS CHECKING HIS HAND...', 'KEFİL KARTLARINA BAKIYOR...'));

    const t = window.setTimeout(() => {
      if (!this.ctx || this.turn !== 'kefil' || this.revealAll) return;
      this.busy = true;

      // Strictly isolated AI calculation: only reads publicState + aiPrivateState
      const hole = Number(this.ctx.aiPrivateState.miniGamePrivate.holeCard ?? 0);
      const kefilVisible = (this.ctx.publicState.miniGamePublic.kefilVisible as number[]) ?? [];
      const playerVisible = (this.ctx.publicState.miniGamePublic.playerVisible as number[]) ?? [];
      const aiTotal = hole + kefilVisible.reduce((a, b) => a + b, 0);

      const seenByAI = new Set<number>([hole, ...kefilVisible, ...playerVisible]);
      const unseen: number[] = [];
      for (let v = 1; v <= 11; v++) {
        if (!seenByAI.has(v)) unseen.push(v);
      }

      const safeDraws = unseen.filter((v) => aiTotal + v <= 21).length;
      const safeProb = unseen.length > 0 ? safeDraws / unseen.length : 0;

      const avgUnseen =
        unseen.length > 0 ? unseen.reduce((a, b) => a + b, 0) / unseen.length : 6;
      const playerVisibleSum = playerVisible.reduce((a, b) => a + b, 0);
      const estPlayerTotal = playerVisibleSum + avgUnseen;

      const shouldHit = this.ctx.ai.decideDeadly21Hit(
        this.ctx.publicState,
        this.ctx.aiPrivateState,
        aiTotal,
        safeProb,
        estPlayerTotal,
        this.playerStood,
        playerVisibleSum
      );

      if (shouldHit && this.deck.length > 0) {
        const drawn = this.deck.pop()!;
        this.ctx.audio.playCardSlide();
        this.animateDrawCard('kefil', drawn, () => {
          if (!this.ctx) return;
          this.kefilCards.push(drawn);
          const newSum = this.sumCards(this.kefilCards);
          if (newSum >= 21) {
            this.kefilStood = true;
          }
          this.ctx.setStatus(
            L(`GUARANTOR DREW: [${drawn}]`, `KEFİL KART ÇEKTİ: [${drawn}]`)
          );
          this.syncIsolatedState();
          this.rebuildTable();
          this.refreshUI();
          this.advanceTurnAfterAction();
        });
      } else {
        this.kefilStood = true;
        this.ctx.audio.playVHSClick();
        this.ctx.setStatus(L('GUARANTOR CHOSE TO STAND.', 'KEFİL KALMAYA KARAR VERDİ.'));
        this.syncIsolatedState();
        this.rebuildTable();
        this.refreshUI();
        this.advanceTurnAfterAction();
      }
    }, 1000);
    this.timers.push(t);
  }

  private resolveShowdown(): void {
    if (!this.ctx) return;
    this.revealAll = true;
    this.busy = true;
    this.ctx.sceneManager.setLookMode('opponent');
    this.ctx.audio.playCardSlide();
    this.rebuildTable();
    this.refreshUI();

    const pSum = this.sumCards(this.playerCards);
    const kSum = this.sumCards(this.kefilCards);

    if (pSum === kSum) {
      this.ctx.sayKefil(
        L(`Both at ${pSum}. Re-dealing.`, `İkimiz de ${pSum}. Yeniden dağıtılıyor.`),
        2.4
      );
      this.ctx.setStatus(
        L(
          `DRAW (${pSum} - ${kSum}) — RE-DEALING...`,
          `BERABERE (${pSum} - ${kSum}) — YENİDEN DAĞITILIYOR...`
        )
      );
      const t = window.setTimeout(() => {
        this.dealFreshRound();
      }, 1900);
      this.timers.push(t);
      return;
    }

    let loser: Side;
    if (pSum <= 21 && kSum <= 21) {
      loser = pSum > kSum ? 'kefil' : 'player';
    } else if (pSum > 21 && kSum > 21) {
      loser = pSum < kSum ? 'kefil' : 'player';
    } else {
      loser = pSum > 21 ? 'player' : 'kefil';
    }

    this.ctx.setStatus(
      L(
        `CARDS REVEALED! YOU: ${pSum} | GUARANTOR: ${kSum}`,
        `KARTLAR AÇILDI! SEN: ${pSum} | KEFİL: ${kSum}`
      )
    );
    const t = window.setTimeout(() => {
      if (!this.ctx) return;
      this.ctx.finishRound(
        loser,
        loser === 'player'
          ? L(
              `LOST DEADLY 21 (YOU: ${pSum} vs GUARANTOR: ${kSum})`,
              `ÖLÜMCÜL 21 KAYBI (SEN: ${pSum} vs KEFİL: ${kSum})`
            )
          : L(
              `GUARANTOR LOST (YOU: ${pSum} vs GUARANTOR: ${kSum})`,
              `KEFİL KAYBETTİ (SEN: ${pSum} vs KEFİL: ${kSum})`
            )
      );
    }, 2100);
    this.timers.push(t);
  }

  public update(dt: number): void {
    for (let i = this.flyingCards.length - 1; i >= 0; i--) {
      const f = this.flyingCards[i];
      f.elapsed += dt;
      const k = Math.min(1, f.elapsed / f.duration);
      const ease = easeOutCubic(k);
      f.mesh.position.lerpVectors(f.startPos, f.endPos, ease);
      f.mesh.position.y += Math.sin(k * Math.PI) * 0.08;
      f.mesh.rotation.x = THREE.MathUtils.lerp(f.startRotX, f.endRotX, ease);
      if (k >= 1) {
        this.propGroup?.remove(f.mesh);
        disposeObject3D(f.mesh);
        this.flyingCards.splice(i, 1);
        f.onArrive();
      }
    }

    // Smoothly lift & tilt player's 3D cards into reading view when looking down
    if (this.ctx && this.playerHandGroup) {
      const f = this.ctx.sceneManager.getLookDownFactor();
      this.playerHandGroup.position.set(
        0,
        THREE.MathUtils.lerp(this.tableSurfaceY + 0.03, 1.05, f),
        THREE.MathUtils.lerp(0.45, 0.56, f)
      );
      this.playerHandGroup.rotation.x = THREE.MathUtils.lerp(0.34, 0.92, f);
    }
  }

  public dispose(): void {
    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers.length = 0;
    this.flyingCards.length = 0;

    if (this.ctx) {
      this.ctx.sceneManager.clearInteractables();
      this.ctx.setPeekHint(null);
      this.ctx.sceneManager.setLookModeLocked(true);
    }
    if (this.propGroup && this.ctx) {
      this.ctx.sceneManager.scene.remove(this.propGroup);
      disposeObject3D(this.propGroup);
      this.propGroup = null;
    }
    this.backTex?.dispose();
    this.backTex = null;
    for (const tex of this.numTextures.values()) {
      tex.dispose();
    }
    this.numTextures.clear();
    this.uiEl?.remove();
    this.uiEl = null;
    this.ctx = null;
  }
}
