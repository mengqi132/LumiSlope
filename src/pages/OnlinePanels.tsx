import { useEffect, useState } from 'react'
import { CalendarDays, Check, Cloud, CloudOff, Crown, LoaderCircle, RefreshCw, Trophy, X } from 'lucide-react'
import { onlineService, type Challenge, type Leaderboard, type OnlineSnapshot } from '@/game/online'
import type { GameMode } from '@/game/scenes'

export function OnlineBadge({ online, onOpen }: { online: OnlineSnapshot; onOpen: () => void }) {
  const Icon = online.status === 'online' ? Cloud : CloudOff
  const label = online.status === 'online' ? '云端已连接' : online.status === 'connecting' ? '正在连接云端' : online.status === 'disabled' ? '本机模式' : '离线可玩'
  return (
    <button className={`online-badge ${online.status}`} onClick={onOpen} data-testid="online-badge">
      <Icon size={15} /><span>{label}</span>
      {online.pendingCount > 0 && <b>{online.pendingCount} 待同步</b>}
    </button>
  )
}

export function ChallengeSelector({ challenges, activeId, onSelect, notice }: {
  challenges: Challenge[]
  activeId: string | null
  onSelect: (challenge: Challenge) => void
  notice: string
}) {
  return (
    <section className="challenge-selector" aria-label="同图挑战">
      <div className="challenge-selector__heading"><CalendarDays size={14} /><span>同图挑战</span><small>相同种子 · 独立排行</small></div>
      {challenges.length > 0 ? <div className="challenge-options">
        {challenges.map((challenge) => <button
          key={challenge.id}
          className={activeId === challenge.id ? 'active' : ''}
          onClick={() => onSelect(challenge)}
          aria-pressed={activeId === challenge.id}
          data-testid={`${challenge.period}-challenge`}
        >
          <span>{challenge.period === 'daily' ? '每日' : '每周'}</span>
          <b>{challenge.title}</b>
          <small>1200 M · {new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(challenge.endsAt))} 截止</small>
          {activeId === challenge.id && <Check size={13} />}
        </button>)}
      </div> : <p className="challenge-offline">联网后开启每日／每周同图；普通滑行不受影响。</p>}
      {notice && <p className="challenge-notice" role="status">{notice}</p>}
    </section>
  )
}

function formatDuration(ms: number) {
  const seconds = ms / 1000
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, '0')}`
}

export function LeaderboardDialog({ sceneId, mode, challenge, onClose }: {
  sceneId: string
  mode: GameMode
  challenge: Challenge | null
  onClose: () => void
}) {
  const [period, setPeriod] = useState<'all' | 'daily' | 'weekly'>('all')
  const [challengeId, setChallengeId] = useState<string | null>(challenge?.id ?? null)
  const [board, setBoard] = useState<Leaderboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [nickname, setNickname] = useState(onlineService.getSnapshot().player?.nickname ?? '')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const result = await onlineService.loadLeaderboard(sceneId, mode, period, challengeId)
      setBoard(result)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '排行榜暂不可用')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [sceneId, mode, period, challengeId])

  const retry = async () => {
    await onlineService.refresh()
    await load()
  }

  const saveNickname = async () => {
    setSaving(true)
    setNotice('')
    try {
      await onlineService.updateNickname(nickname)
      setNotice('昵称已保存')
      await load()
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : '昵称保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="modal-layer leaderboard-layer" role="dialog" aria-modal="true" aria-label="世界排行榜" onClick={onClose}>
      <div className="leaderboard-card" onClick={(event) => event.stopPropagation()}>
        <button className="modal-close icon-button" onClick={onClose} aria-label="关闭排行榜"><X size={19} /></button>
        <div className="eyebrow"><span>WORLD</span> SHARED SLOPES</div>
        <h2><Trophy size={27} />世界排行榜</h2>
        <p className="leaderboard-subtitle">{challengeId ? challenge?.title : '每一次换刃，都有回响。'} · {mode === 'challenge' ? '挑战按完成时间排序' : '无尽按最远距离排序'}</p>
        <div className="leaderboard-filters" aria-label="榜单周期">
          {challenge && <button className={challengeId ? 'active' : ''} onClick={() => setChallengeId(challenge.id)}>当前同图</button>}
          {(['all', 'daily', 'weekly'] as const).map((item) => <button key={item} className={!challengeId && period === item ? 'active' : ''} onClick={() => { setChallengeId(null); setPeriod(item) }}>{item === 'all' ? '总榜' : item === 'daily' ? '日榜' : '周榜'}</button>)}
        </div>
        <div className="leaderboard-head"><span>名次／玩家</span><span>{mode === 'challenge' ? '用时' : '距离'}</span><span>得分</span></div>
        <div className="leaderboard-body" data-testid="leaderboard-body">
          {loading ? <div className="leaderboard-state"><LoaderCircle className="spin" />正在读取雪道纪录</div> : error ? <div className="leaderboard-state"><CloudOff /><p>{error}</p><small>本地游戏仍可正常进行</small><button className="secondary-button" onClick={retry}><RefreshCw size={14} />重新连接</button></div> : board?.entries.length ? <ol>
            {board.entries.map((entry) => <li key={entry.playerId} className={entry.playerId === onlineService.getSnapshot().player?.id ? 'me' : ''}>
              <span className="rank">{entry.rank <= 3 ? <Crown size={15} /> : null}{entry.rank}</span>
              <span className="leaderboard-name"><b>{entry.nickname}</b><small>{entry.gates} GATES · {new Date(entry.finishedAt).toLocaleDateString('zh-CN')}</small></span>
              <strong>{mode === 'challenge' ? formatDuration(entry.durationMs) : `${entry.distance} m`}</strong>
              <span className="leaderboard-score">{entry.score.toLocaleString('zh-CN')}</span>
            </li>)}
          </ol> : <div className="leaderboard-state"><Trophy /><p>这条雪道还在等待第一道成绩</p><small>完成一局在线滑行，即可成为首位记录者</small></div>}
        </div>
        {board?.me && <div className="leaderboard-me"><span>我的名次</span><b>#{board.me.rank}</b><span>{mode === 'challenge' ? formatDuration(board.me.durationMs) : `${board.me.distance} m`}</span></div>}
        <div className="nickname-row">
          <label htmlFor="nickname">榜单昵称</label>
          <input id="nickname" value={nickname} onChange={(event) => setNickname(event.target.value)} minLength={2} maxLength={16} disabled={saving} />
          <button onClick={saveNickname} disabled={saving || nickname.trim().length < 2}>{saving ? '保存中' : '保存'}</button>
        </div>
        <p className="online-note" role="status">{notice || '仅在线基础校验成绩进入榜单；离线成绩只同步个人纪录。'}</p>
      </div>
    </section>
  )
}
