import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync, mkdirSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const DIST = join(ROOT, 'dist')
const SHOTS = join(ROOT, 'verification-shots')
const PART = process.env.LUMI_TEST_PART || 'all'
assert.ok(['all', 'controls', 'collisions', 'finish'].includes(PART), 'LUMI_TEST_PART must be all, controls, collisions or finish')
const includesPart = (part) => PART === 'all' || PART === part
mkdirSync(SHOTS, { recursive: true })
assert.ok(existsSync(join(DIST, 'index.html')), 'run npm run build first')
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.png': 'image/png' }
const server = createServer(async (req, res) => {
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
await new Promise((resolveListen) => server.listen(0, resolveListen))
const port = server.address().port
const candidates = [process.env.CHROMIUM_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean)
const executablePath = candidates.find((path) => existsSync(path))
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
const errors = []
const missing = []
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
page.on('pageerror', (error) => errors.push(String(error)))
page.on('response', (response) => { if (response.status() === 404) missing.push(response.url()) })
const probe = () => page.evaluate(() => window.__gameProbe())
const waitState = (state) => page.waitForFunction((expected) => window.__gameProbe()?.state === expected, state, { timeout: 90000 })

try {
  await page.addInitScript(() => localStorage.setItem('game.lumi.quality', '"low"'))
  const loadTitle = async () => {
    await page.goto(`http://127.0.0.1:${port}/?verify=1`, { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window.__GAME_READY__ === true, null, { timeout: 90000 })
    assert.equal(await page.locator('.error-layer').count(), 0)
    assert.equal(await page.locator('.scene-card').count(), 6)
  }
  const startFromTitle = async () => {
    await page.getByTestId('start-button').click()
    await waitState('countdown')
  }

  if (includesPart('controls')) {
    await loadTitle()
    await page.screenshot({ path: join(SHOTS, '01-title.png') })
    await page.keyboard.press('Space')
    await waitState('countdown')
    const firstStart = await probe()
    assert.equal(firstStart.countdown, 3)
    await page.waitForTimeout(500)
    let after = await probe()
    assert.equal(after.z, firstStart.z, 'countdown must freeze downhill position')
    assert.equal(after.distance, 0, 'countdown must freeze distance and scoring')
    assert.equal(after.speed, 0, 'countdown must not build speed')
    await page.screenshot({ path: join(SHOTS, '02-countdown.png') })
    await waitState('playing')
    assert.ok((await probe()).distance < 2, 'movement begins only after countdown')
    const firstObstacle = await page.evaluate(() => window.__LUMI_VERIFY__.nearestObstacle())
    assert.ok(firstObstacle, 'an obstacle is generated ahead')
    assert.ok(firstStart.runStartZ - firstObstacle.z >= 50, 'first obstacle must be at least 50 m from the random start')

    let before = await probe()
    await page.keyboard.down('KeyW')
    await page.waitForFunction((startZ) => window.__gameProbe().inputZ > 0.5 && window.__gameProbe().z < startZ - 0.1, before.z, { timeout: 5000 })
    await page.waitForTimeout(300)
    await page.keyboard.up('KeyW')
    after = await probe()
    assert.ok(after.z < before.z - 0.05 && after.inputZ >= 0, 'W must accelerate downhill along negative Z')
    before = after
    await page.keyboard.down('KeyD')
    await page.waitForFunction((startX) => window.__gameProbe().inputX > 0.5 && window.__gameProbe().x > startX + 0.05, before.x, { timeout: 5000 })
    await page.keyboard.up('KeyD')
    after = await probe()
    assert.ok(after.x > before.x + 0.05, 'D must carve right')
    before = after
    await page.keyboard.down('KeyA')
    await page.waitForFunction((startX) => window.__gameProbe().inputX < -0.5 && window.__gameProbe().x < startX - 0.05, before.x, { timeout: 5000 })
    await page.keyboard.up('KeyA')
    after = await probe()
    assert.ok(after.x < before.x - 0.05, 'A must carve left')
    before = after
    await page.keyboard.down('KeyS')
    await page.waitForFunction((speed) => window.__gameProbe().inputZ < -0.5 && window.__gameProbe().speed < speed - 0.05, before.speed, { timeout: 5000 })
    await page.keyboard.up('KeyS')
    after = await probe()
    assert.ok(after.speed < before.speed, 'S must brake')

    assert.equal((await probe()).cameraView, 'third')
    assert.equal((await probe()).riderVisible, true)
    console.log('THIRD PERSON PROBE', JSON.stringify(await probe()))
    await page.screenshot({ path: join(SHOTS, '03-third-person.png') })
    await page.keyboard.press('KeyC')
    await page.waitForFunction(() => window.__gameProbe().cameraView === 'first')
    assert.equal(await page.locator('#game-root').getAttribute('data-camera'), 'first')
    await page.screenshot({ path: join(SHOTS, '04-first-person.png') })
    await page.getByTestId('camera-button').click()
    await page.waitForFunction(() => window.__gameProbe().cameraView === 'third')

    await page.keyboard.press('Space')
    await page.waitForFunction(() => window.__gameProbe().air > 2, null, { timeout: 10000 })
    await page.screenshot({ path: join(SHOTS, '05-high-jump.png') })
    await page.keyboard.press('Escape')
    await waitState('paused')
    before = await probe()
    await page.waitForTimeout(350)
    after = await probe()
    assert.equal(after.z, before.z, 'pause must freeze gameplay')
    await page.screenshot({ path: join(SHOTS, '06-paused.png') })
    await page.getByTestId('resume-button').click()
    await waitState('playing')
    console.log('CONTROLS OK')
  }

  if (includesPart('collisions')) {
    await loadTitle()
    await startFromTitle()
    const firstStart = await probe()
    await waitState('playing')
    const approached = await page.evaluate(() => window.__LUMI_VERIFY__.approachObstacle())
    assert.ok(approached, 'a real obstacle must be available')
    await waitState('gameover')
    assert.match(await page.getByTestId('result-title').innerText(), /再听一次风/)
    await page.screenshot({ path: join(SHOTS, '07-gameover.png') })
    await page.getByTestId('restart-button').click()
    await waitState('countdown')
    let randomStart = await probe()
    for (let attempt = 0; randomStart.runStartZ === firstStart.runStartZ && attempt < 2; attempt++) {
      await page.getByRole('button', { name: '返回雪境流光封面' }).click()
      await waitState('menu')
      await startFromTitle()
      randomStart = await probe()
    }
    assert.notEqual(randomStart.runStartZ, firstStart.runStartZ, 'restarts must choose a new random start')
    await waitState('playing')
    assert.ok((await probe()).distance < 25, 'restart resets distance and preserves countdown')

    const hurdle = await page.evaluate(() => window.__LUMI_VERIFY__.approachHurdle(false))
    assert.ok(hurdle, 'a jump-only hurdle must be available')
    await waitState('gameover')
    assert.match(await page.locator('.result-card > p').innerText(), /低栏/)
    await page.screenshot({ path: join(SHOTS, '08-hurdle-collision.png') })
    await page.getByTestId('restart-button').click()
    await waitState('playing')
    const jumpedHurdle = await page.evaluate(() => window.__LUMI_VERIFY__.approachHurdle(true))
    assert.ok(jumpedHurdle)
    await page.waitForFunction(() => window.__gameProbe().air > 1.2, null, { timeout: 10000 })
    await page.screenshot({ path: join(SHOTS, '09-hurdle-jump.png') })
    await page.waitForFunction((targetZ) => {
      const current = window.__gameProbe()
      return current.state === 'playing' && current.z < targetZ - 0.8
    }, jumpedHurdle.z, { timeout: 10000 })
    console.log('COLLISIONS OK')
  }

  if (includesPart('finish')) {
    await loadTitle()
    await page.getByRole('button', { name: '限时挑战 CHALLENGE', exact: true }).click()
    assert.equal((await probe()).state, 'menu', 'mode selection must not start gameplay')
    await startFromTitle()
    await waitState('playing')
    await page.evaluate(() => window.__LUMI_VERIFY__.warp(1194))
    await waitState('victory')
    assert.match(await page.getByTestId('result-title').innerText(), /循光抵达/)
    await page.screenshot({ path: join(SHOTS, '10-victory.png') })

    await page.getByRole('button', { name: '更换雪道', exact: true }).click()
    await waitState('menu')
    await page.locator('.scene-card').nth(5).click()
    await page.getByRole('button', { name: '无尽滑行 ENDLESS', exact: true }).click()
    await startFromTitle()
    await waitState('playing')
    await page.evaluate(() => window.__LUMI_VERIFY__.warp(260))
    await page.waitForTimeout(500)
    await page.screenshot({ path: join(SHOTS, '11-busiest-city.png') })
    const stats = await page.evaluate(() => window.__LUMI_STATS__())
    assert.equal(stats.scene, 'neon-summit')
    assert.ok(stats.calls > 0 && stats.triangles > 0 && stats.entities > 0)
    console.log('BUSIEST STATS', JSON.stringify(stats))
    await page.keyboard.press('KeyM')
    assert.equal(await page.getByRole('button', { name: '开启声音', exact: true }).count(), 1)
    console.log('FINISH OK')
  }

  assert.deepEqual(errors, [], `console errors: ${errors.join('\n')}`)
  assert.deepEqual(missing, [], `404 responses: ${missing.join('\n')}`)
  console.log(`VERIFY OK (${PART}): zero console errors/404; all assertions in this part passed`)
} finally {
  await browser.close()
  server.close()
}
