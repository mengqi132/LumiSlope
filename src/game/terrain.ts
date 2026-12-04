import * as THREE from 'three'
import type { SceneConfig } from './scenes'

function mulberry32(seed: number) {
  return () => {
    let t = seed += 0x6d2b79f5
    t = Math.imul(t ^ t >>> 15, t | 1)
    t ^= t + Math.imul(t ^ t >>> 7, t | 61)
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

interface TerrainChunk {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  centerZ: number
}

export class TerrainSystem {
  readonly group = new THREE.Group()
  private chunks: TerrainChunk[] = []
  private mountains = new THREE.Group()
  private groundBase = new THREE.Mesh(
    new THREE.PlaneGeometry(620, 900),
    new THREE.MeshStandardMaterial({ color: '#a9c2d1', roughness: 1, metalness: 0 }),
  )
  private config: SceneConfig
  private snowTexture?: THREE.CanvasTexture
  private trails: THREE.Line[] = []
  private trailPositions: Float32Array[] = []
  private trailCount = 0
  private lastTrailZ = 0

  constructor(private heightAt: (x: number, z: number) => number, config: SceneConfig) {
    this.config = config
    this.groundBase.name = 'continuous-distant-snow-ground'
    this.groundBase.receiveShadow = true
    this.group.add(this.groundBase, this.mountains)
    this.build(config, 0)
  }

  private makeSnowTexture() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')!
    const image = ctx.createImageData(256, 256)
    const random = mulberry32(4922)
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const p = (y * 256 + x) * 4
        const ripple = Math.sin(y * 0.19 + Math.sin(x * 0.055) * 2.2) * 3.2
        const corduroy = Math.sin(x / 256 * Math.PI * 32) * 1.8
        const value = Math.floor(226 + random() * 24 + ripple + corduroy)
        image.data[p] = value
        image.data[p + 1] = Math.min(255, value + 3)
        image.data[p + 2] = Math.min(255, value + 6)
        image.data[p + 3] = 255
      }
    }
    ctx.putImageData(image, 0, 0)
    const texture = new THREE.CanvasTexture(canvas)
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    return texture
  }

  build(config: SceneConfig, playerZ: number) {
    this.config = config
    for (const chunk of this.chunks) {
      this.group.remove(chunk.mesh)
      chunk.mesh.geometry.dispose()
      chunk.mesh.material.dispose()
    }
    this.chunks.length = 0
    this.snowTexture?.dispose()
    this.snowTexture = this.makeSnowTexture()
    this.groundBase.rotation.x = -Math.PI / 2 - Math.atan(config.terrain.slope)
    ;(this.groundBase.material as THREE.MeshStandardMaterial).color.set(config.colors.snowShadow)
    this.groundBase.position.set(0, playerZ * config.terrain.slope - 70, playerZ - 180)
    const start = Math.floor((playerZ + 40) / 120) * 120
    for (let i = 0; i < 6; i++) this.createChunk(start - i * 120)
    this.rebuildMountains()
    this.resetTrail()
  }

  private createChunk(centerZ: number) {
    const width = 260
    const length = 120
    const cols = 72
    const rows = 48
    const positions = new Float32Array((cols + 1) * (rows + 1) * 3)
    const colors = new Float32Array(positions.length)
    const uvs = new Float32Array((cols + 1) * (rows + 1) * 2)
    const indices: number[] = []
    let u = 0
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const index = row * (cols + 1) + col
        const x = (col / cols - 0.5) * width
        const z = (0.5 - row / rows) * length
        positions[index * 3] = x
        positions[index * 3 + 2] = z
        uvs[u++] = x / 7
        uvs[u++] = (centerZ + z) / 7
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const a = row * (cols + 1) + col
        const b = a + 1
        const c = a + cols + 1
        const d = c + 1
        indices.push(a, c, b, b, c, d)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    const material = new THREE.MeshStandardMaterial({
      color: '#ffffff', vertexColors: true, map: this.snowTexture,
      bumpMap: this.snowTexture, bumpScale: this.config.kind === 'glacier' ? 0.018 : 0.038,
      roughness: this.config.kind === 'glacier' ? 0.6 : 0.84,
      metalness: 0.015, envMapIntensity: 0.55,
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.receiveShadow = true
    mesh.name = 'snow-terrain-chunk'
    const chunk = { mesh, centerZ }
    this.chunks.push(chunk)
    this.group.add(mesh)
    this.updateChunk(chunk)
  }

  private updateChunk(chunk: TerrainChunk) {
    const positions = chunk.mesh.geometry.attributes.position as THREE.BufferAttribute
    const colors = chunk.mesh.geometry.attributes.color as THREE.BufferAttribute
    const snow = new THREE.Color(this.config.colors.snow)
    const shadow = new THREE.Color(this.config.colors.snowShadow)
    const rock = new THREE.Color(this.config.colors.mountain)
    const color = new THREE.Color()
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i)
      const localZ = positions.getZ(i)
      const worldZ = chunk.centerZ + localZ
      const worldY = this.heightAt(x, worldZ)
      positions.setY(i, worldY - chunk.centerZ * this.config.terrain.slope)
      const lateral = Math.abs(x - this.pathCenter(worldZ))
      const edge = THREE.MathUtils.smoothstep(lateral, this.config.terrain.pathWidth * 0.8, 78)
      const variation = (Math.sin(x * 0.23 + worldZ * 0.07) + 1) * 0.035
      color.copy(snow).lerp(shadow, Math.min(0.55, edge * 0.38 + variation))
      if (this.config.kind === 'canyon' || this.config.kind === 'city') {
        color.lerp(rock, THREE.MathUtils.smoothstep(lateral, 30, 90) * 0.86)
      }
      colors.setXYZ(i, color.r, color.g, color.b)
    }
    positions.needsUpdate = true
    colors.needsUpdate = true
    chunk.mesh.geometry.computeVertexNormals()
    chunk.mesh.position.set(0, chunk.centerZ * this.config.terrain.slope, chunk.centerZ)
    chunk.mesh.geometry.computeBoundingSphere()
  }

  private pathCenter(z: number) {
    const phase = this.config.index.charCodeAt(1) * 0.07
    return Math.sin(z * 0.014 + phase) * this.config.terrain.pathBend + Math.sin(z * 0.037 - phase) * this.config.terrain.pathBend * 0.22
  }

  update(playerZ: number) {
    let front = Infinity
    for (const chunk of this.chunks) front = Math.min(front, chunk.centerZ)
    for (const chunk of this.chunks) {
      if (chunk.centerZ - 60 > playerZ + 95) {
        chunk.centerZ = front - 120
        front = chunk.centerZ
        this.updateChunk(chunk)
      }
    }
    const segment = Math.floor((playerZ - 130) / 420) * 420
    this.mountains.position.set(0, segment * this.config.terrain.slope, segment)
    const groundSegment = Math.floor((playerZ + 210) / 420) * 420
    this.groundBase.position.set(0, groundSegment * this.config.terrain.slope - 70, groundSegment - 180)
  }

  private mountainGeometry(radius: number, height: number, seed: number) {
    const resolution = 38
    const positions: number[] = []
    const colors: number[] = []
    const indices: number[] = []
    const rock = new THREE.Color(this.config.colors.mountain)
    const snow = new THREE.Color(this.config.colors.snow)
    const color = new THREE.Color()
    const phase = seed * 0.173
    for (let row = 0; row <= resolution; row++) {
      const nz = row / resolution * 2 - 1
      for (let col = 0; col <= resolution; col++) {
        const nx = col / resolution * 2 - 1
        const radial = Math.sqrt(nx * nx * 0.86 + nz * nz)
        const falloff = Math.max(0, 1 - radial)
        const ridgeA = 1 - Math.abs(Math.sin(nx * 5.2 + nz * 2.4 + phase))
        const ridgeB = 1 - Math.abs(Math.sin(nz * 8.1 - nx * 3.3 - phase * 0.7))
        const detail = Math.sin(nx * 21 + nz * 17 + phase) * 0.045 + Math.sin(nx * 37 - nz * 29) * 0.022
        const secondary = Math.max(0, 1 - Math.sqrt((nx - 0.32) ** 2 + (nz + 0.18) ** 2) * 1.45) * 0.28
        const normalizedHeight = Math.max(0, Math.pow(falloff, 1.22) * (0.57 + ridgeA * 0.3 + ridgeB * 0.16 + detail) + secondary * falloff)
        const x = nx * radius + normalizedHeight * radius * 0.14
        const z = nz * radius
        const y = normalizedHeight * height
        positions.push(x, y, z)
        const snowLine = 0.34 + Math.sin(nx * 4 + nz * 3 + phase) * 0.075
        color.copy(rock).lerp(snow, THREE.MathUtils.smoothstep(normalizedHeight, snowLine, Math.min(0.85, snowLine + 0.22)))
        const mineral = 0.94 + Math.sin(nx * 31 + nz * 27 + phase) * 0.055
        color.multiplyScalar(mineral)
        colors.push(color.r, color.g, color.b)
      }
    }
    for (let row = 0; row < resolution; row++) {
      for (let col = 0; col < resolution; col++) {
        const a = row * (resolution + 1) + col
        const b = a + 1
        const c = a + resolution + 1
        const d = c + 1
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

  private rebuildMountains() {
    for (const child of [...this.mountains.children]) {
      this.mountains.remove(child)
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose()
        if (child.material instanceof THREE.Material) child.material.dispose()
      }
    }
    const random = mulberry32(1204 + Number(this.config.index) * 31)
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, envMapIntensity: 0.35 })
    for (let i = 0; i < 12; i++) {
      const radius = 55 + random() * 75
      const height = 75 + random() * 115
      const mountain = new THREE.Mesh(this.mountainGeometry(radius, height, 80 + i * 13 + Number(this.config.index)), material.clone())
      const side = i % 2 ? 1 : -1
      const localZ = -80 - Math.floor(i / 2) * 75 - random() * 45
      // Keep the complete mountain footprint beyond the course and its decorative chalets.
      // Heightfield peaks can also lean by 14% of their radius, so include that in the clearance.
      const centerDistance = radius * 1.2 + this.config.terrain.pathWidth + 38 + random() * 115
      mountain.position.set(side * centerDistance, localZ * this.config.terrain.slope - 44 - random() * 18, localZ)
      mountain.rotation.y = random() * Math.PI * 2
      mountain.receiveShadow = true
      this.mountains.add(mountain)
    }
  }

  private ensureTrails() {
    if (this.trails.length) return
    for (let i = 0; i < 2; i++) {
      const positions = new Float32Array(180 * 3)
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      geometry.setDrawRange(0, 0)
      const material = new THREE.LineBasicMaterial({ color: this.config.kind === 'city' ? this.config.colors.accent : '#8daec3', transparent: true, opacity: this.config.kind === 'city' ? 0.45 : 0.3, depthWrite: false })
      const line = new THREE.Line(geometry, material)
      line.frustumCulled = false
      this.trails.push(line)
      this.trailPositions.push(positions)
      this.group.add(line)
    }
  }

  resetTrail() {
    this.ensureTrails()
    this.trailCount = 0
    this.lastTrailZ = 0
    for (const trail of this.trails) trail.geometry.setDrawRange(0, 0)
  }

  addTrail(x: number, y: number, z: number, active: boolean) {
    this.ensureTrails()
    if (!active) return
    if (this.trailCount && Math.abs(z - this.lastTrailZ) < 0.55) return
    this.lastTrailZ = z
    this.trailCount = Math.min(180, this.trailCount + 1)
    for (let side = 0; side < 2; side++) {
      const positions = this.trailPositions[side]
      positions.copyWithin(3, 0, (this.trailCount - 1) * 3)
      positions[0] = x + (side ? 0.27 : -0.27)
      positions[1] = y + 0.045
      positions[2] = z
      ;(this.trails[side].geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
      this.trails[side].geometry.setDrawRange(0, this.trailCount)
    }
  }

  dispose() {
    for (const chunk of this.chunks) {
      chunk.mesh.geometry.dispose()
      chunk.mesh.material.dispose()
    }
    for (const child of this.mountains.children) {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose()
        const materials = Array.isArray(child.material) ? child.material : [child.material]
        materials.forEach((material) => material.dispose())
      }
    }
    for (const trail of this.trails) {
      trail.geometry.dispose()
      if (trail.material instanceof THREE.Material) trail.material.dispose()
    }
    this.groundBase.geometry.dispose()
    ;(this.groundBase.material as THREE.Material).dispose()
    this.snowTexture?.dispose()
  }
}
