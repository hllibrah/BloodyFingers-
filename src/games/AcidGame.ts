import * as THREE from 'three';
import { L } from '../core/i18n';
import type { IMiniGame, MiniGameContext, Side } from '../core/types';
import {
  createContactShadowMesh,
  createPS1Material,
  easeInOutCubic,
  easeOutBack,
  groundObjectOnSurface,
} from '../scene/GeometryUtils';
import {
  createAcidBottleMesh,
  createAcidDropperMesh,
  createBottleGripHandMesh,
  disposeObject3D,
  type AcidBottleRig,
} from './MiniGameProps';

type AcidStage =
  | 'opening'
  | 'player_prep'
  | 'kefil_prepping'
  | 'player_pick_first'
  | 'player_pick_second'
  | 'animating';

interface SplashDroplet {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface AcidSmokePuff {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
  baseScale: number;
}

const BOTTLE_X = [-0.24, 0, 0.24];
const BOTTLE_Z = -0.10;
const UP_AXIS = new THREE.Vector3(0, 1, 0);

export class AcidGame implements IMiniGame {
  public readonly id = 'acid_game';
  public get nameTr(): string {
    return L('ACID GAME', 'ASİT OYUNU');
  }
  public get wheelLabelTr(): string {
    return L('ACID GAME', 'ASİT OYUNU');
  }
  public get ruleSummaryTr(): [string, string] {
    return [
      L(
        '1 of 3 bottles holds corrosive acid, 2 hold clean water. The setter secretly doses one.',
        "3 şişeden 1'i yakıcı asit, 2'si temiz sudur. Hazırlayan gizlice bir şişeye asit damlatır."
      ),
      L(
        'The chosen bottle pours over the finger: water spares you, acid melts it off instantly!',
        'Seçilen şişe doğrudan parmağa dökülür; su çıkarsa kurtulursun, asit parmağı anında eritir!'
      ),
    ];
  }

  private ctx: MiniGameContext | null = null;
  private propGroup: THREE.Group | null = null;
  private bottles: AcidBottleRig[] = [];
  private eliminated = [false, false, false];
  private dropperMesh: THREE.Group | null = null;
  private playerGripHand: THREE.Group | null = null;
  private kefilGripHand: THREE.Group | null = null;
  private pourStreamMesh: THREE.Mesh | null = null;
  private pourStreamMat: THREE.MeshStandardMaterial | null = null;

  private uiEl: HTMLElement | null = null;
  private infoEl: HTMLElement | null = null;
  private readonly timers: number[] = [];

  private readonly droplets: SplashDroplet[] = [];
  private readonly smokePuffs: AcidSmokePuff[] = [];
  private dropletGeo: THREE.BufferGeometry | null = null;
  private smokeGeo: THREE.BufferGeometry | null = null;
  private waterDropMat: THREE.MeshStandardMaterial | null = null;
  private acidDropMat: THREE.MeshStandardMaterial | null = null;
  private smokeMat: THREE.MeshStandardMaterial | null = null;

  private preparer: Side = 'player';
  private acidIndex = -1;
  private stage: AcidStage = 'opening';

  // Active dropper / pour-onto-finger animation
  private animMode: 'acid_drop' | 'pour' | null = null;
  private animBottleIdx = -1;
  private animVictim: Side = 'player';
  private animTargetFingerIdx = 4;
  private animElapsed = 0;
  private animPourFired = false;
  private animSeverFired = false;
  private animStartHandPos = new THREE.Vector3();
  private animStartHandRotY = 0;
  private animTargetHandPos = new THREE.Vector3();
  private animTargetHandRotY = 0;
  private animJointWorld = new THREE.Vector3();
  private animDoneCallback: (() => void) | null = null;
  private tableSurfaceY = 0.78;
  private bottleRestY = 0.78;
  private bottleDropElapsed = [-1, -1, -1];
  private bottleShadows: THREE.Mesh[] = [];

  private readonly tmpSpoutWorld = new THREE.Vector3();
  private readonly tmpStreamDir = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();

