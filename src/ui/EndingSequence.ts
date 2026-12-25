import { L } from '../core/i18n';

export interface EndingSequenceCallbacks {
  onRestart: () => void;
}

export class EndingSequence {
  private readonly root: HTMLElement;
  private readonly badgeEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly actionBtn: HTMLButtonElement;

  constructor(container: HTMLElement, callbacks: EndingSequenceCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'vhs-overlay ending-overlay';
    this.root.style.display = 'none';

    const box = document.createElement('div');
    box.className = 'ending-box';

    this.badgeEl = document.createElement('div');
    this.badgeEl.className = 'ending-badge';

    this.titleEl = document.createElement('h2');
    this.titleEl.className = 'ending-title';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'ending-body';

    this.actionBtn = document.createElement('button');
    this.actionBtn.type = 'button';
    this.actionBtn.className = 'menu-item menu-item-primary';
    this.actionBtn.addEventListener('click', () => {
      this.hide();
      callbacks.onRestart();
    });

    box.append(this.badgeEl, this.titleEl, this.bodyEl, this.actionBtn);
    this.root.appendChild(box);
    container.appendChild(this.root);
  }

  public showWin(remainingFingers: number): void {
    this.root.classList.remove('is-lose');
    this.badgeEl.textContent = L(
      'COLLECTION TAPE TERMINATED // TAPE #049',
      'TAHSİLAT KASETİ SONLANDI // KASET #049'
    );
    this.titleEl.textContent = L(
      'DEBT SETTLED — YOU SURVIVED',
      'BORÇ KAPANDI — HAYATTA KALDIN'
    );
    this.bodyEl.innerHTML = L(
      `
      <p>The Guarantor collapsed across the table. The camera clicked shut.</p>
      <p>With <strong>${remainingFingers} finger(s)</strong> left on your hand, you were thrown into the dark alley.</p>
      <p>The Vault let you walk — a living warning never to owe a dime again.</p>
    `,
      `
      <p>Kefil masanın üstünde parçalandı. Kamera kapandı.</p>
      <p>Elinde kalan <strong>${remainingFingers} parmak</strong> ile karanlık sokağa fırlatıldın.</p>
      <p>Kasa seni serbest bıraktı — bir daha asla borçlanmayacak canlı bir ibret olarak.</p>
    `
    );
    this.actionBtn.textContent = L('> REWIND TAPE', '> KASETİ BAŞA SAR');
    this.root.style.display = 'flex';
  }

  public showLose(): void {
    this.root.classList.add('is-lose');
    this.badgeEl.textContent = L(
      'RECORDING CONTINUES // TAPE #049 -> TAPE #050',
      'KAYIT DEVAM EDİYOR // KASET #049 -> KASET #050'
    );
    this.titleEl.textContent = L('0 FINGERS — TAPE #050', '0 PARMAK — KASET #050');
    this.bodyEl.innerHTML = L(
      `
      <p>The camcorder never stopped rolling. The chains moved from your wrists to your throat.</p>
      <p>As rusted wire stitches locked your jaw shut, the cellar door bolted from the outside.</p>
      <p><strong>You are the cellar's new "Guarantor" now.</strong></p>
    `,
      `
      <p>Kamera kaydı durmadı. Zincirler bileklerinden boynuna taşındı.</p>
      <p>Paslı dikiş telleri çeneni sabitlerken bodrum kapısı dışarıdan kilitlendi.</p>
      <p><strong>Bodrumun yeni "Kefil"i artık sensin.</strong></p>
    `
    );
    this.actionBtn.textContent = L('> PLAY NEW TAPE', '> YENİ KASETİ OYNAT');
    this.root.style.display = 'flex';
  }

  public hide(): void {
    this.root.style.display = 'none';
  }
}
