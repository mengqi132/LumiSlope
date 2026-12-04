const KEYMAP: Record<string, [axis: 'moveX' | 'moveZ', dir: 1 | -1]> = {
  KeyW: ['moveZ', 1], ArrowUp: ['moveZ', 1],
  KeyS: ['moveZ', -1], ArrowDown: ['moveZ', -1],
  KeyA: ['moveX', -1], ArrowLeft: ['moveX', -1],
  KeyD: ['moveX', 1], ArrowRight: ['moveX', 1],
}

export type TouchControl = 'left' | 'right' | 'tuck' | 'brake'

/** Keyboard, held touch buttons, and direct horizontal/vertical swipe steering. */
export class Input {
  moveX = 0
  moveZ = 0
  readonly actions = new Set<string>()
  private held = new Set<string>()
  private virtual = new Set<TouchControl>()
  private unsubscribe: Array<() => void> = []
  private gesturePointer: number | null = null
  private gestureStartX = 0
  private gestureStartY = 0
  private gestureX = 0
  private gestureZ = 0

  constructor(private target: HTMLElement) {
    const on = <T extends Event>(el: Window | Document | HTMLElement, type: string, fn: (event: T) => void, options?: AddEventListenerOptions) => {
      const handler = fn as EventListener
      el.addEventListener(type, handler, options)
      this.unsubscribe.push(() => el.removeEventListener(type, handler, options))
    }
    on<KeyboardEvent>(window, 'keydown', (event) => {
      if (KEYMAP[event.code] || event.code === 'Space') event.preventDefault()
      if (event.repeat) return
      if (KEYMAP[event.code]) this.held.add(event.code)
      this.actions.add(event.code)
      this.recomputeAxes()
    })
    on<KeyboardEvent>(window, 'keyup', (event) => {
      this.held.delete(event.code)
      this.recomputeAxes()
    })
    on<PointerEvent>(target, 'pointerdown', (event) => {
      if (event.pointerType !== 'touch' || this.gesturePointer !== null) return
      event.preventDefault()
      this.gesturePointer = event.pointerId
      this.gestureStartX = event.clientX
      this.gestureStartY = event.clientY
      this.gestureX = this.gestureZ = 0
      target.setPointerCapture(event.pointerId)
    })
    on<PointerEvent>(target, 'pointermove', (event) => {
      if (event.pointerId !== this.gesturePointer) return
      event.preventDefault()
      this.gestureX = Math.max(-1, Math.min(1, (event.clientX - this.gestureStartX) / 72))
      this.gestureZ = Math.max(-1, Math.min(1, (this.gestureStartY - event.clientY) / 95))
      this.recomputeAxes()
    })
    const endGesture = (event: PointerEvent) => {
      if (event.pointerId !== this.gesturePointer) return
      this.resetGesture()
    }
    on<PointerEvent>(target, 'pointerup', endGesture)
    on<PointerEvent>(target, 'pointercancel', endGesture)
    on(window, 'blur', () => this.resetAll())
    on(document, 'visibilitychange', () => { if (document.hidden) this.resetAll() })
    on<TouchEvent>(target, 'touchmove', (event) => event.preventDefault(), { passive: false })
  }

  setVirtual(control: TouchControl, active: boolean) {
    if (active) this.virtual.add(control)
    else this.virtual.delete(control)
    this.recomputeAxes()
  }

  jump() { this.actions.add('Space') }

  consumeAction(code: string) {
    const has = this.actions.has(code)
    if (has) this.actions.delete(code)
    return has
  }

  clearActions() { this.actions.clear() }

  private recomputeAxes() {
    let x = this.gestureX
    let z = this.gestureZ
    for (const code of this.held) {
      const mapping = KEYMAP[code]
      if (!mapping) continue
      if (mapping[0] === 'moveX') x += mapping[1]
      else z += mapping[1]
    }
    if (this.virtual.has('left')) x -= 1
    if (this.virtual.has('right')) x += 1
    if (this.virtual.has('tuck')) z += 1
    if (this.virtual.has('brake')) z -= 1
    this.moveX = Math.max(-1, Math.min(1, x))
    this.moveZ = Math.max(-1, Math.min(1, z))
  }

  private resetGesture() {
    this.gesturePointer = null
    this.gestureX = this.gestureZ = 0
    this.recomputeAxes()
  }

  private resetAll() {
    this.held.clear()
    this.virtual.clear()
    this.actions.clear()
    this.resetGesture()
    this.recomputeAxes()
  }

  dispose() {
    for (const off of this.unsubscribe) off()
    this.unsubscribe.length = 0
    this.resetAll()
  }
}
