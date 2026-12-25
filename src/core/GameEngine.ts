import type { AudioManager } from '../audio/AudioManager';
import { AcidGame } from '../games/AcidGame';
import { ArmWrestlingGame } from '../games/ArmWrestlingGame';
import { BloodCupsGame } from '../games/BloodCupsGame';
import { BloodHookGame } from '../games/BloodHookGame';
import { BoneTowerGame } from '../games/BoneTowerGame';
import { Deadly21Game } from '../games/Deadly21Game';
import { RussianRouletteGame } from '../games/RussianRouletteGame';
import { SteadyHandGame } from '../games/SteadyHandGame';
import { CursorHijackEffect } from '../scene/CursorHijackEffect';
import { GameWheel } from '../scene/GameWheel';
import { PunishmentSequence } from '../scene/PunishmentSequence';
import type { SceneManager } from '../scene/SceneManager';
import { DialogueBox } from '../ui/DialogueBox';
import { EndingSequence } from '../ui/EndingSequence';
import { IntroSequence } from '../ui/IntroSequence';
import { MenuUI } from '../ui/MenuUI';
import { PracticeUI } from '../ui/PracticeUI';
import { RuleCard } from '../ui/RuleCard';
import { TutorialUI } from '../ui/TutorialUI';
import { VHSHud } from '../ui/VHSHud';
import { AIController } from './AIController';
import { L } from './i18n';
import { pickKefilLine } from './KefilLines';
import type {
  AIPrivateState,
  GamePhase,
  IMiniGame,
  PlayerPrivateState,
  PublicState,
  Side,
  VHSIntensity,
} from './types';

export class GameEngine {
  private readonly sceneManager: SceneManager;
  private readonly audio: AudioManager;
  private readonly ai = new AIController();
  private readonly wheel: GameWheel;
  private readonly punishment: PunishmentSequence;
  private readonly cursorHijack: CursorHijackEffect;

  private readonly hud: VHSHud;
  private readonly menu: MenuUI;
  private readonly practice: PracticeUI;
  private readonly tutorial: TutorialUI;
  private readonly intro: IntroSequence;
  private readonly dialogue: DialogueBox;
  private readonly ruleCard: RuleCard;
  private readonly ending: EndingSequence;
  private readonly turnStatusEl: HTMLElement;
  private readonly miniGameUiContainer: HTMLElement;
  private readonly peekBtn: HTMLButtonElement;

  // Strictly separated state objects — AI only ever receives (publicState, aiPrivateState)
  private publicState: PublicState = this.createInitialPublicState();
  private playerPrivateState: PlayerPrivateState = { miniGamePrivate: {} };
  private aiPrivateState: AIPrivateState = { miniGamePrivate: {} };

  private phase: GamePhase = 'menu';
  private readonly miniGames: IMiniGame[] = [];
  private activeMiniGame: IMiniGame | null = null;
  private lastMiniGameId: string | null = null;
  private gameBag: string[] = [];
  private readonly recentMiniGameIds: string[] = [];
  private roundFinishing = false;
  private roundTransitionTimer: number | null = null;
  private roundSequenceId = 0;
  private peekLabelTarget: string | null = null;
  private practiceMode = false;
  private practiceGameId: string | null = null;

  private heartbeatTimer = 0;

