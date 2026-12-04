import type { GameMode } from './scenes'

export const PHYSICS_VERSION = '2026-12-04.v1'

export interface RunSetup {
  seed: number
  startZ: number
  startLane: number
  challengeId: string | null
  physicsVersion: string
}

export interface RunConfig extends RunSetup {
  clientRunId: string
  sceneId: string
  mode: GameMode
  startedAt: string
}

export interface RunResult {
  finishedAt: string
  durationMs: number
  distance: number
  score: number
  gates: number
  result: 'gameover' | 'victory'
}

export function createRandomRunSetup(runSerial: number): RunSetup {
  const values = new Uint32Array(3)
  crypto.getRandomValues(values)
  return {
    seed: (values[1] ^ Math.imul(runSerial, 0x9e3779b9)) >>> 0,
    startZ: -(values[0] % 181),
    startLane: ((values[2] / 4294967296) - 0.5) * 0.44,
    challengeId: null,
    physicsVersion: PHYSICS_VERSION,
  }
}
