import { L, onLangChange } from '../core/i18n';
import type { IMiniGame } from '../core/types';

export interface PracticeUICallbacks {
  onSelectGame: (gameId: string) => void;
  onRetry: () => void;
  onOpenSelector: () => void;
  onBackToMenu: () => void;
}

export class PracticeUI {
  private readonly getGames: () => ReadonlyArray<IMiniGame>;
  private readonly callbacks: PracticeUICallbacks;

  private readonly selectorRoot: HTMLElement;
  private readonly tagEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private readonly gridEl: HTMLElement;
  private readonly backBtn: HTMLButtonElement;

  private readonly toolbarEl: HTMLElement;
  private readonly toolbarTagEl: HTMLElement;
  private readonly toolbarRetryBtn: HTMLButtonElement;
  private readonly toolbarGamesBtn: HTMLButtonElement;

  private readonly resultRoot: HTMLElement;
  private readonly resultBoxEl: HTMLElement;
  private readonly resultBadgeEl: HTMLElement;
  private readonly resultTitleEl: HTMLElement;
  private readonly resultReasonEl: HTMLElement;
  private readonly retryResultBtn: HTMLButtonElement;
  private readonly pickOtherBtn: HTMLButtonElement;
  private readonly resultMenuBtn: HTMLButtonElement;

  private lastResultWon = true;
  private lastResultReason = '';

