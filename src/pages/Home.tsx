import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronsUp, Github, Info, Keyboard, LoaderCircle, Maximize2, MountainSnow, Music2, Pause, Play, RotateCcw, Settings2, Smartphone, Snowflake, Sparkles, SwitchCamera, Timer, Trophy, Volume2, VolumeX, X } from 'lucide-react'
import { gameControls, startGame, stopGame } from '@/game/boot'
import { MODES, SCENES, type GameMode, type Quality, type SceneConfig } from '@/game/scenes'
import type { HudSnapshot, WorldState } from '@/game/environment'
import { storage } from '@/game/storage'
import { onlineService, type Challenge, type RunSubmission } from '@/game/online'
import { ChallengeSelector, LeaderboardDialog, OnlineBadge } from './OnlinePanels'

const EMPTY_HUD: HudSnapshot = {
  state: 'menu', score: 0, distance: 0, speed: 0, timeLeft: 75, combo: 1,
  message: '', gates: 0, progress: 0, bestDistance: 0, reason: '', newBest: false,
  countdown: 0, cameraView: 'third',
}

type Modal = 'settings' | 'about' | 'leaderboard' | null

function validSceneIndex(value: number) {
  return Number.isInteger(value) && value >= 0 && value < SCENES.length ? value : 0
}

