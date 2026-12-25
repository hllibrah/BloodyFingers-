import * as THREE from 'three';
import type { AudioManager } from '../audio/AudioManager';
import { L } from '../core/i18n';
import { easeInExpo, easeOutCubic } from './GeometryUtils';
import type { SceneManager } from './SceneManager';

interface CursorHijackOptions {
  isBlocked: () => boolean;
  sayKefil: (line: string, hold?: number) => void;
}

type HijackStage = 'lunge' | 'grip' | 'throw' | 'recover';

export class CursorHijackEffect {
  private readonly sceneManager: SceneManager;
  private readonly audio: AudioManager;
  private readonly options: CursorHijackOptions;
  private readonly fakeCursorEl: HTMLElement;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly clickTimes: number[] = [];

  private readonly grabWorldPos = new THREE.Vector3();
  private readonly throwEndWorldPos = new THREE.Vector3();
  private readonly tmpHandPos = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  private active = false;
  private stage: HijackStage = 'lunge';
  private elapsed = 0;
  private cooldown = 0;
  private tauntIdx = 0;

  private gripTriggered = false;
  private throwTriggered = false;
  private bounceFired = false;

  private cursorX = 0;
  private cursorY = 0;
  private cursorVx = 0;
  private cursorVy = 0;
  private cursorRot = 0;
  private cursorRotVel = 0;

  constructor(
    sceneManager: SceneManager,
    audio: AudioManager,
    _uiContainer: HTMLElement,
    options: CursorHijackOptions
  ) {
    this.sceneManager = sceneManager;
    this.audio = audio;
    this.options = options;

    this.fakeCursorEl = document.createElement('div');
    this.fakeCursorEl.className = 'fake-hijack-cursor';
    this.fakeCursorEl.style.display = 'none';
    this.fakeCursorEl.innerHTML = `
      <svg width="22" height="26" viewBox="0 0 22 26" xmlns="http://www.w3.org/2000/svg">
        <polygon points="1,1 1,21 6,16 10,24 13,22 9,14 17,14" fill="#ffffff" stroke="#080808" stroke-width="2" stroke-linejoin="miter"/>
      </svg>
    `;
    document.body.appendChild(this.fakeCursorEl);

    this.sceneManager.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('blur', this.onWindowBlur);
  }

  private onWindowBlur = (): void => {
    this.cancel();
  };

