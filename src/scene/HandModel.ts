import * as THREE from 'three';
import { applyDeterministicJitter, createPS1Material } from './GeometryUtils';
import { Palette } from './Palette';
import type { TextureLibrary } from './ProceduralTextures';
import type { Side } from '../core/types';

interface FingerRig {
  jointAnchor: THREE.Group;
  fingerGroup: THREE.Group;
  stumpGroup: THREE.Group;
  severCap: THREE.Mesh | null;
  baseCurlX: number;
  intact: boolean;
}

export class HandModel {
  public readonly group = new THREE.Group();
  public readonly wristAnchor = new THREE.Object3D();
  public readonly fingers: FingerRig[] = [];

  private readonly side: Side;
  private trembleAmount = 0.08;

  constructor(side: Side, textures: TextureLibrary) {
    this.side = side;

    const skinMat = createPS1Material({
      map: side === 'player' ? textures.playerSkin : textures.kefilSkin,
      roughness: 0.88,
      metalness: 0.03,
    });
    const rustMat = createPS1Material({
      map: textures.rustyMetal,
      roughness: 0.8,
      metalness: 0.45,
    });
    const bandageMat = createPS1Material({
      map: textures.dirtyBandage,
      roughness: 0.94,
    });
    const bloodMat = createPS1Material({
      map: textures.freshBlood,
      roughness: 0.35,
      metalness: 0.08,
    });
    const nailMat = createPS1Material({
      color: 0x2f2924,
      roughness: 0.72,
    });
    const boneMat = createPS1Material({
      color: 0xc2b9a5,
      roughness: 0.65,
    });

    // Orient kefil hand toward player (+Z), player hand away from player (-Z)
    if (side === 'kefil') {
      this.group.rotation.y = Math.PI;
    }

    // Wrist anchor at back of palm / cuff for dynamic forearm connection
    this.wristAnchor.position.set(0, 0.022, side === 'player' ? 0.105 : 0.052);
    this.group.add(this.wristAnchor);

    if (side === 'player') {
      // Short wrist stub tucked seamlessly under the rusty handcuff; PlayerArmRig extends cleanly from wristAnchor
      const forearm = new THREE.Mesh(
        applyDeterministicJitter(new THREE.BoxGeometry(0.068, 0.044, 0.085, 2, 1, 2), 0.002, 201),
        skinMat
      );
      forearm.position.set(0, 0.022, 0.075);
      forearm.castShadow = true;
      forearm.receiveShadow = true;
      this.group.add(forearm);
    } else {
      // Short wrist cuff stub only — KefilModel's dynamic forearm attaches seamlessly here
      const wristStub = new THREE.Mesh(
        applyDeterministicJitter(new THREE.BoxGeometry(0.064, 0.036, 0.04, 2, 1, 1), 0.002, 201),
        skinMat
      );
      wristStub.position.set(0, 0.022, 0.056);
      wristStub.castShadow = true;
      wristStub.receiveShadow = true;
      this.group.add(wristStub);
    }

    // Palm
    const palm = new THREE.Mesh(
      applyDeterministicJitter(new THREE.BoxGeometry(0.095, 0.032, 0.1, 3, 1, 2), 0.0025, 202),
      skinMat
    );
    palm.position.set(0, 0.022, 0);
    palm.castShadow = true;
    palm.receiveShadow = true;
    this.group.add(palm);

    // Player gets a heavy rusty handcuff at the wrist (kept flush with palm/forearm base)
    if (side === 'player') {
      const cuff = new THREE.Mesh(
        new THREE.CylinderGeometry(0.046, 0.046, 0.034, 8),
        rustMat
      );
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(0, 0.028, 0.075);
      cuff.scale.set(1.06, 1.0, 0.60);
      cuff.castShadow = true;
      this.group.add(cuff);

      const lockBox = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.028), rustMat);
      lockBox.position.set(-0.046, 0.024, 0.075);
      this.group.add(lockBox);

