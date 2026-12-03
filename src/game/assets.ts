import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js'

export interface AssetSlot {
  id: string
  asset: string
  scene: string
  position: [number, number, number]
  rotation?: [number, number, number]
  scale?: number | [number, number, number]
  collision?: 'box' | 'capsule' | 'convex' | 'none'
  role?: 'player' | 'obstacle' | 'landmark' | 'set-dressing'
}

interface AssetManifest {
  version: number
  assets: Record<string, string>
  slots: AssetSlot[]
}

/**
 * Future-facing GLB registry. The preview ships an empty manifest, so there are no
 * speculative model requests. Once the authored models arrive, add their URLs and
 * placements to public/assets/manifest.json; the terrain and UI do not change.
 */
export class AssetRegistry {
  private loader = new GLTFLoader()
  private cache = new Map<string, Promise<THREE.Group>>()
  private manifest: AssetManifest = { version: 1, assets: {}, slots: [] }
  private installed = new THREE.Group()
  private loadedScene = ''

  constructor(private root: THREE.Group) {
    this.root.add(this.installed)
  }

  async loadManifest(url: string) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Asset manifest: ${response.status}`)
    const manifest = await response.json() as AssetManifest
    if (manifest.version !== 1 || !manifest.assets || !Array.isArray(manifest.slots)) {
      throw new Error('Asset manifest format is not supported')
    }
    this.manifest = manifest
    this.loadedScene = ''
  }

  async setScene(sceneId: string) {
    if (this.loadedScene === sceneId) return
    this.loadedScene = sceneId
    this.installed.clear()
    const slots = this.manifest.slots.filter((slot) => slot.scene === sceneId)
    await Promise.all(slots.map(async (slot) => {
      const url = this.manifest.assets[slot.asset]
      if (!url) return
      const source = await this.loadModel(url)
      const instance = cloneSkeleton(source)
      const placement = new THREE.Group()
      placement.name = slot.id
      placement.userData = { asset: slot.asset, collision: slot.collision ?? 'none', role: slot.role ?? 'set-dressing' }
      placement.add(instance)
      placement.position.fromArray(slot.position)
      if (slot.rotation) placement.rotation.set(...slot.rotation)
      if (typeof slot.scale === 'number') placement.scale.setScalar(slot.scale)
      else if (slot.scale) placement.scale.fromArray(slot.scale)
      this.installed.add(placement)
    }))
  }

  private loadModel(url: string): Promise<THREE.Group> {
    if (!this.cache.has(url)) {
      this.cache.set(url, this.loader.loadAsync(url).then((gltf) => gltf.scene))
    }
    return this.cache.get(url)!
  }

  dispose() {
    this.installed.clear()
    this.root.remove(this.installed)
    this.cache.clear()
  }
}
