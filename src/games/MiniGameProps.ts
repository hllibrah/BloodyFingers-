import * as THREE from 'three';
import type { Side } from '../core/types';
import { applyDeterministicJitter, createPS1Material } from '../scene/GeometryUtils';
import type { TextureLibrary } from '../scene/ProceduralTextures';

function makeNearestTex(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createCardFrontTexture(
  rank: string,
  subtitle: string,
  accentHex: string,
  cursed = false
): THREE.CanvasTexture {
  const w = 96;
  const h = 144;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // High-contrast aged parchment or cursed crimson
  ctx.fillStyle = cursed ? '#2b0a0a' : '#d8d0bc';
  ctx.fillRect(0, 0, w, h);

  // Subtle grime corners
  ctx.fillStyle = cursed ? 'rgba(130,6,6,0.35)' : 'rgba(60,46,32,0.16)';
  ctx.fillRect(6, 14, 24, 28);
  ctx.fillRect(58, 92, 28, 34);

  // Crisp double border frame
  ctx.strokeStyle = cursed ? '#bd1818' : '#261e16';
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  // Top-left & bottom-right corner indices
  ctx.fillStyle = accentHex;
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(rank, 11, 24);
  ctx.textAlign = 'right';
  ctx.fillText(rank, w - 11, h - 12);

  // Huge bold center symbol/rank readable at 240p
  ctx.font = rank.length > 1 ? 'bold 42px monospace' : 'bold 50px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rank, w / 2, h / 2 - 4);

  // Subtitle strip
  ctx.font = 'bold 11px monospace';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = cursed ? '#f0c4c4' : '#261e16';
  ctx.fillText(subtitle, w / 2, h - 28);

  return makeNearestTex(canvas);
}

export function createCardBackTexture(): THREE.CanvasTexture {
  const w = 96;
  const h = 144;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1d1512';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#6c1b1b';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.strokeRect(14, 14, w - 28, h - 28);

  ctx.beginPath();
  ctx.moveTo(14, 14);
  ctx.lineTo(w - 14, h - 14);
  ctx.moveTo(w - 14, 14);
  ctx.lineTo(14, h - 14);
  ctx.stroke();

  ctx.fillStyle = 'rgba(110,12,12,0.48)';
  ctx.fillRect(28, 52, 40, 40);

  return makeNearestTex(canvas);
}

export function createCardMesh(
  frontTex: THREE.CanvasTexture,
  backTex: THREE.CanvasTexture
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(0.125, 0.0045, 0.175);
  const sideMat = createPS1Material({ color: 0x3b332b, roughness: 0.88 });
  const frontMat = createPS1Material({ map: frontTex, roughness: 0.78 });
  const backMat = createPS1Material({ map: backTex, roughness: 0.82 });

  // BoxGeometry face order: +X, -X, +Y (front), -Y (back), +Z, -Z
  const mesh = new THREE.Mesh(geo, [
    sideMat,
    sideMat,
    frontMat,
    backMat,
    sideMat,
    sideMat,
  ]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createDieFaceTexture(pips: number): THREE.CanvasTexture {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ddd4be';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#5f5443';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, size - 3, size - 3);

  const c = size / 2;
  const o = 12;
  const coords: Record<number, Array<[number, number]>> = {
    1: [[c, c]],
    2: [
      [o, o],
      [size - o, size - o],
    ],
    3: [
      [o, o],
      [c, c],
      [size - o, size - o],
    ],
    4: [
      [o, o],
      [size - o, o],
      [o, size - o],
      [size - o, size - o],
    ],
    5: [
      [o, o],
      [size - o, o],
      [c, c],
      [o, size - o],
      [size - o, size - o],
    ],
    6: [
      [o, o],
      [size - o, o],
      [o, c],
      [size - o, c],
      [o, size - o],
      [size - o, size - o],
    ],
  };

  ctx.fillStyle = pips === 1 ? '#8f0808' : '#120f0d';
  const pipSize = pips === 1 ? 10 : 8;
  for (const [px, py] of coords[pips] ?? []) {
    ctx.fillRect(px - pipSize / 2, py - pipSize / 2, pipSize, pipSize);
  }
  return makeNearestTex(canvas);
}

const dieFaceTextureCache = new Map<number, THREE.CanvasTexture>();

function getDieFaceTexture(pips: number): THREE.CanvasTexture {
  const existing = dieFaceTextureCache.get(pips);
  if (existing) return existing;
  const tex = createDieFaceTexture(pips);
  dieFaceTextureCache.set(pips, tex);
  return tex;
}

export function createBoneDieMesh(): THREE.Mesh {
  const geo = applyDeterministicJitter(
    new THREE.BoxGeometry(0.056, 0.056, 0.056),
    0.0014,
    881
  );
  // BoxGeometry materials: [+X=3, -X=4, +Y=1, -Y=6, +Z=2, -Z=5]
  const mats = [3, 4, 1, 6, 2, 5].map((face) =>
    createPS1Material({
      map: getDieFaceTexture(face),
      roughness: 0.72,
    })
  );
  const mesh = new THREE.Mesh(geo, mats);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function orientDieToFace(die: THREE.Object3D, face: number, yaw = 0): void {
  die.rotation.set(0, yaw, 0);
  switch (face) {
    case 1:
      break;
    case 2:
      die.rotation.x = -Math.PI / 2;
      break;
    case 3:
      die.rotation.z = Math.PI / 2;
      break;
    case 4:
      die.rotation.z = -Math.PI / 2;
      break;
    case 5:
      die.rotation.x = Math.PI / 2;
      break;
    case 6:
      die.rotation.x = Math.PI;
      break;
  }
}

export function createDiceCupMesh(textures: TextureLibrary): THREE.Group {
  const cup = new THREE.Group();
  const metalMat = createPS1Material({
    map: textures.rustyMetal,
    roughness: 0.72,
    metalness: 0.48,
    side: THREE.DoubleSide,
  });

  // Slightly larger cup so 3x 0.056m bone dice fit cleanly underneath
  const body = new THREE.Mesh(
    applyDeterministicJitter(
      new THREE.CylinderGeometry(0.068, 0.088, 0.135, 10, 1, true),
      0.002,
      891
    ),
    metalMat
  );
  body.position.y = 0.068;
  body.castShadow = true;
  body.receiveShadow = true;
  cup.add(body);

  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.069, 0.069, 0.01, 10), metalMat);
  lid.position.y = 0.135;
  lid.castShadow = true;
  cup.add(lid);

  return cup;
}

export interface RevolverRig {
  root: THREE.Group;
  clothPad: THREE.Mesh;
  gunBody: THREE.Group;
  cylinder: THREE.Group;
  bulletMeshes: THREE.Mesh[];
  muzzleFlash: THREE.PointLight;
  setChamberLoadVisual: (liveCount: number) => void;
}

export function createRevolverModel(textures: TextureLibrary): RevolverRig {
  const root = new THREE.Group();

  // Dark stained cloth pad (kept flat on table separately from aiming root)
  const clothMat = createPS1Material({
    map: textures.butcherApron,
    roughness: 0.96,
  });
  const clothPad = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.25, 0.006, 12),
    clothMat
  );
  clothPad.receiveShadow = true;

  const gunBody = new THREE.Group();
  gunBody.scale.setScalar(1.35);
  root.add(gunBody);

  const brushedMetalMat = createPS1Material({
    map: textures.rustyMetal,
    color: 0xb7b2aa,
    roughness: 0.48,
    metalness: 0.68,
  });
  const bluedSteelMat = createPS1Material({
    color: 0x262321,
    roughness: 0.42,
    metalness: 0.72,
  });
  const steelAccentMat = createPS1Material({
    color: 0x6b6762,
    roughness: 0.38,
    metalness: 0.78,
  });
  const walnutMat = createPS1Material({
    color: 0x4e2d18,
    roughness: 0.82,
    metalness: 0.05,
  });
  const brassMat = createPS1Material({
    color: 0xd4a442,
    roughness: 0.35,
    metalness: 0.82,
  });
  const boreMat = new THREE.MeshBasicMaterial({ color: 0x070606 });

  // 1. Open Cylinder Window Frame (lower receiver, top strap, recoil shield, front crane)
  const lowerReceiver = new THREE.Mesh(
    new THREE.BoxGeometry(0.030, 0.022, 0.095),
    bluedSteelMat
  );
  lowerReceiver.position.set(0, 0.014, 0.006);
  lowerReceiver.castShadow = true;
  gunBody.add(lowerReceiver);

  const topStrap = new THREE.Mesh(
    new THREE.BoxGeometry(0.024, 0.009, 0.088),
    bluedSteelMat
  );
  topStrap.position.set(0, 0.074, 0.012);
  topStrap.castShadow = true;
  gunBody.add(topStrap);

  // Rear notch sight on top strap
  const rearSight = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 0.007, 0.012),
    steelAccentMat
  );
  rearSight.position.set(0, 0.081, -0.024);
  gunBody.add(rearSight);

  // Rounded recoil shield behind cylinder + front crane block
  const recoilShield = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 0.018, 10),
    bluedSteelMat
  );
  recoilShield.rotation.x = Math.PI / 2;
  recoilShield.position.set(0, 0.044, -0.022);
  recoilShield.castShadow = true;
  gunBody.add(recoilShield);

  const frontCrane = new THREE.Mesh(
    new THREE.BoxGeometry(0.024, 0.038, 0.018),
    bluedSteelMat
  );
  frontCrane.position.set(0, 0.036, 0.044);
  gunBody.add(frontCrane);

  // 2. Octagonal Heavy Barrel, Top Rib, Front Sight, Underlug, Ejector Rod & Muzzle Bore
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0125, 0.014, 0.17, 8),
    brushedMetalMat
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.052, 0.132);
  barrel.castShadow = true;
  gunBody.add(barrel);

  const topRib = new THREE.Mesh(
    new THREE.BoxGeometry(0.010, 0.007, 0.165),
    bluedSteelMat
  );
  topRib.position.set(0, 0.067, 0.130);
  gunBody.add(topRib);

  const frontSight = new THREE.Mesh(
    new THREE.BoxGeometry(0.004, 0.012, 0.016),
    steelAccentMat
  );
  frontSight.position.set(0, 0.075, 0.204);
  frontSight.rotation.x = 0.28;
  gunBody.add(frontSight);

  const muzzleBore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0068, 0.0068, 0.008, 8),
    boreMat
  );
  muzzleBore.rotation.x = Math.PI / 2;
  muzzleBore.position.set(0, 0.052, 0.216);
  gunBody.add(muzzleBore);

  const underlug = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.016, 0.115),
    bluedSteelMat
  );
  underlug.position.set(0, 0.034, 0.106);
  underlug.castShadow = true;
  gunBody.add(underlug);

  const ejectorRod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0042, 0.0042, 0.13, 6),
    steelAccentMat
  );
  ejectorRod.rotation.x = Math.PI / 2;
  ejectorRod.position.set(0, 0.027, 0.112);
  gunBody.add(ejectorRod);

  // 3. Hollow 3-Piece Trigger Guard, Curved Trigger & Hammer Spur
  const guardFront = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.026, 0.006), bluedSteelMat);
  guardFront.position.set(0, -0.004, 0.008);
  guardFront.rotation.x = -0.22;
  gunBody.add(guardFront);

  const guardBottom = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.005, 0.042), bluedSteelMat);
  guardBottom.position.set(0, -0.016, -0.011);
  gunBody.add(guardBottom);

  const guardRear = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.024, 0.006), bluedSteelMat);
  guardRear.position.set(0, -0.004, -0.030);
  guardRear.rotation.x = 0.25;
  gunBody.add(guardRear);

  const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.018, 0.007), steelAccentMat);
  trigger.position.set(0, -0.001, -0.013);
  trigger.rotation.x = 0.35;
  gunBody.add(trigger);

  const hammerBody = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.022, 0.018), steelAccentMat);
  hammerBody.position.set(0, 0.068, -0.038);
  hammerBody.rotation.x = -0.42;
  gunBody.add(hammerBody);

  const hammerSpur = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.007, 0.018), steelAccentMat);
  hammerSpur.position.set(0, 0.080, -0.050);
  hammerSpur.rotation.x = -0.2;
  gunBody.add(hammerSpur);

  // 4. Sculpted Two-Tone Walnut Grip (aligned with createGripHandMesh at (0, -0.018, -0.092))
  const backstrap = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.098, 0.016), bluedSteelMat);
  backstrap.position.set(0, -0.018, -0.084);
  backstrap.rotation.x = 0.44;
  gunBody.add(backstrap);

  const upperGrip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.052, 0.036), walnutMat);
  upperGrip.position.set(0, -0.001, -0.064);
  upperGrip.rotation.x = 0.38;
  upperGrip.castShadow = true;
  gunBody.add(upperGrip);

  const lowerGrip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.052, 0.042), walnutMat);
  lowerGrip.position.set(0, -0.038, -0.084);
  lowerGrip.rotation.x = 0.50;
  lowerGrip.castShadow = true;
  gunBody.add(lowerGrip);

  const buttCap = new THREE.Mesh(new THREE.BoxGeometry(0.033, 0.010, 0.044), steelAccentMat);
  buttCap.position.set(0, -0.062, -0.098);
  buttCap.rotation.x = 0.50;
  gunBody.add(buttCap);

  for (const sx of [-0.0155, 0.0155]) {
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.003, 6), brassMat);
    screw.rotation.z = Math.PI / 2;
    screw.position.set(sx, -0.018, -0.072);
    gunBody.add(screw);
  }

  // 5. Rotating Fluted 6-Chamber Cylinder
  const cylinder = new THREE.Group();
  cylinder.position.set(0, 0.045, 0.012);
  gunBody.add(cylinder);

  const drum = new THREE.Mesh(
    new THREE.CylinderGeometry(0.029, 0.029, 0.052, 12),
    brushedMetalMat
  );
  drum.rotation.x = Math.PI / 2;
  drum.castShadow = true;
  cylinder.add(drum);

  // Outer flutes & front/rear chamber bores
  for (let i = 0; i < 6; i++) {
    const fluteA = ((i + 0.5) / 6) * Math.PI * 2;
    const flute = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.038, 6), bluedSteelMat);
    flute.rotation.x = Math.PI / 2;
    flute.position.set(Math.cos(fluteA) * 0.0295, Math.sin(fluteA) * 0.0295, 0);
    cylinder.add(flute);

    const boreA = (i / 6) * Math.PI * 2;
    const bx = Math.cos(boreA) * 0.017;
    const by = Math.sin(boreA) * 0.017;
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.0064, 0.0064, 0.053, 6), boreMat);
    bore.rotation.x = Math.PI / 2;
    bore.position.set(bx, by, 0);
    cylinder.add(bore);
  }

  const bulletMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const bx = Math.cos(a) * 0.017;
    const by = Math.sin(a) * 0.017;
    const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.0058, 0.0058, 0.056, 6), brassMat);
    casing.rotation.x = Math.PI / 2;
    casing.position.set(bx, by, 0);
    casing.visible = false;
    cylinder.add(casing);
    bulletMeshes.push(casing);
  }

  const muzzleFlash = new THREE.PointLight(0xffb44c, 0, 2.2, 2);
  muzzleFlash.position.set(0, 0.052, 0.25);
  gunBody.add(muzzleFlash);

  return {
    root,
    clothPad,
    gunBody,
    cylinder,
    bulletMeshes,
    muzzleFlash,
    setChamberLoadVisual: (liveCount: number) => {
      for (let i = 0; i < bulletMeshes.length; i++) {
        bulletMeshes[i].visible = i < liveCount;
      }
    },
  };
}

