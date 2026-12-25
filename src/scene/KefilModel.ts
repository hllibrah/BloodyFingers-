import * as THREE from 'three';
import { applyDeterministicJitter, createPS1Material } from './GeometryUtils';
import { Palette } from './Palette';
import type { TextureLibrary } from './ProceduralTextures';

interface WireStitch {
  mesh: THREE.Mesh;
  baseY: number;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);

export class KefilModel {
  public readonly group = new THREE.Group();

  private readonly torsoGroup = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly jawGroup = new THREE.Group();
  private readonly leftPupil: THREE.Mesh;
  private readonly rightPupil: THREE.Mesh;
  private readonly leftPupilBase = new THREE.Vector3(-0.043, 0.026, 0.125);
  private readonly rightPupilBase = new THREE.Vector3(0.043, 0.026, 0.123);
  private readonly stitches: WireStitch[] = [];

  // Dynamic anatomical arm rig
  private readonly leftShoulderAnchor = new THREE.Object3D();
  private readonly rightShoulderAnchor = new THREE.Object3D();
  private readonly armRigGroup = new THREE.Group();

  private readonly leftUpperArm: THREE.Mesh;
  private readonly leftElbow: THREE.Mesh;
  private readonly leftForearmSleeve: THREE.Mesh;
  private readonly leftForearmSkin: THREE.Mesh;

  private readonly rightUpperArm: THREE.Mesh;
  private readonly rightElbow: THREE.Mesh;
  private readonly rightForearmSleeve: THREE.Mesh;
  private readonly rightForearmSkin: THREE.Mesh;
  private readonly rightClenchedFist = new THREE.Group();
  private readonly rightRestWristLocal = new THREE.Vector3(-0.27, 0.805, 0.40);
  private readonly severedWristStump = new THREE.Group();

  private readonly tmpShoulderWorld = new THREE.Vector3();
  private readonly tmpShoulderLocal = new THREE.Vector3();
  private readonly tmpWristLocal = new THREE.Vector3();
  private readonly tmpRightWristLocal = new THREE.Vector3();
  private readonly tmpClutchLeftLocal = new THREE.Vector3();
  private readonly tmpClutchRightLocal = new THREE.Vector3();
  private readonly tmpGrabRightLocal = new THREE.Vector3();
  private readonly cursorGrabTargetWorld = new THREE.Vector3();
  private readonly tmpCursorGrabLocal = new THREE.Vector3();
  private readonly tmpElbowLocal = new THREE.Vector3();
  private readonly tmpForearmMid = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  private leaning = false;
  private leanFactor = 0;
  private finisherLunge = 0;
  private finisherGrab = 0;
  private cursorGrabBlend = 0;
  private armWrestleElbowWorld: THREE.Vector3 | null = null;
  private speaking = false;
  private laughing = false;
  private wristSeveredMode = false;
  private wristClutchBlend = 0;

  private nextTwitchAt = 3.8;
  private twitchHoldRemaining = 0;
  private twitchRollTarget = 0;
  private twitchYawTarget = 0;
  private currentRoll = 0;
  private currentTwitchYaw = 0;

