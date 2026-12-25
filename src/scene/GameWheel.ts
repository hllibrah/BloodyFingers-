import * as THREE from 'three';
import type { AudioManager } from '../audio/AudioManager';
import { L } from '../core/i18n';
import { createPS1Material, easeInOutCubic, easeOutBack, easeOutCubic } from './GeometryUtils';
import type { SceneManager } from './SceneManager';

export interface WheelGameEntry {
  id: string;
  shortLabelTr: string;
  nameTr: string;
}

interface ActiveSpin {
  games: ReadonlyArray<WheelGameEntry>;
  targetIndex: number;
  startAngle: number;
  targetAngle: number;
  elapsed: number;
  lastTickStep: number;
  stopSoundFired: boolean;
  onLabelChange?: (textTr: string) => void;
  resolve: () => void;
}

const WEDGE_COLORS = ['#2e2118', '#1c211b', '#3a1111', '#27231d', '#1f1d24', '#332417', '#1a2420', '#2d1818'];

export class GameWheel {
  public readonly root = new THREE.Group();

  private readonly sceneManager: SceneManager;
  private readonly audio: AudioManager;

  private readonly wheelRotor = new THREE.Group();
  private readonly faceMesh: THREE.Mesh;
  private readonly pointerPivot = new THREE.Group();
  private faceTexture: THREE.CanvasTexture | null = null;
  private readonly pegMeshes: THREE.Mesh[] = [];

  private active: ActiveSpin | null = null;
  private pointerKick = 0;

  private readonly hiddenY = 0.54;
  private readonly shownY = 0.92;

