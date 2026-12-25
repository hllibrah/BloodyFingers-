import * as THREE from 'three';
import type { InteractableObject, VHSIntensity } from '../core/types';
import { BasementRoom } from './BasementRoom';
import { groundObjectOnSurface } from './GeometryUtils';
import { HandModel } from './HandModel';
import { HangingLamp } from './HangingLamp';
import { KefilModel } from './KefilModel';
import { Palette } from './Palette';
import { PlayerArmRig } from './PlayerArmRig';
import { PostProcessing } from './PostProcessing';
import { TextureLibrary } from './ProceduralTextures';

export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly textures: TextureLibrary;
  public readonly room: BasementRoom;
  public readonly lamp: HangingLamp;
  public readonly kefil: KefilModel;
  public readonly playerHand: HandModel;
  public readonly playerArmRig: PlayerArmRig;
  public readonly kefilHand: HandModel;
  public readonly postProcessing: PostProcessing;

  private readonly container: HTMLElement;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2(0, 0);
  private readonly interactables: InteractableObject[] = [];
  private hoveredId: string | null = null;

  private readonly baseCameraPos = new THREE.Vector3(0, 1.38, 0.96);
  private readonly baseCameraLookAt = new THREE.Vector3(0, 0.96, -0.22);
  private readonly handCameraPos = new THREE.Vector3(0, 1.30, 0.84);
  private readonly handCameraLookAt = new THREE.Vector3(0, 0.84, 0.34);
  private readonly targetCameraPos = new THREE.Vector3(0, 1.38, 0.96);
  private readonly targetCameraLookAt = new THREE.Vector3(0, 0.96, -0.22);
  private readonly currentLookAt = new THREE.Vector3(0, 0.96, -0.22);

  private lookMode: 'opponent' | 'hand' = 'opponent';
  private lookDownFactor = 0;
  private lookModeLocked = true;
  private hasCustomCameraTarget = false;
  private targetCameraRoll = 0;
  private currentCameraRoll = 0;
  private cameraLerpSpeed = 6.5;
  private onLookModeChange?: (mode: 'opponent' | 'hand') => void;

  public readonly playerHandRestPos = new THREE.Vector3(-0.23, 0.78, 0.40);
  public readonly playerHandRestRotY = -0.18;
  public readonly kefilHandRestPos = new THREE.Vector3(0.24, 0.78, -0.33);
  public readonly kefilHandRestRotY = Math.PI - 0.16;
  public readonly cleaverRestPos = new THREE.Vector3();
  public readonly cleaverRestRot = new THREE.Euler(0.012, -0.34, Math.PI / 2, 'YXZ');

  private readonly tmpKefilWrist = new THREE.Vector3();
  private readonly tmpPlayerWrist = new THREE.Vector3();
  private hoverPaused = false;
  private shakeRemaining = 0;
  private shakeDuration = 0;
  private shakeStrength = 0;
  private kefilLaughTimeout: number | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(Palette.FOG_DARK);
    this.scene.fog = new THREE.FogExp2(Palette.FOG_DARK, 0.24);

    this.camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 20);
    this.camera.position.copy(this.baseCameraPos);
    this.camera.lookAt(this.baseCameraLookAt);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    container.appendChild(this.renderer.domElement);

    // Cold greenish ambient fill light
    const ambient = new THREE.AmbientLight(Palette.AMBIENT_COLD, 0.55);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0x1c2d27, Palette.FOG_DARK, 0.42);
    this.scene.add(hemi);

    // Procedural textures & 3D scene components
    this.textures = new TextureLibrary();

    this.room = new BasementRoom(this.textures);
    this.scene.add(this.room.group);
    this.cleaverRestPos.copy(this.room.cleaverRestPos);
    this.cleaverRestRot.copy(this.room.cleaverRestRot);

    this.lamp = new HangingLamp(this.textures);
    this.scene.add(this.lamp.pivotGroup);

    this.kefil = new KefilModel(this.textures);
    this.scene.add(this.kefil.group);

    this.playerHand = new HandModel('player', this.textures);
    this.playerHand.group.position.copy(this.playerHandRestPos);
    this.playerHand.group.rotation.y = this.playerHandRestRotY;
    this.scene.add(this.playerHand.group);
    groundObjectOnSurface(this.playerHand.group, this.room.tableSurfaceY);
    this.playerHandRestPos.copy(this.playerHand.group.position);

    this.playerArmRig = new PlayerArmRig(this.textures);
    this.scene.add(this.playerArmRig.group);
    this.playerHand.group.updateMatrixWorld(true);
    this.playerHand.getWristWorldPosition(this.tmpPlayerWrist);
    this.playerArmRig.update(
      this.tmpPlayerWrist,
      this.playerHand.group.visible,
      this.room.tableSurfaceY,
      this.room.choppingBlockTop
    );

    this.kefilHand = new HandModel('kefil', this.textures);
    this.kefilHand.group.position.copy(this.kefilHandRestPos);
    this.kefilHand.group.rotation.y = this.kefilHandRestRotY;
    this.scene.add(this.kefilHand.group);
    groundObjectOnSurface(this.kefilHand.group, this.room.tableSurfaceY);
    this.kefilHandRestPos.copy(this.kefilHand.group.position);

    this.postProcessing = new PostProcessing(width, height, 'medium');

    this.bindEvents();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.addEventListener('click', this.onClick);
  }

  private onResize = (): void => {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.postProcessing.resize(width, height);
  };

  private onPointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  };

  private onClick = (): void => {
    if (!this.hoveredId) return;
    const item = this.interactables.find((i) => i.id === this.hoveredId);
    item?.onClick?.();
  };

  public registerInteractable(item: InteractableObject): void {
    this.interactables.push(item);
  }

  public clearInteractables(): void {
    for (const item of this.interactables) {
      this.setObjectHighlight(item.object, false);
      item.object.position.y = item.baseY;
    }
    this.interactables.length = 0;
    this.hoveredId = null;
    this.renderer.domElement.style.cursor = 'default';
  }

  public hasHoveredInteractable(): boolean {
    return this.hoveredId !== null;
  }

  public setVHSIntensity(preset: VHSIntensity): void {
    this.postProcessing.setIntensity(preset);
  }

  public setCameraTarget(
    pos: THREE.Vector3,
    lookAt: THREE.Vector3,
    lerpSpeed?: number
  ): void {
    this.hasCustomCameraTarget = true;
    this.targetCameraPos.copy(pos);
    this.targetCameraLookAt.copy(lookAt);
    if (lerpSpeed !== undefined) {
      this.cameraLerpSpeed = lerpSpeed;
    }
  }

  public setCameraRoll(rollRad: number): void {
    this.targetCameraRoll = rollRad;
  }

  public setCameraLerpSpeed(speed: number): void {
    this.cameraLerpSpeed = speed;
  }

  public resetCameraTarget(): void {
    this.hasCustomCameraTarget = false;
    this.targetCameraPos.copy(this.baseCameraPos);
    this.targetCameraLookAt.copy(this.baseCameraLookAt);
    this.targetCameraRoll = 0;
    this.cameraLerpSpeed = 6.5;
  }

  public snapCameraReset(): void {
    this.hasCustomCameraTarget = false;
    this.targetCameraPos.copy(this.baseCameraPos);
    this.targetCameraLookAt.copy(this.baseCameraLookAt);
    this.currentLookAt.copy(this.baseCameraLookAt);
    this.camera.position.copy(this.baseCameraPos);
    this.targetCameraRoll = 0;
    this.currentCameraRoll = 0;
    this.cameraLerpSpeed = 6.5;
  }

  public setOnLookModeChange(cb: (mode: 'opponent' | 'hand') => void): void {
    this.onLookModeChange = cb;
  }

  public setLookMode(mode: 'opponent' | 'hand'): void {
    if (this.lookModeLocked) mode = 'opponent';
    if (this.lookMode === mode) return;
    this.lookMode = mode;
    this.onLookModeChange?.(mode);
  }

  public toggleLookMode(): void {
    this.setLookMode(this.lookMode === 'opponent' ? 'hand' : 'opponent');
  }

  public getLookMode(): 'opponent' | 'hand' {
    return this.lookMode;
  }

  public getLookDownFactor(): number {
    return this.lookDownFactor;
  }

  public setLookModeLocked(locked: boolean): void {
    this.lookModeLocked = locked;
    if (locked && this.lookMode !== 'opponent') {
      this.lookMode = 'opponent';
      this.onLookModeChange?.('opponent');
    }
  }

  public triggerShake(strength = 0.035, duration = 0.45): void {
    this.shakeStrength = strength;
    this.shakeDuration = duration;
    this.shakeRemaining = duration;
  }

  public triggerImpactTest(): void {
    this.postProcessing.triggerDamageGlitch(0.8);
    this.triggerShake(0.038, 0.52);
    this.kefil.triggerTwitch();
    this.kefil.setLaughing(true);
    if (this.kefilLaughTimeout !== null) {
      window.clearTimeout(this.kefilLaughTimeout);
    }
    this.kefilLaughTimeout = window.setTimeout(() => {
      this.kefil.setLaughing(false);
      this.kefilLaughTimeout = null;
    }, 1150);
  }

  private setObjectHighlight(root: THREE.Object3D, highlighted: boolean): void {
    root.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.emissive.setHex(highlighted ? Palette.HOVER_HIGHLIGHT : 0x000000);
          mat.emissiveIntensity = highlighted ? 0.55 : 0.0;
        }
      }
    });
  }

  public setHoverPaused(paused: boolean): void {
    this.hoverPaused = paused;
    if (paused && this.hoveredId) {
      const prev = this.interactables.find((i) => i.id === this.hoveredId);
      if (prev) this.setObjectHighlight(prev.object, false);
      this.hoveredId = null;
      this.renderer.domElement.style.cursor = 'default';
    }
  }

  public resetHandsAndCleaver(): void {
    this.playerHand.reset();
    this.kefilHand.reset();
    this.resetHandPositionsOnly();
  }

  public resetHandPositionsOnly(): void {
    this.playerHand.group.position.copy(this.playerHandRestPos);
    this.playerHand.group.rotation.set(0, this.playerHandRestRotY, 0);
    this.playerHand.setTremble(this.playerHand.getIntactCount() <= 2 ? 0.35 : 0.08);

    this.kefilHand.group.position.copy(this.kefilHandRestPos);
    this.kefilHand.group.rotation.set(0, this.kefilHandRestRotY, 0);
    this.kefilHand.setTremble(this.kefilHand.getIntactCount() <= 2 ? 0.35 : 0.08);

    this.room.cleaverGroup.rotation.order = 'YXZ';
    this.room.cleaverGroup.position.copy(this.cleaverRestPos);
    this.room.cleaverGroup.rotation.copy(this.cleaverRestRot);
  }

  private updateHover(dt: number): void {
    if (this.hoverPaused || this.interactables.length === 0) {
      this.hoveredId = null;
      return;
    }

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const roots = this.interactables.map((item) => item.object);
    const hits = this.raycaster.intersectObjects(roots, true);

    let nextHovered: string | null = null;
    if (hits.length > 0) {
      const hitObj = hits[0].object;
      for (const item of this.interactables) {
        let cur: THREE.Object3D | null = hitObj;
        while (cur) {
          if (cur === item.object) {
            nextHovered = item.id;
            break;
          }
          cur = cur.parent;
        }
        if (nextHovered) break;
      }
    }

    if (nextHovered !== this.hoveredId) {
      if (this.hoveredId) {
        const prev = this.interactables.find((i) => i.id === this.hoveredId);
        if (prev) this.setObjectHighlight(prev.object, false);
      }
      this.hoveredId = nextHovered;
      if (this.hoveredId) {
        const curr = this.interactables.find((i) => i.id === this.hoveredId);
        if (curr) this.setObjectHighlight(curr.object, true);
      }
      this.renderer.domElement.style.cursor = this.hoveredId ? 'pointer' : 'default';
    }

    for (const item of this.interactables) {
      const targetY = item.id === this.hoveredId ? item.baseY + 0.022 : item.baseY;
      item.object.position.y += (targetY - item.object.position.y) * Math.min(1, dt * 14);
    }
  }

  private updateCamera(dt: number, elapsed: number): void {
    const desiredLookDown =
      !this.lookModeLocked && !this.hasCustomCameraTarget && this.lookMode === 'hand'
        ? 1
        : 0;
    this.lookDownFactor += (desiredLookDown - this.lookDownFactor) * Math.min(1, dt * 7.5);

    if (!this.hasCustomCameraTarget) {
      this.targetCameraPos.lerpVectors(
        this.baseCameraPos,
        this.handCameraPos,
        this.lookDownFactor
      );
      this.targetCameraLookAt.lerpVectors(
        this.baseCameraLookAt,
        this.handCameraLookAt,
        this.lookDownFactor
      );
    }

    const lerpAlpha = 1 - Math.exp(-this.cameraLerpSpeed * dt);
    this.camera.position.lerp(this.targetCameraPos, lerpAlpha);
    this.currentLookAt.lerp(this.targetCameraLookAt, lerpAlpha);
    this.currentCameraRoll += (this.targetCameraRoll - this.currentCameraRoll) * lerpAlpha;

    // Subtle organic camcorder breathing sway (damped slightly during close-ups/cutscenes)
    const swayGain = this.hasCustomCameraTarget ? 0.55 : 1.0;
    const swayX = (Math.sin(elapsed * 0.85) * 0.0055 + this.pointerNdc.x * 0.016) * swayGain;
    const swayY = (Math.cos(elapsed * 1.2) * 0.0045 + this.pointerNdc.y * 0.011) * swayGain;

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeRemaining > 0) {
      this.shakeRemaining = Math.max(0, this.shakeRemaining - dt);
      const decay = this.shakeRemaining / Math.max(0.001, this.shakeDuration);
      const amp = this.shakeStrength * decay;
      shakeX = (Math.random() - 0.5) * 2 * amp;
      shakeY = (Math.random() - 0.5) * 2 * amp;
    }

    this.camera.position.x += swayX * 0.08 + shakeX;
    this.camera.position.y += swayY * 0.08 + shakeY;

    this.camera.lookAt(
      this.currentLookAt.x + swayX * 0.6 + shakeX * 0.5,
      this.currentLookAt.y + swayY * 0.6 + shakeY * 0.5,
      this.currentLookAt.z
    );
    if (Math.abs(this.currentCameraRoll) > 0.0005) {
      this.camera.rotateZ(this.currentCameraRoll);
    }
  }

  public update(dt: number, elapsed: number): void {
    this.lamp.update(elapsed, dt);
    this.playerHand.update(dt, elapsed);
    this.playerHand.getWristWorldPosition(this.tmpPlayerWrist);
    this.playerArmRig.update(
      this.tmpPlayerWrist,
      this.playerHand.group.visible,
      this.room.tableSurfaceY,
      this.room.choppingBlockTop
    );
    this.kefilHand.update(dt, elapsed);
    this.kefilHand.getWristWorldPosition(this.tmpKefilWrist);
    this.kefil.update(dt, elapsed, this.pointerNdc, this.tmpKefilWrist);
    if (this.room.cleaverContactShadow) {
      this.room.cleaverContactShadow.visible =
        this.room.cleaverGroup.position.y <= this.cleaverRestPos.y + 0.018;
    }
    this.updateHover(dt);
    this.updateCamera(dt, elapsed);
    this.postProcessing.update(dt, elapsed);
  }

  public render(): void {
    this.postProcessing.render(this.renderer, this.scene, this.camera);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.removeEventListener('click', this.onClick);
    if (this.kefilLaughTimeout !== null) {
      window.clearTimeout(this.kefilLaughTimeout);
    }
    this.postProcessing.dispose();
    this.textures.dispose();
    this.renderer.dispose();
  }
}