  public setup(context: MiniGameContext): void {
    this.ctx = context;
    this.bottles = [];
    this.eliminated = [false, false, false];
    this.acidIndex = -1;
    this.animMode = null;
    this.animDoneCallback = null;
    this.preparer = Math.random() < 0.5 ? 'player' : 'kefil';

    this.propGroup = new THREE.Group();
    context.sceneManager.scene.add(this.propGroup);

    const tableY = context.sceneManager.room.tableSurfaceY;
    this.tableSurfaceY = tableY;
    this.bottleDropElapsed = [-1, -1, -1];
    this.bottleShadows = [];

    for (let i = 0; i < 3; i++) {
      const rig = createAcidBottleMesh(context.sceneManager.textures);
      rig.group.position.set(BOTTLE_X[i], tableY, BOTTLE_Z);
      this.propGroup.add(rig.group);
      this.bottleRestY = groundObjectOnSurface(rig.group, tableY);
      rig.group.position.y = this.bottleRestY + 0.16;
      rig.group.visible = false;
      this.bottles.push(rig);

      const shadow = createContactShadowMesh(0.048, 0.048, 0.36);
      shadow.position.set(BOTTLE_X[i], tableY + 0.0014, BOTTLE_Z);
      shadow.visible = false;
      this.propGroup.add(shadow);
      this.bottleShadows.push(shadow);
    }

    this.dropperMesh = createAcidDropperMesh();
    this.dropperMesh.visible = false;
    this.propGroup.add(this.dropperMesh);

    this.playerGripHand = createBottleGripHandMesh('player', context.sceneManager.textures);
    this.playerGripHand.visible = false;
    this.kefilGripHand = createBottleGripHandMesh('kefil', context.sceneManager.textures);
    this.kefilGripHand.visible = false;
    this.propGroup.add(this.playerGripHand, this.kefilGripHand);

    this.pourStreamMat = createPS1Material({
      color: 0x6b9094,
      roughness: 0.2,
      metalness: 0.1,
    });
    this.pourStreamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.006, 1, 6),
      this.pourStreamMat
    );
    this.pourStreamMesh.visible = false;
    this.propGroup.add(this.pourStreamMesh);

    this.dropletGeo = new THREE.IcosahedronGeometry(0.0065, 0);
    this.smokeGeo = new THREE.IcosahedronGeometry(0.016, 0);
    this.waterDropMat = createPS1Material({
      color: 0x7ba3a8,
      roughness: 0.2,
      metalness: 0.1,
    });
    this.acidDropMat = createPS1Material({
      color: 0x82c91e,
      emissive: 0x4c8a08,
      emissiveIntensity: 0.9,
      roughness: 0.25,
    });
    this.smokeMat = createPS1Material({
      color: 0xa4cc6e,
      emissive: 0x355c0b,
      emissiveIntensity: 0.55,
      roughness: 0.95,
    });

    this.uiEl = document.createElement('div');
    this.uiEl.className = 'mg-panel';
    this.infoEl = document.createElement('div');
    this.infoEl.className = 'mg-row';
    this.uiEl.appendChild(this.infoEl);
    context.uiContainer.appendChild(this.uiEl);

    context.sceneManager.setLookModeLocked(true);
    context.setPeekHint(null);
    context.setStatus(
      L('PLACING 3 REAGENT BOTTLES ON THE TABLE...', 'MASAYA 3 KİMYASAL ŞİŞE KONUYOR...')
    );
    this.refreshUI();

    for (let i = 0; i < 3; i++) {
      const t = window.setTimeout(() => {
        if (!this.ctx) return;
        this.bottles[i].group.visible = true;
        this.bottleDropElapsed[i] = 0;
        if (this.bottleShadows[i]) this.bottleShadows[i].visible = true;
        this.ctx.audio.playCupClink();
      }, 220 + i * 240);
      this.timers.push(t);
    }

