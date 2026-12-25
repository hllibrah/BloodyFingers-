export class RuleCard {
  private readonly root: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly line1El: HTMLElement;
  private readonly line2El: HTMLElement;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'rule-card';
    this.root.style.display = 'none';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'rule-title';

    this.line1El = document.createElement('div');
    this.line1El.className = 'rule-line';

    this.line2El = document.createElement('div');
    this.line2El.className = 'rule-line';

    this.root.append(this.titleEl, this.line1El, this.line2El);
    container.appendChild(this.root);
  }

  public show(titleTr: string, lines: [string, string]): void {
    this.titleEl.textContent = titleTr;
    this.line1El.textContent = lines[0];
    this.line2El.textContent = lines[1];
    this.root.style.display = 'block';
  }

  public hide(): void {
    this.root.style.display = 'none';
  }
}