/**
 * Compact low-poly gripping hand attached to gunBody's grip when a side
 * shoots its own table-resting hand (keeping the real articulated hand on the table).
 */
export function createGripHandMesh(side: Side, textures: TextureLibrary): THREE.Group {
  const group = new THREE.Group();
  const skinMat = createPS1Material({
    map: side === 'player' ? textures.playerSkin : textures.kefilSkin,
    roughness: 0.88,
  });
  const wrapMat = createPS1Material({
    map: side === 'player' ? textures.rustyMetal : textures.dirtyBandage,
    roughness: 0.85,
  });

  // Palm wrapped around rear/sides of grip
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.056, 0.046), skinMat);
  palm.position.set(0, -0.018, -0.082);
  palm.rotation.x = 0.42;
  palm.castShadow = true;
  group.add(palm);

  // Curled middle/ring/pinky fingers wrapping front of grip
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.012, 0.022), skinMat);
    f.position.set(0, -0.016 - i * 0.014, -0.056 - i * 0.004);
    group.add(f);
  }

  // Trigger finger reaching into trigger guard
  const triggerFinger = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.044), skinMat);
  triggerFinger.position.set(0.018, 0.008, -0.036);
  group.add(triggerFinger);

  // Wrist stub with cuff (player) or dirty bandage (kefil)
  const wrist = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.036, 0.07), skinMat);
  wrist.position.set(0, -0.038, -0.125);
  wrist.rotation.x = 0.25;
  group.add(wrist);

  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.024, 7), wrapMat);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0, -0.035, -0.112);
  group.add(cuff);

  return group;
}

