import * as THREE from 'three'
import type { SceneConfig } from './scenes'

/** Emissive route edges and small lamps add readable night depth without lighting the whole scene. */
export class RouteGuides {
  readonly group = new THREE.Group()
  private lines: THREE.Line[] = []
  private linePositions: Float32Array[] = []
  private lamps: THREE.Points
  private lampPositions = new Float32Array(64 * 3)
  private lampTexture: THREE.CanvasTexture
  private config: SceneConfig

  constructor(private heightAt: (x: number, z: number) => number, private pathCenter: (z: number) => number, config: SceneConfig) {
    this.config = config
    for (let side = 0; side < 2; side++) {
      const positions = new Float32Array(90 * 3)
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: config.colors.accent, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false }))
      line.frustumCulled = false
      this.lines.push(line)
      this.linePositions.push(positions)
      this.group.add(line)
    }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')!
    const glow = context.createRadialGradient(32, 32, 0, 32, 32, 32)
    glow.addColorStop(0, 'rgba(255,255,255,1)')
    glow.addColorStop(0.2, 'rgba(255,255,255,0.95)')
    glow.addColorStop(0.55, 'rgba(255,255,255,0.25)')
    glow.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = glow
    context.fillRect(0, 0, 64, 64)
    this.lampTexture = new THREE.CanvasTexture(canvas)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(this.lampPositions, 3))
    this.lamps = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: config.colors.accent, map: this.lampTexture, size: 0.3,
      transparent: true, opacity: 0.9, alphaTest: 0.015, depthWrite: false, toneMapped: false,
    }))
    this.lamps.frustumCulled = false
    this.group.add(this.lamps)
    this.setScene(config)
  }

  setScene(config: SceneConfig) {
    this.config = config
    this.group.visible = config.kind === 'city' || config.kind === 'village'
    for (const line of this.lines) {
      const material = line.material as THREE.LineBasicMaterial
      material.color.set(config.colors.accent)
      material.opacity = config.kind === 'city' ? 0.74 : 0.2
      material.toneMapped = config.kind !== 'city'
    }
    const material = this.lamps.material as THREE.PointsMaterial
    material.color.set(config.colors.accent)
    material.size = config.kind === 'city' ? 0.34 : 0.26
    material.toneMapped = config.kind !== 'city'
  }

  update(playerZ: number) {
    if (!this.group.visible) return
    let lampIndex = 0
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1
      const positions = this.linePositions[side]
      for (let i = 0; i < 90; i++) {
        const z = playerZ + 18 - i * 2.25
        const x = this.pathCenter(z) + sign * (this.config.terrain.pathWidth + 2.2)
        const y = this.heightAt(x, z) + 0.09
        positions[i * 3] = x
        positions[i * 3 + 1] = y
        positions[i * 3 + 2] = z
        if (i % 6 === 0 && lampIndex < 64) {
          this.lampPositions[lampIndex * 3] = x
          this.lampPositions[lampIndex * 3 + 1] = y + 0.16
          this.lampPositions[lampIndex * 3 + 2] = z
          lampIndex++
        }
      }
      ;(this.lines[side].geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
    }
    this.lamps.geometry.setDrawRange(0, lampIndex)
    ;(this.lamps.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }

  dispose() {
    for (const line of this.lines) {
      line.geometry.dispose()
      ;(line.material as THREE.Material).dispose()
    }
    this.lamps.geometry.dispose()
    ;(this.lamps.material as THREE.Material).dispose()
    this.lampTexture.dispose()
  }
}
