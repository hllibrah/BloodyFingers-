import { L, onLangChange } from '../core/i18n';

export interface TutorialUICallbacks {
  onClose: () => void;
  onTabChange?: () => void;
}

export class TutorialUI {
  private readonly root: HTMLElement;
  private readonly tagEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly tabButtons: HTMLButtonElement[] = [];
  private readonly bodyEl: HTMLElement;
  private pages: HTMLElement[] = [];
  private readonly prevBtn: HTMLButtonElement;
  private readonly pageLabel: HTMLElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly callbacks: TutorialUICallbacks;
  private currentTab = 0;

  constructor(container: HTMLElement, callbacks: TutorialUICallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'vhs-overlay tutorial-overlay';
    this.root.style.display = 'none';

    const panel = document.createElement('div');
    panel.className = 'tutorial-panel';

    const header = document.createElement('div');
    header.className = 'tutorial-header';

    this.tagEl = document.createElement('div');
    this.tagEl.className = 'tutorial-tag';

    this.titleEl = document.createElement('h2');
    this.titleEl.className = 'tutorial-title';

    header.append(this.tagEl, this.titleEl);

    const tabBar = document.createElement('div');
    tabBar.className = 'tutorial-tabs';

    for (let index = 0; index < 3; index++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tutorial-tab';
      btn.addEventListener('click', () => {
        if (this.currentTab !== index) {
          this.setTab(index);
          this.callbacks.onTabChange?.();
        }
      });
      this.tabButtons.push(btn);
      tabBar.appendChild(btn);
    }

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'tutorial-body';

    const footer = document.createElement('div');
    footer.className = 'tutorial-footer';

    const navGroup = document.createElement('div');
    navGroup.className = 'tutorial-nav-group';

    this.prevBtn = document.createElement('button');
    this.prevBtn.type = 'button';
    this.prevBtn.className = 'vhs-btn';
    this.prevBtn.addEventListener('click', () => {
      this.prevTab();
      this.callbacks.onTabChange?.();
    });

    this.pageLabel = document.createElement('span');
    this.pageLabel.className = 'tutorial-page-indicator';

    this.nextBtn = document.createElement('button');
    this.nextBtn.type = 'button';
    this.nextBtn.className = 'vhs-btn';
    this.nextBtn.addEventListener('click', () => {
      this.nextTab();
      this.callbacks.onTabChange?.();
    });

    navGroup.append(this.prevBtn, this.pageLabel, this.nextBtn);

    this.closeBtn = document.createElement('button');
    this.closeBtn.type = 'button';
    this.closeBtn.className = 'vhs-btn vhs-btn-danger';
    this.closeBtn.addEventListener('click', () => {
      this.callbacks.onClose();
    });

    footer.append(navGroup, this.closeBtn);

    panel.append(header, tabBar, this.bodyEl, footer);
    this.root.appendChild(panel);
    container.appendChild(this.root);

    this.rebuildContent();
    onLangChange(() => {
      this.rebuildContent();
    });
  }

  public rebuildContent(): void {
    this.tagEl.textContent = L(
      'COLLECTION TAPE // FIELD MANUAL',
      'TAHSİLAT KASETİ // KULLANIM KILAVUZU'
    );
    this.titleEl.textContent = L('HOW TO PLAY', 'NASIL OYNANIR');

    const tabLabels = [
      L('[1] RULES & CONTROLS', '[1] KURALLAR & KONTROLLER'),
      L('[2] GAMES (1-4)', '[2] OYUNLAR (1-4)'),
      L('[3] GAMES (5-8)', '[3] OYUNLAR (5-8)'),
    ];
    this.tabButtons.forEach((btn, i) => {
      btn.textContent = tabLabels[i];
    });

    this.prevBtn.textContent = L('[< PREV]', '[< ÖNCEKİ]');
    this.nextBtn.textContent = L('[NEXT >]', '[SONRAKİ >]');
    this.closeBtn.textContent = L('[< BACK TO MENU]', '[< ANA MENÜYE DÖN]');

    this.bodyEl.innerHTML = '';
    const page1 = this.buildRulesPage();
    const page2 = this.buildGamesPageOne();
    const page3 = this.buildGamesPageTwo();
    this.pages = [page1, page2, page3];
    this.bodyEl.append(page1, page2, page3);

    this.setTab(this.currentTab);
  }