  constructor(sceneManager: SceneManager, audio: AudioManager) {
    this.sceneManager = sceneManager;
    this.audio = audio;

    this.root.position.set(0, this.hiddenY, 0);
    this.root.rotation.x = -Math.PI / 2;
    this.root.visible = false;

    const rustMat = createPS1Material({
      map: sceneManager.textures.rustyMetal,
      roughness: 0.78,
      metalness: 0.45,
    });
    const darkIronMat = createPS1Material({
      color: 0x201d1a,
      roughness: 0.7,
      metalness: 0.55,
    });

    // Pedestal stalk extending straight downward (-Z in local rotated -PI/2 X space -> -Y world)
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.050, 0.36, 8), rustMat);
    stalk.rotation.x = Math.PI / 2;
    stalk.position.set(0, 0, -0.19);
    stalk.castShadow = true;
    this.root.add(stalk);

    this.root.add(this.wheelRotor);

    // Backing iron drum
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.332, 0.332, 0.028, 24), darkIronMat);
    drum.rotation.x = Math.PI / 2;
    drum.position.z = -0.015;
    drum.castShadow = true;
    this.wheelRotor.add(drum);

    // Outer rusty torus rim
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.018, 6, 24), rustMat);
    rim.castShadow = true;
    this.wheelRotor.add(rim);

    // Painted wedge face facing +Z
    const faceMat = createPS1Material({
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.05,
    });
    this.faceMesh = new THREE.Mesh(new THREE.CircleGeometry(0.325, 32), faceMat);
    this.faceMesh.position.z = 0.002;
    this.faceMesh.receiveShadow = true;
    this.wheelRotor.add(this.faceMesh);

    // Center iron hub bolt
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.044, 0.028, 8), rustMat);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 0.012;
    this.wheelRotor.add(hub);

    // Top 12-o'clock rusty pointer clacker
    this.pointerPivot.position.set(0, 0.368, 0.022);
    const pointerBracket = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.034, 0.032), rustMat);
    pointerBracket.position.y = 0.012;
    this.pointerPivot.add(pointerBracket);

    const pointerTooth = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.078, 4), rustMat);
    pointerTooth.rotation.x = Math.PI;
    pointerTooth.position.y = -0.030;
    pointerTooth.castShadow = true;
    this.pointerPivot.add(pointerTooth);
    this.root.add(this.pointerPivot);

    this.sceneManager.scene.add(this.root);
  }

  private splitLabelLines(text: string): string[] {
    const words = text.trim().split(/\s+/).filter(Boolean);
    if (words.length <= 1) return words.length === 1 ? [words[0]] : [''];
    if (words.length === 2) return [words[0], words[1]];

    let bestIdx = 1;
    let bestDiff = Infinity;
    for (let i = 1; i < words.length; i++) {
      const left = words.slice(0, i).join(' ');
      const right = words.slice(i).join(' ');
      const diff = Math.abs(left.length - right.length);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return [words.slice(0, bestIdx).join(' '), words.slice(bestIdx).join(' ')];
  }

  private rebuildFaceTexture(games: ReadonlyArray<WheelGameEntry>): void {
    const count = Math.max(1, games.length);
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 8;
    const wedgeAngle = (Math.PI * 2) / count;

    ctx.fillStyle = '#121310';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < count; i++) {
      // Wedge i centered at -PI/2 + i * wedgeAngle (12 o'clock when rotZ = i * wedgeAngle)
      const centerAngle = -Math.PI / 2 + i * wedgeAngle;
      const startA = centerAngle - wedgeAngle / 2;
      const endA = centerAngle + wedgeAngle / 2;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, startA, endA);
      ctx.closePath();
      ctx.fillStyle = WEDGE_COLORS[i % WEDGE_COLORS.length];
      ctx.fill();

      // Gritty radial divider
      ctx.strokeStyle = '#090908';
      ctx.lineWidth = 6;
      ctx.stroke();

      // Wedge label oriented upright along radial direction (1 or 2 crisp lines)
      const lines = this.splitLabelLines(games[i].shortLabelTr);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(centerAngle + Math.PI / 2);
      ctx.font = count <= 4 ? 'bold 28px "Courier New", monospace' : 'bold 22px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#090908';
      ctx.lineWidth = 4;
      ctx.fillStyle = '#f0e7d0';

      const yRadii = lines.length === 2 ? [radius * 0.74, radius * 0.56] : [radius * 0.65];
      for (let li = 0; li < lines.length; li++) {
        const rLine = yRadii[li];
        const maxChord = 2 * rLine * Math.sin(wedgeAngle / 2) * 0.86;
        ctx.strokeText(lines[li], 0, -rLine, maxChord);
        ctx.fillText(lines[li], 0, -rLine, maxChord);
      }
      ctx.restore();
    }

    // Inner hub dark ring
    ctx.beginPath();
    ctx.arc(cx, cy, 42, 0, Math.PI * 2);
    ctx.fillStyle = '#171512';
    ctx.fill();
    ctx.strokeStyle = '#5c4338';
    ctx.lineWidth = 5;
    ctx.stroke();

    this.faceTexture?.dispose();
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.faceTexture = tex;

    const mat = this.faceMesh.material as THREE.MeshStandardMaterial;
    mat.map = tex;
    mat.needsUpdate = true;

    // Rebuild perimeter pegs matching wedge boundaries
    for (const p of this.pegMeshes) {
      this.wheelRotor.remove(p);
      p.geometry.dispose();
    }
    this.pegMeshes.length = 0;

    const rustMat = createPS1Material({
      map: this.sceneManager.textures.rustyMetal,
      roughness: 0.72,
      metalness: 0.5,
    });
    for (let i = 0; i < count; i++) {
      const boundaryAngle = Math.PI / 2 - (i - 0.5) * wedgeAngle;
      const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.030, 6), rustMat);
      peg.rotation.x = Math.PI / 2;
      peg.position.set(
        Math.cos(boundaryAngle) * 0.314,
        Math.sin(boundaryAngle) * 0.314,
        0.013
      );
      this.wheelRotor.add(peg);
      this.pegMeshes.push(peg);
    }
  }

  public isSpinning(): boolean {
    return this.active !== null;
  }

  public spinTo(
    games: ReadonlyArray<WheelGameEntry>,
    targetIndex: number,
    onLabelChange?: (textTr: string) => void
  ): Promise<void> {
    this.cancel();

    return new Promise((resolve) => {
      this.rebuildFaceTexture(games);
      const count = Math.max(1, games.length);
      const wedgeAngle = (Math.PI * 2) / count;

      const startAngle = this.wheelRotor.rotation.z;
      const baseTurns = (4 + Math.floor(Math.random() * 2)) * Math.PI * 2;
      // Subtle off-center stop inside the chosen wedge so every spin looks purely organic
      const naturalOffset = (Math.random() - 0.5) * wedgeAngle * 0.44;
      const targetAngle =
        Math.ceil(startAngle / (Math.PI * 2)) * (Math.PI * 2) +
        baseTurns +
        targetIndex * wedgeAngle +
        naturalOffset;

      this.root.position.y = this.hiddenY;
      this.root.visible = true;

      this.sceneManager.setLookModeLocked(true);
      this.sceneManager.setCameraTarget(
        new THREE.Vector3(0, 1.72, 0.22),
        new THREE.Vector3(0, 0.92, 0.0),
        4.5
      );
      onLabelChange?.(
        L(
          'WHEEL SPINNING — SELECTING NEXT GAME...',
          'ÇARK DÖNÜYOR — SIRADAKİ OYUN BELİRLENİYOR...'
        )
      );

      this.active = {
        games,
        targetIndex,
        startAngle,
        targetAngle,
        elapsed: 0,
        lastTickStep: Math.floor(startAngle / wedgeAngle),
        stopSoundFired: false,
        onLabelChange,
        resolve,
      };
    });
  }

  public cancel(): void {
    if (!this.active) return;
    const fin = this.active.resolve;
    this.active = null;
    this.root.visible = false;
    this.sceneManager.resetCameraTarget();
    fin();
  }

  public update(dt: number): void {
    if (this.pointerKick > 0) {
      this.pointerKick = Math.max(0, this.pointerKick - dt * 10);
      this.pointerPivot.rotation.z = -this.pointerKick * 0.42;
    } else {
      this.pointerPivot.rotation.z = 0;
    }

    const job = this.active;
    if (!job) return;

    job.elapsed += dt;
    const t = job.elapsed;
    const count = Math.max(1, job.games.length);
    const wedgeAngle = (Math.PI * 2) / count;

    // 1. Rise (0 -> 0.48s) with weighty overshoot settle
    if (t < 0.48) {
      const k = t / 0.48;
      const ease = easeOutBack(k, 1.08);
      this.root.position.y = THREE.MathUtils.lerp(this.hiddenY, this.shownY, ease);
      return;
    }
    this.root.position.y = this.shownY;

    // 2a. Anticipation Wind-up (0.48 -> 0.66s)
    const windupAngle = job.startAngle - 0.14;
    if (t < 0.66) {
      const k = (t - 0.48) / 0.18;
      this.wheelRotor.rotation.z = THREE.MathUtils.lerp(
        job.startAngle,
        windupAngle,
        easeOutCubic(k)
      );
      return;
    }

    // 2b. Main Spin (0.66 -> 3.36s)
    if (t < 3.36) {
      const k = (t - 0.66) / 2.7;
      const ease = 1 - Math.pow(1 - k, 3.2);
      const angle = THREE.MathUtils.lerp(windupAngle, job.targetAngle, ease);
      this.wheelRotor.rotation.z = angle;

      const step = Math.floor((angle + wedgeAngle * 0.5) / wedgeAngle);
      if (step !== job.lastTickStep) {
        job.lastTickStep = step;
        this.pointerKick = 1;
        this.audio.playWheelTick();
      }
      return;
    }

    // 3. Stop, damped peg settle & Announce (3.36 -> 4.30s)
    if (!job.stopSoundFired) {
      job.stopSoundFired = true;
      this.audio.playWheelStop();
      const chosen = job.games[job.targetIndex];
      job.onLabelChange?.(
        L(`WHEEL STOPPED: ${chosen.nameTr}`, `ÇARK DURDU: ${chosen.nameTr}`)
      );
    }

    const settleElapsed = t - 3.36;
    if (settleElapsed < 0.18) {
      const dampedBounce =
        Math.sin(settleElapsed * 34.0) * Math.exp(-settleElapsed * 16.0) * 0.024;
      this.wheelRotor.rotation.z = job.targetAngle + dampedBounce;
    } else {
      this.wheelRotor.rotation.z = job.targetAngle;
    }

    if (t < 4.30) {
      return;
    }

    // 4. Retract (4.30 -> 4.75s)
    if (t < 4.75) {
      const k = (t - 4.30) / 0.45;
      const ease = easeInOutCubic(k);
      this.root.position.y = THREE.MathUtils.lerp(this.shownY, this.hiddenY, ease);
      if (k > 0.3) {
        this.sceneManager.resetCameraTarget();
      }
      return;
    }

    this.root.visible = false;
    this.sceneManager.resetCameraTarget();
    const resolve = job.resolve;
    this.active = null;
    resolve();
  }

  public dispose(): void {
    this.cancel();
    this.faceTexture?.dispose();
    this.faceTexture = null;
    this.sceneManager.scene.remove(this.root);
  }
}
