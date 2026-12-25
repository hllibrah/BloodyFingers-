import * as THREE from 'three';
import {
  applyDeterministicJitter,
  createContactShadowMesh,
  createPS1Material,
  groundObjectOnSurface,
} from './GeometryUtils';
import { Palette } from './Palette';
import type { TextureLibrary } from './ProceduralTextures';

export class BasementRoom {
  public readonly group = new THREE.Group();
  public readonly cleaverGroup = new THREE.Group();
  public readonly tableSurfaceY = 0.78;
  public readonly choppingBlockHeight = 0;
  public readonly choppingBlockTop = new THREE.Vector3(0, 0.78, 0.14);
  public readonly cleaverRestPos = new THREE.Vector3();
  public readonly cleaverRestRot = new THREE.Euler(0.012, -0.34, Math.PI / 2, 'YXZ');
  public cleaverContactShadow: THREE.Mesh | null = null;

  constructor(textures: TextureLibrary) {
    this.buildConcreteBox(textures);
    this.buildPipesAndCage(textures);
    this.buildDanglingChains(textures);
    this.buildTable(textures);
    this.buildChoppingBlock();
    this.buildCleaver(textures);
  }

  private buildConcreteBox(textures: TextureLibrary): void {
    const wallMat = createPS1Material({
      map: textures.concreteWall,
      roughness: 0.96,
      metalness: 0.02,
    });
    const floorMat = createPS1Material({
      map: textures.concreteFloor,
      roughness: 0.98,
      metalness: 0.02,
    });

    // Floor: 5m x 5m at y = 0
    const floorGeo = applyDeterministicJitter(
      new THREE.PlaneGeometry(5.0, 5.0, 10, 10),
      0.012,
      11
    );
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);

    // Ceiling: 5m x 5m at y = 3.2
    const ceilingGeo = new THREE.PlaneGeometry(5.0, 5.0, 4, 4);
    const ceiling = new THREE.Mesh(ceilingGeo, wallMat);
    ceiling.position.y = 3.2;
    ceiling.rotation.x = Math.PI / 2;
    this.group.add(ceiling);

    // 4 concrete walls (5m x 3.2m)
    const wallConfigs: Array<{
      pos: [number, number, number];
      rotY: number;
      seed: number;
    }> = [
      { pos: [0, 1.6, -2.5], rotY: 0, seed: 21 },
      { pos: [0, 1.6, 2.5], rotY: Math.PI, seed: 22 },
      { pos: [-2.5, 1.6, 0], rotY: Math.PI / 2, seed: 23 },
      { pos: [2.5, 1.6, 0], rotY: -Math.PI / 2, seed: 24 },
    ];

    for (const cfg of wallConfigs) {
      const wGeo = applyDeterministicJitter(
        new THREE.PlaneGeometry(5.0, 3.2, 10, 6),
        0.018,
        cfg.seed
      );
      const wall = new THREE.Mesh(wGeo, wallMat);
      wall.position.set(...cfg.pos);
      wall.rotation.y = cfg.rotY;
      wall.receiveShadow = true;
      this.group.add(wall);
    }