  private buildRulesPage(): HTMLElement {
    const page = document.createElement('div');
    page.className = 'tutorial-page';

    const ruleSec = document.createElement('div');
    ruleSec.className = 'tutorial-section';
    const ruleHead = document.createElement('div');
    ruleHead.className = 'tutorial-sec-title';
    ruleHead.textContent = L('// CORE RULES', '// TEMEL KURALLAR');

    const rules = [
      L(
        '• 5 FINGERS = 5 INSTALLMENTS: Both you and the Guarantor start with 5 fingers on the table.',
        '• 5 PARMAK = 5 TAKSİT: Masada hem senin hem Kefil’in 5 parmağı vardır.'
      ),
      L(
        '• CENTER WHEEL: Before every round, the iron wheel spins to choose one of 8 chance/skill games.',
        '• ORTA ÇARK: Her tur başında masanın ortasındaki çark döner ve 8 şans/yetenek oyunundan birini seçer.'
      ),
      L(
        '• PUNISHMENT: The loser lays a hand on the chopping block. When the Guarantor loses, YOU swing the cleaver ([LEFT CLICK]).',
        '• CEZA İNFAZI: Turu kaybeden taraf elini kütüğe uzatır. Rakip satırı indirir; Kefil kaybettiğinde satırı sen vurursun ([SOL TIK]).'
      ),
      L(
        '• FINAL INSTALLMENT: Reaching 0 fingers triggers execution. Lose and TAPE #050 begins; sever the Guarantor’s last finger to escape.',
        '• SON TAKSİT: 0 parmağa düşenin infazı gerçekleşir. Kaybedersen KASET #050 devreye girer; Kefil’in son parmağını kesersen kurtulursun.'
      ),
    ];

    ruleSec.appendChild(ruleHead);
    for (const line of rules) {
      const row = document.createElement('div');
      row.className = 'tutorial-row';
      row.textContent = line;
      ruleSec.appendChild(row);
    }

    const ctrlSec = document.createElement('div');
    ctrlSec.className = 'tutorial-section';
    const ctrlHead = document.createElement('div');
    ctrlHead.className = 'tutorial-sec-title';
    ctrlHead.textContent = L('// CONTROLS', '// KONTROLLER');

    const controls: Array<[string, string]> = [
      [
        '[S] / [↓]',
        L(
          'Peek down at your hidden cards.',
          'Elindeki gizli kartlara bak.'
        ),
      ],
      [
        '[W] / [↑]',
        L(
          'Raise your gaze back up toward the table and the Guarantor.',
          'Bakışını tekrar masaya ve Kefil’in yüzüne kaldır.'
        ),
      ],
      [
        L('[LEFT CLICK]', '[SOL TIK]'),
        L(
          'Pick 3D cards, bottles, or iron cups, swing the cleaver, or guide the Live Wire loop.',
          '3D kartları, şişeleri veya demir bardakları seç, satırı indir ya da Canlı Telde halkayı sür.'
        ),
      ],
      [
        L('[SPACE]', '[BOŞLUK]'),
        L(
          'Start Blood Hook / Blood Cups / Arm Wrestling, hold to reel in Blood Hook, or lock skill checks.',
          'Kanlı Kanca / Üç Bardak / Bilek Güreşi başlat, Kanlı Kancada basılı tutup çek veya zamanlama hamlesi yap.'
        ),
      ],
      [
        '[1] / [2] / [3]',
        L(
          'Cycle VHS/CRT distortion intensity (Low / Medium / High).',
          'VHS/CRT görüntü parazit yoğunluğunu değiştir (Düşük/Orta/Yüksek).'
        ),
      ],
      [
        '[ESC]',
        L(
          'Close this manual and return to the main menu.',
          'Bu kullanım kılavuzunu kapat ve ana menüye dön.'
        ),
      ],
    ];

    ctrlSec.appendChild(ctrlHead);
    for (const [key, desc] of controls) {
      const row = document.createElement('div');
      row.className = 'tutorial-row tutorial-ctrl-row';
      const keySpan = document.createElement('span');
      keySpan.className = 'tutorial-key';
      keySpan.textContent = key;
      const descSpan = document.createElement('span');
      descSpan.textContent = desc;
      row.append(keySpan, descSpan);
      ctrlSec.appendChild(row);
    }

    page.append(ruleSec, ctrlSec);
    return page;
  }

