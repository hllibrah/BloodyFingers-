import type * as THREE from 'three';
import type { AudioManager } from '../audio/AudioManager';
import type { SceneManager } from '../scene/SceneManager';
import type { AIController } from './AIController';

export type VHSIntensity = 'low' | 'medium' | 'high';
export type Side = 'player' | 'kefil';
export type GamePhase =
  | 'menu'
  | 'intro'
  | 'round_select'
  | 'playing'
  | 'punishment'
  | 'ending_win'
  | 'ending_lose';

export interface PublicState {
  roundNumber: number;
  currentMiniGameId: string | null;
  playerFingers: boolean[];
  kefilFingers: boolean[];
  activeTurn: Side;
  miniGamePublic: Record<string, unknown>;
  log: string[];
}

export interface PlayerPrivateState {
  miniGamePrivate: Record<string, unknown>;
}

export interface AIPrivateState {
  miniGamePrivate: Record<string, unknown>;
}

export interface MiniGameContext {
  sceneManager: SceneManager;
  audio: AudioManager;
  ai: AIController;
  uiContainer: HTMLElement;
  publicState: PublicState;
  playerPrivateState: PlayerPrivateState;
  aiPrivateState: AIPrivateState;
  sayKefil: (line: string, holdSeconds?: number) => void;
  setStatus: (textTr: string) => void;
  setPeekHint: (labelTr: string | null) => void;
  severFingerInstant: (victim: Side) => boolean;
  finishRound: (
    loser: Side,
    reasonTr: string,
    options?: { alreadySevered?: boolean }
  ) => void;
}

export interface IMiniGame {
  readonly id: string;
  readonly nameTr: string;
  readonly wheelLabelTr: string;
  readonly ruleSummaryTr: [string, string];
  setup(context: MiniGameContext): void;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

export interface InteractableObject {
  id: string;
  object: THREE.Object3D;
  baseY: number;
  onClick?: () => void;
}