    const tStart = window.setTimeout(() => {
      if (!this.ctx) return;
      this.startRoundRole();
    }, 1150);
    this.timers.push(tStart);
  }

  private startRoundRole(): void {
    if (!this.ctx) return;
    this.eliminated = [false, false, false];
    this.acidIndex = -1;
    for (let i = 0; i < 3; i++) {
      this.bottles[i].group.position.set(BOTTLE_X[i], this.bottleRestY, BOTTLE_Z);
      this.bottles[i].group.rotation.set(0, 0, 0);
      this.bottles[i].liquidMat.color.setHex(0x1b2219);
      this.bottles[i].liquidMat.emissive.setHex(0x000000);
      this.bottles[i].liquidMat.emissiveIntensity = 0;
      if (this.bottleShadows[i]) {
        this.bottleShadows[i].position.set(BOTTLE_X[i], this.tableSurfaceY + 0.0014, BOTTLE_Z);
      }
    }
    this.syncIsolatedState();

    if (this.preparer === 'player') {
      this.stage = 'player_prep';
      this.ctx.setStatus(
        L(
          'YOUR TURN TO PREPARE ACID — CLICK ONE BOTTLE ON THE TABLE',
          'ASİT HAZIRLAMA SIRASI SENDE — MASADAKİ BİR ŞİŞEYE TIKLA'
        )
      );
      this.registerBottleClicks((idx) => this.onPlayerAddsAcid(idx));
    } else {
      this.stage = 'kefil_prepping';
      this.ctx.setStatus(
        L(
          'GUARANTOR IS SECRETLY DRIPPING ACID INTO ONE BOTTLE...',
          'KEFİL GİZLİCE ŞİŞELERDEN BİRİNE ASİT DAMLATIYOR...'
        )
      );
      this.runKefilPrepSequence();
    }
    this.refreshUI();
  }

  private syncIsolatedState(): void {
    if (!this.ctx) return;
    this.ctx.publicState.activeTurn = this.preparer;
    this.ctx.publicState.miniGamePublic = {
      preparer: this.preparer,
      remainingBottles: this.eliminated.filter((e) => !e).length,
    };
    this.ctx.playerPrivateState.miniGamePrivate =
      this.preparer === 'player' ? { acidIndex: this.acidIndex } : {};
    this.ctx.aiPrivateState.miniGamePrivate =
      this.preparer === 'kefil' ? { acidIndex: this.acidIndex } : {};
  }

  private refreshUI(): void {
    if (!this.infoEl) return;
    const rem = this.eliminated.filter((e) => !e).length;
    const roleStr =
      this.preparer === 'player'
        ? L('SETTER: YOU', 'HAZIRLAYAN: SEN')
        : L('SETTER: GUARANTOR', 'HAZIRLAYAN: KEFİL');
    this.infoEl.innerHTML = L(
      `
      <span class="mg-badge">${roleStr}</span>
      <span class="mg-badge">BOTTLES LEFT: ${rem}/3</span>
    `,
      `
      <span class="mg-badge">${roleStr}</span>
      <span class="mg-badge">KALAN ŞİŞE: ${rem}/3</span>
    `
    );
  }

  private registerBottleClicks(handler: (idx: number) => void): void {
    if (!this.ctx) return;
    this.ctx.sceneManager.clearInteractables();
    for (let i = 0; i < 3; i++) {
      if (this.eliminated[i]) continue;
      const idx = i;
      this.ctx.sceneManager.registerInteractable({
        id: `acid_bottle_${idx}`,
        object: this.bottles[idx].group,
        baseY: this.bottleRestY,
        onClick: () => handler(idx),
      });
    }
  }

  private onPlayerAddsAcid(idx: number): void {
    if (!this.ctx || this.stage !== 'player_prep') return;
    this.stage = 'animating';
    this.ctx.sceneManager.clearInteractables();
    this.acidIndex = idx;
    this.syncIsolatedState();

    this.ctx.setStatus(L('DRIPPING ACID INTO THE BOTTLE...', 'ASİDİ ŞİŞEYE DAMLATIYORSUN...'));
    this.startDropperAnimation(idx, () => {
      if (!this.ctx) return;
      this.ctx.setStatus(
        L('GUARANTOR IS INSPECTING THE BOTTLES...', 'KEFİL ŞİŞELERİ İNCELİYOR...')
      );

      const t = window.setTimeout(() => {
        if (!this.ctx) return;
        // Strictly isolated AI: chooses blindly without ever reading playerPrivateState
        const pick = this.ctx.ai.chooseIndexWeighted([1, 1, 1]);
        this.ctx.sayKefil(
          L('Let us see which one eats to the bone.', 'Bakalım hangisi kemiğe işleyecek.'),
          2.2
        );
        this.executePour('kefil', pick, () => {
          if (!this.ctx) return;
          this.eliminated[pick] = true;
          this.bottles[pick].group.position.set(BOTTLE_X[pick], this.bottleRestY, BOTTLE_Z - 0.16);
          if (this.bottleShadows[pick]) {
            this.bottleShadows[pick].position.set(
              BOTTLE_X[pick],
              this.tableSurfaceY + 0.0014,
              BOTTLE_Z - 0.16
            );
          }
          this.syncIsolatedState();
          this.refreshUI();
          this.ctx.setStatus(
            L(
              'CLEAN WATER ON GUARANTOR! NOW HE PICKS ONE FOR YOU...',
              'KEFİLİN PARMAĞINA TEMİZ SU GELDİ! ŞİMDİ SENİN İÇİN BİR ŞİŞE SEÇİYOR...'
            )
          );

          const t2 = window.setTimeout(() => {
            if (!this.ctx) return;
            const remaining = [0, 1, 2].filter((i) => !this.eliminated[i]);
            const subIdx = this.ctx.ai.chooseIndexWeighted(remaining.map(() => 1));
            const chosenForPlayer = remaining[subIdx];

            this.ctx.sayKefil(
              L('Now your finger. Lay it on the block.', 'Şimdi senin parmağın. Kütüğe uzat.'),
              2.2
            );
            this.executePour('player', chosenForPlayer, () => {
              if (!this.ctx) return;
              this.ctx.setStatus(
                L(
                  'BOTH SURVIVED THE POUR! ROLES SWAP...',
                  'İKİNİZ DE ASİTTEN KURTULDUNUZ! ROLLER DEĞİŞİYOR...'
                )
              );
              this.preparer = 'kefil';
              const tNext = window.setTimeout(() => this.startRoundRole(), 1350);
              this.timers.push(tNext);
            });
          }, 950);
          this.timers.push(t2);
        });
      }, 900);
      this.timers.push(t);
    });
  }

  private runKefilPrepSequence(): void {
    if (!this.ctx) return;
    // Kefil picks secret acid bottle inside aiPrivateState ONLY (uses public player slot habits)
    this.acidIndex = this.ctx.ai.chooseAcidBottleSlot(this.ctx.publicState);
    this.syncIsolatedState();

    const t1 = window.setTimeout(() => {
      this.ctx?.audio.playPoisonDrip();
    }, 550);
    this.timers.push(t1);

    const t2 = window.setTimeout(() => {
      if (!this.ctx) return;
      this.stage = 'player_pick_first';
      this.ctx.sayKefil(
        L(
          'Three bottles. One melts flesh. Stretch out your finger.',
          'Üç şişe. Biri etini eritir. Parmağını uzat.'
        ),
        2.4
      );
      this.ctx.setStatus(
        L('CLICK A 3D BOTTLE TO POUR OVER YOUR FINGER', 'PARMAĞINA DÖKECEĞİN 3D ŞİŞEYE TIKLA')
      );
      this.registerBottleClicks((idx) => this.onPlayerPoursOwn(idx));
    }, 1250);
    this.timers.push(t2);
  }

  private onPlayerPoursOwn(idx: number): void {
    if (!this.ctx || this.stage !== 'player_pick_first') return;
    this.ctx.ai.recordPublicBottlePick(idx);
    this.stage = 'animating';
    this.ctx.sceneManager.clearInteractables();

    this.executePour('player', idx, () => {
      if (!this.ctx) return;
      this.eliminated[idx] = true;
      this.bottles[idx].group.position.set(BOTTLE_X[idx], this.bottleRestY, BOTTLE_Z + 0.16);
      if (this.bottleShadows[idx]) {
        this.bottleShadows[idx].position.set(
          BOTTLE_X[idx],
          this.tableSurfaceY + 0.0014,
          BOTTLE_Z + 0.16
        );
      }
      this.syncIsolatedState();
      this.refreshUI();

      this.stage = 'player_pick_second';
      this.ctx.setStatus(
        L(
          "CLEAN WATER! NOW PICK A BOTTLE FOR GUARANTOR'S FINGER",
          "TEMİZ SU ÇIKTI! ŞİMDİ KEFİL'İN PARMAĞINA DÖKECEĞİN ŞİŞEYE TIKLA"
        )
      );
      this.registerBottleClicks((kIdx) => this.onPlayerPoursOnKefil(kIdx));
    });
  }

  private onPlayerPoursOnKefil(idx: number): void {
    if (!this.ctx || this.stage !== 'player_pick_second') return;
    this.ctx.ai.recordPublicBottlePick(idx);
    this.stage = 'animating';
    this.ctx.sceneManager.clearInteractables();

    this.executePour('kefil', idx, () => {
      if (!this.ctx) return;
      this.ctx.setStatus(
        L(
          'BOTH SURVIVED! NOW YOU PREPARE THE ACID',
          'İKİNİZ DE KURTULDUNUZ! ŞİMDİ ASİT HAZIRLAMA SIRASI SENDE'
        )
      );
      this.preparer = 'player';
      const tNext = window.setTimeout(() => this.startRoundRole(), 1350);
      this.timers.push(tNext);
    });
  }

  private startDropperAnimation(bottleIdx: number, onDone: () => void): void {
    if (!this.dropperMesh || !this.ctx) {
      onDone();
      return;
    }
    this.animMode = 'acid_drop';
    this.animBottleIdx = bottleIdx;
    this.animElapsed = 0;
    this.animDoneCallback = onDone;

    this.dropperMesh.position.set(BOTTLE_X[bottleIdx], this.bottleRestY + 0.24, BOTTLE_Z);
    this.dropperMesh.rotation.set(0, 0, 0.2);
    this.dropperMesh.visible = true;
    this.ctx.audio.playPoisonDrip();
  }

  private executePour(victim: Side, bottleIdx: number, onSurvived: () => void): void {
    if (!this.ctx) return;
    const sm = this.ctx.sceneManager;
    const victimHand = victim === 'player' ? sm.playerHand : sm.kefilHand;
    const targetFingerIdx = Math.max(0, victimHand.getNextIntactFingerIndex());
    const blockTop = sm.room.choppingBlockTop;
    const fingerOffset = victimHand.getFingerLocalOffset(targetFingerIdx);

    this.animMode = 'pour';
    this.animVictim = victim;
    this.animBottleIdx = bottleIdx;
    this.animTargetFingerIdx = targetFingerIdx;
    this.animElapsed = 0;
    this.animPourFired = false;
    this.animSeverFired = false;

    this.animStartHandPos.copy(victimHand.group.position);
    this.animStartHandRotY = victimHand.group.rotation.y;
    this.animTargetHandPos.set(
      victim === 'player' ? blockTop.x - fingerOffset.x : blockTop.x + fingerOffset.x,
      victim === 'player' ? sm.playerHandRestPos.y + (blockTop.y - this.tableSurfaceY) : sm.kefilHandRestPos.y + (blockTop.y - this.tableSurfaceY),
      victim === 'player' ? blockTop.z - fingerOffset.z : blockTop.z + fingerOffset.z
    );
    this.animTargetHandRotY = victim === 'player' ? 0 : Math.PI;
    this.animJointWorld.set(blockTop.x, blockTop.y + 0.018, blockTop.z);

    victimHand.setTremble(0.85);

    const activeGrip = victim === 'player' ? this.playerGripHand : this.kefilGripHand;
    const otherGrip = victim === 'player' ? this.kefilGripHand : this.playerGripHand;
    if (otherGrip) {
      otherGrip.visible = false;
      this.propGroup?.add(otherGrip);
    }
    if (activeGrip) {
      this.bottles[bottleIdx].group.add(activeGrip);
      activeGrip.position.set(0, 0, 0);
      activeGrip.rotation.set(0, 0, 0);
      activeGrip.visible = true;
    }

    // Reset stream appearance before pour starts
    if (this.pourStreamMesh) {
      this.pourStreamMesh.visible = false;
    }

    sm.setCameraTarget(
      new THREE.Vector3(0.26, 1.18, 0.56),
      new THREE.Vector3(blockTop.x, blockTop.y + 0.04, blockTop.z)
    );
    this.ctx.setStatus(
      victim === 'player'
        ? L('POURING BOTTLE OVER YOUR FINGER...', 'ŞİŞE PARMAĞINA YAKLAŞTIRILIYOR...')
        : L(
            "POURING BOTTLE OVER GUARANTOR'S FINGER...",
            "ŞİŞE KEFİL'İN PARMAĞINA YAKLAŞTIRILIYOR..."
          )
    );

    this.animDoneCallback = () => {
      if (!this.ctx) return;
      if (bottleIdx === this.acidIndex) {
        this.ctx.finishRound(
          victim,
          victim === 'player'
            ? L('YOU POURED ACID ON YOUR FINGER!', 'PARMAĞINA ASİT DÖKTÜN!')
            : L("ACID MELTED GUARANTOR'S FINGER!", 'KEFİLİN PARMAĞI ASİTLE ERİDİ!'),
          { alreadySevered: true }
        );
      } else {
        onSurvived();
      }
    };
  }

  private spawnSplashDroplets(origin: THREE.Vector3, isAcid: boolean, count: number): void {
    if (!this.propGroup || !this.dropletGeo) return;
    const mat = isAcid ? this.acidDropMat : this.waterDropMat;
    if (!mat) return;

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.dropletGeo, mat);
      mesh.position.copy(origin);
      mesh.scale.setScalar(0.75 + Math.random() * 0.7);
      this.propGroup.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const horiz = 0.25 + Math.random() * 0.65;
      this.droplets.push({
        mesh,
        velocity: new THREE.Vector3(
          Math.cos(angle) * horiz,
          0.55 + Math.random() * 0.95,
          Math.sin(angle) * horiz
        ),
        life: 0,
        maxLife: 0.7 + Math.random() * 0.45,
      });
    }
  }

  private spawnAcidSmoke(origin: THREE.Vector3, count: number): void {
    if (!this.propGroup || !this.smokeGeo || !this.smokeMat) return;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.smokeGeo, this.smokeMat);
      mesh.position.set(
        origin.x + (Math.random() - 0.5) * 0.035,
        origin.y + Math.random() * 0.02,
        origin.z + (Math.random() - 0.5) * 0.035
      );
      const baseScale = 0.5 + Math.random() * 0.65;
      mesh.scale.setScalar(baseScale);
      this.propGroup.add(mesh);

      this.smokePuffs.push({
        mesh,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 0.14,
          0.26 + Math.random() * 0.28,
          (Math.random() - 0.5) * 0.14
        ),
        life: 0,
        maxLife: 0.75 + Math.random() * 0.55,
        baseScale,
      });
    }
  }

  private updateParticles(dt: number): void {
    if (!this.ctx || !this.propGroup) return;
    const blockTop = this.ctx.sceneManager.room.choppingBlockTop;

    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.life += dt;
      d.velocity.y -= 9.8 * dt;
      d.mesh.position.addScaledVector(d.velocity, dt);

      const overBlock =
        Math.abs(d.mesh.position.x - blockTop.x) < 0.21 &&
        Math.abs(d.mesh.position.z - blockTop.z) < 0.14;
      const surfaceY = (overBlock ? blockTop.y : this.tableSurfaceY) + 0.004;
      if (d.mesh.position.y <= surfaceY) {
        d.mesh.position.y = surfaceY;
        d.velocity.y = Math.abs(d.velocity.y) > 0.25 ? -d.velocity.y * 0.32 : 0;
        d.velocity.x *= 0.65;
        d.velocity.z *= 0.65;
      }

      if (d.life >= d.maxLife) {
        this.propGroup.remove(d.mesh);
        this.droplets.splice(i, 1);
      }
    }

    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const s = this.smokePuffs[i];
      s.life += dt;
      s.mesh.position.addScaledVector(s.velocity, dt);
      const t = s.life / s.maxLife;
      const scale = s.baseScale * (1 + t * 1.65) * (t > 0.72 ? Math.max(0.05, 1 - (t - 0.72) / 0.28) : 1);
      s.mesh.scale.setScalar(scale);

      if (s.life >= s.maxLife) {
        this.propGroup.remove(s.mesh);
        this.smokePuffs.splice(i, 1);
      }
    }
  }

  public update(dt: number): void {
    this.updateParticles(dt);

    // Weighted drop-and-settle entrance for the 3 reagent bottles
    for (let i = 0; i < 3; i++) {
      if (this.bottleDropElapsed[i] >= 0) {
        this.bottleDropElapsed[i] += dt;
        const dk = Math.min(1, this.bottleDropElapsed[i] / 0.24);
        const dropEase = easeOutBack(dk, 0.9);
        this.bottles[i].group.position.y = THREE.MathUtils.lerp(
          this.bottleRestY + 0.16,
          this.bottleRestY,
          dropEase
        );
        if (dk >= 1) {
          this.bottles[i].group.position.y = this.bottleRestY;
          this.bottleDropElapsed[i] = -1;
        }
      }
    }

    if (!this.ctx || !this.animMode) return;
    this.animElapsed += dt;

    if (this.animMode === 'acid_drop' && this.dropperMesh) {
      const k = Math.min(1, this.animElapsed / 0.82);
      this.dropperMesh.rotation.z = 0.2 + Math.sin(k * Math.PI) * 0.45;
      this.dropperMesh.position.y = this.bottleRestY + 0.24 - Math.sin(k * Math.PI) * 0.045;
      if (k >= 1) {
        this.dropperMesh.visible = false;
        this.animMode = null;
        const cb = this.animDoneCallback;
        this.animDoneCallback = null;
        cb?.();
      }
      return;
    }

    if (this.animMode === 'pour' && this.animBottleIdx >= 0) {
      const sm = this.ctx.sceneManager;
      const victimHand = this.animVictim === 'player' ? sm.playerHand : sm.kefilHand;
      const bottleRig = this.bottles[this.animBottleIdx];
      const bottle = bottleRig.group;
      const basePos = new THREE.Vector3(BOTTLE_X[this.animBottleIdx], this.bottleRestY, BOTTLE_Z);
      const activeGrip = this.animVictim === 'player' ? this.playerGripHand : this.kefilGripHand;
      const activeShadow = this.bottleShadows[this.animBottleIdx];
      if (activeShadow) activeShadow.visible = false;

      const phaseA = 0.44;
      const phaseB = 1.32;
      const totalDur = 1.72;

      if (this.animElapsed < phaseA) {
        const k = Math.min(1, this.animElapsed / phaseA);
        const ease = easeInOutCubic(k);

        victimHand.group.position.lerpVectors(this.animStartHandPos, this.animTargetHandPos, ease);
        victimHand.group.rotation.y = THREE.MathUtils.lerp(
          this.animStartHandRotY,
          this.animTargetHandRotY,
          ease
        );
        victimHand.group.updateMatrixWorld(true);
        victimHand.getFingerJointWorldPosition(this.animTargetFingerIdx, this.animJointWorld);

        const hoverTarget = new THREE.Vector3(
          this.animJointWorld.x + 0.132,
          this.animJointWorld.y + 0.125,
          this.animJointWorld.z
        );
        bottle.position.lerpVectors(basePos, hoverTarget, ease);
        bottle.rotation.set(0, 0, ease * 0.35);
        return;
      }

      if (this.animElapsed < phaseB) {
        const bk = Math.min(1, (this.animElapsed - phaseA) / (phaseB - phaseA));
        const tiltEase = Math.min(1, bk * 4.5);

        victimHand.group.position.copy(this.animTargetHandPos);
        victimHand.group.rotation.y = this.animTargetHandRotY;
        if (!this.animSeverFired) {
          victimHand.group.updateMatrixWorld(true);
          victimHand.getFingerJointWorldPosition(this.animTargetFingerIdx, this.animJointWorld);
        }

        const pourPos = new THREE.Vector3(
          this.animJointWorld.x + 0.132,
          this.animJointWorld.y + 0.125,
          this.animJointWorld.z
        );
        bottle.position.copy(pourPos);
        bottle.rotation.set(0, 0, THREE.MathUtils.lerp(0.35, 1.18, tiltEase));
        bottle.updateMatrixWorld(true);

        if (this.pourStreamMesh && this.pourStreamMat) {
          this.tmpSpoutWorld.copy(bottleRig.spoutLocal).applyMatrix4(bottle.matrixWorld);
          this.tmpStreamDir.subVectors(this.animJointWorld, this.tmpSpoutWorld);
          const streamLen = Math.max(0.02, this.tmpStreamDir.length());
          this.tmpMid.copy(this.tmpSpoutWorld).addScaledVector(this.tmpStreamDir, 0.5);
          this.tmpStreamDir.divideScalar(streamLen);

          this.pourStreamMesh.position.copy(this.tmpMid);
          this.pourStreamMesh.quaternion.setFromUnitVectors(UP_AXIS, this.tmpStreamDir);
          this.pourStreamMesh.scale.set(1, streamLen, 1);
          this.pourStreamMesh.visible = tiltEase > 0.6;
        }

        const isAcid = this.animBottleIdx === this.acidIndex;
        if (this.animElapsed >= 0.52 && !this.animPourFired) {
          this.animPourFired = true;
          if (isAcid) {
            bottleRig.liquidMat.color.setHex(0x82c91e);
            bottleRig.liquidMat.emissive.setHex(0x4c8a08);
            bottleRig.liquidMat.emissiveIntensity = 0.9;
            if (this.pourStreamMat) {
              this.pourStreamMat.color.setHex(0x82c91e);
              this.pourStreamMat.emissive.setHex(0x4c8a08);
              this.pourStreamMat.emissiveIntensity = 0.85;
            }
            this.ctx.audio.playAcidSizzle();
            this.spawnSplashDroplets(this.animJointWorld, true, 20);
            this.spawnAcidSmoke(this.animJointWorld, 16);
            victimHand.setTremble(1.6);
            sm.postProcessing.triggerDamageGlitch(0.55);
            if (this.animVictim === 'kefil') {
              sm.kefil.triggerTwitch();
            }
            this.ctx.setStatus(
              this.animVictim === 'player'
                ? L('ACID! YOUR FINGER IS MELTING!', 'ASİT! PARMAĞIN ERİYOR!')
                : L("ACID! GUARANTOR'S FINGER IS MELTING!", 'ASİT! KEFİLİN PARMAĞI ERİYOR!')
            );
          } else {
            bottleRig.liquidMat.color.setHex(0x6b9094);
            bottleRig.liquidMat.emissive.setHex(0x000000);
            bottleRig.liquidMat.emissiveIntensity = 0;
            if (this.pourStreamMat) {
              this.pourStreamMat.color.setHex(0x6b9094);
              this.pourStreamMat.emissive.setHex(0x000000);
              this.pourStreamMat.emissiveIntensity = 0;
            }
            this.ctx.audio.playWaterPour();
            this.spawnSplashDroplets(this.animJointWorld, false, 14);
            this.ctx.setStatus(
              this.animVictim === 'player'
                ? L('CLEAN WATER! YOUR FINGER IS SPARED.', 'TEMİZ SU! PARMAĞIN KURTULDU.')
                : L('JUST WATER! GUARANTOR SURVIVES.', 'SU ÇIKTI! KEFİL KURTULDU.')
            );
          }
        }

        if (isAcid && this.animElapsed >= 0.92 && !this.animSeverFired) {
          this.animSeverFired = true;
          this.ctx.severFingerInstant(this.animVictim);
          this.spawnAcidSmoke(this.animJointWorld, 12);
        }
        return;
      }

      // Phase C: return bottle and hand cleanly
      if (this.pourStreamMesh) this.pourStreamMesh.visible = false;
      if (activeGrip) {
        activeGrip.visible = false;
        this.propGroup?.add(activeGrip);
      }

      const rk = Math.min(1, (this.animElapsed - phaseB) / (totalDur - phaseB));
      const returnEase = easeInOutCubic(rk);
      const pourPos = new THREE.Vector3(
        this.animJointWorld.x + 0.132,
        this.animJointWorld.y + 0.125,
        this.animJointWorld.z
      );

      bottle.position.lerpVectors(pourPos, basePos, returnEase);
      bottle.rotation.set(0, 0, THREE.MathUtils.lerp(1.18, 0, returnEase));

      const restPos = this.animVictim === 'player' ? sm.playerHandRestPos : sm.kefilHandRestPos;
      const restRotY = this.animVictim === 'player' ? sm.playerHandRestRotY : sm.kefilHandRestRotY;
      victimHand.group.position.lerpVectors(this.animTargetHandPos, restPos, returnEase);
      victimHand.group.rotation.y = THREE.MathUtils.lerp(
        this.animTargetHandRotY,
        restRotY,
        returnEase
      );

      if (rk >= 1) {
        bottle.position.copy(basePos);
        bottle.rotation.set(0, 0, 0);
        if (activeShadow) activeShadow.visible = true;
        sm.resetHandPositionsOnly();
        sm.resetCameraTarget();
        this.animMode = null;
        const cb = this.animDoneCallback;
        this.animDoneCallback = null;
        cb?.();
      }
    }
  }

  public dispose(): void {
    for (const id of this.timers) {
      window.clearTimeout(id);
    }
    this.timers.length = 0;
    this.animMode = null;

    if (this.ctx) {
      this.ctx.sceneManager.clearInteractables();
      this.ctx.sceneManager.resetHandPositionsOnly();
      this.ctx.sceneManager.resetCameraTarget();
    }
    if (this.propGroup && this.ctx) {
      this.ctx.sceneManager.scene.remove(this.propGroup);
      disposeObject3D(this.propGroup);
      this.propGroup = null;
    }

    this.droplets.length = 0;
    this.smokePuffs.length = 0;
    this.dropletGeo = null;
    this.smokeGeo = null;
    this.waterDropMat = null;
    this.acidDropMat = null;
    this.smokeMat = null;
    this.pourStreamMesh = null;
    this.pourStreamMat = null;
    this.playerGripHand = null;
    this.kefilGripHand = null;
    this.bottles = [];
    this.dropperMesh = null;
    this.uiEl?.remove();
    this.uiEl = null;
    this.ctx = null;
  }
}