      // Short hanging cuff chain links resting flat on wood
      for (let i = 0; i < 3; i++) {
        const link = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.018, 0.032), rustMat);
        link.position.set(-0.056 - i * 0.016, 0.012, 0.095 + i * 0.025);
        link.rotation.y = (i % 2) * 0.8 + 0.4;
        this.group.add(link);
      }
    }

    // 5 articulated fingers: 0=Thumb, 1=Index, 2=Middle, 3=Ring, 4=Pinky
    const fingerSpecs = [
      { x: 0.048, z: 0.008, rotY: -0.58, len: 0.058, r: 0.011, curl: 0.14 },
      { x: 0.032, z: -0.048, rotY: -0.07, len: 0.078, r: 0.0095, curl: 0.18 },
      { x: 0.009, z: -0.052, rotY: 0.0, len: 0.086, r: 0.01, curl: 0.2 },
      { x: -0.015, z: -0.049, rotY: 0.06, len: 0.079, r: 0.0092, curl: 0.19 },
      { x: -0.037, z: -0.043, rotY: 0.14, len: 0.064, r: 0.008, curl: 0.16 },
    ];

    for (let i = 0; i < fingerSpecs.length; i++) {
      const spec = fingerSpecs[i];
      const lenScale = side === 'kefil' ? 1.12 : 1.0;
      const totalLen = spec.len * lenScale;

      const jointAnchor = new THREE.Group();
      jointAnchor.position.set(spec.x, 0.024, spec.z);
      jointAnchor.rotation.y = spec.rotY;
      this.group.add(jointAnchor);

      // Bloody stump revealed when severed
      const stumpGroup = new THREE.Group();
      stumpGroup.visible = false;
      const wetTip = new THREE.Mesh(new THREE.CylinderGeometry(spec.r * 0.9, spec.r, 0.014, 6), bloodMat);
      wetTip.rotation.x = Math.PI / 2;
      wetTip.position.z = -0.004;
      stumpGroup.add(wetTip);

      const boneDot = new THREE.Mesh(new THREE.CylinderGeometry(spec.r * 0.36, spec.r * 0.36, 0.016, 5), boneMat);
      boneDot.rotation.x = Math.PI / 2;
      boneDot.position.z = -0.005;
      stumpGroup.add(boneDot);
      jointAnchor.add(stumpGroup);

      // Independent finger hierarchy
      const fingerGroup = new THREE.Group();
      fingerGroup.rotation.x = spec.curl;
      jointAnchor.add(fingerGroup);

      const seg1Len = totalLen * 0.44;
      const seg2Len = totalLen * 0.33;
      const seg3Len = totalLen * 0.23;

      const seg1 = new THREE.Mesh(
        applyDeterministicJitter(
          new THREE.CylinderGeometry(spec.r * 0.92, spec.r, seg1Len, 6, 1),
          0.001,
          220 + i
        ),
        skinMat
      );
      seg1.rotation.x = Math.PI / 2;
      seg1.position.z = -seg1Len * 0.5;
      seg1.castShadow = true;
      fingerGroup.add(seg1);

      const midPivot = new THREE.Group();
      midPivot.position.z = -seg1Len;
      midPivot.rotation.x = 0.24;
      fingerGroup.add(midPivot);

      const seg2 = new THREE.Mesh(
        applyDeterministicJitter(
          new THREE.CylinderGeometry(spec.r * 0.82, spec.r * 0.9, seg2Len, 6, 1),
          0.001,
          230 + i
        ),
        skinMat
      );
      seg2.rotation.x = Math.PI / 2;
      seg2.position.z = -seg2Len * 0.5;
      seg2.castShadow = true;
      midPivot.add(seg2);

      const tipPivot = new THREE.Group();
      tipPivot.position.z = -seg2Len;
      tipPivot.rotation.x = 0.22;
      midPivot.add(tipPivot);

      const seg3 = new THREE.Mesh(
        new THREE.CylinderGeometry(spec.r * 0.65, spec.r * 0.8, seg3Len, 6),
        skinMat
      );
      seg3.rotation.x = Math.PI / 2;
      seg3.position.z = -seg3Len * 0.5;
      seg3.castShadow = true;
      tipPivot.add(seg3);

      const nail = new THREE.Mesh(
        new THREE.BoxGeometry(spec.r * 1.1, 0.003, seg3Len * 0.65),
        nailMat
      );
      nail.position.set(0, spec.r * 0.72, -seg3Len * 0.62);
      tipPivot.add(nail);

      // Kefil's horror detail: rusty metal wire / nail splints & dirty bandages on 2 fingers
      if (side === 'kefil' && i === 1) {
        const wrap = new THREE.Mesh(
          new THREE.CylinderGeometry(spec.r * 1.15, spec.r * 1.15, seg1Len * 0.85, 6),
          bandageMat
        );
        wrap.rotation.x = Math.PI / 2;
        wrap.position.z = -seg1Len * 0.5;
        fingerGroup.add(wrap);

        // Rusty wire rings
        for (const wz of [-seg1Len * 0.25, -seg1Len * 0.72]) {
          const wireRing = new THREE.Mesh(
            new THREE.CylinderGeometry(spec.r * 1.24, spec.r * 1.24, 0.003, 6),
            rustMat
          );
          wireRing.rotation.x = Math.PI / 2;
          wireRing.position.z = wz;
          fingerGroup.add(wireRing);
        }
      }

      if (side === 'kefil' && i === 3) {
        // Rusty metal nail replacement tip & dirty bandage
        const wrap = new THREE.Mesh(
          new THREE.CylinderGeometry(spec.r * 1.12, spec.r * 1.12, seg2Len * 0.9, 6),
          bandageMat
        );
        wrap.rotation.x = Math.PI / 2;
        wrap.position.z = -seg2Len * 0.5;
        midPivot.add(wrap);

        seg3.material = rustMat;
        nail.material = rustMat;
      }

      this.fingers.push({
        jointAnchor,
        fingerGroup,
        stumpGroup,
        severCap: null,
        baseCurlX: spec.curl,
        intact: true,
      });
    }
  }

  public getWristWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.wristAnchor.getWorldPosition(out);
  }

  public setTremble(amount: number): void {
    this.trembleAmount = Math.max(0, amount);
  }

  public getIntactCount(): number {
    return this.fingers.filter((f) => f.intact).length;
  }

  public getFingersBooleanArray(): boolean[] {
    return this.fingers.map((f) => f.intact);
  }

  public getNextIntactFingerIndex(): number {
    // Dramatic sever order: Pinky (4), Ring (3), Index (1), Middle (2), Thumb (0)
    const order = [4, 3, 1, 2, 0];
    for (const idx of order) {
      if (this.fingers[idx]?.intact) {
        return idx;
      }
    }
    return -1;
  }

  public getFingerLocalOffset(index: number): THREE.Vector3 {
    const rig = this.fingers[index];
    if (!rig) return new THREE.Vector3();
    return rig.jointAnchor.position.clone();
  }

  public getFingerJointWorldPosition(index: number, out: THREE.Vector3): THREE.Vector3 {
    const rig = this.fingers[index];
    if (!rig) return this.group.getWorldPosition(out);
    return rig.jointAnchor.getWorldPosition(out);
  }

  public getFingerStumpWorldPosition(index: number, out: THREE.Vector3): THREE.Vector3 {
    return this.getFingerJointWorldPosition(index, out);
  }

  public severFinger(index: number): THREE.Group | null {
    const rig = this.fingers[index];
    if (!rig || !rig.intact) {
      return null;
    }

    rig.intact = false;
    rig.stumpGroup.visible = true;

    // Detach finger cleanly in world coordinates for physics/rolling
    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    rig.fingerGroup.getWorldPosition(worldPos);
    rig.fingerGroup.getWorldQuaternion(worldQuat);

    rig.jointAnchor.remove(rig.fingerGroup);
    rig.fingerGroup.position.copy(worldPos);
    rig.fingerGroup.quaternion.copy(worldQuat);

    // Seal severed base of the detached finger with fresh blood
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0085, 0.0085, 0.006, 6),
      createPS1Material({ color: Palette.BLOOD_FRESH, roughness: 0.3 })
    );
    cap.rotation.x = Math.PI / 2;
    rig.fingerGroup.add(cap);
    rig.severCap = cap;

    return rig.fingerGroup;
  }

  public reset(): void {
    this.trembleAmount = 0.08;
    for (const rig of this.fingers) {
      if (!rig.intact) {
        if (rig.severCap) {
          rig.fingerGroup.remove(rig.severCap);
          rig.severCap.geometry.dispose();
          if (rig.severCap.material instanceof THREE.Material) {
            rig.severCap.material.dispose();
          }
          rig.severCap = null;
        }
        if (rig.fingerGroup.parent) {
          rig.fingerGroup.parent.remove(rig.fingerGroup);
        }
        rig.fingerGroup.position.set(0, 0, 0);
        rig.fingerGroup.quaternion.identity();
        rig.fingerGroup.rotation.set(rig.baseCurlX, 0, 0);
        rig.jointAnchor.add(rig.fingerGroup);
        rig.stumpGroup.visible = false;
        rig.intact = true;
      }
    }
  }

  public update(_dt: number, elapsed: number): void {
    const phaseOffset = this.side === 'player' ? 0 : 2.1;
    // Slow breathing tension cycle shared subtly across intact fingers
    const breathCurl = Math.sin(elapsed * 1.45 + phaseOffset) * 0.028;

    for (let i = 0; i < this.fingers.length; i++) {
      const f = this.fingers[i];
      if (!f.intact) continue;

      const wave =
        Math.sin(elapsed * (3.2 + i * 0.5) + phaseOffset + i * 1.3) *
        0.024 *
        (0.4 + this.trembleAmount * 2.8);
      const jitter =
        this.trembleAmount > 0.2
          ? Math.sin(elapsed * 37.0 + i * 5.0) * 0.024 * this.trembleAmount
          : 0;
      f.fingerGroup.rotation.x = f.baseCurlX + breathCurl + wave + jitter;
    }
  }
}