  private unprojectAtDistance(clientX: number, clientY: number, dist: number, out: THREE.Vector3): void {
    const sm = this.sceneManager;
    const rect = sm.renderer.domElement.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.pointerNdc.x = ((clientX - rect.left) / w) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / h) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, sm.camera);
    out.copy(this.raycaster.ray.origin).addScaledVector(this.raycaster.ray.direction, dist);
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || this.active || this.cooldown > 0) return;
    if (this.options.isBlocked()) return;

    const sm = this.sceneManager;
    const rect = sm.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, sm.camera);
    const hits = this.raycaster.intersectObject(sm.kefil.getHitTarget(), true);
    if (hits.length === 0) return;

    const now = performance.now();
    this.clickTimes.push(now);
    while (this.clickTimes.length > 0 && now - this.clickTimes[0] > 1800) {
      this.clickTimes.shift();
    }

    if (this.clickTimes.length === 3 || this.clickTimes.length === 4) {
      sm.kefil.triggerTwitch();
      this.audio.playKefilVoiceTick();
      sm.triggerShake(0.005, 0.05);
      return;
    }

    if (this.clickTimes.length >= 5) {
      this.clickTimes.length = 0;
      this.startHijack(e.clientX, e.clientY);
    }
  };

  private startHijack(clientX: number, clientY: number): void {
    const sm = this.sceneManager;
    this.active = true;
    this.stage = 'lunge';
    this.elapsed = 0;
    this.gripTriggered = false;
    this.throwTriggered = false;
    this.bounceFired = false;

    this.cursorX = clientX;
    this.cursorY = clientY;
    this.cursorVx = (Math.random() - 0.5) * 420;
    this.cursorVy = 1950;
    this.cursorRot = 0;
    this.cursorRotVel = (Math.random() < 0.5 ? -1 : 1) * 760;

    this.unprojectAtDistance(clientX, clientY, 0.56, this.grabWorldPos);
    const targetThrowX = THREE.MathUtils.clamp(
      clientX + this.cursorVx * 0.14,
      40,
      Math.max(80, window.innerWidth - 40)
    );
    this.unprojectAtDistance(targetThrowX, window.innerHeight - 24, 0.56, this.throwEndWorldPos);

    document.body.classList.add('cursor-hijacked');
    this.fakeCursorEl.style.display = 'block';
    this.fakeCursorEl.style.opacity = '1';
    this.syncFakeCursorTransform();

    this.audio.playChainRattle();
    sm.kefil.triggerTwitch();
    sm.postProcessing.triggerDamageGlitch(0.42);

    const taunts = [
      L('Keep that cursor off my face!', 'Şu imleci yüzümden çek!'),
      L('Stop poking me!', 'Bana tıklayıp durma!'),
      L('Touch me again and I take two fingers.', 'Bir daha dokun, iki parmağını alırım.'),
    ];
    this.options.sayKefil(taunts[this.tauntIdx % taunts.length], 2.2);
    this.tauntIdx++;
  }

  private syncFakeCursorTransform(): void {
    this.fakeCursorEl.style.transform = `translate3d(${this.cursorX.toFixed(1)}px, ${this.cursorY.toFixed(1)}px, 0) rotate(${this.cursorRot.toFixed(1)}deg)`;
  }

  private finish(withCooldown: boolean): void {
    this.active = false;
    this.cooldown = withCooldown ? 3.5 : 0;
    document.body.classList.remove('cursor-hijacked');
    this.fakeCursorEl.style.display = 'none';
    this.fakeCursorEl.style.opacity = '1';
    this.sceneManager.kefil.setCursorGrabTarget(null, 0);
    this.sceneManager.kefil.setLaughing(false);
  }

  public cancel(): void {
    this.clickTimes.length = 0;
    if (this.active) {
      this.finish(false);
    } else {
      document.body.classList.remove('cursor-hijacked');
      this.fakeCursorEl.style.display = 'none';
    }
  }

  public update(dt: number): void {
    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - dt);
    }
    if (!this.active) return;

    const sm = this.sceneManager;
    this.elapsed += dt;

    if (this.stage === 'lunge') {
      const k = Math.min(1, this.elapsed / 0.22);
      sm.kefil.setCursorGrabTarget(this.grabWorldPos, easeOutCubic(k));
      this.syncFakeCursorTransform();
      if (k >= 1) {
        this.stage = 'grip';
        this.elapsed = 0;
      }
      return;
    }

    if (this.stage === 'grip') {
      if (!this.gripTriggered) {
        this.gripTriggered = true;
        this.audio.playHeadThud(0.42);
        sm.triggerShake(0.018, 0.16);
        sm.lamp.triggerImpactFlare(1.4, 0.14);
      }

      const tremble = Math.sin(this.elapsed * 56.0) * 0.008;
      this.tmpDir.set(
        this.grabWorldPos.x + tremble,
        this.grabWorldPos.y + tremble * 0.6,
        this.grabWorldPos.z
      );
      sm.kefil.setCursorGrabTarget(this.tmpDir, 1);

      const pxJitterX = Math.sin(this.elapsed * 64.0) * 4;
      const pxJitterY = Math.cos(this.elapsed * 58.0) * 3;
      this.fakeCursorEl.style.transform = `translate3d(${(this.cursorX + pxJitterX).toFixed(1)}px, ${(this.cursorY + pxJitterY).toFixed(1)}px, 0) rotate(-16deg)`;

      if (this.elapsed >= 0.24) {
        this.stage = 'throw';
        this.elapsed = 0;
      }
      return;
    }

    if (this.stage === 'throw') {
      if (!this.throwTriggered) {
        this.throwTriggered = true;
        this.audio.playCleaverSwing();
        sm.kefil.setLaughing(true);
      }

      // 3D hand whip downward (0..0.18s) then retract back onto table (0.18..0.50s)
      if (this.elapsed < 0.18) {
        const k = easeInExpo(this.elapsed / 0.18);
        this.tmpHandPos.lerpVectors(this.grabWorldPos, this.throwEndWorldPos, k);
        sm.kefil.setCursorGrabTarget(this.tmpHandPos, 1);
      } else if (this.elapsed < 0.50) {
        const rk = (this.elapsed - 0.18) / 0.32;
        sm.kefil.setCursorGrabTarget(this.throwEndWorldPos, 1 - easeOutCubic(rk));
      } else {
        sm.kefil.setCursorGrabTarget(null, 0);
        sm.kefil.setLaughing(false);
      }

      // 2D flung cursor physics down to viewport bottom edge
      this.cursorVy += 3600 * dt;
      this.cursorX += this.cursorVx * dt;
      this.cursorY += this.cursorVy * dt;
      this.cursorRot += this.cursorRotVel * dt;

      const floorY = Math.max(40, window.innerHeight - 28);
      if (this.cursorY >= floorY) {
        this.cursorY = floorY;
        if (!this.bounceFired) {
          this.bounceFired = true;
          this.audio.playHeadThud(0.55);
          sm.triggerShake(0.022, 0.16);
          this.cursorVy = -Math.abs(this.cursorVy) * 0.36;
          this.cursorVx *= 0.65;
          this.cursorRotVel *= 0.25;
        } else {
          this.cursorVy = 0;
          this.cursorVx *= Math.max(0, 1 - dt * 10);
          this.cursorRotVel = 0;
        }
      }
      this.cursorX = THREE.MathUtils.clamp(this.cursorX, 8, Math.max(24, window.innerWidth - 28));
      this.syncFakeCursorTransform();

      if (this.elapsed >= 0.59) {
        this.stage = 'recover';
        this.elapsed = 0;
        sm.kefil.setCursorGrabTarget(null, 0);
        sm.kefil.setLaughing(false);
      }
      return;
    }

    if (this.stage === 'recover') {
      const k = Math.min(1, this.elapsed / 0.35);
      this.fakeCursorEl.style.opacity = (1 - k).toFixed(3);
      if (k >= 1) {
        this.finish(true);
      }
    }
  }

  public dispose(): void {
    this.cancel();
    this.sceneManager.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('blur', this.onWindowBlur);
    this.fakeCursorEl.remove();
  }
}
