import * as THREE from 'three';

/**
 * Deterministic spatial hash returning a float in [0, 1).
 */
export function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1597334677) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

/**
 * Applies deterministic spatial vertex jitter so shared corners on boxes/cylinders
 * move identically without tearing seams.
 */
export function applyDeterministicJitter(
  geometry: THREE.BufferGeometry,
  amount: number,
  seed = 1337,
  options: { preserveTopFaceYThreshold?: number } = {}
): THREE.BufferGeometry {
  const pos = geometry.attributes.position;
  if (!pos || amount <= 0) {
    return geometry;
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const qx = Math.round(x * 1000);
    const qy = Math.round(y * 1000);
    const qz = Math.round(z * 1000);

    const dx = (hash3(qx, qy, qz, seed) - 0.5) * 2 * amount;
    const dy =
      options.preserveTopFaceYThreshold !== undefined && y >= options.preserveTopFaceYThreshold
        ? 0
        : (hash3(qx, qy, qz, seed + 17) - 0.5) * 2 * amount;
    const dz = (hash3(qx, qy, qz, seed + 53) - 0.5) * 2 * amount;

    pos.setXYZ(i, x + dx, y + dy, z + dz);
  }

  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Creates a PS1-style sharp flat-shaded MeshStandardMaterial.
 */
export function createPS1Material(
  params: THREE.MeshStandardMaterialParameters = {}
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    flatShading: true,
    roughness: 0.9,
    metalness: 0.05,
    ...params,
  });
}

// ============================================================================
// Motion & Easing Curves
// ============================================================================

function clamp01(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

export function easeOutQuad(t: number): number {
  const k = clamp01(t);
  return 1 - (1 - k) * (1 - k);
}

export function easeOutCubic(t: number): number {
  const k = clamp01(t);
  return 1 - Math.pow(1 - k, 3);
}

export function easeInOutCubic(t: number): number {
  const k = clamp01(t);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

export function easeInExpo(t: number): number {
  const k = clamp01(t);
  return k === 0 ? 0 : Math.pow(2, 10 * k - 10);
}

export function easeOutBack(t: number, overshoot = 1.25): number {
  const k = clamp01(t);
  const c1 = overshoot;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
}

// ============================================================================
// Physical Bounding-Box Grounding & Contact Shadows
// ============================================================================

const tmpGroundBox = new THREE.Box3();
let cachedContactShadowTex: THREE.CanvasTexture | null = null;

/**
 * Aligns any Object3D so its lowest world-space bounding-box point sits flush
 * on surfaceY (minus optional sinkOffset for embedded objects).
 */
export function groundObjectOnSurface(
  obj: THREE.Object3D,
  surfaceY: number,
  sinkOffset = 0
): number {
  obj.updateMatrixWorld(true);
  tmpGroundBox.setFromObject(obj);
  if (!tmpGroundBox.isEmpty()) {
    obj.position.y += surfaceY - tmpGroundBox.min.y - sinkOffset;
    obj.updateMatrixWorld(true);
  }
  return obj.position.y;
}

function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTex) return cachedContactShadowTex;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half - 2);
  grad.addColorStop(0, 'rgba(4, 5, 4, 0.92)');
  grad.addColorStop(0.55, 'rgba(4, 5, 4, 0.50)');
  grad.addColorStop(1, 'rgba(4, 5, 4, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  cachedContactShadowTex = tex;
  return tex;
}

/**
 * Creates a soft dark contact shadow decal plane resting right on a flat surface.
 */
export function createContactShadowMesh(
  radiusX: number,
  radiusZ: number,
  opacity = 0.42
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2);
  const mat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}
