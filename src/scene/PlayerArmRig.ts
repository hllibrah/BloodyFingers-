import * as THREE from 'three';
import { applyDeterministicJitter, createPS1Material } from './GeometryUtils';
import type { TextureLibrary } from './ProceduralTextures';

const UP_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * Continuous two-segment world-space rig connecting the player's HandModel wrist
 * back to an off-camera shoulder so the forearm never disconnects or shows a floating gap.
 */
export class PlayerArmRig {
  public readonly group = new THREE.Group();

  private readonly shoulderWorld = new THREE.Vector3(-0.28, 0.90, 1.08);
  private readonly wristJoint: THREE.Mesh;
  private readonly forearmSkin: THREE.Mesh;
  private readonly forearmSleeve: THREE.Mesh;
  private readonly elbowJoint: THREE.Mesh;
  private readonly upperArm: THREE.Mesh;

  private readonly tmpElbow = new THREE.Vector3();
  private readonly tmpForearmMid = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  constructor(textures: TextureLibrary) {
    const skinMat = createPS1Material({
      map: textures.playerSkin,
      roughness: 0.88,
      metalness: 0.03,
    });
    const sleeveMat = createPS1Material({
      color: 0x20221e,
      roughness: 0.94,
    });

    const forearmSkinGeo = applyDeterministicJitter(
      new THREE.CylinderGeometry(0.037, 0.031, 1.0, 7, 1),
      0.002,
      261
    );
    const forearmSleeveGeo = applyDeterministicJitter(
      new THREE.CylinderGeometry(0.046, 0.041, 1.0, 7, 1),
      0.0025,
      262
    );
    const upperArmGeo = applyDeterministicJitter(
      new THREE.CylinderGeometry(0.056, 0.047, 1.0, 7, 2),
      0.003,
      263
    );

    this.wristJoint = new THREE.Mesh(new THREE.IcosahedronGeometry(0.031, 1), skinMat);
    this.forearmSkin = new THREE.Mesh(forearmSkinGeo, skinMat);
    this.forearmSleeve = new THREE.Mesh(forearmSleeveGeo, sleeveMat);
    this.elbowJoint = new THREE.Mesh(new THREE.IcosahedronGeometry(0.046, 1), sleeveMat);
    this.upperArm = new THREE.Mesh(upperArmGeo, sleeveMat);

    for (const part of [
      this.wristJoint,
      this.forearmSkin,
      this.forearmSleeve,
      this.elbowJoint,
      this.upperArm,
    ]) {
      part.castShadow = true;
      part.receiveShadow = true;
      this.group.add(part);
    }
  }

  private alignLimb(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3): void {
    this.tmpDir.subVectors(end, start);
    const len = this.tmpDir.length();
    if (len < 0.001) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    mesh.position.copy(start).addScaledVector(this.tmpDir, 0.5);
    mesh.scale.set(1, len, 1);
    mesh.quaternion.setFromUnitVectors(UP_AXIS, this.tmpDir.normalize());
  }

  public update(
    wristWorldPos: THREE.Vector3,
    visible: boolean,
    tableSurfaceY: number,
    blockTop: THREE.Vector3
  ): void {
    this.group.visible = visible;
    if (!visible) return;

    const baseElbowY = (wristWorldPos.y + this.shoulderWorld.y) * 0.5 - 0.06;
    let minY = tableSurfaceY + 0.038;
    if (
      wristWorldPos.z < blockTop.z + 0.18 &&
      Math.abs(wristWorldPos.x - blockTop.x) < 0.28 &&
      wristWorldPos.y >= blockTop.y - 0.01
    ) {
      minY = Math.max(minY, blockTop.y + 0.038, wristWorldPos.y - 0.018);
    }

    this.tmpElbow.set(
      (wristWorldPos.x + this.shoulderWorld.x) * 0.5 - 0.06,
      Math.max(minY, baseElbowY),
      (wristWorldPos.z + this.shoulderWorld.z) * 0.5
    );

    this.wristJoint.position.copy(wristWorldPos);
    this.elbowJoint.position.copy(this.tmpElbow);

    this.tmpForearmMid.lerpVectors(wristWorldPos, this.tmpElbow, 0.54);
    this.alignLimb(this.forearmSkin, wristWorldPos, this.tmpForearmMid);
    this.alignLimb(this.forearmSleeve, this.tmpForearmMid, this.tmpElbow);
    this.alignLimb(this.upperArm, this.tmpElbow, this.shoulderWorld);
  }
}
