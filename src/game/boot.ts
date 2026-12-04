import * as THREE from 'three'
import { GameLoop } from './engine'
import { LumiWorld, type CameraView, type HudSnapshot, type SoundEvent, type WorldState } from './environment'
import { AudioSystem } from './audio'
import { AssetLibrary } from './assets'
import { getScene, type GameMode, type Quality } from './scenes'
import type { TouchControl } from './input'
import type { RunConfig, RunResult, RunSetup } from './runs'

interface GameCallbacks {
  onReady?: () => void
  onError?: (message: string) => void
  onProgress?: (loaded: number, total: number) => void
  onState?: (state: WorldState) => void
  onHud?: (snapshot: HudSnapshot) => void
  onRunStart?: (config: RunConfig) => void
  onRunFinish?: (config: RunConfig, result: RunResult) => void
}

interface Session {
  world: LumiWorld
  audio: AudioSystem
  assets: AssetLibrary
  dispose: () => void
}

declare global {
  interface Window {
    __gameProbe?: () => ReturnType<LumiWorld['getProbe']>
    __GAME_READY__?: boolean
    __LUMI_STATS__?: () => ReturnType<LumiWorld['getStats']>
    __LUMI_VERIFY__?: {
      finish: (victory: boolean) => void
      nearestObstacle: () => { x: number; z: number; kind: string } | null
      approachObstacle: () => boolean
      approachHurdle: (jump?: boolean) => { x: number; z: number } | false
      warp: (distance: number) => void
    }
  }
}

let session: Session | null = null
let selectedScene = 0
let selectedMode: GameMode = 'endless'
let selectedSetup: RunSetup | null = null
let generation = 0

export function startGame(canvas: HTMLCanvasElement, callbacks: GameCallbacks = {}) {
  stopGame()
  const token = ++generation
  window.__GAME_READY__ = false
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.info.autoReset = false

  const audio = new AudioSystem()
  const assets = new AssetLibrary()
  const config = getScene(selectedScene)
  audio.setScene(config)
  audio.setMode(selectedMode)

  const onContextLost = (event: Event) => {
    event.preventDefault()
    callbacks.onError?.('图形上下文已暂停，请重新载入雪境。')
  }
  canvas.addEventListener('webglcontextlost', onContextLost)

  void assets.load(callbacks.onProgress).then(() => {
    if (token !== generation) {
      assets.dispose()
      return
    }
    const world = new LumiWorld(renderer, canvas, getScene(selectedScene), assets, {
      onState: callbacks.onState,
      onHud: callbacks.onHud,
      onSound: (sound: SoundEvent) => audio.effect(sound),
      onRunStart: callbacks.onRunStart,
      onRunFinish: callbacks.onRunFinish,
    })
    world.setQuality('auto')
    let readySent = false
    let lastRender = performance.now()
    const loop = new GameLoop({
      update: () => world.update(GameLoop.STEP),
      render: () => {
        const now = performance.now()
        // Resize before drawing: adapting after render would clear the canvas and expose a blank frame.
        world.recordFrame(Math.min(0.25, (now - lastRender) / 1000))
        lastRender = now
        renderer.info.reset()
        world.render()
        audio.update(world.rider.speed, world.getProbe().state === 'playing')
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
    if (new URLSearchParams(location.search).get('verify') === '1') {
      window.__LUMI_VERIFY__ = {
        finish: (victory) => world.verifyFinish(victory),
        nearestObstacle: () => world.verifyNearObstacle(),
        approachObstacle: () => world.verifyApproachObstacle(),
        approachHurdle: (jump) => world.verifyApproachHurdle(jump),
        warp: (distance) => world.verifyWarp(distance),
      }
    }
    session = {
      world, audio, assets,
      dispose: () => {
        loop.stop()
        canvas.removeEventListener('webglcontextlost', onContextLost)
        world.dispose()
        assets.dispose()
        audio.dispose()
        renderer.dispose()
        delete window.__gameProbe
        delete window.__LUMI_STATS__
        delete window.__LUMI_VERIFY__
        window.__GAME_READY__ = false
      },
    }
  }).catch((error) => {
    if (token === generation) callbacks.onError?.(`雪境载入失败：${error instanceof Error ? error.message : String(error)}`)
  })
}

export function stopGame() {
  generation++
  session?.dispose()
  session = null
}

export const gameControls = {
  setScene(index: number) {
    selectedScene = index
    if (!session) return
    const config = getScene(index)
    session.world.setScene(config)
    session.audio.setScene(config)
  },
  setMode(mode: GameMode) {
    selectedMode = mode
    session?.audio.setMode(mode)
  },
  start(mode: GameMode = selectedMode, setup: RunSetup | null = null) {
    selectedMode = mode
    selectedSetup = setup
    session?.audio.setMode(mode)
    session?.world.start(mode, setup)
  },
  restart() { session?.world.start(selectedMode, selectedSetup) },
  returnToMenu() { session?.world.returnToMenu() },
  setPaused(paused: boolean) { session?.world.setPaused(paused) },
  setQuality(quality: Quality) { session?.world.setQuality(quality) },
  setReducedMotion(reduced: boolean) { session?.world.setReducedMotion(reduced) },
  setSnowEnabled(enabled: boolean) { session?.world.setSnowEnabled(enabled) },
  setCloudBest(distance: number) { session?.world.setCloudBest(distance) },
  setTouch(control: TouchControl, active: boolean) { session?.world.setTouch(control, active) },
  touchJump() { session?.world.touchJump() },
  setCameraView(view: CameraView) { session?.world.setCameraView(view) },
  setVolume(volume: number) { session?.audio.setVolume(volume) },
  getVolume() { return session?.audio.getVolume() ?? 0.65 },
  toggleMute() { return session?.audio.toggleMute() ?? false },
  getMuted() { return session?.audio.muted ?? false },
  uiSound(kind: 'select' | 'start' | 'back' = 'select') { session?.audio.ui(kind) },
  startAudio() { session?.audio.start() },
}
