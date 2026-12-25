import type { AIPrivateState, PublicState } from './types';

export interface AISituationReport {
  stanceTr: string;
  bluffChance: number;
  aggression: number;
  reasoningTr: string;
}

/**
 * Strictly data-isolated AI opponent ("Kefil").
 * Only ever receives (PublicState, AIPrivateState).
 * Never imports, reads, or receives PlayerPrivateState.
 */
export class AIController {
  private baseBluffRate = 0.28;
  private baseRiskTolerance = 0.5;
  private callSuspicion = 0.32;

  // Public match memory (strictly from revealed board outcomes, never private player state)
  private playerBluffShowdowns = 0;
  private playerBluffLies = 0;
  private playerBottlePickCounts: [number, number, number] = [0, 0, 0];

  constructor() {
    this.resetPersonality();
  }

  public resetPersonality(): void {
    this.baseBluffRate = 0.22 + Math.random() * 0.16;
    this.baseRiskTolerance = 0.38 + Math.random() * 0.26;
    this.callSuspicion = 0.25 + Math.random() * 0.16;
    this.playerBluffShowdowns = 0;
    this.playerBluffLies = 0;
    this.playerBottlePickCounts = [0, 0, 0];
  }

  /**
   * Tactical sharpness [0.18..1.0] grows as Kefil loses fingers and learns across rounds.
   */
  public getSharpness(publicState: Readonly<PublicState>): number {
    const kefilCount = publicState.kefilFingers.filter(Boolean).length;
    const kefilLost = Math.max(0, 5 - kefilCount);
    const roundBonus = Math.min(0.20, Math.max(0, publicState.roundNumber - 1) * 0.04);
    return Math.max(0.18, Math.min(1.0, 0.18 + kefilLost * 0.21 + roundBonus));
  }

  public recordPublicBluffOutcome(playerWasLying: boolean): void {
    this.playerBluffShowdowns++;
    if (playerWasLying) {
      this.playerBluffLies++;
    }
  }

  public recordPublicBottlePick(slotIndex: number): void {
    if (slotIndex >= 0 && slotIndex < 3) {
      this.playerBottlePickCounts[slotIndex]++;
    }
  }

  private getDesperationModifier(publicState: Readonly<PublicState>): number {
    const kefilCount = publicState.kefilFingers.filter(Boolean).length;
    const playerCount = publicState.playerFingers.filter(Boolean).length;
    // Higher when Kefil is behind on fingers; lower when comfortably ahead
    return (playerCount - kefilCount) * 0.08 + (kefilCount <= 2 ? 0.12 : 0);
  }

  /**
   * Decides whether Kefil tells the truth or bluffs given only public state + his own private state.
   */
  public decideBluffOrTruth(
    publicState: Readonly<PublicState>,
    _aiPrivate: Readonly<AIPrivateState>,
    handStrength01: number
  ): boolean {
    const sharpness = this.getSharpness(publicState);
    const desperation = this.getDesperationModifier(publicState);
    const weaknessFactor = 1 - Math.max(0, Math.min(1, handStrength01));

    // At higher sharpness, Kefil plays strong hands honestly instead of bluffing needlessly
    const strongHandDiscipline = handStrength01 >= 0.6 ? sharpness * 0.22 : 0;
    const bluffProb = Math.max(
      0.06,
      Math.min(
        0.78,
        this.baseBluffRate + weaknessFactor * (0.22 + sharpness * 0.12) + desperation * 0.45 - strongHandDiscipline
      )
    );
    return Math.random() < bluffProb;
  }

  /**
   * Decides whether Kefil challenges an opponent's claim as a lie/bluff.
   * Uses the observable probability of the claim given ONLY public board info & AI's own private hand/dice.
   */
  public decideCallBluff(
    publicState: Readonly<PublicState>,
    _aiPrivate: Readonly<AIPrivateState>,
    estimatedClaimProbability01: number
  ): boolean {
    const p = Math.max(0, Math.min(1, estimatedClaimProbability01));
    if (p >= 0.99) return false;
    if (p <= 0.01) return true;

    const sharpness = this.getSharpness(publicState);
    const desperation = Math.max(0, this.getDesperationModifier(publicState));
    const recentBluffsObserved = publicState.log.filter((entry) =>
      entry.includes('BLÖF_YAKALANDI')
    ).length;
    const suspicionBoost = Math.min(0.12, recentBluffsObserved * 0.04);

    // Empirical bluff rate from previously revealed showdowns, weighted by sharpness
    let reputationShift = 0;
    if (this.playerBluffShowdowns >= 1) {
      const empLieRate = this.playerBluffLies / this.playerBluffShowdowns;
      if (empLieRate > 0.35) {
        reputationShift = Math.min(0.18, (empLieRate - 0.35) * 0.42) * sharpness;
      } else if (this.playerBluffLies === 0 && this.playerBluffShowdowns >= 2) {
        reputationShift = -0.10 * sharpness;
      }
    }

    const noiseWeight = 1 - sharpness * 0.55;
    const exponent = 1.75 + sharpness * 0.45;
    const raw =
      Math.pow(1 - p, exponent) * 0.88 +
      (this.callSuspicion - 0.25) * 0.25 * noiseWeight +
      desperation * 0.16 +
      suspicionBoost +
      reputationShift;

    const callProb = Math.max(0.03, Math.min(0.95, raw));
    return Math.random() < callProb;
  }