  constructor(
    hudContainer: HTMLElement,
    sceneManager: SceneManager,
    audio: AudioManager
  ) {
    this.sceneManager = sceneManager;
    this.audio = audio;
    this.wheel = new GameWheel(sceneManager, audio);
    this.punishment = new PunishmentSequence(sceneManager, audio, hudContainer);

    this.hud = new VHSHud(hudContainer, {
      onMenuRequest: () => {
        this.audio.unlock();
        this.audio.playVHSClick();
        this.returnToMenu();
      },
    });

    this.menu = new MenuUI(hudContainer, {
      onPlay: () => {
        this.audio.unlock();
        this.audio.playVHSClick();
        this.audio.playVHSStaticBurst(0.28);
        this.startMatch();
      },
      onPractice: () => {
        this.audio.unlock();
        this.audio.playVHSClick();
        this.menu.hide();
        this.practice.showSelector();
      },
      onTutorial: () => {
        this.audio.unlock();
        this.audio.playVHSClick();
        this.menu.hide();
        this.tutorial.show();
      },
      onVolumeChange: (vol) => {
        this.audio.unlock();
        this.audio.setVolume(vol);
        this.audio.playVHSClick();
      },
      onVHSIntensityChange: (preset) => {
        this.audio.unlock();
        this.audio.playVHSClick();
        this.sceneManager.setVHSIntensity(preset);
      },
      onLanguageChange: () => {
        this.audio.unlock();
        this.audio.playVHSClick();
      },
    });

    this.tutorial = new TutorialUI(hudContainer, {
      onClose: () => {
        this.audio.playVHSClick();
        this.tutorial.hide();
        this.menu.show();
      },
      onTabChange: () => {
        this.audio.playVHSClick();
      },
    });

    this.intro = new IntroSequence(hudContainer);
    this.dialogue = new DialogueBox(hudContainer, {
      onTick: () => this.audio.playKefilVoiceTick(),
      onSpeakStateChange: (speaking) => this.sceneManager.kefil.setSpeaking(speaking),
    });
    this.ruleCard = new RuleCard(hudContainer);
    this.ending = new EndingSequence(hudContainer, {
      onRestart: () => {
        this.audio.unlock();
        this.audio.playVHSClick();
        this.audio.playVHSStaticBurst(0.32);
        this.startMatch();
      },
    });

    this.turnStatusEl = document.createElement('div');
    this.turnStatusEl.className = 'turn-status';
    this.turnStatusEl.style.display = 'none';
    hudContainer.appendChild(this.turnStatusEl);

    this.peekBtn = document.createElement('button');
    this.peekBtn.type = 'button';
    this.peekBtn.className = 'vhs-btn peek-toggle-btn';
    this.peekBtn.style.display = 'none';
    this.peekBtn.addEventListener('click', () => {
      if (this.phase === 'playing' && this.peekLabelTarget) {
        this.audio.unlock();
        this.audio.playVHSClick();
        this.sceneManager.toggleLookMode();
      }
    });
    hudContainer.appendChild(this.peekBtn);

    this.sceneManager.setOnLookModeChange(() => {
      this.refreshPeekButton();
    });

    this.miniGameUiContainer = document.createElement('div');
    this.miniGameUiContainer.className = 'minigame-ui';
    hudContainer.appendChild(this.miniGameUiContainer);

    // Register all 8 modular mini-games onto the 3D selection wheel
    this.registerMiniGame(new BloodHookGame());
    this.registerMiniGame(new BoneTowerGame());
    this.registerMiniGame(new RussianRouletteGame());
    this.registerMiniGame(new Deadly21Game());
    this.registerMiniGame(new ArmWrestlingGame());
    this.registerMiniGame(new AcidGame());
    this.registerMiniGame(new SteadyHandGame());
    this.registerMiniGame(new BloodCupsGame());

    this.practice = new PracticeUI(hudContainer, () => this.miniGames, {
      onSelectGame: (gameId) => {
        this.audio.unlock();
        this.audio.playVHSClick();
        this.startPracticeGame(gameId);
      },
      onRetry: () => {
        if (!this.practiceGameId) return;
        this.audio.unlock();
        this.audio.playVHSClick();
        this.startPracticeGame(this.practiceGameId);
      },
      onOpenSelector: () => {
        this.audio.unlock();
        this.audio.playVHSClick();
        this.openPracticeSelectorFromGame();
      },
      onBackToMenu: () => {
        this.audio.unlock();
        this.audio.playVHSClick();
        this.returnToMenu();
      },
    });

    window.addEventListener('keydown', this.onKeyDown);

    this.cursorHijack = new CursorHijackEffect(sceneManager, audio, hudContainer, {
      isBlocked: () =>
        this.phase !== 'playing' ||
        this.punishment.isRunning() ||
        this.wheel.isSpinning() ||
        this.sceneManager.hasHoveredInteractable() ||
        this.activeMiniGame?.id === 'steady_hand',
      sayKefil: (line, hold = 2.2) => {
        this.dialogue.say(line, hold);
      },
    });

    this.menu.show();
  }

