import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer'

export const ASSET_IDS = ['skier', 'pine', 'rocks', 'log', 'ramp', 'gate', 'ice-arch', 'rock-arch', 'bridge', 'chalet', 'tower', 'hvac'] as const
export type AssetId = typeof ASSET_IDS[number]

interface AssetSpec {
  height: number
  yaw?: number
  upright?: boolean
  roughness?: number
}

/** Authored Tripo/Blender models are normalized once, then instanced with shared GPU data. */
const SPECS: Record<AssetId, AssetSpec> = {
  skier: { height: 1.76, yaw: -Math.PI / 2, roughness: 0.64 },
  pine: { height: 10, roughness: 0.9 },
  rocks: { height: 2.2, roughness: 0.88 },
  log: { height: 1.15, yaw: Math.PI / 2, roughness: 0.92 },
  ramp: { height: 1.65, roughness: 0.82 },
  gate: { height: 6.4, yaw: Math.PI / 2, roughness: 0.62 },
  'ice-arch': { height: 9.5, yaw: Math.PI / 2, roughness: 0.28 },
  'rock-arch': { height: 10.5, yaw: Math.PI / 2, roughness: 0.86 },
  bridge: { height: 2.5, yaw: Math.PI / 2, roughness: 0.8 },
  chalet: { height: 8.6, roughness: 0.82 },
  tower: { height: 46, roughness: 0.48 },
  hvac: { height: 2.5, roughness: 0.56 },
}

export class AssetLibrary {
  private loader = new GLTFLoader()
  private prototypes = new Map<AssetId, THREE.Group>()
  private loaded = false

  constructor() {
    this.loader.setMeshoptDecoder(MeshoptDecoder)
  }

  async load(onProgress?: (loaded: number, total: number) => void) {
    if (this.loaded) return
    let completed = 0
    const base = import.meta.env.BASE_URL
    const results = await Promise.all(ASSET_IDS.map(async (id) => {
      const gltf = await this.loader.loadAsync(`${base}assets/models/${id}.glb`)
      completed += 1
      onProgress?.(completed, ASSET_IDS.length)
      return [id, this.normalize(id, gltf.scene)] as const
    }))
    for (const [id, model] of results) this.prototypes.set(id, model)
    this.loaded = true
  }

  private normalize(id: AssetId, source: THREE.Group) {
    const spec = SPECS[id]
    const oriented = new THREE.Group()
    if (spec.upright) {
      const lying = new THREE.Group()
      lying.rotation.x = -Math.PI / 2
      lying.add(source)
      oriented.add(lying)
    } else oriented.add(source)
    oriented.rotation.y = spec.yaw ?? 0
    oriented.updateMatrixWorld(true)
    const initial = new THREE.Box3().setFromObject(oriented)
    const size = initial.getSize(new THREE.Vector3())
    const scale = spec.height / Math.max(0.001, size.y)
    oriented.scale.setScalar(scale)
    oriented.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(oriented)
    const center = box.getCenter(new THREE.Vector3())
    oriented.position.set(-center.x, -box.min.y, -center.z)

    const root = new THREE.Group()
    root.name = `asset-${id}`
    root.add(oriented)
    root.userData.assetId = id
    root.userData.size = size.multiplyScalar(scale).toArray()
    oriented.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      object.castShadow = true
      object.receiveShadow = true
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      for (const material of materials) {
        if (!(material instanceof THREE.MeshStandardMaterial)) continue
        material.roughness = spec.roughness ?? material.roughness
        material.metalness = Math.min(material.metalness, id === 'tower' || id === 'hvac' ? 0.45 : 0.08)
        material.envMapIntensity = id === 'ice-arch' ? 1.15 : 0.7
        if (material.map) material.map.anisotropy = 8
        if (id === 'ice-arch') material.color.lerp(new THREE.Color('#a6e6ee'), 0.12)
        if ((id === 'tower' || id === 'chalet') && material.map) {
          material.emissiveMap = material.map
          material.emissive.set(id === 'tower' ? '#8aa7ff' : '#ffb56e')
          material.emissiveIntensity = id === 'tower' ? 0.32 : 0.42
        }
      }
    })
    return root
  }

  create(id: AssetId) {
    const prototype = this.prototypes.get(id)
    if (!prototype) throw new Error(`Asset not loaded: ${id}`)
    return prototype.clone(true)
  }

  getSize(id: AssetId) {
    const values = this.prototypes.get(id)?.userData.size as number[] | undefined
    return values ? new THREE.Vector3().fromArray(values) : new THREE.Vector3(1, 1, 1)
  }

  dispose() {
    for (const root of this.prototypes.values()) {
      root.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return
        object.geometry.dispose()
        const materials = Array.isArray(object.material) ? object.material : [object.material]
        for (const material of materials) {
          for (const value of Object.values(material)) {
            if (value instanceof THREE.Texture) value.dispose()
          }
          material.dispose()
        }
      })
    }
    this.prototypes.clear()
  }
}
