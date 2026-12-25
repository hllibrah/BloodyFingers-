import { getLang, type Language } from './i18n';

export type KefilLineCategory =
  | 'opening'
  | 'playerLostFinger'
  | 'kefilLostFinger'
  | 'lowPlayerFingers'
  | 'taunt'
  | 'playerWin'
  | 'playerLose';

const LINE_POOLS: Record<Language, Record<KefilLineCategory, readonly string[]>> = {
  en: {
    opening: [
      'The tape is rolling. If you’re going to cry, lean toward the bulb.',
      'Win and you walk out. Assuming you still have fingers left to turn the doorknob.',
    ],
    playerLostFinger: [
      'My first finger shook just like that.',
      'When your luck runs dry, my wire stitches are waiting.',
      'One installment settled. The Vault never forgets.',
      'You spilled on the wood... whatever, I’m used to it.',
    ],
    kefilLostFinger: [
      'The Vault hates cheaters... and so do I.',
      'Just another nail... doesn’t matter.',
      'Your hands are still shaking. That luck won’t last.',
    ],
    lowPlayerFingers: [
      'When your luck runs dry, my wire stitches are waiting.',
      'Win and you walk out. Assuming you still have fingers left to turn the doorknob.',
      'I can hear your heartbeat clipping on the tape.',
    ],
    taunt: [
      'The Vault hates cheaters... and so do I.',
      'The tape is rolling. If you’re going to cry, lean toward the bulb.',
      'Think hard. You’ve got plenty of time and very few fingers.',
      'My first finger shook just like that.',
    ],
    playerWin: [
      'So you’re walking out... The Vault only unlocks that door once.',
    ],
    playerLose: [
      'Your debt is paid. Now you take my chair.',
    ],
  },
  tr: {
    opening: [
      'Kamera kayıtta. Ağlayacaksan ışığa doğru eğil.',
      'Kazanırsan çıkarsın. Tabii kapıyı açacak elin kalırsa.',
    ],
    playerLostFinger: [
      'Benim ilk parmağım da böyle titriyordu.',
      'Şansın bittiğinde, tellerim seni bekliyor.',
      'Bir taksit düştü. Kasa unutmaz.',
      'Masayı kirlettin... neyse, alışığım.',
    ],
    kefilLostFinger: [
      'Kasa hile sevmez... ben de.',
      'Bir çivi daha... fark etmez.',
      'Ellerin hâlâ titriyor. Bu şans uzun sürmez.',
    ],
    lowPlayerFingers: [
      'Şansın bittiğinde, tellerim seni bekliyor.',
      'Kazanırsan çıkarsın. Tabii kapıyı açacak elin kalırsa.',
      'Kalbinin sesi kasete kadar geliyor.',
    ],
    taunt: [
      'Kasa hile sevmez... ben de.',
      'Kamera kayıtta. Ağlayacaksan ışığa doğru eğil.',
      'Düşün. Zamanın bol, parmağın az.',
      'Benim ilk parmağım da böyle titriyordu.',
    ],
    playerWin: [
      'Demek çıkıyorsun... Kasa kapıyı sadece bir kez açar.',
    ],
    playerLose: [
      'Borcun bitti. Şimdi benim yerime geçiyorsun.',
    ],
  },
};

let lastLine = '';

export function pickKefilLine(category: KefilLineCategory): string {
  const pool = LINE_POOLS[getLang()][category];
  if (pool.length === 1) {
    lastLine = pool[0];
    return pool[0];
  }
  const candidates = pool.filter((line) => line !== lastLine);
  const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
  lastLine = chosen;
  return chosen;
}
