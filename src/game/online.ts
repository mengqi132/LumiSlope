import { storage } from './storage'
import type { GameMode } from './scenes'
import type { RunConfig, RunResult } from './runs'

export type ConnectionState = 'disabled' | 'connecting' | 'online' | 'offline'

export interface Player {
  id: string
  nickname: string
  createdAt: string
  updatedAt: string
}

export interface PersonalRecord {
  sceneId: string
  mode: GameMode
  bestDistance: number
  bestScore: number
  bestTimeMs: number | null
  bestRunId: string | null
  verification: 'basic' | 'offline' | null
  updatedAt: string | null
}

export interface PlayerProfile {
  player: Player
  stats: { totalRuns: number; totalDistance: number; victories: number }
  records: PersonalRecord[]
}

export interface Challenge {
  id: string
  period: 'daily' | 'weekly'
  title: string
  sceneId: string
  mode: 'challenge'
  seed: number
  startZ: number
  startLane: number
  targetDistance: number
  baseTimeSec: number
  physicsVersion: string
  startsAt: string
  endsAt: string
}

export interface LeaderboardEntry {
  rank: number
  playerId: string
  nickname: string
  distance: number
  score: number
  durationMs: number
  gates: number
  finishedAt: string
}

export interface Leaderboard {
  sceneId: string
  mode: GameMode
  period: 'all' | 'daily' | 'weekly'
  challengeId: string | null
  entries: LeaderboardEntry[]
  me: LeaderboardEntry | null
}

export interface RunSubmission {
  accepted: boolean
  pending: boolean
  ranked: boolean
  rank: number | null
  personalBest: boolean
  verification: 'basic' | 'offline'
  message: string
}

export interface OnlineSnapshot {
  status: ConnectionState
  player: Player | null
  profile: PlayerProfile | null
  challenges: Challenge[]
  pendingCount: number
  syncing: boolean
  message: string
}

interface OfflineRun { config: RunConfig; result: RunResult; runId?: string }
interface StartOutcome { runId: string | null; networkFailure: boolean }

class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly networkFailure = false) {
    super(message)
  }
}