function SceneArt({ scene }: { scene: SceneConfig }) {
  const id = `g-${scene.kind}`
  return (
    <svg viewBox="0 0 160 78" aria-hidden="true" className="scene-art">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={scene.colors.skyTop} /><stop offset="1" stopColor={scene.colors.skyHorizon} /></linearGradient></defs>
      <rect width="160" height="78" rx="8" fill={`url(#${id})`} />
      <circle cx="122" cy="19" r={scene.kind === 'city' ? 2 : 7} fill={scene.colors.sun} opacity=".8" />
      <path d="M0 55L29 26L49 48L78 17L111 51L135 32L160 55V78H0Z" fill={scene.colors.mountain} opacity=".78" />
      <path d="M0 63L33 44L58 61L91 40L121 61L160 47V78H0Z" fill={scene.colors.snowShadow} opacity=".8" />
      <path d="M0 70Q42 52 82 67T160 60V78H0Z" fill={scene.colors.snow} />
      {scene.kind === 'forest' && <path d="M24 61l7-20 7 20h-5l6 10H23l6-10zm92 2 6-17 6 17h-4l5 8h-14l5-8z" fill="#234c47" />}
      {scene.kind === 'glacier' && <path d="M54 68V48Q80 19 106 48V68H96V50Q80 31 64 50V68Z" fill={scene.colors.accent} opacity=".75" />}
      {scene.kind === 'village' && <g fill={scene.colors.accent}><circle cx="48" cy="57" r="2" /><circle cx="80" cy="53" r="2" /><circle cx="112" cy="58" r="2" /></g>}
      {scene.kind === 'city' && <path d="M20 61V35h13v26m12 0V26h16v35m62 0V31h14v30" fill="#19152f" stroke={scene.colors.accent} strokeWidth="1" />}
      <path d="M15 69Q74 57 145 66" fill="none" stroke={scene.colors.accent} strokeWidth="1.2" opacity=".7" />
    </svg>
  )
}

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const switchTimer = useRef<number>(0)
  const [ready, setReady] = useState(false)
  const [progress, setProgress] = useState([0, 12])
  const [error, setError] = useState('')
  const [sceneIndex, setSceneIndex] = useState(() => validSceneIndex(storage.get('lumi.scene', 0)))
  const [mode, setMode] = useState<GameMode>(() => storage.get<GameMode>('lumi.mode', 'endless') === 'challenge' ? 'challenge' : 'endless')
  const [viewState, setViewState] = useState<WorldState>('menu')
  const [hud, setHud] = useState<HudSnapshot>(EMPTY_HUD)
  const [quality, setQuality] = useState<Quality>(() => {
    const value = storage.get<Quality>('lumi.quality', 'auto')
    return ['auto', 'high', 'low'].includes(value) ? value : 'auto'
  })
  const [muted, setMuted] = useState(() => storage.get('lumi.muted', false))
  const [volume, setVolume] = useState(() => Math.max(0, Math.min(1, storage.get('lumi.volume', 0.65))))
  const [reducedMotion, setReducedMotion] = useState(() => storage.get('lumi.reducedMotion', false))
  const [snowEnabled, setSnowEnabled] = useState(() => storage.get('lumi.snow', true))
  const [modal, setModal] = useState<Modal>(null)
  const [switching, setSwitching] = useState(false)
  const [activeChallenge, setActiveChallenge] = useState<Challenge | null>(null)
  const [challengeNotice, setChallengeNotice] = useState('')
  const [submission, setSubmission] = useState<RunSubmission | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const online = useSyncExternalStore(onlineService.subscribe, onlineService.getSnapshot, onlineService.getSnapshot)
  const scene = SCENES[sceneIndex]
  const inGame = viewState !== 'menu'

  useEffect(() => {
    void onlineService.initialize()
    const reconnect = () => { void onlineService.refresh() }
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    startGame(canvas, {
      onReady: () => {
        gameControls.setMode(mode)
        gameControls.setQuality(quality)
        gameControls.setReducedMotion(reducedMotion)
        gameControls.setSnowEnabled(snowEnabled)
        gameControls.setVolume(volume)
        setMuted(gameControls.getMuted())
        setReady(true)
      },
      onError: setError,
      onProgress: (loaded, total) => setProgress([loaded, total]),
      onState: setViewState,
      onHud: setHud,
      onRunStart: (config) => {
        setSubmission(null)
        setSubmitting(false)
        onlineService.startRun(config)
      },
      onRunFinish: (config, result) => {
        setSubmitting(true)
        void onlineService.finishRun(config, result)
          .then(setSubmission)
          .catch(() => setSubmission({
            accepted: true, pending: true, ranked: false, rank: null, personalBest: false,
            verification: 'offline', message: '本机纪录已保存 · 云端将在下次连接时重试',
          }))
          .finally(() => setSubmitting(false))
      },
    })
    return () => {
      window.clearTimeout(switchTimer.current)
      stopGame()
    }
  }, [])

  useEffect(() => { gameControls.setQuality(quality); storage.set('lumi.quality', quality) }, [quality])
  useEffect(() => { gameControls.setReducedMotion(reducedMotion); storage.set('lumi.reducedMotion', reducedMotion) }, [reducedMotion])
  useEffect(() => { gameControls.setSnowEnabled(snowEnabled); storage.set('lumi.snow', snowEnabled) }, [snowEnabled])
  useEffect(() => { gameControls.setVolume(volume) }, [volume])
  useEffect(() => {
    const record = onlineService.getRecord(scene.id, mode)
    gameControls.setCloudBest(record?.bestDistance ?? 0)
  }, [ready, scene.id, mode, online.profile])

  const clearChallenge = () => {
    setActiveChallenge(null)
    setChallengeNotice('')
  }

  const selectScene = (index: number) => {
    const next = (index + SCENES.length) % SCENES.length
    clearChallenge()
    if (next === sceneIndex) return
    setSwitching(true)
    setSceneIndex(next)
    storage.set('lumi.scene', next)
    gameControls.setScene(next)
    gameControls.uiSound('select')
    window.clearTimeout(switchTimer.current)
    switchTimer.current = window.setTimeout(() => setSwitching(false), 360)
  }

  const selectMode = (next: GameMode) => {
    clearChallenge()
    setMode(next)
    storage.set('lumi.mode', next)
    gameControls.setMode(next)
    gameControls.uiSound('select')
  }

  const selectChallenge = (challenge: Challenge) => {
    const index = SCENES.findIndex((item) => item.id === challenge.sceneId)
    if (index < 0) return
    setSwitching(index !== sceneIndex)
    setSceneIndex(index)
    setMode('challenge')
    setActiveChallenge(challenge)
    setChallengeNotice('已锁定相同起点与障碍序列 · 重开仍为此同图')
    storage.set('lumi.scene', index)
    storage.set('lumi.mode', 'challenge')
    gameControls.setScene(index)
    gameControls.setMode('challenge')
    gameControls.uiSound('select')
    window.clearTimeout(switchTimer.current)
    switchTimer.current = window.setTimeout(() => setSwitching(false), 360)
  }

  const enterGame = () => {
    if (!ready) return
    const setup = activeChallenge ? {
      seed: activeChallenge.seed,
      startZ: activeChallenge.startZ,
      startLane: activeChallenge.startLane,
      challengeId: activeChallenge.id,
      physicsVersion: activeChallenge.physicsVersion,
    } : null
    setSubmission(null)
    gameControls.startAudio()
    gameControls.start(mode, setup)
    gameControls.uiSound('start')
  }

  const returnToMenu = () => {
    gameControls.returnToMenu()
    gameControls.uiSound('back')
    setModal(null)
    setSubmission(null)
    void onlineService.refresh()
  }

  const restart = () => {
    setSubmission(null)
    gameControls.startAudio()
    gameControls.restart()
    gameControls.uiSound('start')
  }

  const togglePause = () => {
    if (viewState === 'playing' || viewState === 'countdown') {
      gameControls.setPaused(true)
      gameControls.uiSound('back')
    } else if (viewState === 'paused') {
      gameControls.setPaused(false)
      gameControls.uiSound('start')
    }
  }

  const toggleCamera = () => {
    if (!['countdown', 'playing', 'paused'].includes(viewState)) return
    gameControls.setCameraView(hud.cameraView === 'third' ? 'first' : 'third')
    gameControls.uiSound('select')
  }

  const openSettings = () => {
    if (viewState === 'playing' || viewState === 'countdown') gameControls.setPaused(true)
    setModal('settings')
  }

  const toggleMute = () => setMuted(gameControls.toggleMute())
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen().catch(() => {})
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'KeyM') { event.preventDefault(); toggleMute(); return }
      if (event.code === 'KeyC' && !event.repeat) {
        event.preventDefault()
        if (!modal) toggleCamera()
        return
      }
      if (event.code === 'Escape') {
        event.preventDefault()
        if (modal) setModal(null)
        else togglePause()
        return
      }
      if (event.code === 'Space' && !event.repeat && viewState !== 'playing' && viewState !== 'countdown') {
        const target = event.target as HTMLElement | null
        if (target?.matches('input, textarea, select')) return
        event.preventDefault()
        if (modal) return
        if (viewState === 'menu') enterGame()
        else if (viewState === 'paused') togglePause()
        else if (viewState === 'gameover' || viewState === 'victory') restart()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [viewState, modal, ready, mode, hud.cameraView, activeChallenge])

  useEffect(() => {
    const query = window.matchMedia('(orientation: portrait) and (max-width: 900px)')
    const onOrientation = () => { if (query.matches && (viewState === 'playing' || viewState === 'countdown')) gameControls.setPaused(true) }
    query.addEventListener('change', onOrientation)
    return () => query.removeEventListener('change', onOrientation)
  }, [viewState])

  const rootStyle = { '--accent': scene.colors.accent, '--secondary': scene.colors.secondary, '--sky': scene.colors.skyTop, '--fog': scene.colors.fog } as CSSProperties
  const touchProps = (control: 'left' | 'right' | 'brake' | 'tuck') => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      gameControls.setTouch(control, true)
    },
    onPointerUp: () => gameControls.setTouch(control, false),
    onPointerCancel: () => gameControls.setTouch(control, false),
    onLostPointerCapture: () => gameControls.setTouch(control, false),
  })

  return (
    <div id="game-root" className={inGame ? 'is-playing' : ''} style={rootStyle} data-scene={scene.kind} data-state={viewState} data-camera={hud.cameraView}>
      <canvas id="game-canvas" ref={canvasRef} aria-label={`${scene.name}三维滑雪世界`} />
      <div className="cinematic-shade" />
      <div className="film-grain" />

      <header className={`topbar ${inGame ? 'topbar--game' : ''}`}>
        <button className="brand" onClick={returnToMenu} aria-label="返回雪境流光封面">
          <span className="brand-mark"><MountainSnow size={23} strokeWidth={1.5} /></span>
          <span className="brand-type"><b>LUMISLOPE</b><small>雪境流光</small></span>
        </button>
        {!inGame && <div className="edition"><span /> SIX FIELDS OF LIGHT <em>WORLD TOUR</em></div>}
        {inGame && <div className="live-location"><span /> {scene.index} · {scene.name}<small>{MODES[mode].english}</small></div>}
        <nav className="top-actions" aria-label="全局控制">
          {!inGame && <OnlineBadge online={online} onOpen={() => setModal('leaderboard')} />}
          <button className="icon-button" onClick={toggleMute} title={muted ? '开启声音（M）' : '静音（M）'} aria-label={muted ? '开启声音' : '静音'}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
          {['countdown', 'playing', 'paused'].includes(viewState) && <button data-testid="camera-button" className="icon-button" onClick={toggleCamera} title={`${hud.cameraView === 'third' ? '切换第一人称' : '切换第三人称'}（C）`} aria-label={hud.cameraView === 'third' ? '切换到第一人称' : '切换到第三人称'}><SwitchCamera size={18} /></button>}
          <button className="icon-button" onClick={openSettings} title="画面与声音设置" aria-label="设置"><Settings2 size={18} /></button>
          <button className="icon-button desktop-only" onClick={toggleFullscreen} title="全屏" aria-label="全屏"><Maximize2 size={17} /></button>
          {(viewState === 'playing' || viewState === 'countdown') && <button data-testid="pause-button" className="icon-button emphasized" onClick={togglePause} title="暂停（Esc）" aria-label="暂停"><Pause size={18} /></button>}
        </nav>
      </header>

      {!inGame && (
        <main className="menu-layer">
          <section className="menu-panel">
            <div className="eyebrow"><span>{scene.index}</span> A JOURNEY IN SIX LIGHTS</div>
            <h1>{scene.name}</h1><div className="english-title">{scene.english}</div>
            <p className="scene-poem">{scene.short}</p><p className="scene-description">{scene.description}</p>
            <div className="scene-meta"><div className="tags">{scene.tags.map((tag) => <span key={tag}>{tag}</span>)}</div><div className="difficulty"><small>场景强度</small><span>{[1, 2, 3, 4, 5].map((level) => <i key={level} className={level <= scene.difficulty ? 'active' : ''} />)}</span></div></div>
            <div className="mode-switch" aria-label="游戏模式">
              {(Object.keys(MODES) as GameMode[]).map((key) => <button key={key} className={mode === key ? 'active' : ''} onClick={() => selectMode(key)} aria-pressed={mode === key}><span>{MODES[key].name}</span><small>{MODES[key].english}</small></button>)}
            </div>
            <div className="start-row"><button data-testid="start-button" className="start-button" onClick={enterGame} disabled={!ready}><span><small>{activeChallenge ? activeChallenge.title : mode === 'challenge' ? '1200 M · 75 SEC' : 'ENDLESS · LOCAL BEST'} </small>开始滑行</span><ArrowUpRight size={23} /></button><button className="about-button" onClick={() => setModal('about')} aria-label="关于游戏"><Info size={19} /></button></div>
            <p className="control-note"><Keyboard size={13} /> A D 换刃 · W 加速 · S 刹车 · SPACE 跳跃 · C 切换视角</p>
          </section>
          <ChallengeSelector challenges={online.challenges} activeId={activeChallenge?.id ?? null} onSelect={selectChallenge} notice={challengeNotice} />
          <section className="scene-dock" aria-label="选择雪道">
            <div className="dock-heading"><span>选择雪道</span><small>SELECT YOUR SLOPE</small><b>{scene.index} / 06</b></div>
            <div className="scene-list">{SCENES.map((item, index) => <button key={item.id} className={`scene-card ${index === sceneIndex ? 'active' : ''}`} onClick={() => selectScene(index)} aria-pressed={index === sceneIndex} style={{ '--card-accent': item.colors.accent } as CSSProperties}><div className="scene-card__visual"><SceneArt scene={item} /><span className="scene-number">{item.index}</span>{index === sceneIndex && <span className="selected-check"><Check size={11} /></span>}</div><div className="scene-card__caption"><span>{item.name}</span><small>{item.english}</small></div></button>)}</div>
          </section>
          <footer className="menu-footer"><span>REAL-TIME 3D · GENERATIVE SOUND · LOCAL RECORDS</span><a href="https://github.com/mengqi132/LumiSlope" target="_blank" rel="noreferrer"><Github size={14} /> 开源仓库</a></footer>
        </main>
      )}

      {inGame && (
        <main className="game-hud" aria-live="polite">
          <section className="score-panel"><small>SCORE</small><strong data-testid="score-value">{Math.round(hud.score).toLocaleString('zh-CN')}</strong><div><span data-testid="distance-value">{Math.floor(hud.distance)} m</span>{hud.combo > 1 && <b>×{hud.combo} FLOW</b>}</div></section>
          {mode === 'challenge' && <section className="challenge-panel"><div><Timer size={15} /><span>{Math.ceil(hud.timeLeft)}</span><small>SEC</small></div><div className="challenge-track"><i style={{ width: `${hud.progress * 100}%` }} /></div><p>{Math.floor(hud.distance)} / 1200 m · {hud.gates} GATES</p></section>}
          <section className="speed-panel"><strong>{Math.round(hud.speed)}</strong><span>km/h</span><div className="speed-lines"><i /><i /><i /></div></section>
          {hud.message && <div className="action-message" key={hud.message}><Sparkles size={15} />{hud.message}</div>}
          {viewState === 'playing' && <div className="game-controls-hint"><span><b>A</b><b>D</b> 换刃</span><span><b>W</b> 加速</span><span><b>S</b> 刹车</span><span><b>SPACE</b> 起跳</span><span><b>C</b> 视角</span></div>}
          {viewState === 'playing' && <div className="touch-gesture-hint">在雪面左右滑动换刃 · 上滑加速 · 下滑刹车</div>}
          {viewState === 'playing' && <div className="touch-controls">
            <div className="touch-steer"><button {...touchProps('left')} aria-label="向左换刃"><ArrowLeft /></button><button {...touchProps('right')} aria-label="向右换刃"><ArrowRight /></button></div>
            <div className="touch-actions"><button className="touch-brake" {...touchProps('brake')} aria-label="刹车"><ChevronDown /><small>刹车</small></button><button className="touch-jump" onPointerDown={(event) => { event.preventDefault(); gameControls.touchJump() }} aria-label="跳跃"><ChevronsUp /><small>起跳</small></button></div>
          </div>}
        </main>
      )}

      {viewState === 'countdown' && <div className="countdown-layer" role="status" aria-label={`倒计时 ${hud.countdown}`}><span>GET READY</span><strong data-testid="countdown-value" key={hud.countdown}>{hud.countdown}</strong><p>观察雪道 · 准备换刃</p></div>}

      {viewState === 'paused' && <section className="pause-layer" role="dialog" aria-modal="true" aria-label="暂停菜单"><div className="pause-card"><div className="eyebrow"><span>{scene.index}</span> TAKE A BREATH</div><Snowflake size={30} strokeWidth={1.2} /><h2>雪落无声</h2><p>滑行已暂停，风会在这里等你。</p><button data-testid="resume-button" className="start-button compact" onClick={togglePause}><span>继续滑行</span><Play size={19} /></button><button className="secondary-button" onClick={restart}><RotateCcw size={15} />重新开始</button><button className="text-button" onClick={returnToMenu}><ArrowLeft size={15} />返回封面</button></div></section>}

      {(viewState === 'gameover' || viewState === 'victory') && <section className={`result-layer ${viewState}`} role="dialog" aria-modal="true" aria-label={viewState === 'victory' ? '挑战完成' : '滑行结束'}><div className="result-card"><div className="eyebrow"><span>{viewState === 'victory' ? 'FINISH' : 'RUN ENDED'}</span>{scene.english}</div><h2 data-testid="result-title">{viewState === 'victory' ? '循光抵达。' : '再听一次风。'}</h2><p>{hud.reason}</p>{hud.newBest && <div className="new-record"><Sparkles size={14} /> NEW PERSONAL BEST</div>}<div className={`run-submission ${submission?.pending ? 'pending' : ''}`} data-testid="run-submission" role="status">{submitting ? <><LoaderCircle className="spin" size={13} />正在同步本局成绩</> : submission?.message}</div><div className="result-stats"><div><strong>{Math.floor(hud.distance)}</strong><span>距离 / m</span></div><div><strong>{Math.round(hud.score).toLocaleString('zh-CN')}</strong><span>得分</span></div><div><strong>{hud.gates}</strong><span>穿门</span></div></div><button data-testid="restart-button" className="start-button compact" onClick={restart}><span>再滑一次</span><RotateCcw size={18} /></button><div className="result-links"><button className="text-button" onClick={returnToMenu}><ArrowLeft size={15} />更换雪道</button><button className="text-button" onClick={() => setModal('leaderboard')}><Trophy size={14} />查看排行榜</button></div></div></section>}

      {modal && modal !== 'leaderboard' && <section className="modal-layer" role="dialog" aria-modal="true" aria-label={modal === 'settings' ? '设置' : '关于'} onClick={() => setModal(null)}><div className="modal-card" onClick={(event) => event.stopPropagation()}><button className="modal-close icon-button" onClick={() => setModal(null)} aria-label="关闭"><X size={19} /></button>{modal === 'settings' ? <><div className="eyebrow"><span>01</span> PERSONALISE YOUR RIDE</div><h2>画面与声音</h2><div className="setting-row"><div><b>渲染质量</b><small>精细档启用环境光遮蔽；自动档动态调整分辨率</small></div><div className="quality-switch">{(['auto', 'high', 'low'] as Quality[]).map((item) => <button key={item} className={quality === item ? 'active' : ''} onClick={() => setQuality(item)}>{item === 'auto' ? '自动' : item === 'high' ? '精细' : '流畅'}</button>)}</div></div><div className="setting-row"><div><b>生成配乐</b><small>六场景独立音阶、风声与滑行反馈</small></div><button className={`sound-toggle ${muted ? '' : 'active'}`} onClick={toggleMute}>{muted ? <VolumeX size={18} /> : <Music2 size={18} />}{muted ? '已静音' : '播放中'}</button></div><div className="setting-row volume-row"><div><b>音乐音量</b><small>{Math.round(volume * 100)}%</small></div><input aria-label="音乐音量" type="range" min="0" max="1" step="0.01" value={volume} onChange={(event) => setVolume(Number(event.target.value))} /></div><div className="setting-row"><div><b>减少动态效果</b><small>减弱镜头震动与落雪速度</small></div><button className={`switch ${reducedMotion ? 'active' : ''}`} role="switch" aria-label="减少动态效果" aria-checked={reducedMotion} onClick={() => setReducedMotion(!reducedMotion)}><span /></button></div><div className="setting-row"><div><b>环境飘雪</b><small>关闭可进一步减少绘制开销</small></div><button className={`switch ${snowEnabled ? 'active' : ''}`} role="switch" aria-label="环境飘雪" aria-checked={snowEnabled} onClick={() => setSnowEnabled(!snowEnabled)}><span /></button></div></> : <><div className="eyebrow"><span>1.0</span> A COMPLETE RIDE</div><h2>循光而下。</h2><p className="about-lead">《雪境流光》是一款可无尽滑行、亦可挑战终点的支持第一／第三人称的 3D 单板游戏。十二项 Tripo／Blender 模型构成六个光影各异的世界。</p><div className="about-grid"><div><MountainSnow size={20} /><b>六个实时雪境</b><span>连续地形、真实模型与场景地标</span></div><div><Sparkles size={20} /><b>动作与路线</b><span>换刃、收板、刹车、跳台与近失误</span></div><div><Music2 size={20} /><b>原创生成声音</b><span>配乐、风声与动作音效实时合成</span></div><div><Smartphone size={20} /><b>双端触控</b><span>电脑键盘与手机横屏虚拟按键</span></div></div><p className="about-disclaimer">最佳里程仅保存在当前浏览器 localStorage，不会跨设备同步；清除浏览器数据会一并清除纪录。角色为静态模型，动作由程序化姿态与镜头反馈实现。</p><a className="repo-link" href="https://github.com/mengqi132/LumiSlope" target="_blank" rel="noreferrer"><Github size={17} /> mengqi132 / LumiSlope <ArrowUpRight size={16} /></a></>}</div></section>}

      {modal === 'leaderboard' && <LeaderboardDialog sceneId={scene.id} mode={mode} challenge={activeChallenge} onClose={() => setModal(null)} />}
      <div className={`scene-transition ${switching ? 'active' : ''}`}><span>{scene.english}</span></div>
      {!ready && !error && <div className="loading-layer"><div className="loading-logo"><MountainSnow size={35} strokeWidth={1.2} /><b>LUMISLOPE</b><span>雪境流光</span></div><div className="loading-line"><i style={{ width: `${Math.max(8, progress[0] / progress[1] * 100)}%` }} /></div><small>正在构建雪境 · {progress[0]} / {progress[1]} MODELS</small></div>}
      {error && <div className="error-layer"><MountainSnow size={32} /><h2>雪山暂时未能呈现</h2><p>{error}</p><button className="start-button compact" onClick={() => location.reload()}><span>重新载入</span><RotateCcw size={18} /></button></div>}
      <div className="orientation-layer"><Smartphone size={38} /><RotateCcw size={20} /><h2>横过手机，雪境更开阔</h2><p>请旋转设备，开始横向滑行</p></div>
    </div>
  )
}
