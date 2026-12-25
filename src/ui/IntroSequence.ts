import { L, onLangChange } from '../core/i18n';

export class IntroSequence {
  private readonly root: HTMLElement;
  private readonly headerEl: HTMLElement;
  private readonly linesContainer: HTMLElement;
  private readonly skipHintEl: HTMLElement;
  private readonly lineEls: HTMLElement[] = [];

  private active = false;
  private elapsed = 0;
  private readonly totalDuration = 6.0;
  private onCompleteCallback: (() => void) | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'vhs-overlay intro-overlay';
    this.root.style.display = 'none';

    const box = document.createElement('div');
    box.className = 'intro-box';

    this.headerEl = document.createElement('div');
    this.headerEl.className = 'intro-header';

    this.linesContainer = document.createElement('div');
    this.linesContainer.className = 'intro-lines';

    for (let i = 0; i < 3; i++) {
      const p = document.createElement('div');
      p.className = 'intro-line';
      this.linesContainer.appendChild(p);
      this.lineEls.push(p);
    }

    this.skipHintEl = document.createElement('div');
    this.skipHintEl.className = 'intro-skip';

    this.refreshLanguage();
    onLangChange(() => {
      this.refreshLanguage();
    });

    box.append(this.headerEl, this.linesContainer, this.skipHintEl);
    this.root.appendChild(box);
    container.appendChild(this.root);

    this.root.addEventListener('click', () => {
      if (this.active) {
        this.finish();
      }
    });
  }

  public refreshLanguage(): void {
    this.headerEl.textContent = L(
      'BLOODYFINGERS // TAPE #049 // 14.11.1996 // DEBT COLLECTION DIVISION',
      'BLOODYFINGERS // KASET #049 // 14.11.1996 // KASA TAHSİLAT BÖLÜMÜ'
    );
    const texts = [
      L(
        'Your debt is overdue. The Vault dragged you down into the slaughterhouse basement.',
        'Borcun vadesi doldu. Kasa seni mezbaha bodrumuna indirdi.'
      ),
      L(
        'The Guarantor across from you failed to pay his own debt in that same chair years ago.',
        'Karşındaki Kefil, yıllar önce aynı sandalyede kendi borcunu ödeyemedi.'
      ),
      L(
        'You have 5 fingers on the table. Every loss is an installment. Hit zero and the tape rolls over.',
        'Masada 5 parmağın var. Her kayıp bir taksit. Sıfıra düşersen kaset değişir.'
      ),
    ];
    for (let i = 0; i < this.lineEls.length; i++) {
      this.lineEls[i].textContent = texts[i];
    }
    this.skipHintEl.textContent = L('[CLICK TO SKIP]', '[GEÇMEK İÇİN TIKLA]');
  }

  public start(onComplete: () => void): void {
    this.refreshLanguage();
    this.active = true;
    this.elapsed = 0;
    this.onCompleteCallback = onComplete;
    for (const el of this.lineEls) {
      el.classList.remove('is-visible');
    }
    this.root.style.display = 'flex';
  }

  public skipIfActive(): boolean {
    if (!this.active) return false;
    this.finish();
    return true;
  }

  private finish(): void {
    if (!this.active) return;
    this.active = false;
    this.root.style.display = 'none';
    const cb = this.onCompleteCallback;
    this.onCompleteCallback = null;
    cb?.();
  }

  public update(dt: number): void {
    if (!this.active) return;
    this.elapsed += dt;

    if (this.elapsed >= 0.45) this.lineEls[0].classList.add('is-visible');
    if (this.elapsed >= 1.95) this.lineEls[1].classList.add('is-visible');
    if (this.elapsed >= 3.55) this.lineEls[2].classList.add('is-visible');

    if (this.elapsed >= this.totalDuration) {
      this.finish();
    }
  }
}
