# Bloody Fingers // Kaset #049

**[Tarayıcıda Oyna (itch.io)](https://hllibrah.itch.io/bloody-fingers)**

Three.js, TypeScript ve WebGL ile yapay zekâ araçları desteğiyle geliştirilmiş, **8 farklı 3D mini oyun** içeren masaüstü gerilim web oyunu.

> **Not:** Bu proje yapay zekâ (AI) araçları desteğiyle geliştirilmiştir.

## Özellikler
- **8 3D Mini Oyun:** Kanlı Kanca, Kemik Kulesi, Rus Ruleti, Ölümcül 21, Bilek Güreşi, Asit Oyunu, Canlı Tel, Üç Bardak
- **Görsel & Atmosfer:** Prosedürel 3D sahne/doku üretimi, özel VHS/CRT post-processing efektleri
- **Ses:** Web Audio API tabanlı prosedürel ses sistemi
- **Yapay Zekâ Rakip:** Ayrı oyun durumu mimarisiyle çalışan AI rakip (**Kefil**)
- **Dil Desteği:** Türkçe ve İngilizce
- **Alıştırma Modu:** İstediğiniz mini oyunu doğrudan deneyebilme

## Teknolojiler
- TypeScript
- Three.js (WebGL)
- Vite
- Web Audio API

## Yerelde Çalıştırma
```bash
npm install
npm run dev
```

## Üretim Derlemesi (Static / itch.io uyumlu)
```bash
npm run build
```
Derleme sonrası `dist/` klasörünün içeriği (`index.html` ve `assets/`) doğrudan statik web sunucularında veya **itch.io (HTML)** üzerinde çalıştırılabilir.