export interface ChaliceRig {
  group: THREE.Group;
  liquidMat: THREE.MeshStandardMaterial;
}

export function createChaliceMesh(textures: TextureLibrary): ChaliceRig {
  const group = new THREE.Group();
  const metalMat = createPS1Material({
    map: textures.rustyMetal,
    roughness: 0.68,
    metalness: 0.52,
    side: THREE.DoubleSide,
  });

  // Base foot
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.042, 0.022, 8), metalMat);
  base.position.y = 0.011;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Narrow stem
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.056, 7), metalMat);
  stem.position.y = 0.05;
  stem.castShadow = true;
  group.add(stem);

  // Tapered goblet cup (hollow top)
  const bowl = new THREE.Mesh(
    applyDeterministicJitter(
      new THREE.CylinderGeometry(0.052, 0.026, 0.072, 9, 1, true),
      0.0014,
      912
    ),
    metalMat
  );
  bowl.position.y = 0.112;
  bowl.castShadow = true;
  bowl.receiveShadow = true;
  group.add(bowl);

  const bowlBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.006, 9), metalMat);
  bowlBottom.position.y = 0.078;
  group.add(bowlBottom);

  // Recessed liquid surface disc (dark wine/water normally, turns toxic green if poisoned on reveal)
  const liquidMat = createPS1Material({
    color: 0x261012,
    roughness: 0.25,
    metalness: 0.1,
  });
  const liquid = new THREE.Mesh(new THREE.CircleGeometry(0.045, 9), liquidMat);
  liquid.rotation.x = -Math.PI / 2;
  liquid.position.y = 0.126;
  group.add(liquid);

  return { group, liquidMat };
}

