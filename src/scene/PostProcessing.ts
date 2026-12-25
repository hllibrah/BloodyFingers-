import * as THREE from 'three';
import type { VHSIntensity } from '../core/types';

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform vec2 uResolution;
  uniform float uIntensity;
  uniform float uTrackingY;
  uniform float uTrackingStrength;
  uniform float uDamageSpike;
  uniform float uBlackFlash;

  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float bayer4x4(vec2 pos) {
    int x = int(mod(pos.x, 4.0));
    int y = int(mod(pos.y, 4.0));
    int idx = x + y * 4;
    if (idx == 0) return 0.0 / 16.0;
    if (idx == 1) return 8.0 / 16.0;
    if (idx == 2) return 2.0 / 16.0;
    if (idx == 3) return 10.0 / 16.0;
    if (idx == 4) return 12.0 / 16.0;
    if (idx == 5) return 4.0 / 16.0;
    if (idx == 6) return 14.0 / 16.0;
    if (idx == 7) return 6.0 / 16.0;
    if (idx == 8) return 3.0 / 16.0;
    if (idx == 9) return 11.0 / 16.0;
    if (idx == 10) return 1.0 / 16.0;
    if (idx == 11) return 9.0 / 16.0;
    if (idx == 12) return 15.0 / 16.0;
    if (idx == 13) return 7.0 / 16.0;
    if (idx == 14) return 13.0 / 16.0;
    return 5.0 / 16.0;
  }

  vec2 crtCurve(vec2 uv, float amount) {
    vec2 c = uv * 2.0 - 1.0;
    vec2 offset = abs(c.yx) / mix(7.5, 4.4, clamp(amount * 0.7, 0.0, 1.0));
    c = c + c * offset * offset;
    return c * 0.5 + 0.5;
  }

  void main() {
    // 1. CRT barrel distortion
    vec2 uv = crtCurve(vUv, uIntensity);

    // Mask outside curved CRT tube
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      gl_FragColor = vec4(0.01, 0.012, 0.01, 1.0);
      return;
    }

    // 2. Periodic VHS tracking bar + violent damage tearing
    float bandDist = abs(uv.y - uTrackingY);
    float trackingBand = smoothstep(0.055, 0.0, bandDist) * uTrackingStrength;
    float trackNoise = (hash12(vec2(floor(uv.y * uResolution.y), floor(uTime * 30.0))) - 0.5);

    float horizontalTear = trackingBand * (0.025 + trackNoise * 0.035) * uIntensity;
    if (uDamageSpike > 0.01) {
      float tearLine = hash12(vec2(floor(uv.y * 65.0), floor(uTime * 48.0))) - 0.5;
      horizontalTear += tearLine * 0.14 * uDamageSpike;
      uv.y = fract(uv.y + (hash12(vec2(floor(uTime * 35.0), 7.0)) - 0.5) * 0.03 * uDamageSpike);
    }

    vec2 sampleUv = vec2(clamp(uv.x + horizontalTear, 0.001, 0.999), uv.y);

    // Snap sample coordinates to low-res pixel grid for sharp PS1 look
    vec2 pixelUv = (floor(sampleUv * uResolution) + 0.5) / uResolution;

    // 3. RGB chromatic aberration
    float edgeDist = length(sampleUv - 0.5);
    float caOffset = (0.0016 * uIntensity) * (0.35 + edgeDist * 1.6)
                   + trackingBand * 0.007
                   + uDamageSpike * 0.018;

    float r = texture2D(tDiffuse, vec2(clamp(pixelUv.x + caOffset, 0.001, 0.999), pixelUv.y)).r;
    float g = texture2D(tDiffuse, pixelUv).g;
    float b = texture2D(tDiffuse, vec2(clamp(pixelUv.x - caOffset, 0.001, 0.999), pixelUv.y)).b;
    vec3 color = vec3(r, g, b);

    // Tone mapping + linear-to-sRGB gamma encoding (prevents crushed blacks from WebGLRenderTarget)
    color *= 1.38;
    color = color / (color + vec3(1.0));
    color = pow(max(color, vec3(0.0)), vec3(1.0 / 2.2));

    // VHS tracking snow streak
    if (trackingBand > 0.05) {
      float snow = step(0.74, hash12(floor(sampleUv * uResolution) + uTime * 27.0));
      color = mix(color, vec3(0.65, 0.68, 0.64), trackingBand * snow * 0.55);
    }

    // 4. 4x4 Bayer dithering + PS1 color quantization
    vec2 bayerPos = floor(sampleUv * uResolution);
    float dither = (bayer4x4(bayerPos) - 0.5) / 26.0;
    float levels = 26.0;
    color = floor(clamp(color + dither, 0.0, 1.0) * levels + 0.5) / levels;

    // 5. Horizontal CRT scanlines
    float scan = sin(sampleUv.y * uResolution.y * 3.14159265 * 2.0);
    float scanMask = 1.0 - (0.10 * uIntensity) * (0.5 - 0.5 * scan);
    color *= scanMask;

    // 6. Fine continuous VHS static noise grain
    float grain = (hash12(floor(sampleUv * uResolution) + fract(uTime * 17.3) * 100.0) - 0.5);
    color += grain * (0.042 * uIntensity + uDamageSpike * 0.14);

    // 7. CRT corner vignette
    vec2 vigUv = uv * (1.0 - uv.yx);
    float vig = pow(clamp(vigUv.x * vigUv.y * 16.0, 0.0, 1.0), 0.28);
    color *= mix(1.0, vig, clamp(0.46 + uIntensity * 0.14, 0.0, 0.76));

    // 8. Instant black-frame flash on impact
    color *= (1.0 - clamp(uBlackFlash, 0.0, 1.0));

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;

