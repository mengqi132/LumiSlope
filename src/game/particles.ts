import * as THREE from 'three'

function softParticleTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 30)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.35, 'rgba(255,255,255,.8)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(canvas)
}

export class SnowParticles {
  readonly snow: THREE.Points
  readonly spray: THREE.Points
  private snowPositions = new Float32Array(600 * 3)
  private sprayPositions = new Float32Array(360 * 3)
  private velocities = new Float32Array(360 * 3)
  private lives = new Float32Array(360)
  private cursor = 0
  private seed = 91273
  private texture = softParticleTexture()

  constructor() {
    const snowGeometry = new THREE.BufferGeometry()
    snowGeometry.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3))
    snowGeometry.setDrawRange(0, 420)
    this.snow = new THREE.Points(snowGeometry, new THREE.PointsMaterial({ color: '#f4fbff', size: 0.12, map: this.texture, transparent: true, opacity: 0.7, depthWrite: false, sizeAttenuation: true }))
    this.snow.frustumCulled = false
    const sprayGeometry = new THREE.BufferGeometry()
    sprayGeometry.setAttribute('position', new THREE.BufferAttribute(this.sprayPositions, 3))
    this.spray = new THREE.Points(sprayGeometry, new THREE.PointsMaterial({ color: '#e9f5ff', size: 0.19, map: this.texture, transparent: true, opacity: 0.64, depthWrite: false, sizeAttenuation: true }))
    this.spray.frustumCulled = false
    for (let i = 0; i < 360; i++) this.sprayPositions[i * 3 + 1] = -10000
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  reset(x: number, y: number, z: number) {
    for (let i = 0; i < 600; i++) this.resetFlake(i, x, y, z, true)
    ;(this.snow.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }

  private resetFlake(i: number, x: number, y: number, z: number, initial = false) {
    this.snowPositions[i * 3] = x + (this.random() - 0.5) * 48
    this.snowPositions[i * 3 + 1] = y + (initial ? (this.random() - 0.25) * 25 : 16 + this.random() * 7)
    this.snowPositions[i * 3 + 2] = z + (this.random() - 0.65) * 60
  }

  update(dt: number, x: number, y: number, z: number, wind: number) {
    for (let i = 0; i < 600; i++) {
      const p = i * 3
      this.snowPositions[p] += (0.35 + wind) * dt
      this.snowPositions[p + 1] -= (0.85 + (i % 7) * 0.08) * dt
      this.snowPositions[p + 2] += 0.4 * dt
      if (this.snowPositions[p + 1] < y - 5 || Math.abs(this.snowPositions[p] - x) > 30 || Math.abs(this.snowPositions[p + 2] - z) > 42) this.resetFlake(i, x, y, z)
    }
    ;(this.snow.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
    for (let i = 0; i < 360; i++) {
      if (this.lives[i] <= 0) continue
      const p = i * 3
      this.lives[i] -= dt
      this.velocities[p + 1] -= 7.5 * dt
      this.sprayPositions[p] += this.velocities[p] * dt
      this.sprayPositions[p + 1] += this.velocities[p + 1] * dt
      this.sprayPositions[p + 2] += this.velocities[p + 2] * dt
      if (this.lives[i] <= 0) this.sprayPositions[p + 1] = -10000
    }
    ;(this.spray.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }

  emit(x: number, y: number, z: number, steer: number, amount: number) {
    const count = Math.min(14, Math.ceil(amount * 9))
    for (let n = 0; n < count; n++) {
      const i = this.cursor++ % 360
      const p = i * 3
      this.sprayPositions[p] = x + (this.random() - 0.5) * 0.65
      this.sprayPositions[p + 1] = y + 0.08 + this.random() * 0.12
      this.sprayPositions[p + 2] = z + 0.4 + this.random() * 0.35
      this.velocities[p] = -steer * 2.6 + (this.random() - 0.5) * 1.8
      this.velocities[p + 1] = 1.1 + this.random() * 2.5 * amount
      this.velocities[p + 2] = 1.8 + this.random() * 2.8
      this.lives[i] = 0.38 + this.random() * 0.5
    }
  }

  setQuality(count: number, enabled: boolean) {
    this.snow.geometry.setDrawRange(0, enabled ? Math.min(600, count) : 0)
  }

  dispose() {
    this.snow.geometry.dispose()
    this.spray.geometry.dispose()
    ;(this.snow.material as THREE.Material).dispose()
    ;(this.spray.material as THREE.Material).dispose()
    this.texture.dispose()
  }
}
