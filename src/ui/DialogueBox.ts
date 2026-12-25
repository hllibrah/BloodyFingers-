import { L, onLangChange } from '../core/i18n';

export class DialogueBox {
  private readonly root: HTMLElement;
  private readonly speakerEl: HTMLElement;
  private readonly textEl: HTMLElement;

  private fullText = '';
  private charIndex = 0;
  private typeTimer = 0;
  private holdTimer = 0;
  private speaking = false;

  private readonly onTick?: () => void;
  private readonly onSpeakStateChange?: (speaking: boolean) => void;

  constructor(
    container: HTMLElement,
    options: {
      onTick?: () => void;
      onSpeakStateChange?: (speaking: boolean) => void;
    } = {}
  ) {
    this.onTick = options.onTick;
    this.onSpeakStateChange = options.onSpeakStateChange;

    this.root = document.createElement('div');
    this.root.className = 'dialogue-box';
    this.root.style.display = 'none';

    this.speakerEl = document.createElement('span');
    this.speakerEl.className = 'dialogue-speaker';
    this.speakerEl.textContent = L('GUARANTOR: ', 'KEFİL: ');

    onLangChange(() => {
      this.speakerEl.textContent = L('GUARANTOR: ', 'KEFİL: ');
    });

    this.textEl = document.createElement('span');
    this.textEl.className = 'dialogue-text';

    this.root.append(this.speakerEl, this.textEl);
    container.appendChild(this.root);
  }

  public say(line: string, holdSeconds = 3.2): void {
    this.speakerEl.textContent = L('GUARANTOR: ', 'KEFİL: ');
    this.fullText = `"${line}"`;
    this.charIndex = 0;
    this.typeTimer = 0;
    this.holdTimer = holdSeconds;
    this.textEl.textContent = '';
    this.root.style.display = 'block';
    this.setSpeaking(true);
  }

  public hide(): void {
    this.fullText = '';
    this.charIndex = 0;
    this.holdTimer = 0;
    this.root.style.display = 'none';
    this.setSpeaking(false);
  }

  private setSpeaking(val: boolean): void {
    if (this.speaking === val) return;
    this.speaking = val;
    this.onSpeakStateChange?.(val);
  }

  public update(dt: number): void {
    if (!this.fullText) return;

    if (this.charIndex < this.fullText.length) {
      this.typeTimer += dt;
      while (this.typeTimer >= 0.032 && this.charIndex < this.fullText.length) {
        this.typeTimer -= 0.032;
        this.charIndex++;
        this.textEl.textContent = this.fullText.slice(0, this.charIndex);
        if (this.charIndex % 2 === 1) {
          this.onTick?.();
        }
      }
      if (this.charIndex >= this.fullText.length) {
        this.setSpeaking(false);
      }
    } else if (this.holdTimer > 0) {
      this.holdTimer -= dt;
      if (this.holdTimer <= 0) {
        this.hide();
      }
    }
  }
}