export function createPoisonVialMesh(): THREE.Group {
  const vial = new THREE.Group();
  const glassMat = createPS1Material({
    color: 0x1b3b17,
    emissive: 0x143811,
    emissiveIntensity: 0.9,
    roughness: 0.28,
    metalness: 0.15,
  });
  const corkMat = createPS1Material({
    color: 0x5c4338,
    roughness: 0.95,
  });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.052, 7), glassMat);
  body.castShadow = true;
  vial.add(body);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.018, 7), glassMat);
  neck.position.y = 0.034;
  vial.add(neck);

  const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.008, 0.012, 6), corkMat);
  cork.position.y = 0.046;
  vial.add(cork);

  return vial;
}

export interface AcidBottleRig {
  group: THREE.Group;
  liquidMat: THREE.MeshStandardMaterial;
  spoutLocal: THREE.Vector3;
}

export function createAcidBottleMesh(textures: TextureLibrary): AcidBottleRig {
  const group = new THREE.Group();
  const bottleMat = createPS1Material({
    color: 0x1d231b,
    roughness: 0.42,
    metalness: 0.14,
  });
  const labelMat = createPS1Material({
    map: textures.dirtyBandage,
    color: 0xb7ae96,
    roughness: 0.94,
  });

  // Grimy reagent bottle cylinder
  const body = new THREE.Mesh(
    applyDeterministicJitter(new THREE.CylinderGeometry(0.036, 0.038, 0.095, 9), 0.0012, 915),
    bottleMat
  );
  body.position.y = 0.0475;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Weathered paper label band around body
  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0385, 0.039, 0.044, 9), labelMat);
  label.position.y = 0.048;
  group.add(label);

  // Tapered shoulder
  const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.036, 0.022, 9), bottleMat);
  shoulder.position.y = 0.106;
  shoulder.castShadow = true;
  group.add(shoulder);

  // Pouring neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.015, 0.028, 8), bottleMat);
  neck.position.y = 0.130;
  neck.castShadow = true;
  group.add(neck);

  // Flared pouring lip
  const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.015, 0.009, 8), bottleMat);
  lip.position.y = 0.145;
  group.add(lip);

  // Liquid meniscus visible at lip / shoulder
  const liquidMat = createPS1Material({
    color: 0x1b2219,
    roughness: 0.25,
    metalness: 0.1,
  });
  const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.006, 8), liquidMat);
  liquid.position.y = 0.142;
  group.add(liquid);

  return {
    group,
    liquidMat,
    spoutLocal: new THREE.Vector3(0, 0.145, 0),
  };
}

