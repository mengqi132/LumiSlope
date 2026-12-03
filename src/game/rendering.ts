import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'
import type { Quality, SceneConfig } from './scenes'

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    saturation: { value: 1.035 },
    vignette: { value: 0.14 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float saturation; uniform float vignette; varying vec2 vUv;
    void main(){
      vec4 texel=texture2D(tDiffuse,vUv);
      float luma=dot(texel.rgb,vec3(0.2126,0.7152,0.0722));
      texel.rgb=mix(vec3(luma),texel.rgb,saturation);
      vec2 p=vUv-0.5;
      float edge=smoothstep(0.2,0.72,dot(p,p)*1.65);
      texel.rgb*=1.0-edge*vignette;
      gl_FragColor=texel;
    }`,
}

/** WebGL2-compatible physical post pipeline: AO -> restrained HDR bloom -> grade -> ACES -> SMAA. */
export class RenderPipeline {
  readonly composer: EffectComposer
  private renderPass: RenderPass
  private ao: GTAOPass
  private bloom: UnrealBloomPass
  private grade: ShaderPass
  private output: OutputPass
  private smaa: SMAAPass
  private quality: Quality = 'auto'
  private ratio = 1

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, private canvas: HTMLCanvasElement) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.outputColorSpace = THREE.SRGBColorSpace
    this.composer = new EffectComposer(renderer)
    this.renderPass = new RenderPass(scene, camera)
    this.ao = new GTAOPass(scene, camera, 1, 1)
    this.ao.blendIntensity = 0.5
    this.ao.updateGtaoMaterial({ radius: 1.8, distanceExponent: 1.2, thickness: 1.4, distanceFallOff: 1.0, samples: 8, scale: 1 })
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 8 })
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.18, 0.42, 1.15)
    this.grade = new ShaderPass(GradeShader)
    this.output = new OutputPass()
    this.smaa = new SMAAPass()
    this.composer.addPass(this.renderPass)
    this.composer.addPass(this.ao)
    this.composer.addPass(this.bloom)
    this.composer.addPass(this.grade)
    this.composer.addPass(this.output)
    this.composer.addPass(this.smaa)
    this.setQuality('auto')
  }

  setScene(config: SceneConfig) {
    const night = config.kind === 'city' || config.kind === 'village'
    const exposure = config.kind === 'glacier' ? 0.58 : config.kind === 'forest' ? 0.7 : config.kind === 'canyon' ? 0.74 : config.kind === 'dawn' ? 0.76 : config.kind === 'city' ? 1.28 : 1.16
    this.renderer.toneMappingExposure = exposure
    this.bloom.strength = config.kind === 'city' ? 0.32 : config.kind === 'glacier' ? 0.22 : 0.13
    this.bloom.threshold = night ? 0.82 : 1.18
    this.bloom.radius = 0.38
    this.grade.uniforms.saturation.value = config.kind === 'forest' ? 0.98 : 1.035
    this.grade.uniforms.vignette.value = night ? 0.19 : 0.12
  }

  setQuality(quality: Quality) {
    this.quality = quality
    const mobile = window.innerWidth < 900 || window.matchMedia('(pointer: coarse)').matches
    this.ratio = quality === 'low' ? Math.min(devicePixelRatio, 1) : quality === 'high' ? Math.min(devicePixelRatio, 1.75) : Math.min(devicePixelRatio, mobile ? 1.05 : 1.4)
    this.renderer.setPixelRatio(this.ratio)
    this.composer.setPixelRatio(this.ratio)
    this.ao.enabled = quality === 'high' && !mobile
    this.smaa.enabled = quality !== 'low'
    this.resize()
  }

  adapt(fps: number) {
    if (this.quality !== 'auto') return
    const mobile = window.innerWidth < 900 || window.matchMedia('(pointer: coarse)').matches
    const min = mobile ? 0.72 : 0.85
    const max = Math.min(devicePixelRatio, mobile ? 1.05 : 1.4)
    const next = fps < 43 ? Math.max(min, this.ratio - 0.1) : fps > 57 ? Math.min(max, this.ratio + 0.05) : this.ratio
    if (Math.abs(next - this.ratio) < 0.01) return
    this.ratio = next
    this.renderer.setPixelRatio(next)
    this.composer.setPixelRatio(next)
    this.resize()
  }

  resize() {
    const width = this.canvas.clientWidth || window.innerWidth
    const height = this.canvas.clientHeight || window.innerHeight
    this.renderer.setSize(width, height, false)
    this.composer.setSize(width, height)
  }

  render() { this.composer.render() }

  dispose() {
    this.ao.dispose()
    this.bloom.dispose()
    this.smaa.dispose()
    this.composer.dispose()
  }
}