  private createInitialPublicState(): PublicState {
    return {
      roundNumber: 0,
      currentMiniGameId: null,
      playerFingers: [true, true, true, true, true],
      kefilFingers: [true, true, true, true, true],
      activeTurn: 'player',
      miniGamePublic: {},
      log: [],
    };
  }

  private clearTransitionTimer(): void {
    if (this.roundTransitionTimer !== null) {
      window.clearTimeout(this.roundTransitionTimer);
      this.roundTransitionTimer = null;
    }
  }

  private setPeekHint(labelTr: string | null): void {
    this.peekLabelTarget = labelTr;
    this.refreshPeekButton();
  }

  private refreshPeekButton(): void {
    if (!this.peekLabelTarget || this.phase !== 'playing') {
      this.peekBtn.style.display = 'none';
      return;
    }
    const mode = this.sceneManager.getLookMode();
    this.peekBtn.style.display = 'inline-block';
    this.peekBtn.textContent =
      mode === 'hand'
        ? L('[↑ LOOK AT TABLE (W)]', '[↑ MASAYA BAK (W)]')
        : `[↓ ${this.peekLabelTarget} (S)]`;
    this.peekBtn.classList.toggle('is-peeking', mode === 'hand');
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.practice.isSelectorVisible()) {
      if (e.key === 'Escape') {
        this.audio.playVHSClick();
        this.practice.hideSelector();
        this.menu.show();
      }
      return;
    }

    if (this.tutorial.isVisible()) {
      if (e.key === 'Escape') {
        this.audio.playVHSClick();
        this.tutorial.hide();
        this.menu.show();
      } else if (e.key === 'ArrowLeft') {
        this.audio.playVHSClick();
        this.tutorial.prevTab();
      } else if (e.key === 'ArrowRight') {
        this.audio.playVHSClick();
        this.tutorial.nextTab();
      }
      return;
    }

    if (this.phase === 'intro' && (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape')) {
      this.intro.skipIfActive();
      return;
    }

    if (this.phase === 'playing' && this.peekLabelTarget) {
      const lower = e.key.toLowerCase();
      if (lower === 's' || e.key === 'ArrowDown') {
        this.sceneManager.setLookMode('hand');
        return;
      }
      if (lower === 'w' || e.key === 'ArrowUp') {
        this.sceneManager.setLookMode('opponent');
        return;
      }
    }

    if (this.activeMiniGame?.id !== 'blood_cups') {
      if (e.key === '1') this.applyQuickVHS('low');
      else if (e.key === '2') this.applyQuickVHS('medium');
      else if (e.key === '3') this.applyQuickVHS('high');
    }
  };

  private applyQuickVHS(preset: VHSIntensity): void {
    this.sceneManager.setVHSIntensity(preset);
    this.menu.setVHSIntensity(preset);
  }

  public registerMiniGame(game: IMiniGame): void {
    this.miniGames.push(game);
  }

  private pickNextMiniGameIndex(): number {
    if (this.miniGames.length === 0) return -1;
    if (this.miniGames.length === 1) return 0;

    if (this.gameBag.length === 0) {
      this.gameBag = this.miniGames.map((g) => g.id);
      for (let i = this.gameBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.gameBag[i], this.gameBag[j]] = [this.gameBag[j], this.gameBag[i]];
      }
    }

    const cooldownCount = Math.min(4, Math.max(1, this.miniGames.length - 2));
    const recentWindow = this.recentMiniGameIds.slice(-cooldownCount);

    let chosenBagIdx = this.gameBag.findIndex((id) => !recentWindow.includes(id));
    if (chosenBagIdx < 0) {
      chosenBagIdx = this.gameBag.findIndex((id) => id !== this.lastMiniGameId);
    }
    if (chosenBagIdx < 0) chosenBagIdx = 0;

    const [pickedId] = this.gameBag.splice(chosenBagIdx, 1);
    this.recentMiniGameIds.push(pickedId);
    const maxRecent = Math.max(1, Math.min(5, this.miniGames.length - 1));
    while (this.recentMiniGameIds.length > maxRecent) {
      this.recentMiniGameIds.shift();
    }

