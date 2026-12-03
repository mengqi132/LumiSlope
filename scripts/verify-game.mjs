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
const waitState = (state) => page.waitForFunction((expected) => window.__gameProbe()?.state === expected, state, { timeout: 15000 })

try {
  await page.goto(`http://127.0.0.1:${port}/?verify=1`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.__GAME_READY__ === true, null, { timeout: 30000 })
  assert.equal(await page.locator('.error-layer').count(), 0)
  assert.equal(await page.locator('.scene-card').count(), 6)
  await page.screenshot({ path: join(SHOTS, '01-title.png') })

  await page.keyboard.press('Space')
  await waitState('playing')
  let before = await probe()
  await page.keyboard.down('KeyW'); await page.waitForTimeout(500); await page.keyboard.up('KeyW')
  let after = await probe()
  assert.ok(after.z < before.z - 0.05, 'W must accelerate downhill along negative Z')
  before = after
  await page.keyboard.down('KeyD'); await page.waitForTimeout(500); await page.keyboard.up('KeyD')
  after = await probe()
  assert.ok(after.x > before.x + 0.05, 'D must carve right')
  before = after
  await page.keyboard.down('KeyA'); await page.waitForTimeout(500); await page.keyboard.up('KeyA')
  after = await probe()
  assert.ok(after.x < before.x - 0.05, 'A must carve left')
  before = after
  await page.keyboard.down('KeyS'); await page.waitForTimeout(650); await page.keyboard.up('KeyS')
  after = await probe()
  assert.ok(after.speed < before.speed, 'S must brake')
  await page.screenshot({ path: join(SHOTS, '02-early-gameplay.png') })

  await page.keyboard.press('Space')
  try {
    await page.waitForFunction(() => window.__gameProbe().air > 0, null, { timeout: 3000 })
  } catch (error) {
    console.error('KEYBOARD JUMP PROBE', await probe())
    throw error
  }
  assert.ok((await probe()).air > 0, 'Space must jump')
  await page.keyboard.press('Escape')
  await waitState('paused')
  before = await probe()
  await page.waitForTimeout(350)
  after = await probe()
  assert.equal(after.z, before.z, 'pause must freeze gameplay')
  await page.screenshot({ path: join(SHOTS, '03-paused.png') })
  await page.getByTestId('resume-button').click()
  await waitState('playing')

  const approached = await page.evaluate(() => window.__LUMI_VERIFY__.approachObstacle())
  assert.ok(approached, 'a real obstacle must be available')
  await waitState('gameover')
  assert.match(await page.getByTestId('result-title').innerText(), /再听一次风/)
  await page.screenshot({ path: join(SHOTS, '04-gameover.png') })
  await page.getByTestId('restart-button').click()
  await waitState('playing')
  assert.ok((await probe()).distance < 25, 'restart must reset distance')

  await page.getByRole('button', { name: '返回雪境流光封面' }).click()
  await waitState('menu')
  await page.getByRole('button', { name: '限时挑战 CHALLENGE', exact: true }).click()
  assert.equal((await probe()).state, 'menu', 'mode selection must not start gameplay')
  await page.getByTestId('start-button').click()
  await waitState('playing')
  await page.evaluate(() => window.__LUMI_VERIFY__.warp(1194))
  await waitState('victory')
  assert.match(await page.getByTestId('result-title').innerText(), /循光抵达/)
  await page.screenshot({ path: join(SHOTS, '05-victory.png') })
  await page.getByTestId('restart-button').click()
  await waitState('playing')

  await page.getByRole('button', { name: '返回雪境流光封面' }).click()
  await waitState('menu')
  await page.locator('.scene-card').nth(5).click()
  await page.getByRole('button', { name: '无尽滑行 ENDLESS', exact: true }).click()
  await page.getByTestId('start-button').click()
  await waitState('playing')
  await page.evaluate(() => window.__LUMI_VERIFY__.warp(260))
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(SHOTS, '06-busiest-city.png') })
  const stats = await page.evaluate(() => window.__LUMI_STATS__())
  assert.equal(stats.scene, 'neon-summit')
  assert.ok(stats.calls > 0 && stats.triangles > 0 && stats.entities > 0)
  console.log('BUSIEST STATS', JSON.stringify(stats))
  await page.keyboard.press('KeyM')
  assert.equal(await page.getByRole('button', { name: '开启声音', exact: true }).count(), 1)

  assert.deepEqual(errors, [], `console errors: ${errors.join('\n')}`)
  assert.deepEqual(missing, [], `404 responses: ${missing.join('\n')}`)
  console.log('VERIFY OK: title, W/A/S/D, jump, pause, real collision, restart, real distance victory, busiest city, mute, zero errors/404')
} finally {
  await browser.close()
  server.close()
}