  constructor(
    container: HTMLElement,
    getGames: () => ReadonlyArray<IMiniGame>,
    callbacks: PracticeUICallbacks
  ) {
    this.getGames = getGames;
    this.callbacks = callbacks;

    // 1. Practice Game Selector Overlay
    this.selectorRoot = document.createElement('div');
    this.selectorRoot.className = 'vhs-overlay practice-overlay';
    this.selectorRoot.style.display = 'none';

    const panel = document.createElement('div');
    panel.className = 'menu-panel practice-panel';

    this.tagEl = document.createElement('div');
    this.tagEl.className = 'menu-tag';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'ending-title';

    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'practice-subtitle';

    this.gridEl = document.createElement('div');
    this.gridEl.className = 'practice-grid';

    const footer = document.createElement('div');
    footer.className = 'tutorial-footer';

    this.backBtn = document.createElement('button');
    this.backBtn.type = 'button';
    this.backBtn.className = 'menu-item';
    this.backBtn.addEventListener('click', () => {
      callbacks.onBackToMenu();
    });

    footer.appendChild(this.backBtn);
    panel.append(this.tagEl, this.titleEl, this.subtitleEl, this.gridEl, footer);
    this.selectorRoot.appendChild(panel);

    // 2. Compact In-Game Practice Toolbar (top-right under TAPE label)
    this.toolbarEl = document.createElement('div');
    this.toolbarEl.className = 'practice-toolbar';
    this.toolbarEl.style.display = 'none';

    this.toolbarTagEl = document.createElement('span');
    this.toolbarTagEl.className = 'mg-badge';

    this.toolbarRetryBtn = document.createElement('button');
    this.toolbarRetryBtn.type = 'button';
    this.toolbarRetryBtn.className = 'vhs-btn';
    this.toolbarRetryBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onRetry();
    });

    this.toolbarGamesBtn = document.createElement('button');
    this.toolbarGamesBtn.type = 'button';
    this.toolbarGamesBtn.className = 'vhs-btn';
    this.toolbarGamesBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onOpenSelector();
    });

    this.toolbarEl.append(this.toolbarTagEl, this.toolbarRetryBtn, this.toolbarGamesBtn);

    // 3. Post-Round Practice Result Overlay
    this.resultRoot = document.createElement('div');
    this.resultRoot.className = 'vhs-overlay practice-result-overlay';
    this.resultRoot.style.display = 'none';

    this.resultBoxEl = document.createElement('div');
    this.resultBoxEl.className = 'ending-box practice-result-box';

    this.resultBadgeEl = document.createElement('div');
    this.resultBadgeEl.className = 'ending-badge';

    this.resultTitleEl = document.createElement('div');
    this.resultTitleEl.className = 'ending-title';

    this.resultReasonEl = document.createElement('div');
    this.resultReasonEl.className = 'ending-body';

    const resultBtns = document.createElement('div');
    resultBtns.className = 'menu-list';

    this.retryResultBtn = document.createElement('button');
    this.retryResultBtn.type = 'button';
    this.retryResultBtn.className = 'menu-item menu-item-primary';
    this.retryResultBtn.addEventListener('click', () => {
      callbacks.onRetry();
    });

    this.pickOtherBtn = document.createElement('button');
    this.pickOtherBtn.type = 'button';
    this.pickOtherBtn.className = 'menu-item';
    this.pickOtherBtn.addEventListener('click', () => {
      callbacks.onOpenSelector();
    });

    this.resultMenuBtn = document.createElement('button');
    this.resultMenuBtn.type = 'button';
    this.resultMenuBtn.className = 'menu-item';
    this.resultMenuBtn.addEventListener('click', () => {
      callbacks.onBackToMenu();
    });

    resultBtns.append(this.retryResultBtn, this.pickOtherBtn, this.resultMenuBtn);
    this.resultBoxEl.append(
      this.resultBadgeEl,
      this.resultTitleEl,
      this.resultReasonEl,
      resultBtns
    );
    this.resultRoot.appendChild(this.resultBoxEl);

    container.append(this.selectorRoot, this.toolbarEl, this.resultRoot);

    this.refreshLanguage();
    onLangChange(() => {
      this.refreshLanguage();
    });
  }

  private renderGameCards(): void {
    this.gridEl.innerHTML = '';
    const games = this.getGames();
    for (let i = 0; i < games.length; i++) {
      const g = games[i];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'practice-card';

      const title = document.createElement('div');
      title.className = 'practice-card-title';
      title.textContent = `${i + 1}. ${g.nameTr}`;

      const desc = document.createElement('div');
      desc.className = 'practice-card-desc';
      desc.textContent = g.ruleSummaryTr[0];

      card.append(title, desc);
      card.addEventListener('click', () => {
        this.callbacks.onSelectGame(g.id);
      });
      this.gridEl.appendChild(card);
    }
  }

  public refreshLanguage(): void {
    this.tagEl.textContent = L(
      'PRACTICE ARCHIVE // TEST BENCH',
      'ALIŞTIRMA ALANI // TEST MASASI'
    );
    this.titleEl.textContent = L('MINI-GAME PRACTICE', 'MİNİ OYUN ALIŞTIRMASI');
    this.subtitleEl.textContent = L(
      'SELECT ANY GAME TO TEST FREELY — NO PUNISHMENT CUTSCENES, INSTANT RETRY',
      'İSTEDİĞİN MİNİ OYUNU SEÇ VE DENE — CEZA SAHNESİ YOK, ANINDA TEKRAR DENE'
    );
    this.backBtn.textContent = L('[< BACK TO MAIN MENU (ESC)]', '[< ANA MENÜYE DÖN (ESC)]');

    this.toolbarTagEl.textContent = L('PRACTICE', 'ALIŞTIRMA');
    this.toolbarRetryBtn.textContent = L('[RETRY]', '[TEKRARLA]');
    this.toolbarGamesBtn.textContent = L('[GAMES]', '[OYUN SEÇ]');

    this.renderResultText();
    this.renderGameCards();
  }

  private renderResultText(): void {
    this.resultRoot.classList.toggle('is-lose', !this.lastResultWon);
    this.resultBadgeEl.textContent = L(
      'PRACTICE BENCH // ROUND RESULT',
      'ALIŞTIRMA MASASI // TUR SONUCU'
    );
    this.resultTitleEl.textContent = this.lastResultWon
      ? L('PRACTICE CLEARED', 'ALIŞTIRMA KAZANILDI')
      : L('PRACTICE FAILED', 'ALIŞTIRMA KAYBEDİLDİ');
    this.resultReasonEl.textContent = this.lastResultReason;
    this.retryResultBtn.textContent = L('> RETRY THIS GAME', '> BU OYUNU TEKRAR DENE');
    this.pickOtherBtn.textContent = L('> PICK ANOTHER GAME', '> BAŞKA OYUN SEÇ');
    this.resultMenuBtn.textContent = L('> BACK TO MAIN MENU', '> ANA MENÜYE DÖN');
  }

  public showSelector(): void {
    this.hideResult();
    this.setToolbarVisible(false);
    this.refreshLanguage();
    this.selectorRoot.style.display = 'flex';
  }

  public hideSelector(): void {
    this.selectorRoot.style.display = 'none';
  }

  public isSelectorVisible(): boolean {
    return this.selectorRoot.style.display !== 'none';
  }

  public setToolbarVisible(visible: boolean): void {
    this.toolbarEl.style.display = visible ? 'flex' : 'none';
  }

  public showResult(won: boolean, reasonTr: string): void {
    this.lastResultWon = won;
    this.lastResultReason = reasonTr;
    this.renderResultText();
    this.resultRoot.style.display = 'flex';
  }

  public hideResult(): void {
    this.resultRoot.style.display = 'none';
  }

  public hideAll(): void {
    this.hideSelector();
    this.hideResult();
    this.setToolbarVisible(false);
  }
}
