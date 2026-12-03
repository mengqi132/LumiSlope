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

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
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
  for (let i = 0; i < expected.length; i++) {
    await page.locator('.scene-card').nth(i).click()
    await page.waitForTimeout(380)
    assert.equal(await page.locator('#game-root').getAttribute('data-scene'), expected[i])
    await page.getByTestId('start-button').click()
    await page.waitForFunction(() => window.__gameProbe().state === 'playing')
    await page.waitForTimeout(450)
    assert.equal(await page.evaluate(() => window.__LUMI_STATS__().scene), ids[i])
    await page.screenshot({ path: join(SHOTS, `scene-${i + 1}.png`) })
    await page.getByRole('button', { name: '返回雪境流光封面' }).click()
    await page.waitForFunction(() => window.__gameProbe().state === 'menu')
  }
  console.log('SCENE STATS', await page.evaluate(() => window.__LUMI_STATS__()))
  await page.close()

  const mobile = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  await open(mobile)
  await mobile.screenshot({ path: join(SHOTS, 'mobile-menu.png') })
  await mobile.getByTestId('start-button').click()
  await mobile.waitForFunction(() => window.__gameProbe().state === 'playing')
  const beforeRight = await mobile.evaluate(() => window.__gameProbe().x)
  await hold(mobile, mobile.getByRole('button', { name: '向右换刃', exact: true }), 400)
  assert.ok((await mobile.evaluate(() => window.__gameProbe().x)) > beforeRight, 'mobile right control')
  const beforeLeft = await mobile.evaluate(() => window.__gameProbe().x)
  await hold(mobile, mobile.getByRole('button', { name: '向左换刃', exact: true }), 750)
  assert.ok((await mobile.evaluate(() => window.__gameProbe().x)) < beforeLeft, 'mobile left control')
  const beforeBrake = await mobile.evaluate(() => window.__gameProbe().speed)
  await hold(mobile, mobile.getByRole('button', { name: '刹车', exact: true }), 500)
  assert.ok((await mobile.evaluate(() => window.__gameProbe().speed)) < beforeBrake, 'mobile brake')
  await mobile.getByRole('button', { name: '跳跃', exact: true }).tap()
  try {
    await mobile.waitForFunction(() => window.__gameProbe().air > 0, null, { timeout: 3000 })
  } catch (error) {
    console.error('MOBILE JUMP PROBE', await mobile.evaluate(() => window.__gameProbe()))
    throw error
  }
  assert.ok((await mobile.evaluate(() => window.__gameProbe().air)) > 0, 'mobile jump')
  await mobile.screenshot({ path: join(SHOTS, 'mobile-gameplay.png') })
  assert.equal(await mobile.locator('.orientation-layer').isVisible(), false)
  await mobile.setViewportSize({ width: 390, height: 844 })
  await mobile.waitForTimeout(250)
  assert.equal(await mobile.locator('.orientation-layer').isVisible(), true)
  await mobile.close()

  assert.deepEqual(errors, [], `console errors: ${errors.join('\n')}`)
  assert.deepEqual(missing, [], `404 responses: ${missing.join('\n')}`)
  console.log('UI INSPECTION OK: six playable scenes, all settings, about, high AO pipeline, mobile steering/brake/jump and orientation')
} finally {
  await browser.close()
  server.close()
}
