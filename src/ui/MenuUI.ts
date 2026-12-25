import { L, onLangChange, toggleLang, type Language } from '../core/i18n';
import type { VHSIntensity } from '../core/types';

export interface MenuUICallbacks {
  onPlay: () => void;
  onPractice: () => void;
  onTutorial: () => void;
  onVolumeChange: (vol: number) => void;
  onVHSIntensityChange: (intensity: VHSIntensity) => void;
  onLanguageChange?: (lang: Language) => void;
}

const VOLUME_STEPS = [0, 0.25, 0.5, 0.75, 1.0];
const VHS_ORDER: VHSIntensity[] = ['low', 'medium', 'high'];

export class MenuUI {
  private readonly root: HTMLElement;
  private readonly tagEl: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly practiceBtn: HTMLButtonElement;
  private readonly tutorialBtn: HTMLButtonElement;
  private readonly volumeBtn: HTMLButtonElement;
  private readonly vhsBtn: HTMLButtonElement;
  private readonly langBtn: HTMLButtonElement;
  private readonly footerNoteEl: HTMLElement;

  private volumeIndex = 3; // 0.75
  private vhsIndex = 1; // 'medium'

  constructor(container: HTMLElement, callbacks: MenuUICallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'vhs-overlay menu-overlay';

    const panel = document.createElement('div');
    panel.className = 'menu-panel';

    this.tagEl = document.createElement('div');
    this.tagEl.className = 'menu-tag';

    const title = document.createElement('h1');
    title.className = 'menu-title';
    title.textContent = 'BLOODYFINGERS';

    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'menu-subtitle';

    const list = document.createElement('div');
    list.className = 'menu-list';

    this.playBtn = document.createElement('button');
    this.playBtn.type = 'button';
    this.playBtn.className = 'menu-item menu-item-primary';
    this.playBtn.addEventListener('click', () => {
      callbacks.onPlay();
    });

    this.practiceBtn = document.createElement('button');
    this.practiceBtn.type = 'button';
    this.practiceBtn.className = 'menu-item';
    this.practiceBtn.addEventListener('click', () => {
      callbacks.onPractice();
    });

    this.tutorialBtn = document.createElement('button');
    this.tutorialBtn.type = 'button';
    this.tutorialBtn.className = 'menu-item';
    this.tutorialBtn.addEventListener('click', () => {
      callbacks.onTutorial();
    });

    this.volumeBtn = document.createElement('button');
    this.volumeBtn.type = 'button';
    this.volumeBtn.className = 'menu-item';
    this.volumeBtn.addEventListener('click', () => {
      this.volumeIndex = (this.volumeIndex + 1) % VOLUME_STEPS.length;
      const vol = VOLUME_STEPS[this.volumeIndex];
      this.renderVolumeLabel();
      callbacks.onVolumeChange(vol);
    });

    this.vhsBtn = document.createElement('button');
    this.vhsBtn.type = 'button';
    this.vhsBtn.className = 'menu-item';
    this.vhsBtn.addEventListener('click', () => {
      this.vhsIndex = (this.vhsIndex + 1) % VHS_ORDER.length;
      const preset = VHS_ORDER[this.vhsIndex];
      this.renderVHSLabel();
      callbacks.onVHSIntensityChange(preset);
    });

    this.langBtn = document.createElement('button');
    this.langBtn.type = 'button';
    this.langBtn.className = 'menu-item';
    this.langBtn.addEventListener('click', () => {
      const next = toggleLang();
      callbacks.onLanguageChange?.(next);
    });

    this.footerNoteEl = document.createElement('div');
    this.footerNoteEl.className = 'menu-footnote';

    this.refreshLanguage();
    onLangChange(() => {
      this.refreshLanguage();
    });

    list.append(
      this.playBtn,
      this.practiceBtn,
      this.tutorialBtn,
      this.volumeBtn,
      this.vhsBtn,
      this.langBtn
    );
    panel.append(this.tagEl, title, this.subtitleEl, list, this.footerNoteEl);
    this.root.appendChild(panel);
    container.appendChild(this.root);
  }

  public refreshLanguage(): void {
    this.tagEl.textContent = L(
      'VAULT DEBT COLLECTION ARCHIVE // 1996',
      'KASA TAHSİLAT ARŞİVİ // 1996'
    );
    this.subtitleEl.textContent = L('TAPE #049', 'KASET #049');
    this.playBtn.textContent = L('> PLAY TAPE', '> KASETİ OYNAT');
    this.practiceBtn.textContent = L('> PRACTICE MODE (TEST GAMES)', '> ALIŞTIRMA ALANI (OYUNLARI DENE)');
    this.tutorialBtn.textContent = L('> HOW TO PLAY', '> NASIL OYNANIR');
    this.renderVolumeLabel();
    this.renderVHSLabel();
    this.langBtn.textContent = L('> LANGUAGE: ENGLISH', '> DİL: TÜRKÇE');
    this.footerNoteEl.textContent = L(
      '8 CHANCE & SKILL GAMES // 5 FINGERS = 5 INSTALLMENTS // NO CHEATS, NO MERCY',
      '8 ŞANS & YETENEK OYUNU // 5 PARMAK = 5 TAKSİT // HİLE YOK, MERHAMET YOK'
    );
  }

  private renderVolumeLabel(): void {
    const pct = Math.round(VOLUME_STEPS[this.volumeIndex] * 100);
    this.volumeBtn.textContent = L(`> VOLUME: ${pct}%`, `> SES SEVİYESİ: %${pct}`);
  }

  private renderVHSLabel(): void {
    const preset = VHS_ORDER[this.vhsIndex];
    const presetLabel =
      preset === 'low'
        ? L('LOW', 'DÜŞÜK')
        : preset === 'medium'
          ? L('MEDIUM', 'ORTA')
          : L('HIGH', 'YÜKSEK');
    this.vhsBtn.textContent = L(
      `> VHS/CRT INTENSITY: ${presetLabel}`,
      `> VHS/CRT YOĞUNLUĞU: ${presetLabel}`
    );
  }

  public setVHSIntensity(preset: VHSIntensity): void {
    const idx = VHS_ORDER.indexOf(preset);
    if (idx >= 0) {
      this.vhsIndex = idx;
      this.renderVHSLabel();
    }
  }

  public show(): void {
    this.root.style.display = 'flex';
  }

  public hide(): void {
    this.root.style.display = 'none';
  }
}
