import * as THREE from 'three'
import { Sky } from 'three/addons/objects/Sky.js'
import { Input, type TouchControl } from './input'
import type { GameMode, Quality, SceneConfig } from './scenes'
import type { AssetId, AssetLibrary } from './assets'
import { Rider } from './rider'
import { TerrainSystem } from './terrain'
import { SnowParticles } from './particles'
import { RenderPipeline } from './rendering'
import { RouteGuides } from './guides'
import { CourseFences } from './fences'
import { storage } from './storage'
import { createRandomRunSetup, type RunConfig, type RunResult, type RunSetup } from './runs'

export type WorldState = 'menu' | 'countdown' | 'playing' | 'paused' | 'gameover' | 'victory'
export type CameraView = 'first' | 'third'
export type SoundEvent = 'jump' | 'land' | 'gate' | 'near' | 'crash'

export interface HudSnapshot {
  state: WorldState
  score: number
  distance: number
  speed: number
  timeLeft: number
  combo: number
  message: string
  gates: number
  progress: number
  bestDistance: number
  reason: string
  newBest: boolean
  countdown: number
  cameraView: CameraView
}

type EntityKind = AssetId | 'hurdle'

interface CourseEntity {
  kind: EntityKind
  root: THREE.Group
  x: number
  z: number
  halfWidth: number
  halfDepth: number
  height: number
  role: 'obstacle' | 'hurdle' | 'gate' | 'ramp' | 'landmark' | 'decor'
  passed: boolean
  triggered: boolean
}

interface WorldCallbacks {
  onState?: (state: WorldState) => void
  onHud?: (snapshot: HudSnapshot) => void
  onSound?: (sound: SoundEvent) => void
  onRunStart?: (config: RunConfig) => void
  onRunFinish?: (config: RunConfig, result: RunResult) => void
}

const CHALLENGE_DISTANCE = 1200
const CHALLENGE_TIME = 75

