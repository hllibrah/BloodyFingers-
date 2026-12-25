import * as THREE from 'three';

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function rgbCss(r: number, g: number, b: number, a = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return a < 1 ? `rgba(${cr},${cg},${cb},${a})` : `rgb(${cr},${cg},${cb})`;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

export class TextureLibrary {
  public readonly concreteWall: THREE.CanvasTexture;
  public readonly concreteFloor: THREE.CanvasTexture;
  public readonly tableWood: THREE.CanvasTexture;
  public readonly choppingBlock: THREE.CanvasTexture;
  public readonly rustyMetal: THREE.CanvasTexture;
  public readonly kefilSkin: THREE.CanvasTexture;
  public readonly playerSkin: THREE.CanvasTexture;
  public readonly butcherApron: THREE.CanvasTexture;
  public readonly dirtyBandage: THREE.CanvasTexture;
  public readonly freshBlood: THREE.CanvasTexture;

  private readonly all: THREE.CanvasTexture[];

  constructor() {
    this.concreteWall = this.buildConcreteWall();
    this.concreteFloor = this.buildConcreteFloor();
    this.tableWood = this.buildTableWood();
    this.choppingBlock = this.buildChoppingBlock();
    this.rustyMetal = this.buildRustyMetal();
    this.kefilSkin = this.buildKefilSkin();
    this.playerSkin = this.buildPlayerSkin();
    this.butcherApron = this.buildButcherApron();
    this.dirtyBandage = this.buildDirtyBandage();
    this.freshBlood = this.buildFreshBlood();

    this.all = [
      this.concreteWall,
      this.concreteFloor,
      this.tableWood,
      this.choppingBlock,
      this.rustyMetal,
      this.kefilSkin,
      this.playerSkin,
      this.butcherApron,
      this.dirtyBandage,
      this.freshBlood,
    ];
  }

  private buildConcreteWall(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const rng = createRng(101);

    // Base mottled concrete between #1c1f1a (28,31,26) and #2b2e26 (43,46,38)
    for (let y = 0; y < size; y += 2) {
      for (let x = 0; x < size; x += 2) {
        const patch =
          Math.sin(x * 0.08 + y * 0.04) * 0.25 +
          Math.cos(x * 0.05 - y * 0.09) * 0.25 +
          0.5;
        const n = rng() * 0.45 + patch * 0.55;
        const r = lerpChannel(28, 43, n);
        const g = lerpChannel(31, 46, n);
        const b = lerpChannel(26, 38, n);
        ctx.fillStyle = rgbCss(r, g, b);
        ctx.fillRect(x, y, 2, 2);
      }
    }

    // Damp mold streaks dripping vertically
    for (let i = 0; i < 18; i++) {
      const x = Math.floor(rng() * size);
      const y = Math.floor(rng() * (size * 0.5));
      const h = 16 + Math.floor(rng() * 58);
      const w = 1 + Math.floor(rng() * 3);
      ctx.fillStyle = rgbCss(19, 23, 17, 0.55);
      ctx.fillRect(x, y, w, h);
    }

    // Faint concrete form seams
    ctx.fillStyle = rgbCss(18, 20, 16, 0.55);
    ctx.fillRect(0, 63, size, 1);
    ctx.fillRect(63, 0, 1, size);

    // Grime speckles
    for (let i = 0; i < 220; i++) {
      const x = Math.floor(rng() * size);
      const y = Math.floor(rng() * size);
      const dark = rng() > 0.35;
      ctx.fillStyle = dark ? rgbCss(16, 18, 15, 0.6) : rgbCss(50, 52, 44, 0.35);
      ctx.fillRect(x, y, 1, 1);
    }

    return finalizeTexture(canvas, 3, 2);
  }

  private buildConcreteFloor(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const rng = createRng(202);

    for (let y = 0; y < size; y += 2) {
      for (let x = 0; x < size; x += 2) {
        const n = rng() * 0.7 + 0.15;
        const r = lerpChannel(22, 36, n);
        const g = lerpChannel(24, 38, n);
        const b = lerpChannel(20, 32, n);
        ctx.fillStyle = rgbCss(r, g, b);
        ctx.fillRect(x, y, 2, 2);
      }
    }

    // Cracked tile seams
    ctx.fillStyle = rgbCss(14, 15, 13, 0.8);
    ctx.fillRect(0, 0, size, 1);
    ctx.fillRect(0, 64, size, 1);
    ctx.fillRect(0, 0, 1, size);
    ctx.fillRect(64, 0, 1, size);

    // Dark grime and dried drainage stains
    for (let i = 0; i < 14; i++) {
      const cx = Math.floor(rng() * size);
      const cy = Math.floor(rng() * size);
      const rad = 6 + Math.floor(rng() * 14);
      ctx.fillStyle = rng() > 0.7 ? rgbCss(48, 12, 12, 0.35) : rgbCss(15, 17, 14, 0.45);
      ctx.fillRect(cx - rad / 2, cy - rad / 2, rad, rad);
    }

    return finalizeTexture(canvas, 3, 3);
  }

  private buildTableWood(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const rng = createRng(303);

    // #2e2118 base (46,33,24) with grain lines toward #1a110b (26,17,11)
    for (let y = 0; y < size; y++) {
      const plankBand = y % 32 === 0 ? 0.85 : 0;
      for (let x = 0; x < size; x++) {
        const grain =
          Math.sin(y * 0.55 + Math.sin(x * 0.08) * 3.0) * 0.35 +
          rng() * 0.35;
        const t = Math.min(1, Math.max(0, grain + plankBand));
        const r = lerpChannel(46, 26, t);
        const g = lerpChannel(33, 17, t);
        const b = lerpChannel(24, 11, t);
        ctx.fillStyle = rgbCss(r, g, b);
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // Deep scratches (#1a110b)
    ctx.strokeStyle = rgbCss(26, 17, 11, 0.9);
    ctx.lineWidth = 1;
    for (let i = 0; i < 24; i++) {
      const x1 = Math.floor(rng() * size);
      const y1 = Math.floor(rng() * size);
      const dx = Math.floor((rng() - 0.5) * 38);
      const dy = Math.floor((rng() - 0.5) * 14);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 + dx, y1 + dy);
      ctx.stroke();
    }

    // Old dried blood stains (#3a0b0b -> 58,11,11)
    for (let i = 0; i < 10; i++) {
      const bx = Math.floor(rng() * size);
      const by = Math.floor(rng() * size);
      const count = 8 + Math.floor(rng() * 14);
      for (let j = 0; j < count; j++) {
        const ox = bx + Math.floor((rng() - 0.5) * 18);
        const oy = by + Math.floor((rng() - 0.5) * 14);
        const w = 2 + Math.floor(rng() * 5);
        const h = 2 + Math.floor(rng() * 4);
        ctx.fillStyle = rgbCss(58, 11, 11, 0.45 + rng() * 0.35);
        ctx.fillRect(ox, oy, w, h);
      }
    }

    return finalizeTexture(canvas);
  }

  private buildChoppingBlock(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const rng = createRng(404);

    // Base scarred wood
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const grain = Math.sin(x * 0.3 + Math.cos(y * 0.09) * 2.0) * 0.25 + rng() * 0.3;
        const r = lerpChannel(50, 26, Math.max(0, grain));
        const g = lerpChannel(36, 17, Math.max(0, grain));
        const b = lerpChannel(26, 11, Math.max(0, grain));
        ctx.fillStyle = rgbCss(r, g, b);
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // Center dark soaked blood pool (#3a0b0b)
    for (let i = 0; i < 60; i++) {
      const ox = 64 + Math.floor((rng() - 0.5) * 76);
      const oy = 64 + Math.floor((rng() - 0.5) * 68);
      const w = 3 + Math.floor(rng() * 8);
      const h = 2 + Math.floor(rng() * 6);
      ctx.fillStyle = rgbCss(58, 11, 11, 0.45 + rng() * 0.4);
      ctx.fillRect(ox, oy, w, h);
    }

    // Dense deep cleaver hack marks (#1a110b) + blood-filled grooves
    for (let i = 0; i < 38; i++) {
      const cx = 18 + Math.floor(rng() * 92);
      const cy = 22 + Math.floor(rng() * 84);
      const len = 10 + Math.floor(rng() * 28);
      const ang = (rng() - 0.5) * 0.55;
      const dx = Math.round(Math.cos(ang) * len);
      const dy = Math.round(Math.sin(ang) * len);

      ctx.strokeStyle = rgbCss(22, 13, 9, 0.95);
      ctx.lineWidth = rng() > 0.6 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx - dx / 2, cy - dy / 2);
      ctx.lineTo(cx + dx / 2, cy + dy / 2);
      ctx.stroke();

      if (rng() > 0.45) {
        ctx.strokeStyle = rgbCss(72, 10, 10, 0.7);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx - dx / 2, cy - dy / 2 + 1);
        ctx.lineTo(cx + dx / 2, cy + dy / 2 + 1);
        ctx.stroke();
      }
    }

    return finalizeTexture(canvas);
  }

  private buildRustyMetal(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const rng = createRng(505);

    // #3d2b22 (61,43,34) to #5c4338 (92,67,56)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = rng();
        const r = lerpChannel(61, 92, n);
        const g = lerpChannel(43, 67, n);
        const b = lerpChannel(34, 56, n);
        ctx.fillStyle = rgbCss(r, g, b);
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // Pitted iron & rust specks
    for (let i = 0; i < 120; i++) {
      const x = Math.floor(rng() * size);
      const y = Math.floor(rng() * size);
      const w = 1 + Math.floor(rng() * 3);
      const h = 1 + Math.floor(rng() * 2);
      ctx.fillStyle =
        rng() > 0.5 ? rgbCss(42, 28, 22, 0.75) : rgbCss(108, 66, 44, 0.6);
      ctx.fillRect(x, y, w, h);
    }

    return finalizeTexture(canvas);
  }

  private buildKefilSkin(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const rng = createRng(606);

    // #8c8575 (140,133,117) bruised toward #1f1414 (31,20,20)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const mottling = Math.sin(x * 0.25) * Math.cos(y * 0.25) * 0.15 + rng() * 0.2;
        const r = lerpChannel(140, 95, Math.max(0, mottling));
        const g = lerpChannel(133, 88, Math.max(0, mottling));
        const b = lerpChannel(117, 76, Math.max(0, mottling));
        ctx.fillStyle = rgbCss(r, g, b);
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // Bruises and scar grime (#1f1414)
    for (let i = 0; i < 45; i++) {
      const x = Math.floor(rng() * size);
      const y = Math.floor(rng() * size);
      ctx.fillStyle = rgbCss(31, 20, 20, 0.28 + rng() * 0.3);
      ctx.fillRect(x, y, 1 + Math.floor(rng() * 3), 1 + Math.floor(rng() * 2));
    }

    return finalizeTexture(canvas);
  }

  private buildPlayerSkin(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const rng = createRng(707);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = rng() * 0.25;
        const r = lerpChannel(150, 118, n);
        const g = lerpChannel(127, 98, n);
        const b = lerpChannel(109, 84, n);
        ctx.fillStyle = rgbCss(r, g, b);
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // Dirt & knuckle grime
    for (let i = 0; i < 40; i++) {
      const x = Math.floor(rng() * size);
      const y = Math.floor(rng() * size);
      ctx.fillStyle = rgbCss(48, 34, 28, 0.28);
      ctx.fillRect(x, y, 2, 1 + Math.floor(rng() * 2));
    }

    return finalizeTexture(canvas);
  }

  private buildButcherApron(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const rng = createRng(808);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const weave = ((x + y) % 2) * 0.2 + rng() * 0.35;
        const r = lerpChannel(27, 40, weave);
        const g = lerpChannel(25, 36, weave);
        const b = lerpChannel(22, 31, weave);
        ctx.fillStyle = rgbCss(r, g, b);
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // Dried blood smears (#3a0b0b)
    for (let i = 0; i < 28; i++) {
      const x = Math.floor(rng() * size);
      const y = Math.floor(rng() * size);
      const w = 2 + Math.floor(rng() * 7);
      const h = 3 + Math.floor(rng() * 10);
      ctx.fillStyle = rgbCss(58, 11, 11, 0.55 + rng() * 0.3);
      ctx.fillRect(x, y, w, h);
    }

    return finalizeTexture(canvas);
  }

  private buildDirtyBandage(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const rng = createRng(909);

    for (let y = 0; y < size; y++) {
      const wrapShadow = y % 8 === 0 ? 0.55 : 0;
      for (let x = 0; x < size; x++) {
        const t = Math.min(1, wrapShadow + rng() * 0.25);
        const r = lerpChannel(132, 88, t);
        const g = lerpChannel(124, 80, t);
        const b = lerpChannel(106, 68, t);
        ctx.fillStyle = rgbCss(r, g, b);
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // Soaked blood patches
    for (let i = 0; i < 14; i++) {
      const x = Math.floor(rng() * size);
      const y = Math.floor(rng() * size);
      ctx.fillStyle = rgbCss(58, 11, 11, 0.55);
      ctx.fillRect(x, y, 3 + Math.floor(rng() * 5), 2 + Math.floor(rng() * 4));
    }

    return finalizeTexture(canvas);
  }

  private buildFreshBlood(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const rng = createRng(1010);

    // Deep dark wet blood #7a0404 (122,4,4)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = rng();
        const r = lerpChannel(122, 82, n);
        const g = lerpChannel(4, 2, n);
        const b = lerpChannel(4, 2, n);
        ctx.fillStyle = rgbCss(r, g, b);
        ctx.fillRect(x, y, 1, 1);
      }
    }

    return finalizeTexture(canvas);
  }

  public dispose(): void {
    for (const tex of this.all) {
      tex.dispose();
    }
  }
}