export class PostProcessing {
  private renderTarget: THREE.WebGLRenderTarget;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;

  private rtWidth = 426;
  private rtHeight = 240;

  private nextTrackingAt = 8.5;
  private trackingProgress = -1;
  private trackingDuration = 1.35;

  private damageDuration = 0;
  private damageRemaining = 0;

  constructor(width: number, height: number, initialIntensity: VHSIntensity = 'medium') {
    this.computeInternalResolution(width, height);

    this.renderTarget = new THREE.WebGLRenderTarget(this.rtWidth, this.rtHeight, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        tDiffuse: { value: this.renderTarget.texture },
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(this.rtWidth, this.rtHeight) },
        uIntensity: { value: this.mapIntensity(initialIntensity) },
        uTrackingY: { value: 1.2 },
        uTrackingStrength: { value: 0 },
        uDamageSpike: { value: 0 },
        uBlackFlash: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quadScene.add(this.quadMesh);
  }

  private computeInternalResolution(width: number, height: number): void {
    const safeH = Math.max(1, height);
    const aspect = width / safeH;
    this.rtHeight = 240;
    this.rtWidth = Math.max(320, Math.min(512, Math.round(this.rtHeight * aspect)));
  }

  private mapIntensity(preset: VHSIntensity): number {
    switch (preset) {
      case 'low':
        return 0.55;
      case 'medium':
        return 1.0;
      case 'high':
        return 1.45;
    }
  }

  public setIntensity(preset: VHSIntensity): void {
    this.material.uniforms.uIntensity.value = this.mapIntensity(preset);
  }

  public triggerDamageGlitch(duration = 0.8): void {
    this.damageDuration = duration;
    this.damageRemaining = duration;
  }

  public resize(width: number, height: number): void {
    this.computeInternalResolution(width, height);
    this.renderTarget.setSize(this.rtWidth, this.rtHeight);
    (this.material.uniforms.uResolution.value as THREE.Vector2).set(
      this.rtWidth,
      this.rtHeight
    );
  }

  public update(dt: number, elapsed: number): void {
    this.material.uniforms.uTime.value = elapsed;

    // Periodic 8-15s top-to-bottom VHS tracking band
    if (elapsed >= this.nextTrackingAt && this.trackingProgress < 0) {
      this.trackingProgress = 0;
      this.trackingDuration = 1.15 + Math.random() * 0.45;
      this.nextTrackingAt = elapsed + 8.0 + Math.random() * 7.0;
    }

    if (this.trackingProgress >= 0) {
      this.trackingProgress += dt / this.trackingDuration;
      if (this.trackingProgress >= 1) {
        this.trackingProgress = -1;
        this.material.uniforms.uTrackingStrength.value = 0;
      } else {
        this.material.uniforms.uTrackingY.value = 1.08 - this.trackingProgress * 1.16;
        this.material.uniforms.uTrackingStrength.value = Math.sin(
          this.trackingProgress * Math.PI
        );
      }
    }

    // 0.8s damage glitch & brief black-frame flash
    if (this.damageRemaining > 0) {
      this.damageRemaining = Math.max(0, this.damageRemaining - dt);
      const t = this.damageRemaining / Math.max(0.001, this.damageDuration);
      this.material.uniforms.uDamageSpike.value = t;
      // Short sharp black-frame flash right at the start of impact
      this.material.uniforms.uBlackFlash.value = t > 0.88 ? 0.92 : 0.0;
    } else {
      this.material.uniforms.uDamageSpike.value = 0;
      this.material.uniforms.uBlackFlash.value = 0;
    }
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera
  ): void {
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCamera);
  }

  public dispose(): void {
    this.renderTarget.dispose();
    this.quadMesh.geometry.dispose();
    this.material.dispose();
  }
}
