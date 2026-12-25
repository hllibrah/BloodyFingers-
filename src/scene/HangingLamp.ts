import * as THREE from 'three';
import { createPS1Material } from './GeometryUtils';
import { Palette } from './Palette';
import type { TextureLibrary } from './ProceduralTextures';

export class HangingLamp {
  public readonly pivotGroup = new THREE.Group();
  public readonly spotLight: THREE.SpotLight;
  public readonly fillPointLight: THREE.PointLight;

  private readonly bulbMat: THREE.MeshStandardMaterial;
  private readonly baseSpotIntensity = 7.4;
  private readonly basePointIntensity = 1.2;

  private nextFlickerAt = 4.5;
  private flickerRemaining = 0;
  private currentFlickerFactor = 1.0;
  private impactFlareRemaining = 0;
  private impactFlareDuration = 0.22;
  private impactFlareBoost = 1.5;

  constructor(textures: TextureLibrary) {
    this.pivotGroup.position.set(0, 3.2, -0.04);

    // Long thin electrical cable from ceiling down to lamp shade (1.06m drop)
    const cordMat = createPS1Material({
      color: 0x111110,
      roughness: 0.95,
    });
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1.06, 5), cordMat);
    cord.position.y = -0.53;
    this.pivotGroup.add(cord);

    // Rusty socket collar
    const rustMat = createPS1Material({
      map: textures.rustyMetal,
      roughness: 0.8,
      metalness: 0.45,
    });
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.08, 7), rustMat);
    socket.position.y = -1.07;
    this.pivotGroup.add(socket);

    // Conical metal shade (open bottom, double-sided)
    const shadeMat = createPS1Material({
      map: textures.rustyMetal,
      roughness: 0.78,
      metalness: 0.42,
      side: THREE.DoubleSide,
    });
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.17, 10, 1, true), shadeMat);
    shade.position.y = -1.16;
    shade.castShadow = true;
    this.pivotGroup.add(shade);

    // Bare tungsten bulb inside shade
    this.bulbMat = new THREE.MeshStandardMaterial({
      color: Palette.LAMP_TUNGSTEN,
      emissive: Palette.LAMP_TUNGSTEN,
      emissiveIntensity: 2.2,
      roughness: 0.4,
      flatShading: true,
    });
    const bulb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.042, 1), this.bulbMat);
    bulb.position.y = -1.19;
    this.pivotGroup.add(bulb);

    // Primary sickly tungsten SpotLight swaying with the cable
    this.spotLight = new THREE.SpotLight(
      Palette.LAMP_TUNGSTEN,
      this.baseSpotIntensity,
      9.5,
      Math.PI / 2.6,
      0.55,
      1.4
    );
    this.spotLight.position.set(0, -1.21, 0);
    this.spotLight.castShadow = true;
    this.spotLight.shadow.mapSize.set(1024, 1024);
    this.spotLight.shadow.camera.near = 0.6;
    this.spotLight.shadow.camera.far = 4.2;
    this.spotLight.shadow.bias = -0.00035;
    this.spotLight.shadow.normalBias = 0.012;

    const target = new THREE.Object3D();
    target.position.set(0, -2.42, 0);
    this.pivotGroup.add(target);
    this.spotLight.target = target;
    this.pivotGroup.add(this.spotLight);

    // Subtle interior rim light so shade interior & Kefil's face pick up warm scatter
    this.fillPointLight = new THREE.PointLight(
      Palette.LAMP_TUNGSTEN,
      this.basePointIntensity,
      3.5,
      1.6
    );
    this.fillPointLight.position.set(0, -1.23, 0);
    this.pivotGroup.add(this.fillPointLight);
  }

  public getFlickerFactor(): number {
    return this.currentFlickerFactor;
  }

  public triggerImpactFlare(boost = 1.65, duration = 0.22): void {
    this.impactFlareBoost = boost;
    this.impactFlareDuration = Math.max(0.05, duration);
    this.impactFlareRemaining = this.impactFlareDuration;
  }

  public update(elapsed: number, dt: number): void {
    // Slow ominous pendulum sway
    this.pivotGroup.rotation.z = Math.sin(elapsed * 0.72) * 0.055;
    this.pivotGroup.rotation.x = Math.cos(elapsed * 0.49) * 0.025;

    // Sporadic electrical flicker
    if (elapsed >= this.nextFlickerAt && this.flickerRemaining <= 0) {
      this.flickerRemaining = 0.11 + Math.random() * 0.22;
      this.nextFlickerAt = elapsed + 4.2 + Math.random() * 6.5;
    }

    let factor =
      1.0 + Math.sin(elapsed * 19.0) * 0.016 + Math.sin(elapsed * 3.1) * 0.035;
    if (this.flickerRemaining > 0) {
      this.flickerRemaining -= dt;
      factor = Math.random() < 0.45 ? 0.16 + Math.random() * 0.28 : 0.72;
    }
    if (this.impactFlareRemaining > 0) {
      this.impactFlareRemaining = Math.max(0, this.impactFlareRemaining - dt);
      const fk = this.impactFlareRemaining / this.impactFlareDuration;
      factor *= 1 + (this.impactFlareBoost - 1) * fk;
    }
    this.currentFlickerFactor = factor;

    this.spotLight.intensity = this.baseSpotIntensity * factor;
    this.fillPointLight.intensity = this.basePointIntensity * factor;
    this.bulbMat.emissiveIntensity = 2.2 * factor;
  }
}