function mulberry32(seed: number) {
  return () => {
    let t = seed += 0x6d2b79f5
    t = Math.imul(t ^ t >>> 15, t | 1)
    t ^= t + Math.imul(t ^ t >>> 7, t | 61)
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

export class LumiWorld {
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  readonly input: Input
  readonly rider: Rider
  private terrain: TerrainSystem
  private guides: RouteGuides
  private fences: CourseFences
  private particles = new SnowParticles()
  private pipeline: RenderPipeline
  private courseRoot = new THREE.Group()
  private decorRoot = new THREE.Group()
  private skyRoot = new THREE.Group()
  private lightRoot = new THREE.Group()
  private entities: CourseEntity[] = []
  private pools = new Map<EntityKind, THREE.Group[]>()
  private config: SceneConfig
  private callbacks: WorldCallbacks
  private state: WorldState = 'menu'
  private mode: GameMode = 'endless'
  private random = mulberry32(1)
  private sun = new THREE.DirectionalLight()
  private sunTarget = new THREE.Object3D()
  private resizeObserver?: ResizeObserver
  private pmremTarget?: THREE.WebGLRenderTarget
  private nextCourseZ = -54
  private nextDecorZ = 15
  private nextLandmarkZ = -125
  private courseRow = 0
  private decorRow = 0
  private landmarkRow = 0
  private score = 0
  private bonusScore = 0
  private combo = 1
  private gates = 0
  private timeLeft = CHALLENGE_TIME
  private countdownTime = 0
  private resumeState: 'playing' | 'countdown' = 'playing'
  private runStartZ = 0
  private runSerial = 0
  private runElapsed = 0
  private runConfig: RunConfig | null = null
  private cloudBest = 0
  private readonly verificationMode = new URLSearchParams(location.search).get('verify') === '1'
  private cameraView: CameraView = 'third'
  private message = ''
  private messageTime = 0
  private reason = ''
  private newBest = false
  private bestDistance = 0
  private hudTimer = 0
  private elapsed = 0
  private shake = 0
  private reducedMotion = false
  private snowEnabled = true
  private quality: Quality = 'auto'
  private lookTarget = new THREE.Vector3()
  private desiredCamera = new THREE.Vector3()
  private sunDirection = new THREE.Vector3()
  private lastPlayerZ = 0
  private fps = 60
  private frameCount = 0
  private fpsTime = 0
  private adaptTimer = 0

  constructor(
    private renderer: THREE.WebGLRenderer,
    private canvas: HTMLCanvasElement,
    config: SceneConfig,
    private assets: AssetLibrary,
    callbacks: WorldCallbacks = {},
  ) {
    this.config = config
    this.callbacks = callbacks
    this.camera = new THREE.PerspectiveCamera(config.camera.fov, 1, 0.12, 1300)
    this.input = new Input(canvas)
    this.rider = new Rider(assets, this.heightAt)
    this.terrain = new TerrainSystem(this.heightAt, config)
    this.guides = new RouteGuides(this.heightAt, this.pathCenter, config)
    this.fences = new CourseFences(this.heightAt, this.pathCenter, config)
    this.pipeline = new RenderPipeline(renderer, this.scene, this.camera, canvas)
    this.scene.add(this.skyRoot, this.lightRoot, this.terrain.group, this.guides.group, this.fences.group, this.decorRoot, this.courseRoot, this.rider.root, this.particles.snow, this.particles.spray)
    this.lightRoot.add(this.sun, this.sunTarget)
    this.sun.target = this.sunTarget
    this.bestDistance = this.readBest()
    this.buildScene()
    this.resetMenu()
    this.observeResize()
  }

  private observeResize() {
    const resize = () => {
      const width = this.canvas.clientWidth || window.innerWidth
      const height = this.canvas.clientHeight || window.innerHeight
      this.camera.aspect = width / Math.max(1, height)
      this.camera.updateProjectionMatrix()
      this.pipeline.resize()
    }
    resize()
    this.resizeObserver = new ResizeObserver(resize)
    this.resizeObserver.observe(this.canvas)
  }

  private pathCenter = (z: number) => {
    const phase = this.config.index.charCodeAt(1) * 0.07
    return Math.sin(z * 0.014 + phase) * this.config.terrain.pathBend + Math.sin(z * 0.037 - phase) * this.config.terrain.pathBend * 0.22
  }

  private heightAt = (x: number, z: number) => {
    const t = this.config.terrain
    const center = this.pathCenter(z)
    const lateral = Math.abs(x - center)
    const valley = Math.pow(Math.max(0, lateral - t.pathWidth) / 72, 2) * 20
    const rolling = Math.sin(z * 0.026) * t.rolling + Math.sin(z * 0.059 + x * 0.022) * t.rolling * 0.3
    const waves = Math.sin(x * 0.064 + z * 0.016) * t.waves + Math.cos(x * 0.032 - z * 0.039) * t.waves * 0.48
    const calm = THREE.MathUtils.smoothstep(lateral, t.pathWidth * 0.35, t.pathWidth * 1.6)
    return z * t.slope + rolling * (0.24 + calm * 0.76) + waves * calm + valley
  }

  private buildScene() {
    this.scene.fog = new THREE.Fog(this.config.colors.fog, this.config.fog.near, this.config.fog.far)
    this.pipeline.setScene(this.config)
    this.buildSky()
    this.buildLights()
    this.terrain.build(this.config, this.rider.z)
    this.guides.setScene(this.config)
    this.guides.update(this.rider.z)
    this.fences.setScene(this.config)
    this.fences.update(this.rider.z, true)
    this.skyRoot.position.set(this.rider.x, this.rider.groundY, this.rider.z)
    this.updateSun()
    this.particles.reset(this.rider.x, this.rider.groundY + 4, this.rider.z)
  }

  private buildSky() {
    this.pmremTarget?.dispose()
    for (const child of [...this.skyRoot.children]) {
      this.skyRoot.remove(child)
      if (child instanceof THREE.Mesh || child instanceof THREE.Points) {
        child.geometry.dispose()
        const materials = Array.isArray(child.material) ? child.material : [child.material]
        materials.forEach((material) => material.dispose())
      }
    }
    const elevation = Math.asin(clamp(this.config.light.elevation, 0.04, 0.95))
    const theta = this.config.light.azimuth
    const sunPosition = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - elevation, theta)
    const night = this.config.kind === 'city' || this.config.kind === 'village'
    let skyObject: THREE.Mesh
    if (night) {
      const material = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false,
        uniforms: {
          topColor: { value: new THREE.Color(this.config.colors.skyTop) },
          horizonColor: { value: new THREE.Color(this.config.colors.skyHorizon) },
          glowColor: { value: new THREE.Color(this.config.colors.secondary) },
        },
        vertexShader: 'varying vec3 vDir; void main(){vDir=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader: `varying vec3 vDir; uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 glowColor;
          void main(){float h=normalize(vDir).y;vec3 c=mix(horizonColor,topColor,smoothstep(-0.08,0.72,h));
          float band=exp(-abs(h)*8.0);c+=glowColor*band*0.08;gl_FragColor=vec4(c,1.0);}`,
      })
      skyObject = new THREE.Mesh(new THREE.SphereGeometry(900, 40, 24), material)
      this.buildStars()
    } else {
      const sky = new Sky()
      sky.scale.setScalar(1000)
      sky.material.uniforms.turbidity.value = this.config.kind === 'forest' ? 9 : 5.5
      sky.material.uniforms.rayleigh.value = this.config.kind === 'glacier' ? 1.9 : 1.25
      sky.material.uniforms.mieCoefficient.value = 0.004
      sky.material.uniforms.mieDirectionalG.value = 0.82
      sky.material.uniforms.sunPosition.value.copy(sunPosition)
      skyObject = sky
    }
    skyObject.name = 'physical-atmosphere'
    const environmentScene = new THREE.Scene()
    environmentScene.add(skyObject)
    const generator = new THREE.PMREMGenerator(this.renderer)
    this.pmremTarget = generator.fromScene(environmentScene, 0.035, 0.1, 1200)
    this.scene.environment = this.pmremTarget.texture
    this.scene.environmentIntensity = night ? 0.9 : 0.5
    generator.dispose()
    this.skyRoot.add(skyObject)
  }

  private buildStars() {
    const random = mulberry32(700 + Number(this.config.index))
    const positions = new Float32Array(420 * 3)
    for (let i = 0; i < 420; i++) {
      const angle = random() * Math.PI * 2
      const elevation = 0.12 + random() * 1.18
      const radius = 820
      positions[i * 3] = Math.cos(angle) * Math.cos(elevation) * radius
      positions[i * 3 + 1] = Math.sin(elevation) * radius
      positions[i * 3 + 2] = Math.sin(angle) * Math.cos(elevation) * radius
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const stars = new THREE.Points(geometry, new THREE.PointsMaterial({ color: this.config.kind === 'city' ? '#b7d8ff' : '#ffe8cc', size: 0.85, transparent: true, opacity: 0.72, depthWrite: false }))
    stars.name = 'star-field'
    this.skyRoot.add(stars)
  }

  private buildLights() {
    for (const child of [...this.lightRoot.children]) {
      if (child === this.sun || child === this.sunTarget) continue
      this.lightRoot.remove(child)
    }
    const night = this.config.kind === 'city' || this.config.kind === 'village'
    const hemi = new THREE.HemisphereLight(night ? '#a7b9e6' : this.config.colors.skyHorizon, night ? '#51496f' : this.config.colors.snowShadow, this.config.light.ambientIntensity * (night ? 1.5 : 0.5))
    this.lightRoot.add(hemi)
    if (night) this.lightRoot.add(new THREE.AmbientLight(this.config.kind === 'city' ? '#6f78b8' : '#b99aaf', 0.38))
    this.sun.color.set(this.config.kind === 'city' ? '#bad5ff' : this.config.kind === 'village' ? '#ffd0a1' : this.config.colors.sun)
    this.sun.intensity = this.config.light.sunIntensity * (night ? 1.55 : 1.08)
    this.sun.castShadow = true
    this.sun.shadow.camera.left = -34
    this.sun.shadow.camera.right = 34
    this.sun.shadow.camera.top = 30
    this.sun.shadow.camera.bottom = -24
    this.sun.shadow.camera.near = 1
    this.sun.shadow.camera.far = 190
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.bias = -0.00018
    this.sun.shadow.normalBias = 0.035
    this.sun.shadow.radius = 2.2
    this.setShadowSize(this.quality === 'low' ? 512 : this.quality === 'high' ? 2048 : 1024)
  }

  private setShadowSize(size: number) {
    if (this.sun.shadow.mapSize.x === size) return
    this.sun.shadow.mapSize.set(size, size)
    this.sun.shadow.map?.dispose()
    this.sun.shadow.map = null
  }

  private updateSun() {
    const a = this.config.light.azimuth
    const direction = this.sunDirection.set(Math.sin(a), Math.max(0.12, this.config.light.elevation), -Math.cos(a)).normalize()
    const x = Math.round(this.rider.x / 2) * 2
    const z = Math.round(this.rider.z / 2) * 2
    this.sun.position.set(x + direction.x * 105, this.rider.groundY + direction.y * 105, z + direction.z * 105)
    this.sunTarget.position.set(x, this.rider.groundY, z - 15)
    this.sunTarget.updateMatrixWorld()
  }

  setScene(config: SceneConfig) {
    this.config = config
    this.state = 'menu'
    this.bestDistance = this.readBest()
    this.clearCourse()
    // Reset the subject before rebuilding so terrain, sky, lights and camera share one complete panorama.
    this.rider.reset(this.pathCenter(0) + 3.2, -4)
    this.rider.speed = 0
    this.buildScene()
    this.resetMenu()
    this.pipeline.resize()
  }

  private resetMenu() {
    this.state = 'menu'
    this.countdownTime = 0
    this.rider.reset(this.pathCenter(0) + 3.2, -4)
    this.rider.speed = 0
    this.rider.root.rotation.y = -0.22
    this.rider.root.visible = true
    this.camera.fov = this.config.camera.fov + 4
    this.camera.updateProjectionMatrix()
    this.clearCourse()
    this.seedGeneration(-4, 8101 + Number(this.config.index) * 7919)
    while (this.nextDecorZ > this.rider.z - 290) this.generateDecor()
    while (this.nextLandmarkZ > this.rider.z - 290) this.generateLandmark()
    this.updateCamera(1 / 60, true)
    this.emitState()
    this.emitHud(true)
  }

  start(mode: GameMode, setup: RunSetup | null = null) {
    this.mode = mode
    this.state = 'countdown'
    this.countdownTime = 3
    this.score = 0
    this.bonusScore = 0
    this.combo = 1
    this.gates = 0
    this.timeLeft = CHALLENGE_TIME
    this.reason = ''
    this.message = ''
    this.messageTime = 0
    this.newBest = false
    this.runElapsed = 0
    this.bestDistance = this.readBest()
    this.clearCourse()
    const nextSetup = setup ?? createRandomRunSetup(++this.runSerial)
    this.runStartZ = nextSetup.startZ
    this.seedGeneration(this.runStartZ, nextSetup.seed)
    const startX = this.pathCenter(this.runStartZ) + nextSetup.startLane * this.config.terrain.pathWidth
    this.rider.reset(startX, this.runStartZ)
    this.rider.speed = 0
    this.lastPlayerZ = this.runStartZ
    this.runConfig = {
      ...nextSetup,
      clientRunId: crypto.randomUUID(),
      sceneId: this.config.id,
      mode,
      startedAt: new Date().toISOString(),
    }
    this.terrain.build(this.config, this.runStartZ)
    this.fences.update(this.runStartZ, true)
    while (this.nextCourseZ > this.runStartZ - 330) this.generateCourse()
    while (this.nextDecorZ > this.runStartZ - 330) this.generateDecor()
    while (this.nextLandmarkZ > this.runStartZ - 330) this.generateLandmark()
    this.input.clearActions()
    this.camera.fov = this.config.camera.fov
    this.camera.updateProjectionMatrix()
    this.updateCamera(1 / 60, true)
    this.emitState()
    this.emitHud(true)
    if (!this.verificationMode && this.runConfig) this.callbacks.onRunStart?.(this.runConfig)
  }

  returnToMenu() { this.resetMenu() }

  setPaused(paused: boolean) {
    if (paused && (this.state === 'playing' || this.state === 'countdown')) {
      this.resumeState = this.state
      this.state = 'paused'
    } else if (!paused && this.state === 'paused') this.state = this.resumeState
    else return
    this.input.clearActions()
    this.emitState()
    this.emitHud(true)
  }

  private seedGeneration(startZ: number, seed: number) {
    this.random = mulberry32(seed ^ (Number(this.config.index) * 7919) ^ (this.mode === 'challenge' ? 17 : 0))
    this.nextCourseZ = startZ - 54
    this.nextDecorZ = startZ + 18
    this.nextLandmarkZ = startZ - 135
    this.courseRow = 0
    this.decorRow = 0
    this.landmarkRow = 0
  }

  private obtainModel(kind: AssetId) {
    const pool = this.pools.get(kind) ?? []
    this.pools.set(kind, pool)
    const root = pool.pop() ?? this.assets.create(kind)
    root.visible = true
    root.scale.set(1, 1, 1)
    root.rotation.set(0, 0, 0)
    return root
  }

  private spawn(kind: AssetId, x: number, z: number, role: CourseEntity['role'], scale = 1, yaw = 0) {
    const root = this.obtainModel(kind)
    root.scale.setScalar(scale)
    root.rotation.y = yaw
    const size = this.assets.getSize(kind).multiplyScalar(scale)
    let groundY = this.heightAt(x, z) - 0.03
    if (role === 'decor' && (kind === 'chalet' || kind === 'tower')) {
      // Seat large foundations into the lowest sampled corner instead of hovering on a slope.
      const halfX = size.x * 0.32
      const halfZ = size.z * 0.32
      const cosine = Math.cos(yaw)
      const sine = Math.sin(yaw)
      groundY = Infinity
      for (const sideX of [-1, 1]) {
        for (const sideZ of [-1, 1]) {
          const localX = sideX * halfX
          const localZ = sideZ * halfZ
          const sampleX = x + localX * cosine + localZ * sine
          const sampleZ = z - localX * sine + localZ * cosine
          groundY = Math.min(groundY, this.heightAt(sampleX, sampleZ))
        }
      }
      groundY -= 0.14
    }
    root.position.set(x, groundY, z)
    ;(role === 'decor' || (role === 'landmark' && kind !== 'gate') ? this.decorRoot : this.courseRoot).add(root)
    let halfWidth = Math.max(0.25, size.x * 0.4)
    let halfDepth = Math.max(0.25, size.z * 0.35)
    if (kind === 'pine') { halfWidth = 0.55 * scale; halfDepth = 0.55 * scale }
    if (kind === 'gate') { halfWidth = Math.max(2.8, size.x * 0.48); halfDepth = 0.7 }
    this.entities.push({ kind, root, x, z, halfWidth, halfDepth, height: size.y, role, passed: false, triggered: false })
  }

  private createHurdle() {
    const root = new THREE.Group()
    root.name = 'jump-only-log-hurdle'
    const log = this.assets.create('log')
    root.add(log)
    const poleGeometry = new THREE.CylinderGeometry(0.045, 0.065, 1.65, 8)
    const poleMaterial = new THREE.MeshStandardMaterial({ color: '#394653', roughness: 0.72 })
    const flagGeometry = new THREE.BufferGeometry()
    flagGeometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.8, 0.24, 0, 0, 0.48, 0], 3))
    flagGeometry.computeVertexNormals()
    const flagMaterial = new THREE.MeshStandardMaterial({ color: this.config.colors.secondary, emissive: this.config.colors.secondary, emissiveIntensity: 0.28, side: THREE.DoubleSide })
    const poles: THREE.Mesh[] = []
    const flags: THREE.Mesh[] = []
    for (let side = 0; side < 2; side++) {
      const pole = new THREE.Mesh(poleGeometry, poleMaterial)
      pole.castShadow = true
      const flag = new THREE.Mesh(flagGeometry, flagMaterial)
      root.add(pole, flag)
      poles.push(pole)
      flags.push(flag)
    }
    root.userData.log = log
    root.userData.poles = poles
    root.userData.flags = flags
    return root
  }

  private spawnHurdle(z: number) {
    const pool = this.pools.get('hurdle') ?? []
    this.pools.set('hurdle', pool)
    const root = pool.pop() ?? this.createHurdle()
    root.visible = true
    root.scale.set(1, 1, 1)
    root.rotation.set(0, 0, 0)
    const x = this.pathCenter(z)
    const groundY = this.heightAt(x, z) - 0.03
    root.position.set(x, groundY, z)
    const targetWidth = this.config.terrain.pathWidth * 3.5
    const log = root.userData.log as THREE.Group
    const logSize = this.assets.getSize('log')
    log.scale.set(targetWidth / Math.max(0.1, logSize.x), 0.9, 0.9)
    const poles = root.userData.poles as THREE.Mesh[]
    const flags = root.userData.flags as THREE.Mesh[]
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1
      const poleX = sign * targetWidth * 0.5
      const localGround = this.heightAt(x + poleX, z) - groundY
      poles[side].position.set(poleX, localGround + 0.825, 0)
      flags[side].position.set(poleX, localGround + 1.12, 0)
      flags[side].scale.x = sign
      const material = flags[side].material as THREE.MeshStandardMaterial
      material.color.set(this.config.colors.secondary)
      material.emissive.set(this.config.colors.secondary)
    }
    this.courseRoot.add(root)
    this.entities.push({ kind: 'hurdle', root, x, z, halfWidth: targetWidth * 0.5, halfDepth: 0.55, height: 1.03, role: 'hurdle', passed: false, triggered: false })
  }

  private generateCourse() {
    const z = this.nextCourseZ
    const center = this.pathCenter(z)
    const width = this.config.terrain.pathWidth
    const row = this.courseRow++
    if (row === 0 || row % 5 === 0) {
      this.spawn('gate', center, z, 'gate', 1.05)
    } else if (row === 9 || (row > 15 && this.random() < 0.08)) {
      this.spawnHurdle(z)
    } else if (row === 2 || row % 7 === 3) {
      const lane = row === 2 ? 0 : (this.random() - 0.5) * width * 0.85
      this.spawn('ramp', center + lane, z, 'ramp', 1.05)
    } else {
      const lanes = [-0.67, 0, 0.67]
      const safe = Math.floor(this.random() * 3)
      const blockCount = row > 7 && this.random() < 0.25 + this.config.difficulty * 0.07 ? 2 : 1
      let placed = 0
      for (let i = 0; i < 3 && placed < blockCount; i++) {
        const laneIndex = (safe + 1 + i) % 3
        const jitter = (this.random() - 0.5) * width * 0.15
        const x = center + lanes[laneIndex] * width + jitter
        let kind: AssetId = this.random() > 0.48 ? 'rocks' : 'pine'
        if (this.config.kind === 'city') kind = this.random() > 0.35 ? 'hvac' : 'rocks'
        else if (this.config.kind === 'village' && this.random() > 0.55) kind = 'log'
        else if (this.config.kind === 'canyon') kind = this.random() > 0.25 ? 'rocks' : 'log'
        const scale = kind === 'pine' ? 0.72 + this.random() * 0.25 : 0.82 + this.random() * 0.28
        this.spawn(kind, x, z + (this.random() - 0.5) * 3, 'obstacle', scale, this.random() * Math.PI * 2)
        placed++
      }
    }
    this.nextCourseZ -= 19 + this.random() * 7 - this.config.difficulty * 0.45
  }

  private generateDecor() {
    const z = this.nextDecorZ
    const center = this.pathCenter(z)
    const width = this.config.terrain.pathWidth
    const row = this.decorRow++
    const sides = this.config.kind === 'forest' ? [-1, 1] : [row % 2 ? -1 : 1]
    for (const side of sides) {
      const distance = width + 13 + this.random() * 22
      const x = center + side * distance
      let kind: AssetId = 'pine'
      let scale = 0.68 + this.random() * 0.65
      if (this.config.kind === 'village') { kind = 'chalet'; scale = 0.78 + this.random() * 0.25 }
      if (this.config.kind === 'city') { kind = 'tower'; scale = 0.65 + this.random() * 0.75 }
      if (this.config.kind === 'canyon' && this.random() > 0.4) { kind = 'rocks'; scale = 1.5 + this.random() * 1.5 }
      if (this.config.kind === 'glacier' && this.random() > 0.55) { kind = 'rocks'; scale = 0.9 + this.random() * 0.7 }
      this.spawn(kind, x, z + (this.random() - 0.5) * 9, 'decor', scale, this.random() * Math.PI * 2)
    }
    this.nextDecorZ -= this.config.kind === 'forest' ? 19 : 27 + this.random() * 7
  }

  private generateLandmark() {
    const z = this.nextLandmarkZ
    const center = this.pathCenter(z)
    const width = this.config.terrain.pathWidth
    const row = this.landmarkRow++
    const side = row % 2 ? 1 : -1
    if (this.config.kind === 'glacier') this.spawn('ice-arch', center + side * (width + 22), z, 'landmark', 1.2)
    else if (this.config.kind === 'canyon') this.spawn('rock-arch', center + side * (width + 24), z, 'landmark', 1.35)
    else if (this.config.kind === 'village') {
      this.spawn('bridge', center - width - 20, z, 'landmark', 1.1)
      this.spawn('chalet', center + width + 20, z - 12, 'decor', 1.05, -0.25)
    } else if (this.config.kind === 'city') {
      this.spawn('tower', center - width - 30, z, 'decor', 1.1 + row * 0.08, 0.15)
      this.spawn('tower', center + width + 32, z - 20, 'decor', 0.9 + row * 0.06, -0.18)
    }
    this.nextLandmarkZ -= 155
  }

  private clearCourse() {
    for (const entity of this.entities) {
      entity.root.removeFromParent()
      entity.root.visible = false
      const pool = this.pools.get(entity.kind) ?? []
      pool.push(entity.root)
      this.pools.set(entity.kind, pool)
    }
    this.entities.length = 0
  }

  private recycleCourse() {
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const entity = this.entities[i]
      if (entity.z < this.rider.z + 32) continue
      entity.root.removeFromParent()
      entity.root.visible = false
      this.pools.get(entity.kind)!.push(entity.root)
      this.entities.splice(i, 1)
    }
  }

  private updateCourse(dt: number) {
    this.runElapsed += dt
    while (this.nextCourseZ > this.rider.z - 320) this.generateCourse()
    while (this.nextDecorZ > this.rider.z - 320) this.generateDecor()
    while (this.nextLandmarkZ > this.rider.z - 320) this.generateLandmark()
    this.recycleCourse()
    const events = this.rider.update(dt, this.input, this.config.terrain.slope, this.pathCenter(this.rider.z), this.config.terrain.pathWidth, this.config.difficulty)
    if (events.jumped) this.callbacks.onSound?.('jump')
    if (events.landed) {
      this.callbacks.onSound?.('land')
      this.shake = this.reducedMotion ? 0 : Math.min(0.22, events.airtime * 0.1)
      this.particles.emit(this.rider.x, this.rider.groundY, this.rider.z, this.rider.steer, 1.3)
      if (events.airtime > 0.32) {
        const points = Math.round(events.airtime * 190) * this.combo
        this.bonusScore += points
        this.setMessage(`腾空 ${events.airtime.toFixed(1)} s  +${points}`)
      }
    }
    if ((events.carving || events.deepPowder) && this.rider.air === 0) {
      this.particles.emit(this.rider.x, this.rider.groundY, this.rider.z, this.rider.steer, events.deepPowder ? 0.8 : 0.35 + Math.abs(this.rider.steer) * 0.5)
    }
    this.terrain.addTrail(this.rider.x, this.rider.groundY, this.rider.z, this.rider.air === 0)
    this.checkInteractions(this.lastPlayerZ)
    this.lastPlayerZ = this.rider.z
    this.score = Math.floor(this.rider.distance * 10 + this.bonusScore)
    if (this.mode === 'challenge') {
      this.timeLeft = Math.max(0, this.timeLeft - dt)
      if (this.timeLeft <= 0) this.finish('gameover', '时间到，再试一次更流畅的路线')
      else if (this.rider.distance >= CHALLENGE_DISTANCE) this.finish('victory', '抵达终点，雪境为你亮起')
    }
    if (this.messageTime > 0) {
      this.messageTime -= dt
      if (this.messageTime <= 0) this.message = ''
    }
  }

  private checkInteractions(previousZ: number) {
    for (const entity of this.entities) {
      if (entity.role === 'decor') continue
      const dz = this.rider.z - entity.z
      const dx = Math.abs(this.rider.x - entity.x)
      if (entity.role === 'landmark') {
        if (entity.kind === 'bridge' || entity.kind === 'ice-arch' || entity.kind === 'rock-arch') continue
      }
      if (entity.role === 'gate') {
        if (!entity.passed && previousZ >= entity.z && this.rider.z < entity.z) {
          entity.passed = true
          if (dx < entity.halfWidth) {
            this.gates++
            this.combo = Math.min(5, this.combo + 1)
            this.bonusScore += 250 * this.combo
            if (this.mode === 'challenge') this.timeLeft = Math.min(90, this.timeLeft + 1.5)
            this.setMessage(`完美穿门  ×${this.combo}  +${250 * this.combo}`)
            this.callbacks.onSound?.('gate')
          } else this.combo = 1
        }
        continue
      }
      if (entity.role === 'ramp') {
        if (!entity.triggered && Math.abs(dz) < entity.halfDepth + 0.8 && dx < entity.halfWidth) {
          entity.triggered = this.rider.launch(1.15)
          if (entity.triggered) {
            this.setMessage('雪坡起跳')
            this.callbacks.onSound?.('jump')
          }
        }
        continue
      }
      if (entity.role === 'hurdle') {
        if (!entity.passed && Math.abs(dz) < entity.halfDepth + 0.65 && dx < entity.halfWidth && this.rider.air < entity.height) {
          entity.passed = true
          this.callbacks.onSound?.('crash')
          this.shake = this.reducedMotion ? 0 : 0.48
          this.rider.crash()
          this.finish('gameover', '低栏横跨雪道，需要提前起跳越过')
          return
        }
        if (!entity.passed && previousZ >= entity.z && this.rider.z < entity.z) {
          entity.passed = true
          if (dx < entity.halfWidth) {
            const points = 150 * this.combo
            this.bonusScore += points
            this.setMessage(`飞跃低栏  +${points}`)
            this.callbacks.onSound?.('gate')
          }
        }
        continue
      }
      if (entity.role !== 'obstacle') continue
      if (!entity.passed && Math.abs(dz) < entity.halfDepth + 0.72 && dx < entity.halfWidth + 0.42 && this.rider.air < entity.height + 0.12) {
        entity.passed = true
        this.callbacks.onSound?.('crash')
        this.shake = this.reducedMotion ? 0 : 0.48
        this.rider.crash()
        this.finish('gameover', entity.kind === 'pine' ? '撞上了云杉，试试提前换刃' : '撞上了障碍，跳跃或换线可以避开')
        return
      }
      if (!entity.passed && previousZ >= entity.z && this.rider.z < entity.z) {
        entity.passed = true
        if (dx < entity.halfWidth + 1.5 && dx >= entity.halfWidth + 0.42) {
          const points = 75 * this.combo
          this.bonusScore += points
          this.setMessage(`近失误  +${points}`)
          this.callbacks.onSound?.('near')
        }
      }
    }
  }

  private setMessage(message: string) {
    this.message = message
    this.messageTime = 2.2
  }

  private finish(state: 'gameover' | 'victory', reason: string) {
    if (this.state !== 'playing') return
    this.state = state
    this.reason = reason
    this.score = Math.floor(this.rider.distance * 10 + this.bonusScore)
    const distance = Math.floor(this.rider.distance)
    const key = `lumi.best.${this.config.id}.${this.mode}`
    const previous = this.readBest()
    this.newBest = distance > previous
    if (this.newBest) storage.set(key, distance)
    this.bestDistance = Math.max(previous, distance)
    this.emitState()
    this.emitHud(true)
    if (!this.verificationMode && this.runConfig) {
      this.callbacks.onRunFinish?.(this.runConfig, {
        finishedAt: new Date().toISOString(),
        durationMs: Math.max(1, Math.round(this.runElapsed * 1000)),
        distance: this.rider.distance,
        score: this.score,
        gates: this.gates,
        result: state,
      })
    }
  }

  update(dt: number) {
    this.elapsed += dt
    if (this.state === 'countdown') {
      const previousCount = Math.ceil(this.countdownTime)
      this.countdownTime = Math.max(0, this.countdownTime - dt)
      if (Math.ceil(this.countdownTime) !== previousCount) this.emitHud(true)
      if (this.countdownTime === 0) {
        this.state = 'playing'
        this.rider.speed = 10
        this.lastPlayerZ = this.rider.z
        this.input.clearActions()
        this.setMessage(this.mode === 'challenge' ? '循光出发 · 75 秒挑战' : '循光出发 · 无尽雪境')
        this.emitState()
        this.emitHud(true)
      }
    } else if (this.state === 'playing') this.updateCourse(dt)
    else if (this.state === 'gameover') this.rider.updateCrash(dt)
    if (this.state !== 'paused') {
      this.particles.update(dt * (this.reducedMotion ? 0.45 : 1), this.rider.x, this.rider.groundY + 3, this.rider.z, this.config.kind === 'canyon' ? 1.2 : 0.2)
      this.updateCamera(dt)
      this.updateSun()
      this.terrain.update(this.rider.z)
      this.guides.update(this.rider.z)
      this.fences.update(this.rider.z)
      this.skyRoot.position.set(this.rider.x, this.rider.groundY, this.rider.z)
    }
    this.hudTimer -= dt
    if (this.hudTimer <= 0) this.emitHud()
  }

  private updateCamera(dt: number, immediate = false) {
    if (this.state === 'menu') {
      this.rider.root.visible = true
      const sway = this.reducedMotion ? 0 : Math.sin(this.elapsed * 0.12) * 0.55
      this.desiredCamera.set(this.rider.x + 11.5 + sway, this.rider.groundY + 6.6, this.rider.z + 19)
      const panoramaGround = this.heightAt(this.desiredCamera.x, this.desiredCamera.z)
      this.desiredCamera.y = Math.max(this.desiredCamera.y, panoramaGround + 4.2)
      this.lookTarget.set(this.rider.x - 2.8, this.rider.groundY + 1.0, this.rider.z - 23)
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.config.camera.fov + 4, 5, dt)
      this.camera.updateProjectionMatrix()
    } else if (this.cameraView === 'first') {
      this.rider.root.visible = false
      const speedRatio = clamp(this.rider.speed / 34, 0, 1)
      this.desiredCamera.set(this.rider.x, this.rider.groundY + 1.55 + this.rider.air, this.rider.z - 0.08)
      const aheadZ = this.rider.z - 24
      this.lookTarget.set(
        THREE.MathUtils.lerp(this.rider.x, this.pathCenter(aheadZ), 0.32) + this.rider.steer * 2.2,
        this.heightAt(this.rider.x, aheadZ) + 1.25,
        aheadZ,
      )
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 72 + speedRatio * 4, 6, dt)
      this.camera.updateProjectionMatrix()
      immediate = true
    } else {
      this.rider.root.visible = true
      const speedRatio = clamp(this.rider.speed / 34, 0, 1)
      const distance = this.config.camera.distance * (0.88 + speedRatio * 0.16)
      this.desiredCamera.set(this.rider.x - this.rider.steer * 0.75, this.rider.groundY + this.config.camera.height * 0.82 + this.rider.air * 0.22, this.rider.z + distance)
      let nearbyGate: CourseEntity | undefined
      let gateDistance = Infinity
      for (const entity of this.entities) {
        if (entity.role !== 'gate') continue
        const distanceToGate = Math.abs(entity.z - this.rider.z)
        if (distanceToGate < 9 && distanceToGate < gateDistance) {
          nearbyGate = entity
          gateDistance = distanceToGate
        }
      }
      if (nearbyGate) {
        // Keep the camera between the posts while the rider may be taking an edge line.
        const alignment = 1 - THREE.MathUtils.smoothstep(gateDistance, 2, 9)
        this.desiredCamera.x = THREE.MathUtils.lerp(this.desiredCamera.x, nearbyGate.x, alignment * 0.9)
      }
      const cameraGround = this.heightAt(this.desiredCamera.x, this.desiredCamera.z)
      this.desiredCamera.y = Math.max(this.desiredCamera.y, cameraGround + 2.1)
      this.lookTarget.set(this.rider.x + this.rider.steer * 1.25, this.rider.groundY + 1.1 + this.rider.air * 0.18, this.rider.z - 9.5)
      const targetFov = this.config.camera.fov + speedRatio * 5
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4, dt)
      this.camera.updateProjectionMatrix()
    }
    if (immediate) this.camera.position.copy(this.desiredCamera)
    else this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.desiredCamera.x, 5, dt)
    if (!immediate) {
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.desiredCamera.y, 5, dt)
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.desiredCamera.z, 7, dt)
    }
    if (this.shake > 0.001 && this.cameraView === 'third') {
      this.camera.position.x += Math.sin(this.elapsed * 91) * this.shake
      this.camera.position.y += Math.cos(this.elapsed * 73) * this.shake * 0.5
    }
    if (this.shake > 0.001) this.shake = THREE.MathUtils.damp(this.shake, 0, 8, dt)
    this.camera.lookAt(this.lookTarget)
  }

  render() { this.pipeline.render() }

  recordFrame(dt: number) {
    this.frameCount++
    this.fpsTime += dt
    this.adaptTimer += dt
    if (this.fpsTime >= 1) {
      this.fps = this.frameCount / this.fpsTime
      this.frameCount = 0
      this.fpsTime = 0
    }
    if (this.adaptTimer >= 3) {
      this.pipeline.adapt(this.fps)
      this.adaptTimer = 0
    }
  }

  private readBest() {
    const localBest = storage.get<number>(`lumi.best.${this.config.id}.${this.mode}`, 0)
    return Math.max(localBest, this.cloudBest)
  }

  setCloudBest(distance: number) {
    this.cloudBest = Number.isFinite(distance) ? Math.max(0, distance) : 0
    this.bestDistance = this.readBest()
    this.emitHud(true)
  }

  private emitState() { this.callbacks.onState?.(this.state) }

  private emitHud(force = false) {
    if (!force && this.hudTimer > 0) return
    this.hudTimer = 0.08
    this.callbacks.onHud?.({
      state: this.state, score: this.score, distance: this.rider.distance,
      speed: this.rider.speed * 3.6, timeLeft: this.timeLeft, combo: this.combo,
      message: this.message, gates: this.gates, progress: Math.min(1, this.rider.distance / CHALLENGE_DISTANCE),
      bestDistance: this.bestDistance, reason: this.reason, newBest: this.newBest,
      countdown: Math.max(0, Math.ceil(this.countdownTime)), cameraView: this.cameraView,
    })
  }

  setQuality(quality: Quality) {
    this.quality = quality
    this.pipeline.setQuality(quality)
    const mobile = window.innerWidth < 900 || window.matchMedia('(pointer: coarse)').matches
    this.setShadowSize(quality === 'high' ? 2048 : quality === 'low' || mobile ? 512 : 1024)
    this.particles.setQuality(quality === 'low' ? 150 : quality === 'high' ? 580 : mobile ? 260 : 420, this.snowEnabled)
  }

  setReducedMotion(reduced: boolean) { this.reducedMotion = reduced }
  setSnowEnabled(enabled: boolean) {
    this.snowEnabled = enabled
    this.setQuality(this.quality)
  }
  setTouch(control: TouchControl, active: boolean) { this.input.setVirtual(control, active) }
  touchJump() { this.input.jump() }
  setCameraView(view: CameraView) {
    this.cameraView = view
    this.updateCamera(1 / 60, true)
    this.emitHud(true)
  }

  getProbe() {
    return {
      x: this.rider.x, y: this.rider.groundY + this.rider.air, z: this.rider.z,
      air: this.rider.air, speed: this.rider.speed, state: this.state, score: this.score,
      distance: this.rider.distance, countdown: Math.max(0, Math.ceil(this.countdownTime)),
      cameraView: this.cameraView, runStartZ: this.runStartZ,
      clientRunId: this.runConfig?.clientRunId ?? null,
      challengeId: this.runConfig?.challengeId ?? null,
      seed: this.runConfig?.seed ?? null,
      durationMs: Math.round(this.runElapsed * 1000),
      inputX: this.input.moveX, inputZ: this.input.moveZ,
      riderVisible: this.rider.root.visible, riderY: this.rider.root.position.y,
      cameraX: this.camera.position.x, cameraY: this.camera.position.y, cameraZ: this.camera.position.z,
    }
  }

  getStats() {
    const gl = this.renderer.getContext()
    const extension = gl.getExtension('WEBGL_debug_renderer_info')
    const gpu = extension ? String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)) : 'WebGL2 renderer'
    return {
      scene: this.config.id, state: this.state, fps: Math.round(this.fps),
      calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles,
      entities: this.entities.length, geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures, gpu,
    }
  }

  /** Deterministic verification hooks are only exposed by boot when ?verify=1 is present. */
  verifyFinish(victory: boolean) {
    if (this.state !== 'playing') return
    if (victory) {
      this.rider.distance = CHALLENGE_DISTANCE
      this.score = Math.floor(CHALLENGE_DISTANCE * 10 + this.bonusScore)
      this.finish('victory', '抵达终点，雪境为你亮起')
    } else {
      this.rider.crash()
      this.finish('gameover', '验证：碰撞结束与重开')
    }
  }

  verifyNearObstacle() {
    const obstacle = this.entities.find((entity) => entity.role === 'obstacle' && entity.z < this.rider.z - 5)
    if (!obstacle) return null
    return { x: obstacle.x, z: obstacle.z, kind: obstacle.kind }
  }

  verifyApproachObstacle() {
    if (this.state !== 'playing') return false
    const obstacle = this.entities.find((entity) => entity.role === 'obstacle' && entity.z < this.rider.z - 5)
    if (!obstacle) return false
    this.rider.x = obstacle.x
    this.rider.z = obstacle.z + obstacle.halfDepth + 1
    this.rider.groundY = this.heightAt(this.rider.x, this.rider.z)
    this.rider.air = 0
    this.rider.speed = 20
    this.lastPlayerZ = this.rider.z
    return true
  }

  verifyApproachHurdle(jump = false) {
    if (this.state !== 'playing') return false
    const hurdle = this.entities.find((entity) => entity.role === 'hurdle' && entity.z < this.rider.z - 5)
    if (!hurdle) return false
    this.rider.x = hurdle.x
    this.rider.z = hurdle.z + 5.5
    this.rider.groundY = this.heightAt(this.rider.x, this.rider.z)
    this.rider.air = 0
    this.rider.verticalSpeed = 0
    this.rider.speed = 18
    this.lastPlayerZ = this.rider.z
    this.input.clearActions()
    if (jump) this.input.jump()
    this.rider.root.position.set(this.rider.x, this.rider.groundY + 0.035, this.rider.z)
    this.updateCamera(1 / 60, true)
    return { x: hurdle.x, z: hurdle.z }
  }

  verifyWarp(distance: number) {
    if (this.state !== 'playing') return
    const safeDistance = clamp(distance, 0, CHALLENGE_DISTANCE - 2)
    this.clearCourse()
    this.rider.x = this.pathCenter(this.runStartZ - safeDistance)
    this.rider.z = this.runStartZ - safeDistance
    this.rider.distance = safeDistance
    this.rider.groundY = this.heightAt(this.rider.x, this.rider.z)
    this.rider.air = 0
    this.lastPlayerZ = this.rider.z
    this.nextCourseZ = this.rider.z - 25
    this.nextDecorZ = this.rider.z + 20
    this.nextLandmarkZ = this.rider.z - 80
    this.terrain.build(this.config, this.rider.z)
    this.fences.update(this.rider.z, true)
    this.updateCamera(1 / 60, true)
  }

  dispose() {
    this.resizeObserver?.disconnect()
    this.input.dispose()
    this.clearCourse()
    this.terrain.dispose()
    this.guides.dispose()
    this.fences.dispose()
    this.particles.dispose()
    this.pipeline.dispose()
    this.pmremTarget?.dispose()
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    for (const root of this.pools.get('hurdle') ?? []) {
      const meshes = [...(root.userData.poles ?? []), ...(root.userData.flags ?? [])] as THREE.Mesh[]
      for (const mesh of meshes) {
        geometries.add(mesh.geometry)
        const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        meshMaterials.forEach((material) => materials.add(material))
      }
    }
    geometries.forEach((geometry) => geometry.dispose())
    materials.forEach((material) => material.dispose())
    for (const pool of this.pools.values()) pool.length = 0
  }
}
