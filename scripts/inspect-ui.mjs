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
mkdirSync(SHOTS, { recursive: true })
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.webp': 'image/webp' }
const server = createServer(async (req, res) => {
  try {
    const pathname = req.url.split('?')[0]
    const raw = pathname === '/' ? '/index.html' : pathname
    const file = resolve(DIST, '.' + decodeURIComponent(raw))
    if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return }
    const data = await readFile(file)
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream' })
    res.end(data)
  } catch { res.writeHead(404).end() }
})
await new Promise((resolveListen) => server.listen(0, resolveListen))
const port = server.address().port
const candidates = [process.env.CHROMIUM_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean)
const browser = await chromium.launch({ executablePath: candidates.find((path) => existsSync(path)), args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const errors = []
const missing = []
const watch = (page) => {
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('response', (response) => { if (response.status() === 404) missing.push(response.url()) })
}
const open = async (page) => {
  watch(page)
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.__GAME_READY__ === true, null, { timeout: 30000 })
  assert.equal(await page.locator('.error-layer').count(), 0)
}
const hold = async (page, locator, ms) => {
  const box = await locator.boundingBox()
  assert.ok(box)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up()
}
const swipe = async (page, session, from, to, axis, direction, verifyHeld) => {
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1], id: 1 }] })
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to[0], y: to[1], id: 1 }] })
  await page.waitForFunction(({ axis, direction }) => {
    const value = window.__gameProbe()[axis]
    return direction > 0 ? value > 0.5 : value < -0.5
  }, { axis, direction }, { timeout: 5000 })
  if (verifyHeld) {
    try { await verifyHeld() }
    catch (error) {
      console.log('SWIPE EFFECT TIMEOUT', axis, JSON.stringify(await page.evaluate(() => window.__gameProbe())))
      throw error
    }
  } else await page.waitForTimeout(280)
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForFunction((axis) => window.__gameProbe()[axis] === 0, axis)
}

const TEST_PART = process.env.LUMI_TEST_PART ?? 'all'
const SCENE_START = Number(process.env.LUMI_SCENE_START ?? 0)
const SCENE_END = Number(process.env.LUMI_SCENE_END ?? 5)