export function createAcidDropperMesh(): THREE.Group {
  const dropper = new THREE.Group();
  const glassMat = createPS1Material({
    color: 0x3b6e10,
    emissive: 0x2e5c08,
    emissiveIntensity: 1.0,
    roughness: 0.28,
    metalness: 0.15,
  });
  const bulbMat = createPS1Material({
    color: 0x1c1714,
    roughness: 0.92,
  });

  const ampoule = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.008, 0.048, 7), glassMat);
  ampoule.castShadow = true;
  dropper.add(ampoule);

  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.018, 6), glassMat);
  tip.rotation.x = Math.PI;
  tip.position.y = -0.033;
  dropper.add(tip);

  const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.016, 0.022, 7), bulbMat);
  bulb.position.y = 0.034;
  dropper.add(bulb);

  return dropper;
}

export function createBottleGripHandMesh(side: Side, textures: TextureLibrary): THREE.Group {
  const group = new THREE.Group();
  const skinMat = createPS1Material({
    map: side === 'player' ? textures.playerSkin : textures.kefilSkin,
    roughness: 0.88,
  });
  const wrapMat = createPS1Material({
    map: side === 'player' ? textures.rustyMetal : textures.dirtyBandage,
    roughness: 0.85,
  });

  // Palm resting on +X side of bottle body
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.056, 0.046), skinMat);
  palm.position.set(0.046, 0.054, 0);
  palm.castShadow = true;
  group.add(palm);

  // 3 curled fingers wrapping around bottle
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.013, 0.018), skinMat);
    f.position.set(0.024, 0.036 + i * 0.017, 0.026);
    f.rotation.y = 0.25;
    group.add(f);
  }

  // Thumb on rear side
  const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.016), skinMat);
  thumb.position.set(0.024, 0.068, -0.026);
  thumb.rotation.y = -0.25;
  group.add(thumb);

  // Wrist stub with cuff (player) or dirty bandage (kefil)
  const wrist = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.034, 0.042), skinMat);
  wrist.position.set(0.088, 0.052, 0);
  group.add(wrist);

  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.024, 7), wrapMat);
  cuff.rotation.z = Math.PI / 2;
  cuff.position.set(0.082, 0.052, 0);
  group.add(cuff);

  return group;
}