    // Dark grime baseboard / damp strip along back wall
    const grimeMat = createPS1Material({
      color: 0x0f120e,
      roughness: 1.0,
    });
    const grime = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.24, 0.04), grimeMat);
    grime.position.set(0, 0.12, -2.47);
    grime.receiveShadow = true;
    this.group.add(grime);
  }

  private buildPipesAndCage(textures: TextureLibrary): void {
    const rustMat = createPS1Material({
      map: textures.rustyMetal,
      roughness: 0.85,
      metalness: 0.35,
    });

    // Back wall rusty horizontal & vertical pipes (z = -2.42)
    const pipeGroup = new THREE.Group();
    const hPipe1 = new THREE.Mesh(
      applyDeterministicJitter(new THREE.CylinderGeometry(0.045, 0.045, 4.8, 7, 4), 0.004, 31),
      rustMat
    );
    hPipe1.rotation.z = Math.PI / 2;
    hPipe1.position.set(0, 2.18, -2.41);
    pipeGroup.add(hPipe1);

    const hPipe2 = new THREE.Mesh(
      applyDeterministicJitter(new THREE.CylinderGeometry(0.03, 0.03, 4.8, 7, 4), 0.003, 32),
      rustMat
    );
    hPipe2.rotation.z = Math.PI / 2;
    hPipe2.position.set(0, 1.98, -2.43);
    pipeGroup.add(hPipe2);

    const vPipe = new THREE.Mesh(
      applyDeterministicJitter(new THREE.CylinderGeometry(0.055, 0.055, 3.2, 7, 5), 0.004, 33),
      rustMat
    );
    vPipe.position.set(1.25, 1.6, -2.38);
    pipeGroup.add(vPipe);

    // Pipe brackets & valve wheel
    for (const bx of [-1.4, -0.2, 0.9, 1.8]) {
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 0.09), rustMat);
      clamp.position.set(bx, 2.08, -2.43);
      pipeGroup.add(clamp);
    }

    const valveWheel = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.018, 5, 8), rustMat);
    valveWheel.position.set(1.25, 1.52, -2.29);
    pipeGroup.add(valveWheel);

    this.group.add(pipeGroup);

    // Back-left rusty slaughterhouse cage silhouette
    const cageGroup = new THREE.Group();
    cageGroup.position.set(-1.85, 0, -1.85);
    cageGroup.rotation.y = 0.25;

    const framePosts: Array<[number, number]> = [
      [-0.55, -0.55],
      [0.55, -0.55],
      [-0.55, 0.55],
      [0.55, 0.55],
    ];
    for (const [px, pz] of framePosts) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.055, 2.35, 0.055), rustMat);
      post.position.set(px, 1.175, pz);
      cageGroup.add(post);
    }

    // Front & right bars of cage
    for (let i = -2; i <= 2; i++) {
      const barFront = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.3, 6), rustMat);
      barFront.position.set(i * 0.22, 1.15, 0.55);
      cageGroup.add(barFront);

      const barSide = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.3, 6), rustMat);
      barSide.position.set(0.55, 1.15, i * 0.22);
      cageGroup.add(barSide);
    }

    // Top & mid rails
    for (const ry of [0.18, 1.18, 2.32]) {
      const frontRail = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.045, 0.045), rustMat);
      frontRail.position.set(0, ry, 0.55);
      cageGroup.add(frontRail);

      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 1.16), rustMat);
      sideRail.position.set(0.55, ry, 0);
      cageGroup.add(sideRail);
    }

    this.group.add(cageGroup);
  }

  private buildDanglingChains(textures: TextureLibrary): void {
    const rustMat = createPS1Material({
      map: textures.rustyMetal,
      roughness: 0.82,
      metalness: 0.42,
    });

    const createChain = (x: number, z: number, links: number, withHook: boolean): THREE.Group => {
      const chain = new THREE.Group();
      chain.position.set(x, 3.2, z);
      for (let i = 0; i < links; i++) {
        const link = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.09, 0.044), rustMat);
        link.position.y = -0.05 - i * 0.075;
        link.rotation.y = (i % 2) * (Math.PI / 2);
        chain.add(link);
      }
      if (withHook) {
        const hookY = -0.06 - links * 0.075;
        const hookShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6), rustMat);
        hookShaft.position.y = hookY - 0.06;
        chain.add(hookShaft);

        const hookCurve = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.02), rustMat);
        hookCurve.position.set(0.032, hookY - 0.14, 0);
        chain.add(hookCurve);

        const hookTip = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.09, 5), rustMat);
        hookTip.position.set(0.068, hookY - 0.1, 0);
        chain.add(hookTip);
      }
      return chain;
    };

    this.group.add(createChain(1.65, -1.65, 13, true));
    this.group.add(createChain(1.38, -1.9, 9, false));
    this.group.add(createChain(-1.35, -1.55, 10, true));
  }

  private buildTable(textures: TextureLibrary): void {
    const woodMat = createPS1Material({
      map: textures.tableWood,
      roughness: 0.92,
      metalness: 0.04,
    });

    const tableGroup = new THREE.Group();

    // Tabletop: 1.68m x 0.08m x 1.04m -> flat top surface strictly at y = this.tableSurfaceY (0.78)
    const topGeo = applyDeterministicJitter(
      new THREE.BoxGeometry(1.68, 0.08, 1.04, 6, 1, 4),
      0.005,
      41,
      { preserveTopFaceYThreshold: 0.02 }
    );
    const top = new THREE.Mesh(topGeo, woodMat);
    top.position.set(0, this.tableSurfaceY - 0.04, 0);
    top.castShadow = true;
    top.receiveShadow = true;
    tableGroup.add(top);

    // Under-frame apron
    const apronFrontBack = new THREE.BoxGeometry(1.52, 0.1, 0.04);
    for (const az of [-0.42, 0.42]) {
      const ap = new THREE.Mesh(apronFrontBack, woodMat);
      ap.position.set(0, 0.65, az);
      ap.castShadow = true;
      tableGroup.add(ap);
    }

    const apronSide = new THREE.BoxGeometry(0.04, 0.1, 0.84);
    for (const ax of [-0.74, 0.74]) {
      const ap = new THREE.Mesh(apronSide, woodMat);
      ap.position.set(ax, 0.65, 0);
      ap.castShadow = true;
      tableGroup.add(ap);
    }

    // 4 heavy wooden legs
    const legOffsets: Array<[number, number]> = [
      [-0.73, -0.41],
      [0.73, -0.41],
      [-0.73, 0.41],
      [0.73, 0.41],
    ];
    for (let i = 0; i < legOffsets.length; i++) {
      const [lx, lz] = legOffsets[i];
      const legGeo = applyDeterministicJitter(
        new THREE.BoxGeometry(0.11, 0.7, 0.11, 1, 3, 1),
        0.005,
        50 + i
      );
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, 0.35, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      tableGroup.add(leg);
    }

    // Lower cross-brace
    const brace = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.06, 0.07), woodMat);
    brace.position.set(0, 0.22, 0);
    brace.castShadow = true;
    tableGroup.add(brace);

    this.group.add(tableGroup);
  }

  private buildChoppingBlock(): void {
    const grooveMat = createPS1Material({
      color: Palette.WOOD_SCRATCH,
      roughness: 0.98,
    });
    const driedBloodMat = createPS1Material({
      color: Palette.BLOOD_DRIED,
      roughness: 0.7,
    });

    // Chops happen directly on the scarred tabletop (no raised wooden block)
    const scarGroup = new THREE.Group();
    scarGroup.position.set(0, this.tableSurfaceY + 0.0014, 0.14);

    const grooveSpecs = [
      { x: -0.05, z: -0.02, rotY: 0.14, len: 0.18 },
      { x: 0.02, z: 0.03, rotY: -0.18, len: 0.15 },
      { x: -0.01, z: -0.05, rotY: 0.04, len: 0.2 },
    ];
    for (const g of grooveSpecs) {
      const groove = new THREE.Mesh(new THREE.BoxGeometry(g.len, 0.0016, 0.008), grooveMat);
      groove.position.set(g.x, 0, g.z);
      groove.rotation.y = g.rotY;
      scarGroup.add(groove);
    }

    const bloodChannel = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.0012, 0.055), driedBloodMat);
    bloodChannel.position.set(-0.02, 0.0002, 0.01);
    bloodChannel.rotation.y = 0.09;
    scarGroup.add(bloodChannel);

    this.group.add(scarGroup);
  }

  private buildCleaver(textures: TextureLibrary): void {
    const bladeMat = createPS1Material({
      map: textures.rustyMetal,
      roughness: 0.72,
      metalness: 0.52,
    });
    const edgeMat = createPS1Material({
      color: 0x6b6058,
      roughness: 0.55,
      metalness: 0.65,
    });
    const handleMat = createPS1Material({
      color: Palette.WOOD_SCRATCH,
      roughness: 0.92,
    });
    const bloodStainMat = createPS1Material({
      color: Palette.BLOOD_DRIED,
      roughness: 0.68,
    });

    // Natural physical rest pose: cleaver laid flat on its broad cheek beside the chopping block
    this.cleaverGroup.rotation.order = 'YXZ';
    this.cleaverGroup.position.set(0.36, this.tableSurfaceY, 0.14);
    this.cleaverGroup.rotation.copy(this.cleaverRestRot);

    // Pivot inside so blade corner sticks into the tabletop
    const bladeMesh = new THREE.Mesh(
      applyDeterministicJitter(new THREE.BoxGeometry(0.011, 0.125, 0.22, 1, 2, 2), 0.0015, 71),
      bladeMat
    );
    bladeMesh.position.set(0, 0.075, 0.02);
    bladeMesh.castShadow = true;
    bladeMesh.receiveShadow = true;
    this.cleaverGroup.add(bladeMesh);

    // Beveled cutting edge along bottom
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.014, 0.218), edgeMat);
    edge.position.set(0, 0.009, 0.02);
    this.cleaverGroup.add(edge);

    // Dried blood smear on blade
    const smear = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.042, 0.12), bloodStainMat);
    smear.position.set(0, 0.032, 0.05);
    this.cleaverGroup.add(smear);

    // Dark hanging hole near top-front corner
    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, 0.016, 6),
      createPS1Material({ color: 0x090807 })
    );
    hole.rotation.z = Math.PI / 2;
    hole.position.set(0, 0.112, 0.105);
    this.cleaverGroup.add(hole);

    // Wooden riveted handle extending upward/back
    const handle = new THREE.Mesh(
      applyDeterministicJitter(new THREE.BoxGeometry(0.024, 0.036, 0.145, 1, 1, 2), 0.0015, 72),
      handleMat
    );
    handle.position.set(0, 0.116, -0.155);
    handle.castShadow = true;
    this.cleaverGroup.add(handle);

    // Iron rivets
    for (const rz of [-0.11, -0.155, -0.2]) {
      const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.028, 6), edgeMat);
      rivet.rotation.z = Math.PI / 2;
      rivet.position.set(0, 0.116, rz);
      this.cleaverGroup.add(rivet);
    }

    this.group.add(this.cleaverGroup);
    groundObjectOnSurface(this.cleaverGroup, this.tableSurfaceY);
    this.cleaverRestPos.copy(this.cleaverGroup.position);

    this.cleaverContactShadow = createContactShadowMesh(0.11, 0.21, 0.44);
    this.cleaverContactShadow.position.set(0.36, this.tableSurfaceY + 0.0014, 0.12);
    this.cleaverContactShadow.rotation.z = -0.34;
    this.group.add(this.cleaverContactShadow);
  }
}
