import { L, onLangChange } from '../core/i18n';

export interface VHSHudCallbacks {
  onMenuRequest: () => void;
}

export class VHSHud {
  private readonly root: HTMLElement;
  private readonly counterEl: HTMLElement;
  private readonly tapeLabelEl: HTMLElement;
  private readonly fingerReadoutEl: HTMLElement;
  private readonly menuBtn: HTMLButtonElement;

  private tapeElapsed = 0;
  private tapeNum: 49 | 50 = 49;
  private playerFingers = 5;
  private kefilFingers = 5;

  constructor(container: HTMLElement, callbacks: VHSHudCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'vhs-hud';

    // Top-left: REC ● + PLAY ►
    const topLeft = document.createElement('div');
    topLeft.className = 'vhs-corner vhs-top-left';
    topLeft.innerHTML = `
      <div class="vhs-line rec-line"><span class="rec-dot">●</span> REC</div>
      <div class="vhs-line">PLAY ►</div>
    `;

    // Top-right: SP + dynamic cassette label (TAPE #049 -> TAPE #050)
    const topRight = document.createElement('div');
    topRight.className = 'vhs-corner vhs-top-right';

    const spLine = document.createElement('div');
    spLine.className = 'vhs-line';
    spLine.textContent = 'SP';

    this.tapeLabelEl = document.createElement('div');
    this.tapeLabelEl.className = 'vhs-line';

    topRight.append(spLine, this.tapeLabelEl);

    // Bottom-left: 14.11.1996 + real-time counter
    const bottomLeft = document.createElement('div');
    bottomLeft.className = 'vhs-corner vhs-bottom-left';
    const dateLine = document.createElement('div');
    dateLine.className = 'vhs-line';
    dateLine.textContent = '14.11.1996';

    this.counterEl = document.createElement('div');
    this.counterEl.className = 'vhs-line';
    this.counterEl.textContent = '00:00:00';
    bottomLeft.append(dateLine, this.counterEl);

    // Bottom-right: compact finger counts & menu button during play
    const bottomRight = document.createElement('div');
    bottomRight.className = 'vhs-corner vhs-bottom-right';

    this.fingerReadoutEl = document.createElement('div');
    this.fingerReadoutEl.className = 'vhs-line vhs-dim';

    this.menuBtn = document.createElement('button');
    this.menuBtn.type = 'button';
    this.menuBtn.className = 'vhs-btn';
    this.menuBtn.addEventListener('click', () => {
      callbacks.onMenuRequest();
    });

    bottomRight.append(this.fingerReadoutEl, this.menuBtn);
    this.root.append(topLeft, topRight, bottomLeft, bottomRight);
    container.appendChild(this.root);

    this.refreshLanguage();
    onLangChange(() => {
      this.refreshLanguage();
    });

    this.setGameplayControlsVisible(false);
  }

  public refreshLanguage(): void {
    this.tapeLabelEl.textContent =
      this.tapeNum === 49 ? L('TAPE #049', 'KASET #049') : L('TAPE #050', 'KASET #050');
    this.fingerReadoutEl.textContent = L(
      `YOU: ${this.playerFingers}/5  |  GUARANTOR: ${this.kefilFingers}/5`,
      `SEN: ${this.playerFingers}/5  |  KEFİL: ${this.kefilFingers}/5`
    );
    this.menuBtn.textContent = L('[MENU]', '[MENÜ]');
  }

  public setTapeNumber(num: 49 | 50): void {
    this.tapeNum = num;
    this.refreshLanguage();
  }

  public setFingerCounts(playerFingers: number, kefilFingers: number): void {
    this.playerFingers = playerFingers;
    this.kefilFingers = kefilFingers;
    this.refreshLanguage();
  }

  public setGameplayControlsVisible(visible: boolean): void {
    this.fingerReadoutEl.style.display = visible ? 'block' : 'none';
    this.menuBtn.style.display = visible ? 'inline-block' : 'none';
  }

  public resetCounter(): void {
    this.tapeElapsed = 0;
    this.counterEl.textContent = '00:00:00';
  }

  public update(dt: number): void {
    this.tapeElapsed += dt;
    const totalSeconds = Math.floor(this.tapeElapsed);
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const pad = (n: number): string => String(n).padStart(2, '0');
    this.counterEl.textContent = `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
}