  private buildGameListPage(
    heading: string,
    items: Array<{ name: string; desc: string }>
  ): HTMLElement {
    const page = document.createElement('div');
    page.className = 'tutorial-page';

    const sec = document.createElement('div');
    sec.className = 'tutorial-section';

    const head = document.createElement('div');
    head.className = 'tutorial-sec-title';
    head.textContent = heading;
    sec.appendChild(head);

    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'tutorial-game-item';

      const nameEl = document.createElement('div');
      nameEl.className = 'tutorial-game-name';
      nameEl.textContent = `> ${item.name}`;

      const descEl = document.createElement('div');
      descEl.className = 'tutorial-game-desc';
      descEl.textContent = item.desc;

      card.append(nameEl, descEl);
      sec.appendChild(card);
    }

    page.appendChild(sec);
    return page;
  }

  private buildGamesPageOne(): HTMLElement {
    return this.buildGameListPage(
      L('// WHEEL GAMES (1 - 4)', '// ÇARK OYUNLARI (1 - 4)'),
      [
        {
          name: L('1. BLOOD HOOK (REEL)', '1. KANLI KANCA (MAKARA)'),
          desc: L(
            'Press [SPACE] to begin. Hold [SPACE] or [LEFT CLICK] to lift the iron cage and release to sink it (watch the bottom bounce!). Keep the writhing relic inside your green zone until the gauge hits 100%.',
            'Başlamak için [BOŞLUK] bas. Demir kafesi yükseltmek için [BOŞLUK] veya [SOL TIK] basılı tut, bırakınca iner (dip sekmesine dikkat!). Kıvranan nesneyi yeşil bölgede tutup sayacı %100 yap.'
          ),
        },
        {
          name: L('2. BONE TOWER (BALANCE)', '2. KEMİK KULESİ (DENGE)'),
          desc: L(
            'Take turns pulling 3D wooden blocks from the 9-layer tower and stacking them on top. Click a block, hit [SPACE] / click in the green steady zone ([Q]/[E] rotates view) — whoever collapses the tower loses!',
            'Kefil ile sırayla 9 katlı kuleden 3D blok çekip üste koy. Bloğa tıkla, ardından ibre yeşil alandayken [BOŞLUK] / tıkla ([Q]/[E] açıyı döndürür) — kuleyi deviren kaybeder!'
          ),
        },
        {
          name: L('3. RUSSIAN ROULETTE (6 CHAMBERS)', '3. RUS RULETİ (6 HAZNELİ)'),
          desc: L(
            '1–4 live shells are loaded into the 6-shot cylinder, and roulette continues until every live shell is fired (or someone loses their last finger). Shooting yourself on a blank grants an extra turn; every live shot blows a finger off!',
            '6’lı silindire 1–4 dolu mermi yüklenir ve tüm dolu mermiler bitene kadar (veya bir taraf son parmağını kaybedene kadar) rulet devam eder. Kendine boş sıkarsan ekstra hamle kazanırsın; her dolu mermi bir parmağı anında koparır!'
          ),
        },
        {
          name: L('4. DEADLY 21 (BLACKJACK)', '4. ÖLÜMCÜL 21 (BLACKJACK)'),
          desc: L(
            'Using unique cards from 1–11, get closest to 21 without busting. Going over 21 loses immediately; if both stand, the lower total loses.',
            '1–11 arası eşsiz kartlarla 21’e en yakın toplama ulaşmaya çalış. 21’i aşan taraf anında elenir; iki taraf da durursa düşük kalan kaybeder.'
          ),
        },
      ]
    );
  }

  private buildGamesPageTwo(): HTMLElement {
    return this.buildGameListPage(
      L('// WHEEL GAMES (5 - 8)', '// ÇARK OYUNLARI (5 - 8)'),
      [
        {
          name: L('5. ARM WRESTLING', '5. BİLEK GÜREŞİ'),
          desc: L(
            'Watch the circular timing dial and hit [SPACE] or [LEFT CLICK] inside the yellow target! White center hits break the Guarantor’s surge; misses slam your wrist toward the table.',
            'Dairesel zamanlama çarkında iğne sarı hedefin içindeyken [BOŞLUK] veya [SOL TIK] ile kilitle! Beyaz merkez vuruşu Kefil\'in kolunu sert yatırır; ıskalamak Kefil\'e avantaj verir.'
          ),
        },
        {
          name: L('6. ACID GAME', '6. ASİT OYUNU'),
          desc: L(
            'One of three reagent bottles holds corrosive acid while two hold clean water. The setter hides the acid; the chosen bottle pours directly onto the target finger.',
            'Üç şişeden birinde yakıcı asit, ikisinde temiz su vardır. Hazırlayan asidi gizlice koyar; seçilen şişe doğrudan parmağa dökülür, asit gelirse parmak anında erir.'
          ),
        },
        {
          name: L('7. LIVE WIRE (STEADY HAND)', '7. CANLI TEL (TİTREMEYEN EL)'),
          desc: L(
            'CLICK the glowing gold START ring on the left, then guide the iron loop along the bent live copper wire to the green FINISH without touching it. 3 electric shocks or running out of time loses.',
            'Soldaki altın BAŞLA halkasına TIKLAYIP devreyi aç, ardından demir halkayı bükülmüş canlı tele değdirmeden sağdaki YEŞİL BİTİŞE götür. 3 kez çarpılırsan veya süre biterse kaybedersin.'
          ),
        },
        {
          name: L('8. BLOOD CUPS (SHELL GAME)', '8. ÜÇ BARDAK (BUL KARAYI)'),
          desc: L(
            'Press [SPACE] to begin. Watch where the golden shell goes as 3 heavy iron cups swap, feint, and spin faster across 3 rounds. Pick with [1][2][3] or click — one wrong cup loses.',
            'Başlamak için [BOŞLUK] bas. 3 demir bardağın altına saklanan altın mermiyi 3 hızlanan turda takip et (sahte hamlelere ve ışık titreşimlerine dikkat). [1][2][3] veya tıkla — tek yanlış bardak kaybettirir.'
          ),
        },
      ]
    );
  }

  public setTab(index: number): void {
    const safeIdx = ((index % 3) + 3) % 3;
    this.currentTab = safeIdx;
    this.tabButtons.forEach((btn, i) => {
      btn.classList.toggle('is-active', i === safeIdx);
    });
    this.pages.forEach((page, i) => {
      page.style.display = i === safeIdx ? 'flex' : 'none';
    });
    this.pageLabel.textContent = L(`PAGE ${safeIdx + 1}/3`, `SAYFA ${safeIdx + 1}/3`);
  }

  public nextTab(): void {
    this.setTab(this.currentTab + 1);
  }

  public prevTab(): void {
    this.setTab(this.currentTab - 1);
  }

  public show(): void {
    this.setTab(0);
    this.root.style.display = 'flex';
  }

  public hide(): void {
    this.root.style.display = 'none';
  }

  public isVisible(): boolean {
    return this.root.style.display !== 'none';
  }
}
