import * as THREE from 'three'
import { GameLoop } from './engine'
import { LumiWorld, type CameraMode, type WorldView } from './environment'
import { AudioSystem } from './audio'
import { AssetRegistry } from './assets'
import { getScene, type GameMode, type Quality } from './scenes'

interface GameCallbacks {
  onReady?: () => void
  onError?: (message: string) => void
}

interface Session {
  world: LumiWorld
  audio: AudioSystem
  assets: AssetRegistry
  dispose: () => void
}

declare global {
  interface Window {
    __gameProbe?: () => { x: number; y: number; z: number }
    __GAME_READY__?: boolean
    __LUMI_STATS__?: () => ReturnType<LumiWorld['getStats']>
  }
}

let session: Session | null = null

export function startGame(canvas: HTMLCanvasElement, callbacks: GameCallbacks = {}) {
  stopGame()
  window.__GAME_READY__ = false
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.setPixelRatio(Math.min(devicePixelRatio, window.innerWidth < 900 ? 1.35 : 1.75))

  const world = new LumiWorld(renderer, canvas, getScene(0))
  const audio = new AudioSystem()
  const assets = new AssetRegistry(world.assetRoot)
  world.setQuality('auto')

  const manifestUrl = `${import.meta.env.BASE_URL}assets/manifest.json`
  assets.loadManifest(manifestUrl)
    .then(() => {
      if (session?.assets === assets) return assets.setScene(world.getStats().scene)
    })
    .catch((error) => callbacks.onError?.(`资产清单读取失败：${String(error)}`))

  const onContextLost = (event: Event) => {
    event.preventDefault()
    callbacks.onError?.('图形上下文已暂停，请重新载入场景。')
  }
  canvas.addEventListener('webglcontextlost', onContextLost)

  let readySent = false
  const loop = new GameLoop({
    update: (dt) => world.update(dt),
    render: () => {
      world.render()
      if (!readySent) {
        readySent = true
        window.__GAME_READY__ = true
        callbacks.onReady?.()
      }
    },
  })
  loop.start()

  window.__gameProbe = () => world.getProbe()
  window.__LUMI_STATS__ = () => world.getStats()

  session = {
    world,
    audio,
    assets,
    dispose: () => {
      loop.stop()
      canvas.removeEventListener('webglcontextlost', onContextLost)
      assets.dispose()
      world.dispose()
      audio.dispose()
      renderer.dispose()
      delete window.__gameProbe
      delete window.__LUMI_STATS__
      window.__GAME_READY__ = false
    },
  }
}

export function stopGame() {
  session?.dispose()
  session = null
}

export const gameControls = {
  setScene(index: number) {
    if (!session) return
    const config = getScene(index)
    session.world.setScene(config)
    session.audio.setScene(config)
    void session.assets.setScene(config.id).catch(() => { /* individual missing models remain non-fatal during asset production */ })
  },
  setMode(mode: GameMode) { session?.audio.setMode(mode) },
  setView(view: WorldView) { session?.world.setView(view) },
  setCameraMode(mode: CameraMode) { session?.world.setCameraMode(mode) },
  setPaused(paused: boolean) { session?.world.setPaused(paused) },
  setQuality(quality: Quality) { session?.world.setQuality(quality) },
  setReducedMotion(reduced: boolean) { session?.world.setReducedMotion(reduced) },
  setSnowEnabled(enabled: boolean) { session?.world.setSnowEnabled(enabled) },
  setVolume(volume: number) { session?.audio.setVolume(volume) },
  getVolume() { return session?.audio.getVolume() ?? 0.65 },
  toggleMute() { return session?.audio.toggleMute() ?? false },
  getMuted() { return session?.audio.muted ?? false },
  uiSound(kind: 'select' | 'start' | 'back' = 'select') { session?.audio.ui(kind) },
  startAudio() { session?.audio.start() },
}