const API_BASE = String(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')
const EMPTY: OnlineSnapshot = {
  status: API_BASE ? 'offline' : 'disabled', player: null, profile: null,
  challenges: [], pendingCount: 0, syncing: false, message: '',
}

class OnlineService {
  private snapshot: OnlineSnapshot = { ...EMPTY, pendingCount: this.readOutbox().length }
  private listeners = new Set<() => void>()
  private token = storage.get<string>('lumi.online.token', '')
  private outbox = this.readOutbox()
  private starts = new Map<string, Promise<StartOutcome>>()
  private initializing: Promise<void> | null = null
  private syncPromise: Promise<void> | null = null

  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private update(patch: Partial<OnlineSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch }
    this.listeners.forEach((listener) => listener())
  }

  private readOutbox(): OfflineRun[] {
    const value = storage.get<OfflineRun[]>('lumi.online.outbox', [])
    return Array.isArray(value) ? value.filter((item) => item?.config?.clientRunId && item?.result).slice(0, 20) : []
  }

  private saveOutbox() {
    storage.set('lumi.online.outbox', this.outbox)
    this.update({ pendingCount: this.outbox.length })
  }

  private async request<T>(path: string, options: RequestInit = {}, authenticated = true): Promise<T> {
    if (!API_BASE) throw new ApiError(0, 'offline', '未配置在线服务', true)
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 6500)
    const headers = new Headers(options.headers)
    if (options.body) headers.set('Content-Type', 'application/json')
    if (authenticated && this.token) headers.set('Authorization', `Bearer ${this.token}`)
    try {
      const response = await fetch(`${API_BASE}${path}`, { ...options, headers, signal: controller.signal })
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        const detail = data?.error
        throw new ApiError(response.status, detail?.code || 'request_failed', detail?.message || `请求失败（${response.status}）`)
      }
      return data as T
    } catch (error) {
      if (error instanceof ApiError) throw error
      this.update({ status: 'offline', message: '云端暂不可用，已切换为本机滑行' })
      throw new ApiError(0, 'offline', '云端暂不可用', true)
    } finally {
      window.clearTimeout(timeout)
    }
  }

  initialize() {
    if (this.initializing) return this.initializing
    this.initializing = this.refresh()
    return this.initializing
  }

  async refresh() {
    if (!API_BASE) {
      this.update({ status: 'disabled', message: '当前为本机模式' })
      return
    }
    if (navigator.onLine === false) {
      this.update({ status: 'offline', message: '网络已断开，本机模式可继续游玩' })
      return
    }
    this.update({ status: 'connecting', message: '' })
    try {
      let profile: PlayerProfile | null = null
      if (this.token) {
        try { profile = await this.request<PlayerProfile>('/api/v1/players/me') }
        catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401) throw error
          this.token = ''
          storage.remove('lumi.online.token')
        }
      }
      if (!profile) {
        const guest = await this.request<{ player: Player; token: string }>('/api/v1/guests', {
          method: 'POST', body: JSON.stringify({}),
        }, false)
        this.token = guest.token
        storage.set('lumi.online.token', this.token)
        profile = await this.request<PlayerProfile>('/api/v1/players/me')
      }
      const challengeData = await this.request<{ challenges: Challenge[] }>('/api/v1/challenges/current')
      this.update({
        status: 'online', player: profile.player, profile,
        challenges: challengeData.challenges, message: '',
      })
      void this.syncOutbox()
    } catch (error) {
      const message = error instanceof ApiError && !error.networkFailure ? error.message : '云端暂不可用，本机纪录仍会保留'
      this.update({ status: 'offline', message })
    }
  }

  startRun(config: RunConfig) {
    if (this.starts.has(config.clientRunId)) return
    const start = this.prepareRun(config)
    this.starts.set(config.clientRunId, start)
  }

  private async prepareRun(config: RunConfig): Promise<StartOutcome> {
    if (this.snapshot.status === 'connecting' && this.initializing) await this.initializing
    if (this.snapshot.status !== 'online' && API_BASE && navigator.onLine) await this.refresh()
    if (this.snapshot.status !== 'online') return { runId: null, networkFailure: true }
    try {
      const response = await this.request<{ runId: string }>('/api/v1/runs/start', {
        method: 'POST', body: JSON.stringify(config),
      })
      return { runId: response.runId, networkFailure: false }
    } catch (error) {
      if (error instanceof ApiError && !error.networkFailure) {
        this.update({ message: `本局不计入在线榜：${error.message}` })
        return { runId: null, networkFailure: false }
      }
      return { runId: null, networkFailure: true }
    }
  }

  async finishRun(config: RunConfig, result: RunResult): Promise<RunSubmission> {
    if (!API_BASE) {
      return {
        accepted: true, pending: false, ranked: false, rank: null, personalBest: false,
        verification: 'offline', message: '本机纪录已保存 · 当前版本未连接云端',
      }
    }
    if (!this.starts.has(config.clientRunId)) this.startRun(config)
    const start = await this.starts.get(config.clientRunId)!
    if (!start.runId) {
      if (!start.networkFailure) {
        return { accepted: false, pending: false, ranked: false, rank: null, personalBest: false, verification: 'basic', message: '成绩未通过在线校验，本机纪录不受影响' }
      }
      return this.enqueueOffline(config, result)
    }
    try {
      const response = await this.request<{
        accepted: boolean; ranked: boolean; rank: number | null; personalBest: boolean; verification: 'basic'
      }>(`/api/v1/runs/${encodeURIComponent(start.runId)}/finish`, {
        method: 'POST', body: JSON.stringify({ ...result, clientRunId: config.clientRunId }),
      })
      void this.refreshProfile()
      return {
        ...response, pending: false,
        message: response.ranked
          ? `成绩已同步 · 当前第 ${response.rank ?? '—'} 名`
          : '成绩已同步至个人云端纪录',
      }
    } catch (error) {
      if (error instanceof ApiError && !error.networkFailure) {
        return { accepted: false, pending: false, ranked: false, rank: null, personalBest: false, verification: 'basic', message: `成绩未计榜：${error.message}` }
      }
      return this.enqueueOffline(config, result, start.runId)
    }
  }

  private enqueueOffline(config: RunConfig, result: RunResult, runId?: string): RunSubmission {
    if (!this.outbox.some((item) => item.config.clientRunId === config.clientRunId)) {
      this.outbox.unshift({ config, result, runId })
      this.outbox = this.outbox.slice(0, 20)
      this.saveOutbox()
    }
    return {
      accepted: true, pending: true, ranked: false, rank: null, personalBest: false,
      verification: runId ? 'basic' : 'offline',
      message: runId
        ? '本机纪录已保存 · 联网后将补交本次在线结算'
        : '本机纪录已保存 · 联网后同步个人纪录，不进入校验榜',
    }
  }

  private async syncOutbox() {
    if (this.syncPromise || !this.outbox.length || this.snapshot.status !== 'online') return
    this.syncPromise = (async () => {
      this.update({ syncing: true })
      const pending = [...this.outbox].reverse()
      for (const item of pending) {
        try {
          if (item.runId) {
            await this.request(`/api/v1/runs/${encodeURIComponent(item.runId)}/finish`, {
              method: 'POST', body: JSON.stringify({ ...item.result, clientRunId: item.config.clientRunId }),
            })
          } else {
            await this.request('/api/v1/runs/offline', {
              method: 'POST', body: JSON.stringify({ ...item.config, ...item.result }),
            })
          }
          this.outbox = this.outbox.filter((candidate) => candidate.config.clientRunId !== item.config.clientRunId)
          this.saveOutbox()
        } catch (error) {
          if (error instanceof ApiError && !error.networkFailure) this.update({ message: `有待同步成绩未被接收：${error.message}` })
          break
        }
      }
      await this.refreshProfile()
      this.update({ syncing: false, message: this.outbox.length ? '仍有成绩等待同步' : '个人纪录已同步' })
    })().finally(() => { this.syncPromise = null })
    return this.syncPromise
  }

  private async refreshProfile() {
    if (!this.token || this.snapshot.status !== 'online') return
    try {
      const profile = await this.request<PlayerProfile>('/api/v1/players/me')
      this.update({ profile, player: profile.player })
    } catch { /* The next menu refresh retries; local play is never blocked. */ }
  }

  async loadLeaderboard(sceneId: string, mode: GameMode, period: 'all' | 'daily' | 'weekly', challengeId: string | null = null) {
    const query = new URLSearchParams({ sceneId, mode, period, limit: '50' })
    if (challengeId) query.set('challengeId', challengeId)
    return this.request<Leaderboard>(`/api/v1/leaderboards?${query}`)
  }

  async updateNickname(nickname: string) {
    const player = await this.request<Player>('/api/v1/players/me', { method: 'PUT', body: JSON.stringify({ nickname }) })
    const profile = this.snapshot.profile ? { ...this.snapshot.profile, player } : null
    this.update({ player, profile, message: '昵称已更新' })
    return player
  }

  getRecord(sceneId: string, mode: GameMode) {
    return this.snapshot.profile?.records.find((record) => record.sceneId === sceneId && record.mode === mode) ?? null
  }

  retry() { void this.refresh() }
}

export const onlineService = new OnlineService()