  /**
   * Russian Roulette target decision: positive-EV self-shot when blanks outnumber live rounds.
   */
  public decideRouletteShootSelf(
    publicState: Readonly<PublicState>,
    _aiPrivate: Readonly<AIPrivateState>,
    chambersLeft: number,
    liveLeft: number
  ): boolean {
    const blankLeft = Math.max(0, chambersLeft - liveLeft);
    if (liveLeft <= 0) return true;
    if (blankLeft <= 0) return false;

    const risk = liveLeft / Math.max(1, chambersLeft);
    const sharpness = this.getSharpness(publicState);
    const kefilCount = publicState.kefilFingers.filter(Boolean).length;
    const playerCount = publicState.playerFingers.filter(Boolean).length;

    if (blankLeft > liveLeft) {
      // Positive EV to burn a blank & keep extra turn
      if (risk <= 0.34) {
        const prob = 0.68 + sharpness * 0.28; // ~0.73 -> 0.96
        return Math.random() < prob;
      }
      // risk is between 0.35 and 0.49 (e.g. 2/5 = 0.40)
      const prob = 0.50 + sharpness * 0.36; // ~0.56 -> 0.86
      return Math.random() < prob;
    }

    if (blankLeft === liveLeft) {
      // 50/50 chamber: sharp Kefil prefers firing at player unless desperate from behind
      const behind = kefilCount < playerCount ? 0.12 : 0;
      const shootSelfProb = Math.max(0.06, 0.26 - sharpness * 0.18 + behind);
      return Math.random() < shootSelfProb;
    }

    return false;
  }

  /**
   * Deadly 21 hit/stand reasoning over unseen cards in 1..11 deck.
   */
  public decideDeadly21Hit(
    publicState: Readonly<PublicState>,
    _aiPrivate: Readonly<AIPrivateState>,
    aiTotal: number,
    safeProb: number,
    estPlayerTotal: number,
    playerStood: boolean,
    playerVisibleSum: number
  ): boolean {
    if (aiTotal >= 21 || safeProb <= 0) return false;
    const sharpness = this.getSharpness(publicState);

    // If player already stood and their visible cards alone beat Kefil, Kefil MUST hit if any safe draw exists
    if (playerStood && playerVisibleSum > aiTotal) {
      return safeProb >= 0.08 + (1 - sharpness) * 0.10;
    }

    if (aiTotal <= 12) {
      return safeProb >= 0.42;
    }

    if (aiTotal >= 19) {
      return false;
    }

    // 13..18 zone: compare against estimated player total
    const mustCatchUp = estPlayerTotal > aiTotal && estPlayerTotal <= 21;
    const baseThreshold = mustCatchUp ? 0.38 : 0.56;
    const humanNoise = sharpness < 0.45 ? (Math.random() - 0.5) * 0.28 : (Math.random() - 0.5) * 0.08;
    return safeProb + humanNoise >= baseThreshold;
  }

  /**
   * Chooses bottle index for acid placement, subtly targeting slots player favors as sharpness grows.
   */
  public chooseAcidBottleSlot(publicState: Readonly<PublicState>): number {
    const sharpness = this.getSharpness(publicState);
    const total =
      this.playerBottlePickCounts[0] +
      this.playerBottlePickCounts[1] +
      this.playerBottlePickCounts[2];
    if (total < 2 || sharpness < 0.35) {
      return this.chooseIndexWeighted([1, 1, 1]);
    }
    const weights = this.playerBottlePickCounts.map(
      (c) => 1 + sharpness * 0.65 * (c / total)
    );
    return this.chooseIndexWeighted(weights);
  }

  /**
   * Picks an index from weighted probabilities with slight human-like noise.
   */
  public chooseIndexWeighted(weights: number[]): number {
    if (weights.length === 0) return -1;
    let sum = 0;
    const adjusted = weights.map((w) => {
      const val = Math.max(0.02, w + (Math.random() - 0.5) * 0.12);
      sum += val;
      return val;
    });
    let r = Math.random() * sum;
    for (let i = 0; i < adjusted.length; i++) {
      r -= adjusted[i];
      if (r <= 0) return i;
    }
    return adjusted.length - 1;
  }

  /**
   * Diagnostic evaluation using ONLY (publicState, aiPrivate).
   */
  public evaluateSituation(
    publicState: Readonly<PublicState>,
    aiPrivate: Readonly<AIPrivateState>
  ): AISituationReport {
    const kefilCount = publicState.kefilFingers.filter(Boolean).length;
    const playerCount = publicState.playerFingers.filter(Boolean).length;
    const desperation = this.getDesperationModifier(publicState);
    const privateKeys = Object.keys(aiPrivate.miniGamePrivate).length;

    const aggression = Math.max(
      0.15,
      Math.min(0.95, this.baseRiskTolerance + desperation)
    );
    const bluffChance = Math.max(
      0.1,
      Math.min(0.8, this.baseBluffRate + Math.max(0, desperation))
    );

    let stanceTr = 'TEMKİNLİ GÖZLEM';
    let reasoningTr = `Kefil (${kefilCount} parmak) sadece açık masa verisini (${publicState.roundNumber}. tur) ve kendi gizli elini (${privateKeys} alan) okuyor.`;
    if (kefilCount < playerCount) {
      stanceTr = 'KÖŞEYE SIKIŞMIŞ / AGRESİF BLÖF';
      reasoningTr = `Parmak dezavantajı (${kefilCount} vs ${playerCount}) nedeniyle blöf ve risk eşiği yükseltildi.`;
    } else if (kefilCount > playerCount) {
      stanceTr = 'SOĞUKKANLI BASKI';
      reasoningTr = `Önde olduğu için (${kefilCount} vs ${playerCount}) gereksiz riskten kaçınıp blöf yakalamaya odaklanıyor.`;
    }

    return {
      stanceTr,
      bluffChance: Math.round(bluffChance * 100),
      aggression: Math.round(aggression * 100),
      reasoningTr,
    };
  }
}
