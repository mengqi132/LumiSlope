import type { GameMode, SceneConfig } from './scenes'
import { storage } from './storage'

/** Generative score and wind ambience. No third-party recordings are bundled. */
export class AudioSystem {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private musicBus: GainNode | null = null
  private ambienceBus: GainNode | null = null
  private windFilter: BiquadFilterNode | null = null
  private timer = 0
  private nextNoteTime = 0
  private step = 0
  private scene: SceneConfig | null = null
  private mode: GameMode = 'endless'
  private disposed = false
  private volume = storage.get('lumi.volume', 0.65)
  muted = storage.get('lumi.muted', false)

  private readonly unlock = () => {
    this.start()
    this.detachUnlock()
  }

  constructor() {
    window.addEventListener('pointerdown', this.unlock)
    window.addEventListener('keydown', this.unlock)
  }

  private detachUnlock() {
    window.removeEventListener('pointerdown', this.unlock)
    window.removeEventListener('keydown', this.unlock)
  }

  private ensureContext() {
    if (this.disposed) return null
    if (!this.ctx) {
      const Context = window.AudioContext
      this.ctx = new Context()
      this.master = this.ctx.createGain()
      this.musicBus = this.ctx.createGain()
      this.ambienceBus = this.ctx.createGain()
      this.master.gain.value = this.muted ? 0 : 0.72
      this.musicBus.gain.value = this.volume
      this.ambienceBus.gain.value = 0.32
      this.musicBus.connect(this.master)
      this.ambienceBus.connect(this.master)
      this.master.connect(this.ctx.destination)
      this.createWind()
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  private createWind() {
    const ctx = this.ctx
    if (!ctx || !this.ambienceBus) return
    const length = ctx.sampleRate * 3
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let seed = 918273
    let previous = 0
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const white = seed / 4294967296 * 2 - 1
      previous = previous * 0.985 + white * 0.015
      data[i] = previous * 2.4
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    this.windFilter = ctx.createBiquadFilter()
    this.windFilter.type = 'lowpass'
    this.windFilter.frequency.value = 680
    this.windFilter.Q.value = 0.6
    source.connect(this.windFilter).connect(this.ambienceBus)
    source.start()
  }

  start() {
    const ctx = this.ensureContext()
    if (!ctx || this.timer) return
    this.nextNoteTime = ctx.currentTime + 0.08
    this.step = 0
    this.timer = window.setInterval(() => this.schedule(), 180)
    this.schedule()
  }

  setScene(scene: SceneConfig) {
    this.scene = scene
    if (this.windFilter && this.ctx) {
      this.windFilter.frequency.setTargetAtTime(380 + scene.audio.brightness * 920, this.ctx.currentTime, 0.8)
    }
  }

  setMode(mode: GameMode) { this.mode = mode }

  setVolume(value: number) {
    this.volume = Math.max(0, Math.min(1, value))
    storage.set('lumi.volume', this.volume)
    if (this.musicBus && this.ctx) this.musicBus.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05)
  }

  getVolume() { return this.volume }

  toggleMute() {
    this.muted = !this.muted
    storage.set('lumi.muted', this.muted)
    if (!this.muted) {
      if (this.ctx) {
        this.nextNoteTime = this.ctx.currentTime + 0.08
        this.step = 0
      }
      this.start()
    }
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.04)
    return this.muted
  }