export interface PadlockPinRig {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  spring: THREE.Mesh;
  baseY: number;
}

export interface PadlockRig {
  root: THREE.Group;
  shackle: THREE.Group;
  pins: PadlockPinRig[];
  pickGroup: THREE.Group;
}

/**
 * Procedural PS1 butcher/fillet knife pointing straight down (-Y) with tip at local (0, 0, 0).
 */
export function createFilletKnifeMesh(textures: TextureLibrary): THREE.Group {
  const knife = new THREE.Group();

  const rustBladeMat = createPS1Material({
    map: textures.rustyMetal,
    roughness: 0.42,
    metalness: 0.72,
  });
  const edgeMat = createPS1Material({
    color: 0xa4aba8,
    roughness: 0.24,
    metalness: 0.88,
  });
  const ironMat = createPS1Material({
    color: 0x22201d,
    roughness: 0.68,
    metalness: 0.62,
  });
  const handleMat = createPS1Material({
    map: textures.tableWood,
    roughness: 0.9,
  });

  // Sharp pointed tip cone (vertex pointing -Y at exact local y = 0)
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.042, 4), edgeMat);
  tip.rotation.x = Math.PI;
  tip.rotation.y = Math.PI / 4;
  tip.position.y = 0.021;
  tip.castShadow = true;
  knife.add(tip);

  // Tapered main steel blade above tip (y = 0.04 .. 0.14)
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.102, 0.0035), rustBladeMat);
  blade.position.y = 0.090;
  blade.castShadow = true;
  knife.add(blade);

  const cuttingEdge = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.098, 0.002), edgeMat);
  cuttingEdge.position.set(0.0085, 0.088, 0);
  knife.add(cuttingEdge);

  // Iron bolster guard
  const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.012, 0.014), ironMat);
  bolster.position.y = 0.145;
  bolster.castShadow = true;
  knife.add(bolster);

  // Worn wooden handle (+Y)
  const handle = new THREE.Mesh(
    applyDeterministicJitter(new THREE.BoxGeometry(0.020, 0.082, 0.018, 1, 2, 1), 0.001, 955),
    handleMat
  );
  handle.position.y = 0.190;
  handle.castShadow = true;
  knife.add(handle);

  return knife;
}

