import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync, mkdirSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const DIST = join(ROOT, 'dist')
const SERVER = join(ROOT, 'server')
const SHOTS = join(ROOT, 'verification-shots')
const API_PORT = 43127
const WEB_PORT = 7100
const API = `http://127.0.0.1:${API_PORT}`
const WEB = `http://127.0.0.1:${WEB_PORT}`
mkdirSync(SHOTS, { recursive: true })
assert.ok(existsSync(join(DIST, 'index.html')), 'run VITE_API_BASE_URL=http://127.0.0.1:43127 npm run build first')

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' }
const web = createServer(async (req, res) => {
  try {
    const pathname = req.url.split('?')[0]
    const raw = pathname === '/' ? '/index.html' : pathname
    const file = resolve(DIST, '.' + decodeURIComponent(raw))
    if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return }
    const data = await readFile(file)
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' })
    res.end(data)
  } catch { res.writeHead(404).end() }
})

const python = join(ROOT, '.venv', 'Scripts', 'python.exe')
assert.ok(existsSync(python), 'create .venv and install server/requirements-dev.txt first')
const testDb = join(SERVER, '.test-data', 'browser.db')
const backend = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(API_PORT)], {
  cwd: SERVER,
  env: { ...process.env, DATABASE_URL: `sqlite:///${testDb.replaceAll('\\', '/')}` },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})
let backendLog = ''
backend.stdout.on('data', (chunk) => { backendLog = (backendLog + chunk).slice(-10000) })
backend.stderr.on('data', (chunk) => { backendLog = (backendLog + chunk).slice(-10000) })