    const idx = this.miniGames.findIndex((g) => g.id === pickedId);
    return idx >= 0 ? idx : 0;
  }

  private setTurnStatus(textTr: string): void {
    if (!textTr) {
      this.turnStatusEl.style.display = 'none';
      return;
    }
    this.turnStatusEl.textContent = textTr;
    this.turnStatusEl.style.display = 'block';
  }

  public returnToMenu(): void {
    if (this.punishment.isRunning()) return;
    this.cursorHijack.cancel();
    this.practiceMode = false;
    this.practiceGameId = null;
    this.practice.hideAll();
    this.roundSequenceId++;
    this.clearTransitionTimer();
    this.wheel.cancel();
    this.activeMiniGame?.dispose();
    this.activeMiniGame = null;
    this.punishment.resetGore();
    this.sceneManager.clearInteractables();
    this.sceneManager.resetHandPositionsOnly();
    this.sceneManager.setLookModeLocked(true);
    this.sceneManager.snapCameraReset();
    this.setPeekHint(null);
    this.dialogue.hide();
    this.ruleCard.hide();
    this.ending.hide();
    this.tutorial.hide();
    this.setTurnStatus('');
    this.miniGameUiContainer.innerHTML = '';
    this.hud.setGameplayControlsVisible(false);
    this.phase = 'menu';
    this.menu.show();
  }

  public startMatch(): void {
    this.cursorHijack.cancel();
    this.practiceMode = false;
    this.practiceGameId = null;
    this.practice.hideAll();
    this.roundSequenceId++;
    this.clearTransitionTimer();
    this.wheel.cancel();
    this.activeMiniGame?.dispose();
    this.activeMiniGame = null;
    this.sceneManager.clearInteractables();
    this.punishment.resetGore();
    this.sceneManager.resetHandsAndCleaver();
    this.sceneManager.setLookModeLocked(true);
    this.sceneManager.snapCameraReset();

    this.publicState = this.createInitialPublicState();
    this.playerPrivateState = { miniGamePrivate: {} };
    this.aiPrivateState = { miniGamePrivate: {} };
    this.ai.resetPersonality();
    this.lastMiniGameId = null;
    this.gameBag = [];
    if (this.recentMiniGameIds.length > 2) {
      this.recentMiniGameIds.splice(0, this.recentMiniGameIds.length - 2);
    }
    this.roundFinishing = false;
    this.heartbeatTimer = 0;

    this.hud.setTapeNumber(49);
    this.hud.resetCounter();
    this.hud.setFingerCounts(5, 5);
    this.hud.setGameplayControlsVisible(false);
    this.setPeekHint(null);
    this.dialogue.hide();
    this.ruleCard.hide();
    this.ending.hide();
    this.tutorial.hide();
    this.menu.hide();
    this.setTurnStatus('');
    this.miniGameUiContainer.innerHTML = '';

    this.phase = 'intro';
    this.intro.start(() => {
      this.audio.playVHSClick();
      this.enterPlayingState();
    });
  }

  private enterPlayingState(): void {
    this.phase = 'playing';
    this.hud.setGameplayControlsVisible(true);
    this.dialogue.say(pickKefilLine('opening'), 3.6);
    void this.beginNextRound();
  }

  private async beginNextRound(): Promise<void> {
    const seqId = ++this.roundSequenceId;
    this.clearTransitionTimer();
    this.roundFinishing = false;
    this.publicState.roundNumber += 1;
    this.publicState.miniGamePublic = {};
    this.playerPrivateState = { miniGamePrivate: {} };
    this.aiPrivateState = { miniGamePrivate: {} };
    this.miniGameUiContainer.innerHTML = '';
    this.ruleCard.hide();
    this.setPeekHint(null);
    this.sceneManager.setLookModeLocked(true);

    const targetIdx = this.pickNextMiniGameIndex();
    if (targetIdx < 0) return;

    this.phase = 'round_select';
    const wheelEntries = this.miniGames.map((g) => ({
      id: g.id,
      shortLabelTr: g.wheelLabelTr,
      nameTr: g.nameTr,
    }));

    await this.wheel.spinTo(wheelEntries, targetIdx, (statusText) => {
      this.setTurnStatus(statusText);
    });

    // Guard if user exited to menu or restarted during wheel spin
    if (seqId !== this.roundSequenceId || this.phase !== 'round_select') {
      return;
    }

    this.phase = 'playing';
    const picked = this.miniGames[targetIdx];
    this.launchMiniGame(
      picked,
      L(
        `ROUND ${this.publicState.roundNumber}`,
        `TUR ${this.publicState.roundNumber}`
      )
    );
  }

  public startPracticeGame(gameId: string): void {
    const picked = this.miniGames.find((g) => g.id === gameId);
    if (!picked) return;

    this.cursorHijack.cancel();
    this.roundSequenceId++;
    this.clearTransitionTimer();
    this.wheel.cancel();
    this.activeMiniGame?.dispose();
    this.activeMiniGame = null;
    this.sceneManager.clearInteractables();
    this.punishment.resetGore();
    this.sceneManager.resetHandsAndCleaver();
    this.sceneManager.setLookModeLocked(true);
    this.sceneManager.snapCameraReset();

    this.publicState = this.createInitialPublicState();
    this.publicState.roundNumber = 1;
    this.playerPrivateState = { miniGamePrivate: {} };
    this.aiPrivateState = { miniGamePrivate: {} };
    this.ai.resetPersonality();
    this.lastMiniGameId = picked.id;
    this.roundFinishing = false;
    this.heartbeatTimer = 0;

    this.practiceMode = true;
    this.practiceGameId = picked.id;
    this.phase = 'playing';

    this.hud.setTapeNumber(49);
    this.hud.resetCounter();
    this.hud.setFingerCounts(5, 5);
    this.hud.setGameplayControlsVisible(true);
    this.setPeekHint(null);
    this.dialogue.hide();
    this.ending.hide();
    this.tutorial.hide();
    this.menu.hide();
    this.practice.hideAll();
    this.practice.setToolbarVisible(true);
    this.miniGameUiContainer.innerHTML = '';

    this.launchMiniGame(picked, L('PRACTICE', 'ALIŞTIRMA'));
  }

  private openPracticeSelectorFromGame(): void {
    if (this.punishment.isRunning()) return;
    this.cursorHijack.cancel();
    this.roundSequenceId++;
    this.clearTransitionTimer();
    this.wheel.cancel();
    this.activeMiniGame?.dispose();
    this.activeMiniGame = null;
    this.punishment.resetGore();
    this.sceneManager.clearInteractables();
    this.sceneManager.resetHandsAndCleaver();
    this.sceneManager.setLookModeLocked(true);
    this.sceneManager.snapCameraReset();
    this.setPeekHint(null);
    this.dialogue.hide();
    this.ruleCard.hide();
    this.setTurnStatus('');
    this.miniGameUiContainer.innerHTML = '';
    this.hud.setGameplayControlsVisible(false);
    this.phase = 'menu';
    this.practice.showSelector();
  }

  private launchMiniGame(picked: IMiniGame, titlePrefix: string): void {
    this.activeMiniGame?.dispose();
    this.activeMiniGame = picked;
    this.lastMiniGameId = picked.id;
    this.publicState.currentMiniGameId = picked.id;
    this.ruleCard.show(`${titlePrefix} // ${picked.nameTr}`, picked.ruleSummaryTr);

    picked.setup({
      sceneManager: this.sceneManager,
      audio: this.audio,
      ai: this.ai,
      uiContainer: this.miniGameUiContainer,
      publicState: this.publicState,
      playerPrivateState: this.playerPrivateState,
      aiPrivateState: this.aiPrivateState,
      sayKefil: (line: string, holdSeconds = 3.0) => {
        this.dialogue.say(line, holdSeconds);
      },
      setStatus: (textTr: string) => {
        this.setTurnStatus(textTr);
      },
      setPeekHint: (labelTr: string | null) => {
        this.setPeekHint(labelTr);
      },
      severFingerInstant: (victim: Side) => {
        return this.severFingerInstant(victim);
      },
      finishRound: (
        loser: Side,
        reasonTr: string,
        options?: { alreadySevered?: boolean }
      ) => {
        this.handleMiniGameFinished(loser, reasonTr, options);
      },
    });
  }

  private syncFingerCountsFromHands(victim: Side, fingerIndex: number): void {
    this.publicState.playerFingers = this.sceneManager.playerHand.getFingersBooleanArray();
    this.publicState.kefilFingers = this.sceneManager.kefilHand.getFingersBooleanArray();
    const pCount = this.sceneManager.playerHand.getIntactCount();
    const kCount = this.sceneManager.kefilHand.getIntactCount();
    this.hud.setFingerCounts(pCount, kCount);
    this.publicState.log.push(`CEZA:${victim}:PARMAK_${fingerIndex}`);
  }

  private severFingerInstant(victim: Side): boolean {
    if (this.phase !== 'playing') return false;
    const hand =
      victim === 'player'
        ? this.sceneManager.playerHand
        : this.sceneManager.kefilHand;
    const fingerIndex = hand.getNextIntactFingerIndex();
    if (fingerIndex < 0) return false;

    this.punishment.triggerInstantSever(victim, fingerIndex, () => {
      this.syncFingerCountsFromHands(victim, fingerIndex);
    });
    return true;
  }

  private handleMiniGameFinished(
    loser: Side,
    reasonTr: string,
    options?: { alreadySevered?: boolean }
  ): void {
    if (this.roundFinishing || this.phase !== 'playing') return;
    this.roundFinishing = true;

    this.setPeekHint(null);
    this.sceneManager.setLookModeLocked(true);
    this.setTurnStatus(reasonTr);
    this.sceneManager.clearInteractables();
    this.miniGameUiContainer.innerHTML = '';

    const delay = this.practiceMode
      ? options?.alreadySevered
        ? 1300
        : 850
      : options?.alreadySevered
        ? 1450
        : 1150;
    this.roundTransitionTimer = window.setTimeout(() => {
      this.roundTransitionTimer = null;
      this.activeMiniGame?.dispose();
      this.activeMiniGame = null;
      this.setTurnStatus('');

      if (this.practiceMode) {
        this.punishment.resetGore();
        this.sceneManager.resetHandsAndCleaver();
        this.sceneManager.resetCameraTarget();
        this.ruleCard.hide();
        this.practice.setToolbarVisible(false);
        this.practice.showResult(loser === 'kefil', reasonTr);
        return;
      }

      if (options?.alreadySevered) {
        this.sceneManager.resetHandPositionsOnly();
        this.sceneManager.resetCameraTarget();
        void this.checkMatchEndOrContinue(loser);
        return;
      }

      void this.executePunishment(loser);
    }, delay);
  }

  private async checkMatchEndOrContinue(victim: Side): Promise<void> {
    const playerRemaining = this.sceneManager.playerHand.getIntactCount();
    const kefilRemaining = this.sceneManager.kefilHand.getIntactCount();

    if (playerRemaining <= 0) {
      this.phase = 'punishment';
      this.setPeekHint(null);
      this.sceneManager.setLookModeLocked(true);
      this.dialogue.say(L('Your debt is paid...', 'Borcun bitti...'), 1.4);
      await this.punishment.playFinisherPlayerDefeat();
      this.triggerLoseEnding();
      return;
    }

    if (kefilRemaining <= 0) {
      this.phase = 'punishment';
      this.setPeekHint(null);
      this.sceneManager.setLookModeLocked(true);
      this.dialogue.hide();
      await this.punishment.playFinisherKefilDefeat({
        onYank: () => {
          this.dialogue.say(L('WAIT—WHAT ARE YOU DOING?!', 'DUR—NE YAPIYORSUN?!'), 2.0);
        },
      });
      this.triggerWinEnding(playerRemaining);
      return;
    }

    this.phase = 'playing';
    if (victim === 'player') {
      const cat = playerRemaining <= 2 ? 'lowPlayerFingers' : 'playerLostFinger';
      this.dialogue.say(pickKefilLine(cat), 3.4);
    } else {
      this.dialogue.say(pickKefilLine('kefilLostFinger'), 3.4);
    }

    void this.beginNextRound();
  }

  public async executePunishment(victim: Side): Promise<void> {
    if (this.phase !== 'playing' || this.punishment.isRunning()) {
      return;
    }

    const hand =
      victim === 'player'
        ? this.sceneManager.playerHand
        : this.sceneManager.kefilHand;
    const fingerIndex = hand.getNextIntactFingerIndex();
    if (fingerIndex < 0) return;

    this.cursorHijack.cancel();
    this.phase = 'punishment';
    this.setPeekHint(null);
    this.sceneManager.setLookModeLocked(true);
    this.dialogue.hide();

    // When only Kefil's last finger remains, player seizes his hand, yanks his arm forward, and severs his wrist!
    if (victim === 'kefil' && hand.getIntactCount() === 1) {
      await this.punishment.playFinisherKefilDefeat({
        onYank: () => {
          this.dialogue.say(L('WAIT—WHAT ARE YOU DOING?!', 'DUR—NE YAPIYORSUN?!'), 2.0);
        },
        onImpact: () => {
          this.publicState.kefilFingers = [false, false, false, false, false];
          this.hud.setFingerCounts(this.sceneManager.playerHand.getIntactCount(), 0);
          this.publicState.log.push('CEZA:kefil:BILEK');
        },
      });
      this.triggerWinEnding(this.sceneManager.playerHand.getIntactCount());
      return;
    }

    await this.punishment.play(victim, fingerIndex, () => {
      this.syncFingerCountsFromHands(victim, fingerIndex);
    });

    await this.checkMatchEndOrContinue(victim);
  }

  private triggerWinEnding(remainingFingers: number): void {
    this.phase = 'ending_win';
    this.activeMiniGame?.dispose();
    this.activeMiniGame = null;
    this.sceneManager.clearInteractables();
    this.setPeekHint(null);
    this.setTurnStatus('');
    this.miniGameUiContainer.innerHTML = '';
    this.ruleCard.hide();
    this.dialogue.say(pickKefilLine('playerWin'), 3.5);
    this.audio.playVHSClick();
    this.ending.showWin(remainingFingers);
  }

  private triggerLoseEnding(): void {
    this.phase = 'ending_lose';
    this.activeMiniGame?.dispose();
    this.activeMiniGame = null;
    this.sceneManager.clearInteractables();
    this.setPeekHint(null);
    this.setTurnStatus('');
    this.miniGameUiContainer.innerHTML = '';
    this.ruleCard.hide();
    this.dialogue.say(pickKefilLine('playerLose'), 3.2);

    this.sceneManager.postProcessing.triggerDamageGlitch(1.25);
    this.audio.playVHSStaticBurst(0.85);
    this.audio.playChainRattle();
    window.setTimeout(() => {
      if (this.phase === 'ending_lose') {
        this.audio.playWireStitch();
      }
    }, 450);

    this.hud.setTapeNumber(50);
    this.ending.showLose();
  }

  public update(dt: number, elapsed: number): void {
    this.audio.updateAmbience(this.sceneManager.lamp.getFlickerFactor());

    this.hud.update(dt);
    this.intro.update(dt);
    this.dialogue.update(dt);
    this.wheel.update(dt);
    this.punishment.update(dt);
    this.cursorHijack.update(dt);

    if (this.phase === 'playing') {
      this.activeMiniGame?.update(dt, elapsed);

      const pFingers = this.sceneManager.playerHand.getIntactCount();
      if (pFingers > 0 && pFingers <= 2) {
        this.heartbeatTimer -= dt;
        if (this.heartbeatTimer <= 0) {
          this.audio.playHeartbeat(pFingers === 1 ? 1.2 : 0.85);
          this.heartbeatTimer = pFingers === 1 ? 0.56 : 0.88;
        }
      }
    }
  }

  public dispose(): void {
    this.roundSequenceId++;
    this.clearTransitionTimer();
    window.removeEventListener('keydown', this.onKeyDown);
    this.wheel.dispose();
    this.activeMiniGame?.dispose();
    this.punishment.dispose();
    this.cursorHijack.dispose();
  }
}