/**
 * Tabletop cutaway rusted iron padlock with 4 vertical brass pins, springs, pick wire, and shackle.
 */
export function createPadlockRig(textures: TextureLibrary): PadlockRig {
  const root = new THREE.Group();

  const ironMat = createPS1Material({
    map: textures.rustyMetal,
    roughness: 0.72,
    metalness: 0.62,
  });
  const darkMetalMat = createPS1Material({
    color: 0x161814,
    roughness: 0.82,
    metalness: 0.45,
  });
  const springMat = createPS1Material({
    color: 0x56594f,
    roughness: 0.55,
    metalness: 0.7,
  });
  const shearMat = createPS1Material({
    color: 0xc29338,
    roughness: 0.42,
    metalness: 0.75,
  });
  const pickMat = createPS1Material({
    color: 0xbac2be,
    roughness: 0.25,
    metalness: 0.88,
  });

  // Padlock base, side walls, top housing, and back plate leaving cutaway window open (+Z)
  const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.21, 0.022), ironMat);
  backPlate.position.set(0, 0.11, -0.026);
  backPlate.castShadow = true;
  backPlate.receiveShadow = true;
  root.add(backPlate);

  const cavityBack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.008), darkMetalMat);
  cavityBack.position.set(0, 0.11, -0.011);
  root.add(cavityBack);

  const bottomWall = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.026, 0.072), ironMat);
  bottomWall.position.set(0, 0.013, 0);
  bottomWall.castShadow = true;
  root.add(bottomWall);

  const topWall = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.026, 0.072), ironMat);
  topWall.position.set(0, 0.205, 0);
  topWall.castShadow = true;
  root.add(topWall);

  for (const sx of [-1, 1]) {
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.215, 0.072), ironMat);
    sideWall.position.set(sx * 0.154, 0.11, 0);
    sideWall.castShadow = true;
    root.add(sideWall);
  }

  // Horizontal shear line rail across cutaway window
  const shearBar = new THREE.Mesh(new THREE.BoxGeometry(0.275, 0.006, 0.012), shearMat);
  shearBar.position.set(0, 0.125, 0.014);
  root.add(shearBar);

  // Shackle U-arch on top (lifts upward when unlocked)
  const shackle = new THREE.Group();
  const shackleArch = new THREE.Mesh(
    new THREE.TorusGeometry(0.092, 0.016, 7, 16, Math.PI),
    pickMat
  );
  shackleArch.position.set(0, 0.255, 0);
  shackleArch.castShadow = true;
  shackle.add(shackleArch);
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.06, 7), pickMat);
    leg.position.set(sx * 0.092, 0.228, 0);
    leg.castShadow = true;
    shackle.add(leg);
  }
  root.add(shackle);

  // 4 Vertical Brass Tumbler Pins + top springs
  const pins: PadlockPinRig[] = [];
  const pinXs = [-0.096, -0.032, 0.032, 0.096];
  for (let i = 0; i < 4; i++) {
    const px = pinXs[i];
    const baseY = 0.048;

    const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.065, 6), springMat);
    spring.position.set(px, 0.165, 0.008);
    root.add(spring);

    const group = new THREE.Group();
    group.position.set(px, baseY, 0.010);

    const bodyMat = createPS1Material({
      color: 0xc29232,
      roughness: 0.42,
      metalness: 0.72,
    });
    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.056, 8), bodyMat);
    cylinder.position.y = 0.028;
    cylinder.castShadow = true;
    group.add(cylinder);

    const groove = new THREE.Mesh(new THREE.BoxGeometry(0.031, 0.005, 0.031), shearMat);
    groove.position.y = 0.032;
    group.add(groove);

    root.add(group);
    pins.push({ group, bodyMat, spring, baseY });
  }

  // Sliding steel lockpick wire entering from right-bottom slot
  const pickGroup = new THREE.Group();
  pickGroup.position.set(pinXs[0], 0.036, 0.018);

  const pickShaft = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.006, 0.006), pickMat);
  pickShaft.position.set(0.115, -0.004, 0);
  pickGroup.add(pickShaft);

  const pickTip = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.018, 0.008), pickMat);
  pickTip.position.set(0, 0.006, 0);
  pickGroup.add(pickTip);

  root.add(pickGroup);

  return { root, shackle, pins, pickGroup };
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        m.dispose();
      }
    }
  });
}