let browser
try {
  await new Promise((resolveListen, reject) => {
    web.once('error', reject)
    web.listen(WEB_PORT, '127.0.0.1', resolveListen)
  })
  let healthy = false
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(`${API}/api/health`)
      if (response.ok) { healthy = true; break }
    } catch { /* wait for uvicorn */ }
    await new Promise((resolveWait) => setTimeout(resolveWait, 200))
  }
  assert.ok(healthy, `backend did not start:\n${backendLog}`)

  const candidates = [process.env.CHROMIUM_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean)
  const executablePath = candidates.find((path) => existsSync(path))
  browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await context.newPage()
  const consoleErrors = []
  const pageErrors = []
  const missing = []
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
  page.on('pageerror', (error) => pageErrors.push(String(error)))
  page.on('response', (response) => { if (response.status() === 404) missing.push(response.url()) })
  await page.addInitScript(() => localStorage.setItem('game.lumi.quality', '"low"'))

  const waitState = (state) => page.waitForFunction((expected) => window.__gameProbe()?.state === expected, state, { timeout: 90000 })
  const load = async () => {
    await page.goto(WEB, { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window.__GAME_READY__ === true, null, { timeout: 90000 })
    await page.waitForFunction(() => document.querySelector('[data-testid="online-badge"]')?.classList.contains('online'), null, { timeout: 15000 })
  }
  const token = () => page.evaluate(() => JSON.parse(localStorage.getItem('game.lumi.online.token')))
  const api = async (path, playerToken) => {
    const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${playerToken}` } })
    if (!response.ok) assert.fail(`${path}: ${response.status} ${await response.text()}`)
    return response.json()
  }
  const finishCurrentRun = async () => {
    await waitState('playing')
    await page.waitForFunction(() => ['gameover', 'victory'].includes(window.__gameProbe()?.state), null, { timeout: 90000 })
    await page.waitForFunction(() => {
      const element = document.querySelector('[data-testid="run-submission"]')
      return element && !element.textContent.includes('正在同步') && element.textContent.trim().length > 0
    }, null, { timeout: 15000 })
    return page.evaluate(() => window.__gameProbe())
  }

  await load()
  assert.equal(await page.locator('.challenge-options button').count(), 2)
  await page.screenshot({ path: join(SHOTS, 'online-01-menu.png') })

  await page.getByTestId('online-badge').click()
  const nickname = `联调雪友${String(Date.now()).slice(-6)}`
  await page.getByLabel('榜单昵称').fill(nickname)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.online-note')?.textContent.includes('昵称已保存'))
  await page.getByRole('button', { name: '关闭排行榜' }).click()

  const playerToken = await token()
  const challenges = await api('/api/v1/challenges/current', playerToken)
  const daily = challenges.challenges[0]
  await page.getByTestId('daily-challenge').click()
  await page.getByTestId('start-button').click()
  await waitState('countdown')
  const fixed = await page.evaluate(() => window.__gameProbe())
  assert.equal(fixed.challengeId, daily.id)
  assert.equal(fixed.seed, daily.seed)
  assert.equal(fixed.runStartZ, daily.startZ)
  await page.screenshot({ path: join(SHOTS, 'online-02-fixed-challenge.png') })
  await page.getByRole('button', { name: '返回雪境流光封面' }).click()
  await waitState('menu')

  await page.locator('.scene-card').first().click()
  await page.getByRole('button', { name: '无尽滑行 ENDLESS', exact: true }).click()
  await page.getByTestId('start-button').click()
  const onlineRun = await finishCurrentRun()
  assert.match(await page.getByTestId('run-submission').innerText(), /成绩已同步 · 当前第/)
  await page.getByRole('button', { name: '查看排行榜' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.leaderboard-body li').length > 0)
  assert.match(await page.locator('.leaderboard-body').innerText(), new RegExp(nickname))
  await page.screenshot({ path: join(SHOTS, 'online-03-leaderboard.png') })
  await page.getByRole('button', { name: '关闭排行榜' }).click()
  await page.getByRole('button', { name: '更换雪道', exact: true }).click()
  await waitState('menu')
  const profile = await api('/api/v1/players/me', playerToken)
  assert.ok(profile.records.find((record) => record.sceneId === 'dawn-range' && record.mode === 'endless').bestDistance >= Math.floor(onlineRun.distance))

  await context.setOffline(true)
  await page.getByTestId('start-button').click()
  const offlineRun = await finishCurrentRun()
  assert.match(await page.getByTestId('run-submission').innerText(), /不进入校验榜/)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('game.lumi.online.outbox')).length), 1)
  await page.getByRole('button', { name: '更换雪道', exact: true }).click()
  await waitState('menu')
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.waitForFunction(() => document.querySelector('[data-testid="online-badge"]')?.classList.contains('online'), null, { timeout: 15000 })
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('game.lumi.online.outbox') || '[]').length === 0, null, { timeout: 15000 })
  const syncedOffline = await api('/api/v1/players/me', playerToken)
  assert.ok(syncedOffline.records.some((record) => record.bestDistance >= Math.floor(offlineRun.distance)))

  const startResponse = page.waitForResponse((response) => response.url() === `${API}/api/v1/runs/start` && response.request().method() === 'POST')
  await page.getByTestId('start-button').click()
  assert.ok((await startResponse).ok())
  await waitState('playing')
  await context.setOffline(true)
  await finishCurrentRun()
  assert.match(await page.getByTestId('run-submission').innerText(), /补交本次在线结算/)
  const pending = await page.evaluate(() => JSON.parse(localStorage.getItem('game.lumi.online.outbox')))
  assert.ok(pending[0].runId, 'an interrupted online finish must retain runId')
  await page.getByRole('button', { name: '更换雪道', exact: true }).click()
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('game.lumi.online.outbox') || '[]').length === 0, null, { timeout: 15000 })

  assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join('\n')}`)
  assert.deepEqual(consoleErrors.filter((message) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(message)), [], `console errors: ${consoleErrors.join('\n')}`)
  assert.deepEqual(missing, [], `404 responses: ${missing.join('\n')}`)
  await context.close()

  const mobile = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  const phone = await mobile.newPage()
  await phone.addInitScript(() => localStorage.setItem('game.lumi.quality', '"low"'))
  await phone.goto(WEB, { waitUntil: 'networkidle' })
  await phone.waitForFunction(() => window.__GAME_READY__ === true, null, { timeout: 90000 })
  await phone.waitForFunction(() => document.querySelector('[data-testid="online-badge"]')?.classList.contains('online'), null, { timeout: 15000 })
  const startBox = await phone.getByTestId('start-button').boundingBox()
  assert.ok(startBox && startBox.y >= 0 && startBox.y + startBox.height <= 390, 'landscape start button must be fully visible')
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await phone.screenshot({ path: join(SHOTS, 'online-04-mobile-menu.png') })
  await phone.getByTestId('online-badge').click()
  const boardBox = await phone.locator('.leaderboard-card').boundingBox()
  assert.ok(boardBox && boardBox.y >= 0 && boardBox.y + boardBox.height <= 390, 'mobile leaderboard must fit landscape height')
  await phone.screenshot({ path: join(SHOTS, 'online-05-mobile-board.png') })
  await mobile.close()
  console.log('ONLINE VERIFY OK: guest, nickname, fixed challenge, ranked finish, cloud record, offline queue, interrupted finish retry and 844×390 layout')
} finally {
  if (browser) await browser.close()
  backend.kill()
  await new Promise((resolveClose) => web.close(resolveClose))
}