try {
  if (TEST_PART !== 'mobile') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await open(page)
  assert.equal(await page.locator('.scene-card').count(), 6)
  await page.getByRole('button', { name: '限时挑战 CHALLENGE', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: '限时挑战 CHALLENGE', exact: true }).getAttribute('aria-pressed'), 'true')
  assert.equal(await page.evaluate(() => window.__gameProbe().state), 'menu')
  await page.getByRole('button', { name: '无尽滑行 ENDLESS', exact: true }).click()

  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '流畅', exact: true }).click()
  await page.getByRole('button', { name: '精细', exact: true }).click()
  await page.waitForTimeout(250)
  await page.getByRole('button', { name: '自动', exact: true }).click()
  await page.getByRole('button', { name: '流畅', exact: true }).click()
  await page.getByRole('slider', { name: '音乐音量' }).fill('0.4')
  await page.getByRole('switch', { name: '减少动态效果' }).click()
  assert.equal(await page.getByRole('switch', { name: '减少动态效果' }).getAttribute('aria-checked'), 'true')
  await page.getByRole('switch', { name: '减少动态效果' }).click()
  await page.getByRole('switch', { name: '环境飘雪' }).click()
  assert.equal(await page.getByRole('switch', { name: '环境飘雪' }).getAttribute('aria-checked'), 'false')
  await page.getByRole('switch', { name: '环境飘雪' }).click()
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('button', { name: '关于游戏', exact: true }).click()
  assert.match(await page.locator('.about-disclaimer').innerText(), /localStorage/)
  await page.getByRole('button', { name: '关闭', exact: true }).click()

  const expected = ['dawn', 'forest', 'glacier', 'village', 'canyon', 'city']
  const ids = ['dawn-range', 'mist-pines', 'glass-glacier', 'lantern-village', 'scarlet-pass', 'neon-summit']
  for (let i = SCENE_START; i <= SCENE_END; i++) {
    await page.locator('.scene-card').nth(i).click()
    await page.waitForTimeout(500)
    assert.equal(await page.locator('#game-root').getAttribute('data-scene'), expected[i])
    await page.screenshot({ path: join(SHOTS, `scene-menu-${i + 1}.png`) })
    await page.getByTestId('start-button').click()
    await page.waitForFunction(() => window.__gameProbe().state === 'countdown')
    if (i === 0) await page.screenshot({ path: join(SHOTS, 'mobile-size-countdown-desktop.png') })
    await page.waitForFunction(() => window.__gameProbe().state === 'playing', null, { timeout: 90000 })
    await page.waitForTimeout(350)
    assert.equal(await page.evaluate(() => window.__LUMI_STATS__().scene), ids[i])
    await page.screenshot({ path: join(SHOTS, `scene-${i + 1}.png`) })
    await page.getByRole('button', { name: '返回雪境流光封面' }).click()
    await page.waitForFunction(() => window.__gameProbe().state === 'menu')
  }
  console.log('SCENE STATS', await page.evaluate(() => window.__LUMI_STATS__()))
  await page.close()
  }

  if (TEST_PART !== 'desktop') {
  const mobile = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  await open(mobile)
  await mobile.screenshot({ path: join(SHOTS, 'mobile-menu.png') })
  await mobile.getByTestId('start-button').tap()
  await mobile.waitForFunction(() => window.__gameProbe().state === 'playing', null, { timeout: 30000 })
  await mobile.getByTestId('camera-button').tap()
  await mobile.waitForFunction(() => window.__gameProbe().cameraView === 'first')
  await mobile.screenshot({ path: join(SHOTS, 'mobile-first-person.png') })
  await mobile.getByTestId('camera-button').tap()
  await mobile.waitForFunction(() => window.__gameProbe().cameraView === 'third')
  const touch = await mobile.context().newCDPSession(mobile)
  const beforeRight = await mobile.evaluate(() => window.__gameProbe().x)
  await swipe(mobile, touch, [360, 180], [480, 180], 'inputX', 1)
  assert.ok((await mobile.evaluate(() => window.__gameProbe().x)) > beforeRight, 'real right swipe must carve right')
  const beforeLeft = await mobile.evaluate(() => window.__gameProbe().x)
  await swipe(mobile, touch, [480, 180], [360, 180], 'inputX', -1)
  assert.ok((await mobile.evaluate(() => window.__gameProbe().x)) < beforeLeft, 'real left swipe must carve left')
  const beforeTuck = await mobile.evaluate(() => window.__gameProbe().speed)
  await swipe(mobile, touch, [420, 245], [420, 125], 'inputZ', 1, () =>
    mobile.waitForFunction((speed) => window.__gameProbe().speed > speed, beforeTuck, { timeout: 5000 }))
  assert.ok((await mobile.evaluate(() => window.__gameProbe().speed)) > beforeTuck, 'up swipe must tuck and accelerate')
  const beforeBrake = await mobile.evaluate(() => window.__gameProbe().speed)
  await swipe(mobile, touch, [420, 125], [420, 245], 'inputZ', -1, () =>
    mobile.waitForFunction((speed) => window.__gameProbe().speed < speed, beforeBrake, { timeout: 5000 }))
  assert.ok((await mobile.evaluate(() => window.__gameProbe().speed)) < beforeBrake, 'down swipe must brake')
  await hold(mobile, mobile.getByRole('button', { name: '向右换刃', exact: true }), 220)
  await mobile.getByRole('button', { name: '跳跃', exact: true }).tap()
  await mobile.waitForFunction(() => window.__gameProbe().air > 0, null, { timeout: 10000 })
  await mobile.screenshot({ path: join(SHOTS, 'mobile-gameplay.png') })
  assert.equal(await mobile.locator('.orientation-layer').isVisible(), false)
  await mobile.setViewportSize({ width: 390, height: 844 })
  await mobile.waitForFunction(() => window.__gameProbe().state === 'paused')
  assert.equal(await mobile.locator('.orientation-layer').isVisible(), true)
  await mobile.close()
  }

  assert.deepEqual(errors, [], `console errors: ${errors.join('\n')}`)
  assert.deepEqual(missing, [], `404 responses: ${missing.join('\n')}`)
  console.log(`UI INSPECTION OK (${TEST_PART}): scene/UI checks, real-touch controls where selected, zero errors/404`)
} finally {
  await browser.close()
  server.close()
}
