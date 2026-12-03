import * as THREE from 'three'
import { Input } from './input'
import type { Quality, SceneConfig } from './scenes'

export type WorldView = 'menu' | 'preview'
export type CameraMode = 'cruise' | 'free'

const TAU = Math.PI * 2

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
  readonly assetRoot = new THREE.Group()
  readonly input: Input

  private config: SceneConfig
  private environment = new THREE.Group()
  private sky?: THREE.Mesh
  private snow?: THREE.Points
  private snowPositions?: Float32Array
  private snowCount = 500
  private elapsed = 0
  private view: WorldView = 'menu'
  private cameraMode: CameraMode = 'free'
  private paused = false
  private reducedMotion = false
  private snowEnabled = true
  private freeTarget = new THREE.Vector3(0, 3, -30)
  private freeYaw = 0
  private freePitch = 0.24
  private freeDistance = 16
  private lookTarget = new THREE.Vector3()
  private desiredPosition = new THREE.Vector3()
  private resizeObserver?: ResizeObserver
  private wheelHandler?: (event: WheelEvent) => void

  constructor(
    private renderer: THREE.WebGLRenderer,
    private canvas: HTMLCanvasElement,
    config: SceneConfig,
  ) {
    this.config = config
    this.camera = new THREE.PerspectiveCamera(config.camera.fov, 1, 0.1, 1100)
    this.camera.position.set(18, 15, 32)
    this.input = new Input(canvas)
    this.scene.add(this.environment, this.assetRoot)
    this.buildEnvironment()
    this.observeResize()
    this.wheelHandler = (event: WheelEvent) => {
      if (this.view !== 'preview' || this.cameraMode !== 'free') return
      event.preventDefault()
      this.freeDistance = clamp(this.freeDistance + event.deltaY * 0.015, 7, 34)
    }
    canvas.addEventListener('wheel', this.wheelHandler, { passive: false })
  }

  private observeResize() {
    const resize = () => {
      const width = this.canvas.clientWidth || window.innerWidth
      const height = this.canvas.clientHeight || window.innerHeight
      this.camera.aspect = width / Math.max(1, height)
      this.camera.updateProjectionMatrix()
      this.renderer.setSize(width, height, false)
    }
    resize()
    this.resizeObserver = new ResizeObserver(resize)
    this.resizeObserver.observe(this.canvas)
  }

  setScene(config: SceneConfig) {
    this.config = config
    this.camera.fov = config.camera.fov
    this.camera.updateProjectionMatrix()
    this.buildEnvironment()
    this.resetFreeCamera()
  }

  setView(view: WorldView) {
    this.view = view
    this.paused = false
    if (view === 'preview') this.resetFreeCamera()
  }

  setCameraMode(mode: CameraMode) {
    this.cameraMode = mode
    if (mode === 'free') this.resetFreeCamera()
  }

  setPaused(paused: boolean) { this.paused = paused }
  setReducedMotion(reduced: boolean) { this.reducedMotion = reduced }
  setSnowEnabled(enabled: boolean) {
    this.snowEnabled = enabled
    if (this.snow) this.snow.visible = enabled
  }

  setQuality(quality: Quality) {
    const mobile = window.innerWidth < 900
    const ratio = quality === 'low' ? 1 : quality === 'high' ? Math.min(devicePixelRatio, 2) : Math.min(devicePixelRatio, mobile ? 1.35 : 1.75)
    this.renderer.setPixelRatio(ratio)
    this.snowCount = quality === 'low' ? 140 : quality === 'high' ? 620 : mobile ? 260 : 480
    if (this.snow) {
      this.snow.geometry.setDrawRange(0, this.snowEnabled ? this.snowCount : 0)
      this.snow.visible = this.snowEnabled
    }
  }

  private resetFreeCamera() {
    const z = -28
    const x = this.pathCenter(z)
    this.freeTarget.set(x, this.heightAt(x, z) + 3.2, z)
    this.freeYaw = 0
    this.freePitch = 0.18
    this.freeDistance = this.config.camera.distance + 7
    this.camera.position.set(x, this.freeTarget.y + 6, z + this.freeDistance)
    this.camera.lookAt(this.freeTarget)
  }

  private pathCenter(z: number) {
    const phase = this.config.index.charCodeAt(1) * 0.07
    return Math.sin(z * 0.018 + phase) * this.config.terrain.pathBend + Math.sin(z * 0.041 - phase) * this.config.terrain.pathBend * 0.22
  }

  private heightAt(x: number, z: number) {
    const t = this.config.terrain
    const center = this.pathCenter(z)
    const lateral = Math.abs(x - center)
    const valley = Math.pow(Math.max(0, lateral - t.pathWidth) / 78, 2) * 22
    const rolling = Math.sin(z * 0.035) * t.rolling + Math.sin(z * 0.071 + x * 0.026) * t.rolling * 0.32
    const waves = Math.sin(x * 0.075 + z * 0.018) * t.waves + Math.cos(x * 0.036 - z * 0.044) * t.waves * 0.5
    const pathCalm = THREE.MathUtils.smoothstep(lateral, t.pathWidth * 0.4, t.pathWidth * 1.6)
    return z * t.slope + rolling * (0.28 + pathCalm * 0.72) + waves * pathCalm + valley
  }

  private buildEnvironment() {
    this.disposeGroup(this.environment)
    this.environment.clear()
    this.scene.fog = new THREE.Fog(this.config.colors.fog, this.config.fog.near, this.config.fog.far)
    this.renderer.toneMappingExposure = this.config.kind === 'village' || this.config.kind === 'city' ? 1.08 : 1.0
    this.buildSky()
    this.buildLights()
    this.buildTerrain()
    this.buildMountains()
    this.buildRouteLine()
    this.buildSceneAtmosphere()
    this.buildSnow()
  }

  private buildSky() {
    const c = this.config.colors
    const elevation = this.config.light.elevation
    const azimuth = this.config.light.azimuth
    const sunDirection = new THREE.Vector3(Math.sin(azimuth), elevation, -Math.cos(azimuth)).normalize()
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(c.skyTop) },
        horizonColor: { value: new THREE.Color(c.skyHorizon) },
        bottomColor: { value: new THREE.Color(c.skyBottom) },
        sunColor: { value: new THREE.Color(c.sun) },
        sunDirection: { value: sunDirection },
        sunStrength: { value: this.config.kind === 'city' ? 0 : this.config.kind === 'village' ? 0.15 : 1 },
      },
      vertexShader: `varying vec3 vDirection; void main(){ vDirection = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vDirection;
        uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 bottomColor;
        uniform vec3 sunColor; uniform vec3 sunDirection; uniform float sunStrength;
        void main(){
          vec3 d = normalize(vDirection);
          float h = d.y;
          float upper = smoothstep(-0.03, 0.72, h);
          vec3 col = mix(horizonColor, topColor, upper);
          col = mix(bottomColor, col, smoothstep(-0.35, 0.02, h));
          float sunDot = max(dot(d, normalize(sunDirection)), 0.0);
          float halo = pow(sunDot, 30.0) * 0.28;
          float disc = smoothstep(0.9992, 0.99972, sunDot);
          col += sunColor * (halo + disc * 1.25) * sunStrength;
          float band = exp(-abs(h) * 11.0) * 0.07;
          col += horizonColor * band;
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(850, 32, 18), material)
    this.environment.add(this.sky)
    if (this.config.kind === 'village' || this.config.kind === 'city') this.buildStars()
  }

  private buildStars() {
    const random = mulberry32(700 + Number(this.config.index))
    const positions = new Float32Array(330 * 3)
    for (let i = 0; i < 330; i++) {
      const angle = random() * TAU
      const elevation = 0.12 + random() * 1.15
      const radius = 700
      positions[i * 3] = Math.cos(angle) * Math.cos(elevation) * radius
      positions[i * 3 + 1] = Math.sin(elevation) * radius
      positions[i * 3 + 2] = Math.sin(angle) * Math.cos(elevation) * radius
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const material = new THREE.PointsMaterial({ color: this.config.kind === 'city' ? '#b8d8ff' : '#ffe6ca', size: 0.8, transparent: true, opacity: 0.65, depthWrite: false })
    this.environment.add(new THREE.Points(geometry, material))
  }

  private buildLights() {
    const c = this.config.colors
    const hemi = new THREE.HemisphereLight(c.skyHorizon, c.snowShadow, this.config.light.ambientIntensity)
    const sun = new THREE.DirectionalLight(c.sun, this.config.light.sunIntensity)
    const a = this.config.light.azimuth
    sun.position.set(Math.sin(a) * 90, this.config.light.elevation * 130 + 20, -Math.cos(a) * 90)
    this.environment.add(hemi, sun)
  }

  private createSnowTexture() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const context = canvas.getContext('2d')!
    const image = context.createImageData(128, 128)
    const random = mulberry32(5150)
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const p = (y * 128 + x) * 4
        const ripple = Math.sin(y * 0.31 + Math.sin(x * 0.08) * 2) * 2.5
        const value = Math.floor(232 + random() * 22 + ripple)
        image.data[p] = value
        image.data[p + 1] = Math.min(255, value + 2)
        image.data[p + 2] = Math.min(255, value + 4)
        image.data[p + 3] = 255
      }
    }
    context.putImageData(image, 0, 0)
    const texture = new THREE.CanvasTexture(canvas)
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    return texture
  }

  private buildTerrain() {
    const width = 230
    const length = 390
    const cols = 112
    const rows = 176
    const positions = new Float32Array((cols + 1) * (rows + 1) * 3)
    const colors = new Float32Array(positions.length)
    const uvs = new Float32Array((cols + 1) * (rows + 1) * 2)
    const indices: number[] = []
    const snow = new THREE.Color(this.config.colors.snow)
    const shadow = new THREE.Color(this.config.colors.snowShadow)
    const mountain = new THREE.Color(this.config.colors.mountain)
    const accent = new THREE.Color(this.config.colors.accent)
    const color = new THREE.Color()
    let p = 0
    let u = 0
    for (let row = 0; row <= rows; row++) {
      const z = 60 - row / rows * length
      const center = this.pathCenter(z)
      for (let col = 0; col <= cols; col++) {
        const x = (col / cols - 0.5) * width
        const y = this.heightAt(x, z)
        positions[p] = x; positions[p + 1] = y; positions[p + 2] = z
        const lateral = Math.abs(x - center)
        const edge = THREE.MathUtils.smoothstep(lateral, this.config.terrain.pathWidth * 0.8, 70)
        const shade = (Math.sin(x * 0.14 + z * 0.055) + 1) * 0.055
        color.copy(snow).lerp(shadow, clamp(edge * 0.46 + shade, 0, 0.6))
        if (this.config.kind === 'canyon') color.lerp(mountain, THREE.MathUtils.smoothstep(lateral, 28, 90) * 0.82)
        if (this.config.kind === 'city') color.lerp(mountain, THREE.MathUtils.smoothstep(lateral, 18, 62) * 0.88)
        if (this.config.kind === 'glacier') color.lerp(accent, Math.max(0, 1 - lateral / 30) * 0.08)
        colors[p] = color.r; colors[p + 1] = color.g; colors[p + 2] = color.b
        p += 3
        uvs[u] = col / cols * 18; uvs[u + 1] = row / rows * 28
        u += 2
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const a = row * (cols + 1) + col
        const b = a + 1
        const c = a + cols + 1
        const d = c + 1
        indices.push(a, b, c, b, d, c)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const snowTexture = this.createSnowTexture()
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, map: snowTexture, bumpMap: snowTexture, bumpScale: 0.055, roughness: this.config.kind === 'glacier' ? 0.62 : 0.88, metalness: 0.02 })
    const terrain = new THREE.Mesh(geometry, material)
    terrain.name = 'procedural-terrain'
    this.environment.add(terrain)
  }

  private mountainGeometry(radius: number, height: number, seed: number) {
    const random = mulberry32(seed)
    const segments = 32
    const rings = 11
    const positions: number[] = []
    const colors: number[] = []
    const indices: number[] = []
    const rock = new THREE.Color(this.config.colors.mountain)
    const snow = new THREE.Color(this.config.colors.snow)
    const color = new THREE.Color()
    const angular = Array.from({ length: segments }, () => 0.78 + random() * 0.42)
    for (let ring = 0; ring <= rings; ring++) {
      const t = ring / rings
      for (let s = 0; s < segments; s++) {
        const angle = s / segments * TAU
        const ridge = angular[s]
        const r = radius * (1 - t) * ridge * (1 + Math.sin(t * 12 + s) * 0.045)
        const peakShift = t * t * radius * 0.16
        const x = Math.cos(angle) * r + peakShift
        const z = Math.sin(angle) * r
        const y = height * Math.pow(t, 1.12) + Math.sin(angle * 3 + seed) * radius * 0.035 * (1 - t)
        positions.push(x, y, z)
        const snowLine = 0.48 + Math.sin(angle * 2 + seed) * 0.1
        color.copy(rock).lerp(snow, THREE.MathUtils.smoothstep(t, snowLine, Math.min(0.94, snowLine + 0.24)))
        colors.push(color.r, color.g, color.b)
      }
    }
    for (let ring = 0; ring < rings; ring++) {
      for (let s = 0; s < segments; s++) {
        const next = (s + 1) % segments
        const a = ring * segments + s
        const b = ring * segments + next
        const c = (ring + 1) * segments + s
        const d = (ring + 1) * segments + next
        indices.push(a, c, b, b, c, d)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }

  private buildMountains() {
    const random = mulberry32(1204 + Number(this.config.index) * 31)
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: false })
    for (let i = 0; i < 9; i++) {
      const radius = 48 + random() * 62
      const height = 62 + random() * 105
      const mountain = new THREE.Mesh(this.mountainGeometry(radius, height, 80 + i * 13 + Number(this.config.index)), material)
      mountain.position.set((i - 4) * 66 + (random() - 0.5) * 38, -38 - random() * 22, -245 - random() * 170)
      mountain.rotation.y = random() * TAU
      this.environment.add(mountain)
    }
  }

  private buildRouteLine() {
    for (const offset of [-0.55, 0.55]) {
      const points: number[] = []
      for (let i = 0; i <= 180; i++) {
        const z = 45 - i * 1.75
        const x = this.pathCenter(z) + offset
        points.push(x, this.heightAt(x, z) + 0.085, z)
      }
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      const material = new THREE.LineBasicMaterial({
        color: this.config.kind === 'city' ? this.config.colors.accent : this.config.colors.snowShadow,
        transparent: true,
        opacity: this.config.kind === 'city' ? 0.86 : 0.3,
        depthWrite: false,
        toneMapped: this.config.kind !== 'city',
      })
      this.environment.add(new THREE.Line(geometry, material))
    }
    const random = mulberry32(9090 + Number(this.config.index))
    const glints: number[] = []
    for (let i = 0; i < 360; i++) {
      const z = 40 - random() * 280
      const x = this.pathCenter(z) + (random() - 0.5) * (this.config.terrain.pathWidth * 2 + 24)
      glints.push(x, this.heightAt(x, z) + 0.06, z)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(glints, 3))
    const material = new THREE.PointsMaterial({ color: '#ffffff', size: 0.065, transparent: true, opacity: 0.48, depthWrite: false })
    this.environment.add(new THREE.Points(geometry, material))
  }

  private buildSceneAtmosphere() {
    switch (this.config.kind) {
      case 'forest': this.buildDistantForest(); break
      case 'glacier': this.buildIceRiver(); this.buildIceShards(); this.buildIceArch(); break
      case 'village': this.buildLanternTrail(); this.buildVillageSilhouettes(); break
      case 'canyon': this.buildCanyonRocks(); this.buildWindLines(); break
      case 'city': this.buildCitySilhouette(); break
      default: this.buildDistantForest(42, 2101); this.buildDawnVeils()
    }
  }

  private buildDistantForest(count = 170, seed = 2202) {
    const random = mulberry32(seed)
    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.2, 0.3, 2.4, 6),
      new THREE.MeshStandardMaterial({ color: '#483f3a', roughness: 1 }),
      count,
    )
    const green = new THREE.MeshStandardMaterial({ color: this.config.kind === 'forest' ? '#28534e' : '#47675f', roughness: 0.96 })
    const snow = new THREE.MeshStandardMaterial({ color: this.config.colors.snow, roughness: 0.9 })
    const tiers = [
      new THREE.InstancedMesh(new THREE.ConeGeometry(2.4, 5.2, 8), green, count),
      new THREE.InstancedMesh(new THREE.ConeGeometry(1.9, 4.6, 8), green, count),
      new THREE.InstancedMesh(new THREE.ConeGeometry(1.35, 4, 8), green, count),
    ]
    const caps = [
      new THREE.InstancedMesh(new THREE.ConeGeometry(1.02, 2.1, 8), snow, count),
      new THREE.InstancedMesh(new THREE.ConeGeometry(0.82, 1.9, 8), snow, count),
      new THREE.InstancedMesh(new THREE.ConeGeometry(0.61, 1.7, 8), snow, count),
    ]
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const quaternion = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    for (let i = 0; i < count; i++) {
      const z = 45 - random() * 285
      const side = random() > 0.5 ? 1 : -1
      const x = this.pathCenter(z) + side * (this.config.terrain.pathWidth + 10 + random() * 60)
      const size = 0.62 + random() * 1.15
      const ground = this.heightAt(x, z)
      quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, random() * TAU)
      scale.set(size, size, size)
      position.set(x, ground + 1.15 * size, z)
      matrix.compose(position, quaternion, scale)
      trunks.setMatrixAt(i, matrix)
      const heights = [3.6, 6.15, 8.45]
      heights.forEach((height, tier) => {
        position.set(x, ground + height * size, z)
        matrix.compose(position, quaternion, scale)
        tiers[tier].setMatrixAt(i, matrix)
        position.set(x, ground + (height + [1.55, 1.35, 1.15][tier]) * size, z)
        matrix.compose(position, quaternion, scale)
        caps[tier].setMatrixAt(i, matrix)
      })
    }
    for (const mesh of [trunks, ...tiers, ...caps]) {
      mesh.instanceMatrix.needsUpdate = true
      this.environment.add(mesh)
    }
  }

  private buildIceRiver() {
    const positions: number[] = []
    const indices: number[] = []
    const segments = 150
    for (let i = 0; i <= segments; i++) {
      const z = 50 - i * 2.15
      const center = this.pathCenter(z)
      const half = this.config.terrain.pathWidth * (0.52 + Math.sin(i * 0.12) * 0.05)
      for (const side of [-1, 1]) {
        const x = center + side * half
        positions.push(x, this.heightAt(x, z) + 0.09, z)
      }
      if (i < segments) {
        const a = i * 2
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const material = new THREE.MeshPhysicalMaterial({ color: '#65c9df', roughness: 0.2, metalness: 0.12, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide })
    this.environment.add(new THREE.Mesh(geometry, material))
  }

  private buildIceShards() {
    const random = mulberry32(3303)
    const count = 46
    const geometry = new THREE.OctahedronGeometry(2.2, 0)
    const material = new THREE.MeshPhysicalMaterial({ color: '#55c6de', roughness: 0.18, metalness: 0.12, transparent: true, opacity: 0.78, flatShading: true })
    const shards = new THREE.InstancedMesh(geometry, material, count)
    const matrix = new THREE.Matrix4()
    const pos = new THREE.Vector3()
    const quat = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    for (let i = 0; i < count; i++) {
      const z = 20 - random() * 270
      const side = i % 2 ? 1 : -1
      const x = this.pathCenter(z) + side * (22 + random() * 55)
      const size = 0.55 + random() * 1.8
      pos.set(x, this.heightAt(x, z) + 7.2 * size, z)
      quat.setFromEuler(new THREE.Euler((random() - 0.5) * 0.14, random() * TAU, (random() - 0.5) * 0.18))
      scale.set(size, size * (2.8 + random() * 1.4), size)
      matrix.compose(pos, quat, scale)
      shards.setMatrixAt(i, matrix)
    }
    this.environment.add(shards)
  }

  private buildIceArch() {
    for (const [z, radius] of [[-96, 12], [-214, 9.5]] as const) {
      const x = this.pathCenter(z)
      const geometry = new THREE.TorusGeometry(radius, 1.05, 8, 48, Math.PI)
      const material = new THREE.MeshPhysicalMaterial({ color: '#78dce8', roughness: 0.2, metalness: 0.08, transparent: true, opacity: 0.76 })
      const arch = new THREE.Mesh(geometry, material)
      arch.position.set(x, this.heightAt(x, z) + 0.25, z)
      arch.scale.y = 1.28
      this.environment.add(arch)
    }
  }

  private buildLanternTrail() {
    const count = 52
    const lights = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.22, 10, 8),
      new THREE.MeshBasicMaterial({ color: this.config.colors.accent, toneMapped: false }),
      count,
    )
    const poles = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.055, 0.075, 2.15, 6),
      new THREE.MeshStandardMaterial({ color: '#272637', roughness: 0.85 }),
      count,
    )
    const matrix = new THREE.Matrix4()
    for (let i = 0; i < count; i++) {
      const pair = Math.floor(i / 2)
      const z = 24 - pair * 10.5
      const side = i % 2 ? 1 : -1
      const x = this.pathCenter(z) + side * (this.config.terrain.pathWidth + 2.6)
      const ground = this.heightAt(x, z)
      matrix.makeTranslation(x, ground + 2.25, z)
      lights.setMatrixAt(i, matrix)
      matrix.makeTranslation(x, ground + 1.075, z)
      poles.setMatrixAt(i, matrix)
    }
    this.environment.add(lights, poles)
    for (const z of [-18, -88]) {
      const light = new THREE.PointLight(this.config.colors.accent, 20, 40, 2)
      const x = this.pathCenter(z)
      light.position.set(x, this.heightAt(x, z) + 5, z)
      this.environment.add(light)
    }
  }

  private buildVillageSilhouettes() {
    const random = mulberry32(4404)
    const count = 20
    const walls = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: '#403747', roughness: 0.92 }),
      count,
    )
    const roofs = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1, 1, 4),
      new THREE.MeshStandardMaterial({ color: this.config.colors.snow, roughness: 0.88 }),
      count,
    )
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const scale = new THREE.Vector3()
    const roofRotation = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.PI / 4)
    const wallRotation = new THREE.Quaternion()
    const windows: number[] = []
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1
      const z = 4 - Math.floor(i / 2) * 22 + random() * 5
      const x = this.pathCenter(z) + side * (this.config.terrain.pathWidth + 12 + random() * 15)
      const size = 0.75 + random() * 0.35
      const ground = this.heightAt(x, z)
      position.set(x, ground + 2.05 * size, z)
      scale.set(5.8 * size, 4.1 * size, 5.2 * size)
      matrix.compose(position, wallRotation, scale)
      walls.setMatrixAt(i, matrix)
      position.set(x, ground + 5.15 * size, z)
      scale.set(4.5 * size, 2.7 * size, 4.15 * size)
      matrix.compose(position, roofRotation, scale)
      roofs.setMatrixAt(i, matrix)
      for (const offset of [-1.25, 1.25]) {
        windows.push(x - side * 2.96 * size, ground + 2.25 * size, z + offset * size)
      }
    }
    this.environment.add(walls, roofs)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(windows, 3))
    const material = new THREE.PointsMaterial({ color: this.config.colors.accent, size: 0.72, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false })
    this.environment.add(new THREE.Points(geometry, material))
  }

  private buildCanyonRocks() {
    const random = mulberry32(5505)
    const count = 38
    const rocks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.52, 1, 1, 7, 4),
      new THREE.MeshStandardMaterial({ color: '#874b51', roughness: 1, flatShading: true }),
      count,
    )
    const caps = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.56, 0.6, 1, 7),
      new THREE.MeshStandardMaterial({ color: this.config.colors.snow, roughness: 0.95 }),
      count,
    )
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const scale = new THREE.Vector3()
    const rotation = new THREE.Quaternion()
    for (let i = 0; i < count; i++) {
      const z = 25 - random() * 280
      const side = i % 2 ? 1 : -1
      const x = this.pathCenter(z) + side * (25 + random() * 52)
      const height = 8 + random() * 24
      const width = 2.8 + random() * 4.2
      const ground = this.heightAt(x, z)
      rotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, random() * TAU)
      position.set(x, ground + height / 2 - 0.5, z)
      scale.set(width, height, width * (0.72 + random() * 0.25))
      matrix.compose(position, rotation, scale)
      rocks.setMatrixAt(i, matrix)
      position.set(x, ground + height - 0.25, z)
      scale.set(width * 0.56, 0.45, scale.z * 0.56)
      matrix.compose(position, rotation, scale)
      caps.setMatrixAt(i, matrix)
    }
    this.environment.add(rocks, caps)
  }

  private buildWindLines() {
    const material = new THREE.LineBasicMaterial({ color: '#ffe2cf', transparent: true, opacity: 0.18, depthWrite: false })
    for (let band = 0; band < 12; band++) {
      const points: number[] = []
      const z = 10 - band * 21
      for (let i = 0; i < 22; i++) {
        const x = -48 + i * 4.6
        points.push(x, this.heightAt(x, z) + 5 + Math.sin(i * 0.4 + band) * 0.5, z + Math.sin(i * 0.25) * 4)
      }
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      this.environment.add(new THREE.Line(geometry, material))
    }
  }

  private buildCitySilhouette() {
    const random = mulberry32(6606)
    const count = 78
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshStandardMaterial({ color: '#292343', roughness: 0.65, metalness: 0.28, emissive: '#19152f', emissiveIntensity: 1 })
    const buildings = new THREE.InstancedMesh(geometry, material, count)
    const strips = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
      Math.ceil(count / 3),
    )
    const matrix = new THREE.Matrix4()
    const pos = new THREE.Vector3()
    const quat = new THREE.Quaternion()
    const scale = new THREE.Vector3()
    const windows: number[] = []
    const windowColors: number[] = []
    const cyan = new THREE.Color(this.config.colors.accent)
    const pink = new THREE.Color(this.config.colors.secondary)
    let stripIndex = 0
    for (let i = 0; i < count; i++) {
      const z = 15 - random() * 310
      const side = i % 2 ? 1 : -1
      const x = this.pathCenter(z) + side * (34 + random() * 72)
      const h = 10 + random() * 48
      const w = 5 + random() * 10
      const d = 5 + random() * 10
      const base = this.heightAt(x, z)
      pos.set(x, base + h / 2, z)
      quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, (random() - 0.5) * 0.2)
      scale.set(w, h, d)
      matrix.compose(pos, quat, scale)
      buildings.setMatrixAt(i, matrix)
      if (i % 3 === 0) {
        pos.set(x + w * 0.34, base + h * 0.52, z + d * 0.515)
        scale.set(0.14, h * 0.82, 0.14)
        matrix.compose(pos, quat, scale)
        strips.setMatrixAt(stripIndex, matrix)
        strips.setColorAt(stripIndex, i % 2 ? cyan : pink)
        stripIndex++
      }
      for (let j = 0; j < 8; j++) {
        windows.push(x + (random() - 0.5) * w * 0.8, base + 3 + random() * (h - 4), z + d * 0.515)
        const c = random() > 0.72 ? pink : cyan
        windowColors.push(c.r, c.g, c.b)
      }
      windows.push(x, base + h + 0.35, z)
      windowColors.push(pink.r, pink.g, pink.b)
    }
    this.environment.add(buildings, strips)
    const geometryWindows = new THREE.BufferGeometry()
    geometryWindows.setAttribute('position', new THREE.Float32BufferAttribute(windows, 3))
    geometryWindows.setAttribute('color', new THREE.Float32BufferAttribute(windowColors, 3))
    const materialWindows = new THREE.PointsMaterial({ size: 0.85, vertexColors: true, transparent: true, opacity: 0.94, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    this.environment.add(new THREE.Points(geometryWindows, materialWindows))
  }

  private buildDawnVeils() {
    const material = new THREE.LineBasicMaterial({ color: '#fff1df', transparent: true, opacity: 0.15, depthWrite: false })
    for (let band = 0; band < 7; band++) {
      const points: number[] = []
      for (let i = 0; i < 34; i++) {
        const x = -100 + i * 6
        const z = -120 - band * 25 + Math.sin(i * 0.3 + band) * 8
        points.push(x, 12 + band * 3 + Math.sin(i * 0.2) * 2, z)
      }
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      this.environment.add(new THREE.Line(geometry, material))
    }
  }

  private buildSnow() {
    const random = mulberry32(8400 + Number(this.config.index))
    const max = 620
    const positions = new Float32Array(max * 3)
    for (let i = 0; i < max; i++) {
      positions[i * 3] = (random() - 0.5) * 100
      positions[i * 3 + 1] = random() * 48 - 12
      positions[i * 3 + 2] = (random() - 0.5) * 115
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setDrawRange(0, this.snowCount)
    const material = new THREE.PointsMaterial({ color: this.config.kind === 'canyon' ? '#ffe1ce' : '#ffffff', size: this.config.kind === 'city' ? 0.075 : 0.105, transparent: true, opacity: 0.58, depthWrite: false })
    this.snow = new THREE.Points(geometry, material)
    this.snowPositions = positions
    this.snow.visible = this.snowEnabled
    this.environment.add(this.snow)
  }

  private updateSnow(dt: number) {
    if (!this.snow || !this.snowPositions || !this.snowEnabled) return
    const speed = this.reducedMotion ? 0.35 : 1
    const wind = this.config.kind === 'canyon' ? 2.4 : this.config.kind === 'city' ? 0.8 : 0.45
    for (let i = 0; i < this.snowCount; i++) {
      const p = i * 3
      this.snowPositions[p + 1] -= dt * speed * (0.65 + (i % 7) * 0.09)
      this.snowPositions[p] += dt * speed * wind * (0.25 + (i % 5) * 0.06)
      if (this.snowPositions[p + 1] < -12) this.snowPositions[p + 1] = 36
      if (this.snowPositions[p] > 50) this.snowPositions[p] = -50
    }
    this.snow.geometry.attributes.position.needsUpdate = true
    this.snow.position.set(this.camera.position.x, this.camera.position.y - 5, this.camera.position.z - 16)
  }

  update(dt: number) {
    if (this.paused) return
    this.elapsed += dt
    this.updateSnow(dt)
    if (this.view === 'menu') this.updateMenuCamera()
    else if (this.cameraMode === 'cruise') this.updateCruiseCamera()
    else this.updateFreeCamera(dt)
  }

  private updateMenuCamera() {
    const t = this.elapsed * (this.reducedMotion ? 0.15 : 1)
    const z = -50
    const center = this.pathCenter(z)
    const orbit = this.reducedMotion ? 0 : Math.sin(t * 0.055)
    this.desiredPosition.set(center + 24 + orbit * 9, this.heightAt(center, z) + 17 + Math.sin(t * 0.09) * 1.2, 30 + Math.cos(t * 0.055) * 6)
    this.camera.position.lerp(this.desiredPosition, 0.025)
    this.lookTarget.set(center - 5, this.heightAt(center, z) + 4.5, z - 25)
    this.camera.lookAt(this.lookTarget)
  }

  private updateCruiseCamera() {
    const t = this.elapsed * (this.reducedMotion ? 0.08 : 1)
    const z = -52 + Math.cos(t * 0.042) * 88
    const x = this.pathCenter(z) + Math.sin(t * 0.11) * 3.5
    const y = this.heightAt(x, z) + this.config.camera.height + 1.8
    this.desiredPosition.set(x, y, z)
    this.camera.position.lerp(this.desiredPosition, 0.035)
    const aheadZ = z - 30
    const aheadX = this.pathCenter(aheadZ)
    this.lookTarget.set(aheadX, this.heightAt(aheadX, aheadZ) + 2.4, aheadZ)
    this.camera.lookAt(this.lookTarget)
  }

  private updateFreeCamera(dt: number) {
    const look = this.input.consumeLook()
    this.freeYaw += look.yaw
    this.freePitch = clamp(this.freePitch + look.pitch, -0.08, 1.08)
    const speed = dt * 15
    const forwardX = -Math.sin(this.freeYaw)
    const forwardZ = -Math.cos(this.freeYaw)
    const rightX = Math.cos(this.freeYaw)
    const rightZ = -Math.sin(this.freeYaw)
    this.freeTarget.x += (forwardX * this.input.moveZ + rightX * this.input.moveX) * speed
    this.freeTarget.z += (forwardZ * this.input.moveZ + rightZ * this.input.moveX) * speed
    this.freeTarget.x = clamp(this.freeTarget.x, -75, 75)
    this.freeTarget.z = clamp(this.freeTarget.z, -285, 42)
    const ground = this.heightAt(this.freeTarget.x, this.freeTarget.z)
    this.freeTarget.y = THREE.MathUtils.lerp(this.freeTarget.y, ground + 3, 0.12)
    const horizontal = Math.cos(this.freePitch) * this.freeDistance
    this.desiredPosition.set(
      this.freeTarget.x + Math.sin(this.freeYaw) * horizontal,
      this.freeTarget.y + Math.sin(this.freePitch) * this.freeDistance,
      this.freeTarget.z + Math.cos(this.freeYaw) * horizontal,
    )
    this.camera.position.lerp(this.desiredPosition, 0.2)
    this.camera.lookAt(this.freeTarget)
  }

  render() {
    this.renderer.render(this.scene, this.camera)
  }

  getProbe() {
    const p = this.view === 'preview' && this.cameraMode === 'free' ? this.freeTarget : this.camera.position
    return { x: p.x, y: p.y, z: p.z }
  }

  getStats() {
    return {
      scene: this.config.id,
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      view: this.view,
      cameraMode: this.cameraMode,
    }
  }

  private disposeGroup(group: THREE.Group) {
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    const textures = new Set<THREE.Texture>()
    group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line) {
        geometries.add(object.geometry)
        const mats = Array.isArray(object.material) ? object.material : [object.material]
        mats.forEach((mat) => materials.add(mat))
      }
    })
    materials.forEach((material) => {
      Object.values(material).forEach((value) => {
        if (value instanceof THREE.Texture) textures.add(value)
      })
    })
    geometries.forEach((geometry) => geometry.dispose())
    textures.forEach((texture) => texture.dispose())
    materials.forEach((material) => material.dispose())
  }

  dispose() {
    this.input.dispose()
    this.resizeObserver?.disconnect()
    if (this.wheelHandler) this.canvas.removeEventListener('wheel', this.wheelHandler)
    this.disposeGroup(this.environment)
    this.disposeGroup(this.assetRoot)
    this.environment.clear()
    this.assetRoot.clear()
  }
}
