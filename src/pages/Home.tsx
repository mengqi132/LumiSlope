import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowUpRight, Camera, Check, ChevronLeft, ChevronRight, Github, Info, Keyboard, Maximize2, MountainSnow, Music2, Navigation, Pause, Play, RotateCcw, Settings2, Smartphone, Snowflake, Sparkles, Volume2, VolumeX, X } from 'lucide-react'
import { gameControls, startGame, stopGame } from '@/game/boot'
import { MODES, SCENES, type GameMode, type Quality, type SceneConfig } from '@/game/scenes'
import { storage } from '@/game/storage'

type ViewState = 'menu' | 'preview' | 'paused'
type Modal = 'settings' | 'about' | null

function validSceneIndex(value: number) {
  return Number.isInteger(value) && value >= 0 && value < SCENES.length ? value : 0
}

function SceneArt({ scene }: { scene: SceneConfig }) {
  const id = `g-${scene.kind}`
  return (
    <svg viewBox="0 0 160 78" aria-hidden="true" className="scene-art">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={scene.colors.skyTop} />
          <stop offset="1" stopColor={scene.colors.skyHorizon} />
        </linearGradient>
      </defs>
      <rect width="160" height="78" rx="8" fill={`url(#${id})`} />
      <circle cx={scene.kind === 'city' ? 126 : 118} cy="20" r={scene.kind === 'city' ? 2 : 8} fill={scene.colors.sun} opacity=".8" />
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
  const [error, setError] = useState('')
  const [sceneIndex, setSceneIndex] = useState(() => validSceneIndex(storage.get('lumi.scene', 0)))
  const [mode, setMode] = useState<GameMode>(() => storage.get<GameMode>('lumi.mode', 'endless') === 'challenge' ? 'challenge' : 'endless')
  const [viewState, setViewState] = useState<ViewState>('menu')
  const [cameraMode, setCameraMode] = useState<'cruise' | 'free'>('free')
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
  const scene = SCENES[sceneIndex]

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    startGame(canvas, { onReady: () => setReady(true), onError: setError })
    gameControls.setScene(sceneIndex)
    gameControls.setMode(mode)
    gameControls.setQuality(quality)
    gameControls.setReducedMotion(reducedMotion)
    gameControls.setSnowEnabled(snowEnabled)
    gameControls.setVolume(volume)
    setMuted(gameControls.getMuted())
    return () => {
      window.clearTimeout(switchTimer.current)
      stopGame()
    }
  }, [])

  useEffect(() => { gameControls.setQuality(quality); storage.set('lumi.quality', quality) }, [quality])
  useEffect(() => { gameControls.setReducedMotion(reducedMotion); storage.set('lumi.reducedMotion', reducedMotion) }, [reducedMotion])
  useEffect(() => { gameControls.setSnowEnabled(snowEnabled); storage.set('lumi.snow', snowEnabled) }, [snowEnabled])
  useEffect(() => { gameControls.setVolume(volume) }, [volume])

  const selectScene = (index: number) => {
    const next = (index + SCENES.length) % SCENES.length
    if (next === sceneIndex) return
    setSwitching(true)
    setSceneIndex(next)
    storage.set('lumi.scene', next)
    gameControls.setScene(next)
    gameControls.uiSound('select')
    window.clearTimeout(switchTimer.current)
    switchTimer.current = window.setTimeout(() => setSwitching(false), 420)
  }

  const selectMode = (next: GameMode) => {
    setMode(next)
    storage.set('lumi.mode', next)
    gameControls.setMode(next)
    gameControls.uiSound('select')
  }

  const enterPreview = () => {
    gameControls.startAudio()
    gameControls.setView('preview')
    gameControls.setCameraMode(cameraMode)
    gameControls.setPaused(false)
    gameControls.uiSound('start')
    setViewState('preview')
  }

  const returnToMenu = () => {
    gameControls.setView('menu')
    gameControls.setPaused(false)
    gameControls.uiSound('back')
    setViewState('menu')
  }

  const togglePause = () => {
    if (viewState === 'menu') return
    const paused = viewState === 'preview'
    gameControls.setPaused(paused)
    gameControls.uiSound(paused ? 'back' : 'start')
    setViewState(paused ? 'paused' : 'preview')
  }

  const changeCamera = (next: 'cruise' | 'free') => {
    setCameraMode(next)
    gameControls.setCameraMode(next)
    gameControls.uiSound('select')
  }

  const toggleMute = () => {
    const next = gameControls.toggleMute()
    setMuted(next)
  }

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen().catch(() => {})
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'KeyM') { event.preventDefault(); toggleMute(); return }
      if (event.code === 'Escape') {
        event.preventDefault()
        if (modal) setModal(null)
        else if (viewState !== 'menu') togglePause()
        return
      }
      if (event.code === 'Space' && !event.repeat) {
        const target = event.target as HTMLElement | null
        if (target?.matches('input, textarea, select')) return
        event.preventDefault()
        if (modal) return
        if (viewState === 'menu') enterPreview()
        else if (viewState === 'paused') togglePause()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [viewState, modal, cameraMode, sceneIndex])

  useEffect(() => {
    const query = window.matchMedia('(orientation: portrait) and (max-width: 900px)')
    const onOrientation = () => {
      if (query.matches && viewState === 'preview') {
        gameControls.setPaused(true)
        setViewState('paused')
      }
    }
    query.addEventListener('change', onOrientation)
    return () => query.removeEventListener('change', onOrientation)
  }, [viewState])

  const rootStyle = {
    '--accent': scene.colors.accent,
    '--secondary': scene.colors.secondary,
    '--sky': scene.colors.skyTop,
    '--fog': scene.colors.fog,
  } as CSSProperties

  const inPreview = viewState !== 'menu'

  return (
    <div id="game-root" className={inPreview ? 'is-preview' : ''} style={rootStyle} data-scene={scene.kind}>
      <canvas id="game-canvas" ref={canvasRef} aria-label={`${scene.name}实时三维场景`} />
      <div className="cinematic-shade" />
      <div className="film-grain" />

      <header className={`topbar ${inPreview ? 'topbar--preview' : ''}`}>
        <button className="brand" onClick={returnToMenu} aria-label="返回雪境流光封面">
          <span className="brand-mark"><MountainSnow size={23} strokeWidth={1.5} /></span>
          <span className="brand-type"><b>LUMISLOPE</b><small>雪境流光</small></span>
        </button>
        {!inPreview && <div className="edition"><span /> SIX FIELDS OF LIGHT <em>PREVIEW 0.1</em></div>}
        <nav className="top-actions" aria-label="全局控制">
          <button className="icon-button" onClick={toggleMute} title={muted ? '开启声音（M）' : '静音（M）'} aria-label={muted ? '开启声音' : '静音'}>
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button className="icon-button" onClick={() => setModal('settings')} title="画面与声音设置" aria-label="设置"><Settings2 size={18} /></button>
          <button className="icon-button desktop-only" onClick={toggleFullscreen} title="全屏" aria-label="全屏"><Maximize2 size={17} /></button>
          {inPreview && <button className="icon-button emphasized" onClick={togglePause} title="暂停（Esc）" aria-label="暂停"><Pause size={18} /></button>}
        </nav>
      </header>

      {!inPreview && (
        <main className="menu-layer">
          <section className="menu-panel">
            <div className="eyebrow"><span>{scene.index}</span> A JOURNEY IN SIX LIGHTS</div>
            <h1>{scene.name}</h1>
            <div className="english-title">{scene.english}</div>
            <p className="scene-poem">{scene.short}</p>
            <p className="scene-description">{scene.description}</p>
            <div className="scene-meta">
              <div className="tags">{scene.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
              <div className="difficulty" aria-label={`场景强度${scene.difficulty}级`}>
                <small>场景强度</small>
                <span>{[1, 2, 3, 4, 5].map((level) => <i key={level} className={level <= scene.difficulty ? 'active' : ''} />)}</span>
              </div>
            </div>
            <div className="mode-switch" aria-label="游戏模式">
              {(Object.keys(MODES) as GameMode[]).map((key) => (
                <button key={key} className={mode === key ? 'active' : ''} onClick={() => selectMode(key)} aria-pressed={mode === key}>
                  <span>{MODES[key].name}</span><small>{MODES[key].english}</small>
                </button>
              ))}
            </div>
            <div className="start-row">
              <button className="start-button" onClick={enterPreview}>
                <span><small>{MODES[mode].name} · 场景预览</small>进入雪境</span>
                <ArrowUpRight size={23} />
              </button>
              <button className="about-button" onClick={() => setModal('about')} title="关于此版本" aria-label="关于此版本"><Info size={19} /></button>
            </div>
            <p className="preview-note"><Sparkles size={13} /> 当前为环境与交互预览，正式角色、动作和计分将在资产接入后启用。</p>
          </section>

          <section className="scene-dock" aria-label="选择雪道">
            <div className="dock-heading"><span>选择雪道</span><small>SELECT YOUR SLOPE</small><b>{scene.index} / 06</b></div>
            <div className="scene-list">
              {SCENES.map((item, index) => (
                <button key={item.id} className={`scene-card ${index === sceneIndex ? 'active' : ''}`} onClick={() => selectScene(index)} aria-pressed={index === sceneIndex} style={{ '--card-accent': item.colors.accent } as CSSProperties}>
                  <div className="scene-card__visual"><SceneArt scene={item} /><span className="scene-number">{item.index}</span>{index === sceneIndex && <span className="selected-check"><Check size={11} /></span>}</div>
                  <div className="scene-card__caption"><span>{item.name}</span><small>{item.english}</small></div>
                </button>
              ))}
            </div>
          </section>

          <footer className="menu-footer">
            <span>PROCEDURAL ENVIRONMENT · GENERATIVE SOUND</span>
            <a href="https://github.com/mengqi132/LumiSlope" target="_blank" rel="noreferrer"><Github size={14} /> 开源仓库</a>
          </footer>
        </main>
      )}

      {inPreview && (
        <main className="preview-hud">
          <section className="preview-title">
            <div className="eyebrow"><span>{scene.index}</span> {MODES[mode].english}</div>
            <h1>{scene.name}</h1>
            <p>{scene.english}</p>
          </section>
          <div className="preview-badge"><span /> 场景预览 · 资产接入前版本</div>
          <section className="camera-panel">
            <div className="camera-switch">
              <button className={cameraMode === 'cruise' ? 'active' : ''} onClick={() => changeCamera('cruise')}><Camera size={16} /> 自动漫游</button>
              <button className={cameraMode === 'free' ? 'active' : ''} onClick={() => changeCamera('free')}><Navigation size={16} /> 自由观景</button>
            </div>
            <p>{cameraMode === 'free' ? (window.matchMedia('(pointer: coarse)').matches ? <><Navigation size={13} /> 左侧滑动移动 · 右侧拖动环视</> : <><Keyboard size={13} /> WASD 移动 · 拖动环视 · 滚轮缩放</>) : <><Camera size={13} /> 镜头正沿雪道缓慢巡游</>}</p>
          </section>
          <section className="preview-navigation">
            <button className="text-button" onClick={returnToMenu}><ArrowLeft size={16} /> 返回封面</button>
            <div className="scene-stepper">
              <button onClick={() => selectScene(sceneIndex - 1)} aria-label="上一场景"><ChevronLeft size={20} /></button>
              <span><small>NOW VIEWING</small>{scene.index} / 06</span>
              <button onClick={() => selectScene(sceneIndex + 1)} aria-label="下一场景"><ChevronRight size={20} /></button>
            </div>
          </section>
        </main>
      )}

      {viewState === 'paused' && (
        <section className="pause-layer" role="dialog" aria-modal="true" aria-label="暂停菜单">
          <div className="pause-card">
            <div className="eyebrow"><span>{scene.index}</span> TAKE A BREATH</div>
            <Snowflake size={30} strokeWidth={1.2} />
            <h2>雪落无声</h2><p>场景已暂停，准备好后继续。</p>
            <button className="start-button compact" onClick={togglePause}><span>继续观景</span><Play size={19} /></button>
            <button className="text-button" onClick={returnToMenu}><ArrowLeft size={15} /> 返回封面</button>
          </div>
        </section>
      )}

      {modal && (
        <section className="modal-layer" role="dialog" aria-modal="true" aria-label={modal === 'settings' ? '设置' : '关于'} onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(event) => event.stopPropagation()}>
            <button className="modal-close icon-button" onClick={() => setModal(null)} aria-label="关闭"><X size={19} /></button>
            {modal === 'settings' ? (
              <>
                <div className="eyebrow"><span>01</span> PERSONALISE YOUR RIDE</div><h2>画面与声音</h2>
                <div className="setting-row"><div><b>渲染质量</b><small>自动模式会按设备限制像素密度</small></div><div className="quality-switch">{(['auto', 'high', 'low'] as Quality[]).map((item) => <button key={item} className={quality === item ? 'active' : ''} onClick={() => setQuality(item)}>{item === 'auto' ? '自动' : item === 'high' ? '精细' : '流畅'}</button>)}</div></div>
                <div className="setting-row"><div><b>生成配乐</b><small>六场景独立音阶与氛围</small></div><button className={`sound-toggle ${muted ? '' : 'active'}`} onClick={toggleMute}>{muted ? <VolumeX size={18} /> : <Music2 size={18} />}{muted ? '已静音' : '播放中'}</button></div>
                <div className="setting-row volume-row"><div><b>音乐音量</b><small>{Math.round(volume * 100)}%</small></div><input aria-label="音乐音量" type="range" min="0" max="1" step="0.01" value={volume} onChange={(event) => setVolume(Number(event.target.value))} /></div>
                <div className="setting-row"><div><b>减少动态效果</b><small>减慢镜头巡游与落雪速度</small></div><button className={`switch ${reducedMotion ? 'active' : ''}`} role="switch" aria-label="减少动态效果" aria-checked={reducedMotion} onClick={() => setReducedMotion(!reducedMotion)}><span /></button></div>
                <div className="setting-row"><div><b>环境飘雪</b><small>关闭可进一步减少绘制开销</small></div><button className={`switch ${snowEnabled ? 'active' : ''}`} role="switch" aria-label="环境飘雪" aria-checked={snowEnabled} onClick={() => setSnowEnabled(!snowEnabled)}><span /></button></div>
              </>
            ) : (
              <>
                <div className="eyebrow"><span>0.1</span> ENVIRONMENT PREVIEW</div><h2>循光而下。</h2>
                <p className="about-lead">《雪境流光》是一场穿越六种光影的单板滑雪旅程。当前版本先搭建世界、界面、声音与资产管线。</p>
                <div className="about-grid"><div><MountainSnow size={20} /><b>六个实时场景</b><span>程序化地形、远山、天空与氛围</span></div><div><Music2 size={20} /><b>原创生成配乐</b><span>无外部音频文件，按场景变化</span></div><div><Smartphone size={20} /><b>双端适配</b><span>电脑与手机横屏浏览</span></div><div><RotateCcw size={20} /><b>资产插槽就绪</b><span>等待 12 个正式 GLB 模型接入</span></div></div>
                <p className="about-disclaimer">本版本不包含最终角色模型、滑雪动作、碰撞、挑战目标或计分，所有“进入雪境”操作均进入明确标注的场景预览。</p>
                <a className="repo-link" href="https://github.com/mengqi132/LumiSlope" target="_blank" rel="noreferrer"><Github size={17} /> mengqi132 / LumiSlope <ArrowUpRight size={16} /></a>
              </>
            )}
          </div>
        </section>
      )}

      <div className={`scene-transition ${switching ? 'active' : ''}`}><span>{scene.english}</span></div>
      {!ready && !error && <div className="loading-layer"><div className="loading-logo"><MountainSnow size={35} strokeWidth={1.2} /><b>LUMISLOPE</b><span>雪境流光</span></div><div className="loading-line"><i /></div><small>正在唤醒雪山</small></div>}
      {error && <div className="error-layer"><MountainSnow size={32} /><h2>雪山暂时未能呈现</h2><p>{error}</p><button className="start-button compact" onClick={() => location.reload()}><span>重新载入</span><RotateCcw size={18} /></button></div>}
      <div className="orientation-layer"><Smartphone size={38} /><RotateCcw size={20} /><h2>横过手机，雪境更开阔</h2><p>请旋转设备以进入横屏预览</p></div>
    </div>
  )
}
