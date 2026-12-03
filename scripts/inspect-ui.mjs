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
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' }
const server = createServer(async (req, res) => {
  try {
    const raw = req.url === '/' ? '/index.html' : req.url.split('?')[0]
    const file = resolve(DIST, '.' + decodeURIComponent(raw))
    if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return }
    const data = await readFile(file)
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream' })
    res.end(data)
  } catch { res.writeHead(404).end() }
})
await new Promise((resolveListen) => server.listen(0, resolveListen))
const port = server.address().port
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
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
  await page.waitForFunction(() => window.__GAME_READY__ === true)
  await page.waitForTimeout(500)
  assert.equal(await page.locator('.error-layer').count(), 0, 'unexpected WebGL error layer')
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await open(page)
  assert.equal(await page.locator('.scene-card').count(), 6)
  await page.getByRole('button', { name: '限时挑战 CHALLENGE', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: '限时挑战 CHALLENGE', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: '无尽滑行 ENDLESS', exact: true }).click()

  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '流畅', exact: true }).click()
  await page.getByRole('button', { name: '精细', exact: true }).click()
  await page.getByRole('button', { name: '自动', exact: true }).click()
  await page.getByRole('slider', { name: '音乐音量' }).fill('0.4')
  await page.getByRole('switch', { name: '减少动态效果' }).click()
  assert.equal(await page.getByRole('switch', { name: '减少动态效果' }).getAttribute('aria-checked'), 'true')
  await page.getByRole('switch', { name: '减少动态效果' }).click()
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('button', { name: '关于此版本' }).click()
  assert.match(await page.locator('.about-disclaimer').innerText(), /不包含最终角色模型/)
  await page.getByRole('button', { name: '关闭', exact: true }).click()

  const expected = ['dawn', 'forest', 'glacier', 'village', 'canyon', 'city']
  for (let i = 0; i < expected.length; i++) {
    await page.locator('.scene-card').nth(i).click()
    await page.waitForTimeout(520)
    assert.equal(await page.locator('#game-root').getAttribute('data-scene'), expected[i])
    await page.getByRole('button', { name: /进入雪境/ }).click()
    await page.waitForTimeout(650)
    assert.equal(await page.evaluate(() => window.__LUMI_STATS__().scene), ['dawn-range', 'mist-pines', 'glass-glacier', 'lantern-village', 'scarlet-pass', 'neon-summit'][i])
    await page.screenshot({ path: join(SHOTS, `scene-${i + 1}.png`) })
    await page.getByRole('button', { name: /返回封面/ }).first().click()
    await page.waitForTimeout(300)
  }

  await page.getByRole('button', { name: /进入雪境/ }).click()
  await page.getByRole('button', { name: /自动漫游/ }).click()
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => window.__LUMI_STATS__().cameraMode), 'cruise')
  await page.getByRole('button', { name: /自由观景/ }).click()
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('dialog', { name: '暂停菜单' }).count(), 1)
  await page.getByRole('button', { name: /继续观景/ }).click()
  await page.getByRole('button', { name: '下一场景' }).click()
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => window.__LUMI_STATS__().scene), 'dawn-range')
  await page.close()

  const mobile = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  await open(mobile)
  await mobile.screenshot({ path: join(SHOTS, 'mobile-menu.png') })
  await mobile.getByRole('button', { name: /进入雪境/ }).click()
  await mobile.waitForTimeout(500)
  await mobile.screenshot({ path: join(SHOTS, 'mobile-preview.png') })
  assert.equal(await mobile.locator('.orientation-layer').isVisible(), false)
  await mobile.setViewportSize({ width: 390, height: 844 })
  await mobile.waitForTimeout(250)
  assert.equal(await mobile.locator('.orientation-layer').isVisible(), true)
  await mobile.close()

  assert.deepEqual(errors, [], `console errors: ${errors.join('\n')}`)
  assert.deepEqual(missing, [], `404 responses: ${missing.join('\n')}`)
  console.log('UI INSPECTION OK: six scenes, modes, settings, camera, pause, mobile landscape and portrait passed')
} finally {
  await browser.close()
  server.close()
}
