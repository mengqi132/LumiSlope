import * as THREE from 'three'
import type { SceneConfig } from './scenes'

/** Instanced, terrain-following course fences: three draw calls for the complete visible boundary. */
export class CourseFences {
  readonly group = new THREE.Group()
  private readonly segments = 48
  private readonly rails: THREE.InstancedMesh
  private readonly posts: THREE.InstancedMesh
  private readonly railMaterial = new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.08 })
  private readonly postMaterial = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.03 })
  private lastZ = Infinity
  private matrix = new THREE.Matrix4()
  private quaternion = new THREE.Quaternion()
  private direction = new THREE.Vector3()
  private midpoint = new THREE.Vector3()
  private scale = new THREE.Vector3()
  private a = new THREE.Vector3()
  private b = new THREE.Vector3()
  private axis = new THREE.Vector3(0, 0, 1)

  constructor(private heightAt: (x: number, z: number) => number, private pathCenter: (z: number) => number, private config: SceneConfig) {
    this.rails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.railMaterial, this.segments * 4)
    this.posts = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.postMaterial, this.segments * 2)
    this.rails.castShadow = this.posts.castShadow = true
    this.rails.receiveShadow = this.posts.receiveShadow = true
    this.rails.frustumCulled = this.posts.frustumCulled = false
    this.group.add(this.rails, this.posts)
    this.setScene(config)
  }

  setScene(config: SceneConfig) {
    this.config = config
    const colors: Record<SceneConfig['kind'], [string, string]> = {
      dawn: ['#72868b', '#53676e'], forest: ['#4f5c50', '#38483f'],
      glacier: ['#72c4ce', '#3e8394'], village: ['#936747', '#604735'],
      canyon: ['#855855', '#533f43'], city: ['#4a9da5', '#354257'],
    }
    this.railMaterial.color.set(colors[config.kind][0])
    this.postMaterial.color.set(colors[config.kind][1])
    const luminous = config.kind === 'city' || config.kind === 'glacier'
    this.railMaterial.emissive.set(luminous ? config.colors.accent : '#000000')
    this.railMaterial.emissiveIntensity = config.kind === 'city' ? 0.48 : luminous ? 0.12 : 0
    this.railMaterial.metalness = luminous ? 0.42 : 0.06
    this.postMaterial.metalness = luminous ? 0.32 : 0.02
    this.lastZ = Infinity
  }

  private setRail(index: number, height: number) {
    this.direction.subVectors(this.b, this.a)
    const length = this.direction.length()
    this.midpoint.addVectors(this.a, this.b).multiplyScalar(0.5)
    this.midpoint.y += height
    this.quaternion.setFromUnitVectors(this.axis, this.direction.normalize())
    this.scale.set(0.105, 0.105, length)
    this.matrix.compose(this.midpoint, this.quaternion, this.scale)
    this.rails.setMatrixAt(index, this.matrix)
  }

  update(playerZ: number, force = false) {
    if (!force && Math.abs(playerZ - this.lastZ) < 1.8) return
    this.lastZ = playerZ
    const boundary = this.config.terrain.pathWidth + 1.4
    let railIndex = 0
    let postIndex = 0
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1
      for (let i = 0; i < this.segments; i++) {
        const zA = playerZ + 25 - i * 5.8
        const zB = zA - 5.8
        const xA = this.pathCenter(zA) + sign * boundary
        const xB = this.pathCenter(zB) + sign * boundary
        const yA = this.heightAt(xA, zA)
        const yB = this.heightAt(xB, zB)
        this.a.set(xA, yA, zA)
        this.b.set(xB, yB, zB)
        this.setRail(railIndex++, 0.52)
        this.setRail(railIndex++, 1.02)
        this.midpoint.set(xA, yA + 0.61, zA)
        this.quaternion.identity()
        this.scale.set(0.17, 1.22, 0.17)
        this.matrix.compose(this.midpoint, this.quaternion, this.scale)
        this.posts.setMatrixAt(postIndex++, this.matrix)
      }
    }
    this.rails.instanceMatrix.needsUpdate = true
    this.posts.instanceMatrix.needsUpdate = true
  }

  dispose() {
    this.rails.geometry.dispose()
    this.posts.geometry.dispose()
    this.railMaterial.dispose()
    this.postMaterial.dispose()
  }
}