  ui(kind: 'select' | 'start' | 'back' = 'select') {
    if (this.muted || this.disposed) return
    const ctx = this.ensureContext()
    if (!ctx || !this.master) return
    const now = ctx.currentTime
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    const filter = ctx.createBiquadFilter()
    oscillator.type = 'sine'
    const base = kind === 'start' ? 420 : kind === 'back' ? 260 : 520
    oscillator.frequency.setValueAtTime(base, now)
    oscillator.frequency.exponentialRampToValueAtTime(base * (kind === 'back' ? 0.82 : 1.38), now + 0.12)
    filter.type = 'lowpass'
    filter.frequency.value = 1800
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.065, now + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)
    oscillator.connect(filter).connect(gain).connect(this.master)
    oscillator.start(now)
    oscillator.stop(now + 0.2)
    oscillator.onended = () => { oscillator.disconnect(); filter.disconnect(); gain.disconnect() }
  }

  private schedule() {
    const ctx = this.ctx
    const scene = this.scene
    if (!ctx || !scene || this.muted) return
    const tempo = scene.audio.tempo * (this.mode === 'challenge' ? 1.08 : 1)
    const beat = 60 / tempo
    if (this.nextNoteTime < ctx.currentTime - 0.2) this.nextNoteTime = ctx.currentTime + 0.08
    while (this.nextNoteTime < ctx.currentTime + 0.65) {
      if (this.step % 8 === 0) this.schedulePad(this.nextNoteTime, beat * 8.4)
      if (this.step % 2 === 0) this.schedulePluck(this.nextNoteTime, beat * 1.8)
      if (scene.kind === 'city' && this.step % 2 === 1) this.schedulePulse(this.nextNoteTime)
      this.nextNoteTime += beat
      this.step = (this.step + 1) % 64
    }
  }

  private frequency(degree: number, octave = 1) {
    const scene = this.scene!
    const scale = scene.audio.scale
    const wrapped = ((degree % scale.length) + scale.length) % scale.length
    const octaveOffset = Math.floor(degree / scale.length) * 12
    return scene.audio.root * Math.pow(2, (scale[wrapped] + octaveOffset) / 12) * octave
  }

  private schedulePad(time: number, duration: number) {
    const ctx = this.ctx
    if (!ctx || !this.musicBus || !this.scene) return
    const chordShift = (Math.floor(this.step / 8) % 4) * 2
    for (const degree of [0, 2, 4]) {
      const oscillator = ctx.createOscillator()
      const gain = ctx.createGain()
      const filter = ctx.createBiquadFilter()
      oscillator.type = degree === 0 ? 'sine' : 'triangle'
      oscillator.frequency.value = this.frequency(degree + chordShift, 1)
      oscillator.detune.value = degree * 3 - 3
      filter.type = 'lowpass'
      filter.frequency.value = 420 + this.scene.audio.brightness * 1100
      gain.gain.setValueAtTime(0.0001, time)
      gain.gain.exponentialRampToValueAtTime(degree === 0 ? 0.032 : 0.018, time + 1.2)
      gain.gain.setValueAtTime(degree === 0 ? 0.032 : 0.018, time + duration - 1.8)
      gain.gain.exponentialRampToValueAtTime(0.0001, time + duration)
      oscillator.connect(filter).connect(gain).connect(this.musicBus)
      oscillator.start(time)
      oscillator.stop(time + duration + 0.05)
      oscillator.onended = () => { oscillator.disconnect(); filter.disconnect(); gain.disconnect() }
    }
  }

  private schedulePluck(time: number, duration: number) {
    const ctx = this.ctx
    if (!ctx || !this.musicBus || !this.scene) return
    const pattern = [0, 2, 4, 3, 1, 2, 0, 3, 4, 2, 1, 3, 0, 2, 4, 1]
    const degree = pattern[(this.step / 2 + Math.floor(this.step / 16) * 3) % pattern.length]
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    const delay = ctx.createDelay(1)
    const echo = ctx.createGain()
    oscillator.type = this.scene.kind === 'village' ? 'triangle' : 'sine'
    oscillator.frequency.value = this.frequency(degree, 2)
    gain.gain.setValueAtTime(0.0001, time)
    gain.gain.exponentialRampToValueAtTime(0.035, time + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration)
    delay.delayTime.value = 0.27
    echo.gain.value = 0.16
    oscillator.connect(gain).connect(this.musicBus)
    gain.connect(delay).connect(echo).connect(this.musicBus)
    oscillator.start(time)
    oscillator.stop(time + duration + 0.05)
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); delay.disconnect(); echo.disconnect() }
  }

  private schedulePulse(time: number) {
    const ctx = this.ctx
    if (!ctx || !this.musicBus) return
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(70, time)
    oscillator.frequency.exponentialRampToValueAtTime(38, time + 0.15)
    gain.gain.setValueAtTime(0.045, time)
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.2)
    oscillator.connect(gain).connect(this.musicBus)
    oscillator.start(time)
    oscillator.stop(time + 0.22)
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
  }

  update(speed: number, playing: boolean) {
    if (!this.ctx || !this.windFilter || !this.ambienceBus) return
    const now = this.ctx.currentTime
    this.windFilter.frequency.setTargetAtTime(380 + speed * 34 + (this.scene?.audio.brightness ?? 0.4) * 500, now, 0.18)
    this.ambienceBus.gain.setTargetAtTime(playing ? 0.12 + speed / 110 : 0.16, now, 0.25)
  }

  effect(kind: 'jump' | 'land' | 'gate' | 'near' | 'crash') {
    if (this.muted || this.disposed) return
    const ctx = this.ensureContext()
    if (!ctx || !this.master) return
    const now = ctx.currentTime
    const gain = ctx.createGain()
    gain.connect(this.master)
    if (kind === 'gate' || kind === 'near') {
      const oscillator = ctx.createOscillator()
      oscillator.type = 'sine'
      const base = kind === 'gate' ? 660 : 880
      oscillator.frequency.setValueAtTime(base, now)
      oscillator.frequency.exponentialRampToValueAtTime(base * 1.5, now + 0.16)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(0.075, now + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28)
      oscillator.connect(gain)
      oscillator.start(now)
      oscillator.stop(now + 0.3)
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
      return
    }
    const length = Math.floor(ctx.sampleRate * (kind === 'crash' ? 0.65 : 0.28))
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 1.7)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const filter = ctx.createBiquadFilter()
    filter.type = kind === 'crash' ? 'lowpass' : 'bandpass'
    filter.frequency.value = kind === 'jump' ? 1500 : kind === 'land' ? 720 : 280
    gain.gain.setValueAtTime(kind === 'crash' ? 0.22 : 0.1, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'crash' ? 0.65 : 0.28))
    source.connect(filter).connect(gain)
    source.start(now)
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.detachUnlock()
    window.clearInterval(this.timer)
    const ctx = this.ctx
    this.ctx = null
    if (ctx && ctx.state !== 'closed') void ctx.close()
  }
}