  constructor(textures: TextureLibrary) {
    this.group.position.set(0, 0, -0.82);

    const skinMat = createPS1Material({
      map: textures.kefilSkin,
      roughness: 0.88,
      metalness: 0.03,
    });
    const apronMat = createPS1Material({
      map: textures.butcherApron,
      roughness: 0.94,
      metalness: 0.02,
    });
    const bandageMat = createPS1Material({
      map: textures.dirtyBandage,
      roughness: 0.94,
    });
    const rustMat = createPS1Material({
      map: textures.rustyMetal,
      roughness: 0.82,
      metalness: 0.45,
    });
    const woundMat = createPS1Material({
      color: Palette.KEFIL_WOUND,
      roughness: 0.85,
    });
    const socketMat = new THREE.MeshBasicMaterial({ color: 0x050303 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: Palette.PUPIL_GLOW });

    // Seat / torso pivot behind table
    this.torsoGroup.position.set(0, 0.72, 0);
    this.torsoGroup.rotation.x = 0.16;
    this.group.add(this.torsoGroup);

    // Broad hunched torso + butcher apron
    const chestGeo = applyDeterministicJitter(
      new THREE.CylinderGeometry(0.24, 0.19, 0.5, 7, 3),
      0.012,
      111
    );
    const chest = new THREE.Mesh(chestGeo, apronMat);
    chest.position.set(0, 0.25, 0);
    chest.scale.set(1.22, 1.0, 0.82);
    chest.castShadow = true;
    chest.receiveShadow = true;
    this.torsoGroup.add(chest);

    // Hunched upper back / shoulders
    const shoulderGeo = applyDeterministicJitter(
      new THREE.BoxGeometry(0.58, 0.16, 0.26, 4, 2, 2),
      0.015,
      112
    );
    const shoulders = new THREE.Mesh(shoulderGeo, apronMat);
    shoulders.position.set(0, 0.44, -0.02);
    shoulders.rotation.x = 0.18;
    shoulders.castShadow = true;
    this.torsoGroup.add(shoulders);

    // Shoulder anchors inside torsoGroup (+X = screen-right / active hand, -X = screen-left / resting fist)
    this.leftShoulderAnchor.position.set(0.27, 0.41, 0.02);
    this.rightShoulderAnchor.position.set(-0.27, 0.41, 0.02);
    this.torsoGroup.add(this.leftShoulderAnchor, this.rightShoulderAnchor);

    // Exposed gaunt neck
    const neckGeo = applyDeterministicJitter(
      new THREE.CylinderGeometry(0.068, 0.088, 0.16, 7, 2),
      0.005,
      113
    );
    const neck = new THREE.Mesh(neckGeo, skinMat);
    neck.position.set(0, 0.54, 0.04);
    neck.rotation.x = 0.22;
    neck.castShadow = true;
    this.torsoGroup.add(neck);

    // Rusty thick metal collar around neck
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.098, 0.065, 8), rustMat);
    collar.position.set(0, 0.52, 0.038);
    collar.rotation.x = 0.22;
    collar.castShadow = true;
    this.torsoGroup.add(collar);

    // Collar rivets
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const rivet = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.018), rustMat);
      rivet.position.set(Math.sin(a) * 0.098, 0.52, 0.038 + Math.cos(a) * 0.098);
      this.torsoGroup.add(rivet);
    }

    // Sagging chain trailing from collar into darkness
    for (let i = 0; i < 9; i++) {
      const link = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.036, 0.078), rustMat);
      const t = i / 8;
      link.position.set(
        Math.sin(t * 1.4) * 0.04,
        0.49 - t * 0.46,
        -0.06 - i * 0.09
      );
      link.rotation.y = (i % 2) * (Math.PI / 2);
      link.rotation.x = 0.35;
      this.torsoGroup.add(link);
    }

    // Arm Rig Group directly under KefilModel.group (aligned dynamically every frame)
    this.group.add(this.armRigGroup);

    const upperArmGeo = applyDeterministicJitter(
      new THREE.CylinderGeometry(0.056, 0.048, 1.0, 6, 2),
      0.003,
      121
    );
    const elbowGeo = new THREE.IcosahedronGeometry(0.049, 1);
    const forearmSleeveGeo = applyDeterministicJitter(
      new THREE.CylinderGeometry(0.046, 0.041, 1.0, 6, 1),
      0.0025,
      122
    );
    const forearmSkinGeo = applyDeterministicJitter(
      new THREE.CylinderGeometry(0.039, 0.032, 1.0, 6, 1),
      0.002,
      123
    );

    // Screen-right arm (+X, connects to kefilHand's wrist)
    this.leftUpperArm = new THREE.Mesh(upperArmGeo, apronMat);
    this.leftElbow = new THREE.Mesh(elbowGeo, apronMat);
    this.leftForearmSleeve = new THREE.Mesh(forearmSleeveGeo, apronMat);
    this.leftForearmSkin = new THREE.Mesh(forearmSkinGeo, skinMat);

    // Screen-left arm (-X, connects to clenched bandaged fist on the far-left table edge)
    this.rightUpperArm = new THREE.Mesh(upperArmGeo, apronMat);
    this.rightElbow = new THREE.Mesh(elbowGeo, apronMat);
    this.rightForearmSleeve = new THREE.Mesh(forearmSleeveGeo, apronMat);
    this.rightForearmSkin = new THREE.Mesh(forearmSkinGeo, skinMat);

    for (const part of [
      this.leftUpperArm,
      this.leftElbow,
      this.leftForearmSleeve,
      this.leftForearmSkin,
      this.rightUpperArm,
      this.rightElbow,
      this.rightForearmSleeve,
      this.rightForearmSkin,
    ]) {
      part.castShadow = true;
      part.receiveShadow = true;
      this.armRigGroup.add(part);
    }

    // Build resting bandaged clenched fist for screen-left arm (-X)
    this.rightClenchedFist.position.copy(this.rightRestWristLocal);
    this.rightClenchedFist.rotation.y = 0.22;
    const fistPalm = new THREE.Mesh(
      applyDeterministicJitter(new THREE.BoxGeometry(0.082, 0.044, 0.088, 2, 1, 2), 0.002, 127),
      skinMat
    );
    fistPalm.position.set(0, 0.002, 0.035);
    fistPalm.castShadow = true;
    this.rightClenchedFist.add(fistPalm);

    const fistWrap = new THREE.Mesh(
      new THREE.BoxGeometry(0.086, 0.046, 0.048),
      bandageMat
    );
    fistWrap.position.set(0, 0.003, 0.024);
    fistWrap.castShadow = true;
    this.rightClenchedFist.add(fistWrap);

    for (let f = 0; f < 4; f++) {
      const knuckle = new THREE.Mesh(
        new THREE.BoxGeometry(0.017, 0.028, 0.032),
        skinMat
      );
      knuckle.position.set(-0.028 + f * 0.019, -0.006, 0.086);
      knuckle.rotation.x = 0.45;
      knuckle.castShadow = true;
      this.rightClenchedFist.add(knuckle);
    }
    this.armRigGroup.add(this.rightClenchedFist);

    // Bloody wrist stump shown when player severs Kefil's wrist in the finisher
    const bloodStumpMat = createPS1Material({
      map: textures.freshBlood,
      roughness: 0.3,
      metalness: 0.08,
    });
    const boneMat = createPS1Material({ color: 0xc2b9a5, roughness: 0.6 });
    const meatCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.036, 0.022, 7),
      bloodStumpMat
    );
    meatCap.rotation.x = Math.PI / 2;
    this.severedWristStump.add(meatCap);
    for (const bx of [-0.011, 0.011]) {
      const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.026, 5), boneMat);
      bone.rotation.x = Math.PI / 2;
      bone.position.x = bx;
      this.severedWristStump.add(bone);
    }
    this.severedWristStump.visible = false;
    this.armRigGroup.add(this.severedWristStump);

    // Head Group (pivots at top of neck)
    this.headGroup.position.set(0, 0.61, 0.07);
    this.torsoGroup.add(this.headGroup);

    // Asymmetric elongated gaunt skull (IcosahedronGeometry detail 2)
    const skullGeo = new THREE.IcosahedronGeometry(0.135, 2);
    const pos = skullGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i) * 0.86;
      let y = pos.getY(i) * 1.18;
      let z = pos.getZ(i) * 0.96;

      if (y < 0.01) {
        const taper = 1 - Math.min(0.45, -y * 2.2);
        x *= taper;
        if (z > 0.02 && y > -0.09) {
          x *= 0.88;
        }
      }
      x += y * 0.045;
      pos.setXYZ(i, x, y, z);
    }
    skullGeo.computeVertexNormals();
    applyDeterministicJitter(skullGeo, 0.006, 141);

    const skull = new THREE.Mesh(skullGeo, skinMat);
    skull.position.y = 0.085;
    skull.castShadow = true;
    skull.receiveShadow = true;
    this.headGroup.add(skull);

    // Gaunt brow ridge
    const brow = new THREE.Mesh(
      applyDeterministicJitter(new THREE.BoxGeometry(0.165, 0.028, 0.055, 3, 1, 1), 0.004, 142),
      skinMat
    );
    brow.position.set(0, 0.128, 0.105);
    brow.rotation.z = 0.04;
    this.headGroup.add(brow);

    // Crooked gaunt nose bridge
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.056, 4), skinMat);
    nose.position.set(0.003, 0.086, 0.132);
    nose.rotation.x = 0.65;
    this.headGroup.add(nose);

    // Deep pitch-black sunken eye sockets
    for (const sx of [-0.043, 0.043]) {
      const socket = new THREE.Mesh(new THREE.IcosahedronGeometry(0.027, 1), socketMat);
      socket.position.set(sx, 0.104, 0.104);
      socket.scale.set(1.05, 0.92, 0.72);
      this.headGroup.add(socket);

      const bruise = new THREE.Mesh(new THREE.RingGeometry(0.025, 0.036, 7), woundMat);
      bruise.position.set(sx, 0.104, 0.116);
      this.headGroup.add(bruise);
    }

    // Tiny non-blinking sickly pale yellow-white pinprick pupils visible inside the dark sockets
    const pupilGeo = new THREE.SphereGeometry(0.0086, 6, 6);
    this.leftPupil = new THREE.Mesh(pupilGeo, pupilMat);
    this.leftPupil.position.set(
      this.leftPupilBase.x,
      this.leftPupilBase.y + 0.078,
      this.leftPupilBase.z
    );
    this.headGroup.add(this.leftPupil);

    this.rightPupil = new THREE.Mesh(pupilGeo, pupilMat);
    this.rightPupil.position.set(
      this.rightPupilBase.x,
      this.rightPupilBase.y + 0.078,
      this.rightPupilBase.z
    );
    this.headGroup.add(this.rightPupil);

    // Dried wound scars on cheek & temple
    const scar1 = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.008, 0.012), woundMat);
    scar1.position.set(-0.078, 0.07, 0.085);
    scar1.rotation.set(0.2, -0.5, 0.45);
    this.headGroup.add(scar1);

    const scar2 = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.007, 0.01), woundMat);
    scar2.position.set(0.082, 0.132, 0.075);
    scar2.rotation.set(0, 0.6, -0.35);
    this.headGroup.add(scar2);

    // Deep mouth slit cavity stretching toward cheeks
    const mouthCavity = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.036, 0.055), socketMat);
    mouthCavity.position.set(0, 0.034, 0.098);
    this.headGroup.add(mouthCavity);

    // Hinged sharp crooked lower jaw
    this.jawGroup.position.set(0, 0.035, 0.035);
    this.headGroup.add(this.jawGroup);

    const jawGeo = applyDeterministicJitter(
      new THREE.CylinderGeometry(0.068, 0.038, 0.078, 6, 1),
      0.005,
      151
    );
    const jawMesh = new THREE.Mesh(jawGeo, skinMat);
    jawMesh.position.set(0.004, -0.028, 0.056);
    jawMesh.rotation.x = 0.24;
    jawMesh.castShadow = true;
    this.jawGroup.add(jawMesh);

    // 6 thin uneven rusty metal wire stitches spanning the mouth slit clearly
    const wireOffsets = [-0.046, -0.028, -0.009, 0.01, 0.029, 0.046];
    for (let i = 0; i < wireOffsets.length; i++) {
      const baseLen = 0.039 + (i % 2) * 0.006;
      const wire = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0032, 0.0032, baseLen, 5),
        rustMat
      );
      const baseY = 0.032;
      wire.position.set(wireOffsets[i], baseY, 0.129);
      wire.rotation.z = ((i % 3) - 1) * 0.14;
      this.headGroup.add(wire);
      this.stitches.push({ mesh: wire, baseY });
    }
  }

  private alignLimb(
    mesh: THREE.Mesh,
    startLocal: THREE.Vector3,
    endLocal: THREE.Vector3
  ): void {
    this.tmpDir.subVectors(endLocal, startLocal);
    const len = this.tmpDir.length();
    if (len < 1e-5) return;
    mesh.position.copy(startLocal).addScaledVector(this.tmpDir, 0.5);
    this.tmpDir.divideScalar(len);
    mesh.quaternion.setFromUnitVectors(UP_AXIS, this.tmpDir);
    mesh.scale.set(1, len, 1);
  }

  private updateArms(elapsed: number, activeWristWorldPos?: THREE.Vector3): void {
    this.group.updateMatrixWorld(true);

    // 1. Screen-right arm (+X): either connected to kefilHand wrist or pulled up clutching severed stump
    this.leftShoulderAnchor.getWorldPosition(this.tmpShoulderWorld);
    this.tmpShoulderLocal.copy(this.tmpShoulderWorld);
    this.group.worldToLocal(this.tmpShoulderLocal);

    if (activeWristWorldPos) {
      this.tmpWristLocal.copy(activeWristWorldPos);
      this.group.worldToLocal(this.tmpWristLocal);
    } else {
      this.tmpWristLocal.set(0.24, 0.805, 0.44);
    }

    if (this.wristClutchBlend > 0.01) {
      const shakeX = Math.sin(elapsed * 32.0) * 0.018 * this.wristClutchBlend;
      const shakeY = Math.cos(elapsed * 26.0) * 0.014 * this.wristClutchBlend;
      this.tmpClutchLeftLocal.set(0.07 + shakeX, 0.99 + shakeY, 0.25);
      this.tmpWristLocal.lerp(this.tmpClutchLeftLocal, this.wristClutchBlend);
    }

    if (this.wristSeveredMode) {
      this.severedWristStump.position.copy(this.tmpWristLocal);
      this.severedWristStump.lookAt(
        this.tmpWristLocal.x,
        this.tmpWristLocal.y + 0.3,
        this.tmpWristLocal.z + 0.5
      );
    }

    // Natural outward bent elbow staying above tabletop (or planted on elbow pad during arm wrestling)
    if (this.armWrestleElbowWorld && !this.wristSeveredMode) {
      this.tmpElbowLocal.copy(this.armWrestleElbowWorld);
      this.group.worldToLocal(this.tmpElbowLocal);
    } else {
      this.tmpElbowLocal.set(
        (this.tmpShoulderLocal.x + this.tmpWristLocal.x) * 0.5 + 0.09,
        Math.max(0.84, (this.tmpShoulderLocal.y + this.tmpWristLocal.y) * 0.5 - 0.12),
        (this.tmpShoulderLocal.z + this.tmpWristLocal.z) * 0.5 - 0.04
      );
    }

    this.alignLimb(this.leftUpperArm, this.tmpShoulderLocal, this.tmpElbowLocal);
    this.leftElbow.position.copy(this.tmpElbowLocal);

    this.tmpForearmMid.lerpVectors(this.tmpElbowLocal, this.tmpWristLocal, 0.52);
    this.alignLimb(this.leftForearmSleeve, this.tmpElbowLocal, this.tmpForearmMid);
    this.alignLimb(this.leftForearmSkin, this.tmpForearmMid, this.tmpWristLocal);

    // 2. Screen-left arm (-X): resting on table edge OR clutching the bleeding severed forearm!
    this.rightShoulderAnchor.getWorldPosition(this.tmpShoulderWorld);
    this.tmpShoulderLocal.copy(this.tmpShoulderWorld);
    this.group.worldToLocal(this.tmpShoulderLocal);

    this.tmpRightWristLocal.copy(this.rightRestWristLocal);
    if (this.wristClutchBlend > 0.01) {
      this.tmpClutchRightLocal.set(0.04, 0.94, 0.18);
      this.tmpRightWristLocal.lerp(this.tmpClutchRightLocal, this.wristClutchBlend);
    } else if (this.finisherGrab > 0.01) {
      this.tmpGrabRightLocal.set(
        -0.18 + Math.sin(elapsed * 28.0) * 0.012,
        1.10 + Math.cos(elapsed * 24.0) * 0.01,
        1.14
      );
      this.tmpRightWristLocal.lerp(this.tmpGrabRightLocal, this.finisherGrab);
    } else if (this.cursorGrabBlend > 0.01) {
      this.tmpCursorGrabLocal.copy(this.cursorGrabTargetWorld);
      this.group.worldToLocal(this.tmpCursorGrabLocal);
      this.tmpRightWristLocal.lerp(this.tmpCursorGrabLocal, this.cursorGrabBlend);
    }

    this.rightClenchedFist.position.copy(this.tmpRightWristLocal);
    if (this.wristClutchBlend > 0.01) {
      this.rightClenchedFist.rotation.set(
        -0.35 * this.wristClutchBlend,
        0.22 + 0.95 * this.wristClutchBlend,
        0.4 * this.wristClutchBlend
      );
    } else if (this.finisherGrab > 0.01) {
      this.rightClenchedFist.rotation.set(
        -0.55 * this.finisherGrab,
        0.22 - 0.35 * this.finisherGrab,
        0
      );
    } else if (this.cursorGrabBlend > 0.01) {
      this.rightClenchedFist.rotation.set(
        -0.62 * this.cursorGrabBlend,
        0.22 - 0.25 * this.cursorGrabBlend,
        0.18 * this.cursorGrabBlend
      );
    } else {
      this.rightClenchedFist.rotation.set(0, 0.22, 0);
    }

    this.tmpElbowLocal.set(
      (this.tmpShoulderLocal.x + this.tmpRightWristLocal.x) * 0.5 - 0.09,
      Math.max(0.84, (this.tmpShoulderLocal.y + this.tmpRightWristLocal.y) * 0.5 - 0.12),
      (this.tmpShoulderLocal.z + this.tmpRightWristLocal.z) * 0.5 - 0.04
    );

    this.alignLimb(this.rightUpperArm, this.tmpShoulderLocal, this.tmpElbowLocal);
    this.rightElbow.position.copy(this.tmpElbowLocal);

    this.tmpForearmMid.lerpVectors(this.tmpElbowLocal, this.tmpRightWristLocal, 0.52);
    this.alignLimb(this.rightForearmSleeve, this.tmpElbowLocal, this.tmpForearmMid);
    this.alignLimb(this.rightForearmSkin, this.tmpForearmMid, this.tmpRightWristLocal);
  }

  public setLeaning(lean: boolean): void {
    this.leaning = lean;
  }

  public setFinisherLunge(lunge: number, grab = 0): void {
    this.finisherLunge = Math.max(0, Math.min(1, lunge));
    this.finisherGrab = Math.max(0, Math.min(1, grab));
  }

  public getHitTarget(): THREE.Object3D {
    return this.torsoGroup;
  }

  public setCursorGrabTarget(worldPos: THREE.Vector3 | null, blend: number): void {
    if (!worldPos) {
      this.cursorGrabBlend = 0;
      return;
    }
    this.cursorGrabTargetWorld.copy(worldPos);
    this.cursorGrabBlend = Math.max(0, Math.min(1, blend));
  }

  public setArmWrestleElbowWorldPos(pos: THREE.Vector3 | null): void {
    this.armWrestleElbowWorld = pos ? pos.clone() : null;
  }

  public setSpeaking(speaking: boolean): void {
    this.speaking = speaking;
  }

  public setLaughing(laughing: boolean): void {
    this.laughing = laughing;
  }

  public setWristSeveredMode(active: boolean): void {
    this.wristSeveredMode = active;
    this.severedWristStump.visible = active;
    if (!active) {
      this.wristClutchBlend = 0;
      this.rightClenchedFist.position.copy(this.rightRestWristLocal);
      this.rightClenchedFist.rotation.set(0, 0.22, 0);
    }
  }

  public getSeveredWristWorldPos(out: THREE.Vector3): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return this.severedWristStump.getWorldPosition(out);
  }

  public triggerTwitch(): void {
    this.twitchHoldRemaining = 0.55 + Math.random() * 0.4;
    const sign = Math.random() < 0.5 ? -1 : 1;
    // 15 to 25 degrees (0.26 to 0.436 rad)
    this.twitchRollTarget = sign * (0.26 + Math.random() * 0.175);
    this.twitchYawTarget = -sign * (0.08 + Math.random() * 0.09);
  }

  public update(
    dt: number,
    elapsed: number,
    pointerNdc: THREE.Vector2,
    activeWristWorldPos?: THREE.Vector3
  ): void {
    // 1. Heavy deep chest/shoulder breathing
    const breath = Math.sin(elapsed * 1.45);
    const targetLean = this.leaning ? 1 : 0;
    this.leanFactor += (targetLean - this.leanFactor) * Math.min(1, dt * 3.5);

    const targetClutch = this.wristSeveredMode ? 1 : 0;
    this.wristClutchBlend += (targetClutch - this.wristClutchBlend) * Math.min(1, dt * 6.5);

    const agonyShake = this.wristSeveredMode ? Math.sin(elapsed * 34.0) * 0.045 : 0;
    const agonyPitch = this.wristSeveredMode ? -0.14 + Math.sin(elapsed * 18.0) * 0.05 : 0;

    const laughShake = this.laughing ? Math.sin(elapsed * 26.0) * 0.035 : 0;
    const laughPitch = this.laughing ? Math.sin(elapsed * 13.0) * 0.06 : 0;

    this.torsoGroup.rotation.x =
      0.16 +
      breath * 0.025 +
      this.leanFactor * 0.14 +
      this.finisherLunge * 0.26 +
      laughPitch * 0.4 +
      agonyPitch;
    this.torsoGroup.rotation.z = laughShake + agonyShake;
    this.torsoGroup.position.y = 0.72 + breath * 0.012 + this.finisherLunge * 0.22;
    this.torsoGroup.position.z = this.finisherLunge * 0.56;

    // 2. Sudden 15-25 degree neck-snap / head tilt twitch
    if (elapsed >= this.nextTwitchAt && this.twitchHoldRemaining <= 0) {
      this.triggerTwitch();
      this.nextTwitchAt = elapsed + 4.5 + Math.random() * 5.0;
    }

    if (this.twitchHoldRemaining > 0) {
      this.twitchHoldRemaining -= dt;
      this.currentRoll += (this.twitchRollTarget - this.currentRoll) * Math.min(1, dt * 28);
      this.currentTwitchYaw +=
        (this.twitchYawTarget - this.currentTwitchYaw) * Math.min(1, dt * 28);
    } else {
      this.currentRoll += (0 - this.currentRoll) * Math.min(1, dt * 14);
      this.currentTwitchYaw += (0 - this.currentTwitchYaw) * Math.min(1, dt * 14);
    }

    // Subtle pointer tracking on head
    const followYaw = THREE.MathUtils.clamp(pointerNdc.x * 0.14, -0.18, 0.18);
    const followPitch = THREE.MathUtils.clamp(-pointerNdc.y * 0.09, -0.12, 0.12);
    const headLock = 1 - this.finisherLunge;

    this.headGroup.rotation.z =
      this.currentRoll * headLock +
      this.finisherLunge * 0.15 +
      (this.laughing ? laughShake * 1.4 : 0);
    this.headGroup.rotation.y = (this.currentTwitchYaw + followYaw) * headLock;
    this.headGroup.rotation.x =
      -0.12 +
      followPitch * headLock -
      this.leanFactor * 0.1 -
      this.finisherLunge * 0.08 +
      (this.laughing ? laughPitch : 0);

    // 3. Pinprick pupils track cursor inside deep black sockets (never blink)
    const px = THREE.MathUtils.clamp(pointerNdc.x * 0.011, -0.012, 0.012) * headLock;
    const py = THREE.MathUtils.clamp(pointerNdc.y * 0.009, -0.01, 0.01) * headLock;
    this.leftPupil.position.set(
      this.leftPupilBase.x + px,
      this.leftPupilBase.y + 0.078 + py,
      this.leftPupilBase.z
    );
    this.rightPupil.position.set(
      this.rightPupilBase.x + px,
      this.rightPupilBase.y + 0.078 + py,
      this.rightPupilBase.z
    );

    // 4. Mechanical jaw opening & wire stitch tension when speaking, laughing, or screaming
    let jawTarget = 0;
    if (this.wristSeveredMode) {
      jawTarget = 0.36 + Math.abs(Math.sin(elapsed * 22.0)) * 0.12;
    } else if (this.laughing) {
      jawTarget = 0.24 + Math.abs(Math.sin(elapsed * 15.0)) * 0.18;
    } else if (this.speaking) {
      jawTarget = 0.08 + Math.abs(Math.sin(elapsed * 11.0)) * 0.14;
    }
    if (this.finisherLunge > 0.05) {
      jawTarget = Math.max(jawTarget, 0.22 + this.finisherLunge * 0.16);
    }

    this.jawGroup.rotation.x += (jawTarget - this.jawGroup.rotation.x) * Math.min(1, dt * 18);

    const stretch = 1 + this.jawGroup.rotation.x * 1.5;
    for (const s of this.stitches) {
      s.mesh.scale.y = stretch;
      s.mesh.position.y = s.baseY - this.jawGroup.rotation.x * 0.022;
    }

    // 5. Align continuous anatomical arms from shoulders to hands
    this.updateArms(elapsed, activeWristWorldPos);
  }
}
