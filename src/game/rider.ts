import * as THREE from 'three'
import type { AssetLibrary } from './assets'
import type { Input } from './input'

export interface RiderEvents {
  jumped: boolean
  landed: boolean
  airtime: number
  carving: boolean
  braking: boolean
  deepPowder: boolean
}

export class Rider {
  readonly root = new THREE.Group()
  readonly tilt = new THREE.Group()
  x = 0
  z = 0
  groundY = 0
  air = 0
  speed = 0
  steer = 0
  verticalSpeed = 0
  distance = 0
  airtime = 0
  crashed = false
  private visual: THREE.Group
  private trick = 0
  private landingSquash = 0
  private events: RiderEvents = { jumped: false, landed: false, airtime: 0, carving: false, braking: false, deepPowder: false }

  constructor(assets: AssetLibrary, private heightAt: (x: number, z: number) => number) {
    this.visual = assets.create('skier')
    this.tilt.add(this.visual)
    this.root.add(this.tilt)
    this.root.name = 'player-rider'
  }

  reset(x: number, z: number) {
    this.x = x
    this.z = z
    this.groundY = this.heightAt(x, z)
    this.air = 0
    this.speed = 14
    this.steer = 0
    this.verticalSpeed = 0
    this.distance = 0
    this.airtime = 0
    this.crashed = false
    this.trick = 0
    this.landingSquash = 0
    this.root.rotation.set(0, 0, 0)
    this.tilt.rotation.set(0, 0, 0)
    this.tilt.scale.set(1, 1, 1)
    this.syncVisual(0, 0)
  }

  update(dt: number, input: Input, slope: number, pathCenter: number, pathWidth: number, difficulty: number) {
    const e = this.events
    e.jumped = false
    e.landed = false
    e.airtime = 0
    e.carving = Math.abs(input.moveX) > 0.08
    e.braking = input.moveZ < -0.1
    e.deepPowder = false
    if (this.crashed) return e

    this.steer = THREE.MathUtils.damp(this.steer, input.moveX, 8, dt)
    const baseTarget = Math.min(31, 22 + this.distance / 850 + difficulty * 0.45)
    let targetSpeed = baseTarget + Math.max(0, input.moveZ) * 7 + input.moveZ * 1.5
    if (e.braking) targetSpeed = 9
    const lateral = Math.abs(this.x - pathCenter)
    if (lateral > pathWidth * 0.95) {
      targetSpeed *= 0.9
      e.deepPowder = true
    }
    const acceleration = targetSpeed > this.speed ? 2.8 : e.braking ? 8.5 : 3.5
    this.speed = THREE.MathUtils.damp(this.speed, targetSpeed, acceleration / Math.max(6, Math.abs(targetSpeed - this.speed)), dt)

    const grounded = this.air <= 0.001
    if (grounded && input.consumeAction('Space')) {
      this.verticalSpeed = 9.4 + this.speed * 0.045
      this.air = 0.015
      this.airtime = 0
      e.jumped = true
    }
    if (this.air > 0) {
      this.verticalSpeed -= 18.5 * dt
      this.air += this.verticalSpeed * dt
      this.airtime += dt
      this.trick += this.steer * dt * 1.25
      if (this.air <= 0) {
        this.air = 0
        e.landed = true
        e.airtime = this.airtime
        this.landingSquash = Math.min(1, this.airtime * 0.75 + 0.25)
        this.verticalSpeed = 0
        this.trick = 0
        this.airtime = 0
      }
    }

    const lateralSpeed = (6.8 + this.speed * 0.13) * (this.air > 0 ? 0.58 : 1)
    this.x += this.steer * lateralSpeed * dt
    const limit = pathWidth + 1.05
    const offset = this.x - pathCenter
    const lateralNow = Math.abs(offset)
    const steeringInward = Math.abs(input.moveX) > 0.08 && Math.sign(input.moveX) === -Math.sign(offset)
    if (lateralNow > pathWidth * 0.82 && !steeringInward) {
      const returnAssist = THREE.MathUtils.smoothstep(lateralNow, pathWidth * 0.82, limit) * 3.2
      this.x -= Math.sign(offset) * returnAssist * dt
    }
    if (Math.abs(this.x - pathCenter) > limit) {
      this.x = pathCenter + Math.sign(this.x - pathCenter) * limit
      this.steer *= 0.65
    }
    const previousZ = this.z
    this.z -= this.speed * dt
    this.distance += previousZ - this.z
    this.groundY = this.heightAt(this.x, this.z)
    this.syncVisual(dt, slope)
    return e
  }

  launch(power = 1) {
    if (this.air > 0.05 || this.crashed) return false
    this.verticalSpeed = 9.8 * power + this.speed * 0.045
    this.air = 0.02
    this.airtime = 0
    return true
  }

  crash() {
    this.crashed = true
    this.speed = 0
  }

  updateCrash(dt: number) {
    this.tilt.rotation.z = THREE.MathUtils.damp(this.tilt.rotation.z, 1.18, 5, dt)
    this.root.position.y = THREE.MathUtils.damp(this.root.position.y, this.groundY + 0.08, 6, dt)
  }

  private syncVisual(dt: number, slope: number) {
    this.root.position.set(this.x, this.groundY + this.air + 0.035, this.z)
    this.root.rotation.y = this.steer * 0.26 + this.trick
    const crouch = (this.air > 0 ? 0.055 : Math.abs(this.steer) * 0.04) + this.landingSquash * 0.12
    this.landingSquash = THREE.MathUtils.damp(this.landingSquash, 0, 9, dt)
    this.tilt.rotation.z = THREE.MathUtils.damp(this.tilt.rotation.z, -this.steer * 0.34, 9, dt)
    this.tilt.rotation.x = THREE.MathUtils.damp(this.tilt.rotation.x, -Math.atan(slope) + (this.air > 0 ? -this.verticalSpeed * 0.017 : 0), 8, dt)
    this.tilt.scale.y = THREE.MathUtils.damp(this.tilt.scale.y, 1 - crouch, 12, dt)
  }
}
