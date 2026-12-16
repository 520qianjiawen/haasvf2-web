import { strict as assert } from 'node:assert'
import { mkdir, stat } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const offline = process.argv.includes('--standalone')
const file = 'release/VF-2-Simulator.html'
await stat(offline ? file : 'dist/index.html')
await mkdir('test-results', { recursive: true })
const server = offline ? null : await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const url = offline ? pathToFileURL(file).href : 'http://127.0.0.1:' + server.httpServer.address().port + '/'
const errors = []
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] })
const labeled = (page, name) => page.getByRole('button', { name, exact: true })
const button = (page, name) => labeled(page, name).first().click()
const screen = (page) => page.locator('.metal-face .lcd')
const status = (page) => page.locator('.app-header .state')
const waitStatus = (page, value) => status(page).filter({ hasText: value }).waitFor()
const shot = async (page, name) => {
  await page.screenshot({ path: 'test-results/' + (offline ? 'offline-' : '') + name + '.png' })
}
async function checkScreens(page) {
  for (const key of [
    'CURRENT COMMANDS',
    'DIAGNOSTIC',
    'POSITION',
    'OFFSET',
    'OFFSET',
    'LIST PROGRAM',
    'SETTING',
    'ALARMS',
    'GRAPHICS',
    'MEMORY',
  ]) {
    await page.locator('button.key[data-name="' + key + '"]').click()
    const clipped = await page
      .locator('.bezel .display-content')
      .evaluate((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
    assert.equal(clipped, false, 'Clipped LCD screen: ' + key)
  }
}
async function open(options) {
  const page = await browser.newPage(options)
  page.setDefaultTimeout(20000)
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('websocket', (socket) => errors.push('Unexpected WebSocket ' + socket.url()))
  await page.route('**/*', async (route) => {
    const target = route.request().url()
    if ((offline && target === url) || (!offline && target.startsWith(url))) return route.continue()
    errors.push('Unexpected request ' + target)
    await route.abort()
  })
  if (offline) await page.context().setOffline(true)
  await page.goto(url, { waitUntil: 'networkidle' })
  await waitStatus(page, '待機中')
  await page.evaluate(() => document.fonts.ready)
  assert.ok(await page.locator('.world canvas').evaluate((el) => !!el.getContext('webgl2')))
  assert.equal(await page.locator('.view-error').count(), 0)
  assert.ok((await page.locator('.keypad button').count()) > 120)
  return page
}
async function desktop() {
  const page = await open({ viewport: { width: 1440, height: 900 } })
  const click = (name) => button(page, name)
  const has = (text) => screen(page).getByText(text, { exact: true }).first().waitFor()
  const xyz = async () => page.locator('.dro div span').allTextContents()
  const speed = (n) => page.locator('.speed select').selectOption(String(n))
  assert.deepEqual(await xyz(), ['0.000', '0.000', '70.000'])
  await shot(page, 'desktop')
  console.log('Loaded ' + (offline ? 'offline HTML' : 'local production build') + ' with WebGL 2')
  if (!offline) {
    // Picking the in-scene LCD and keyboard opens their respective enlarged controls.
    await page.mouse.click(536, 428)
    await page.getByRole('dialog', { name: 'コントロール画面' }).waitFor()
    await click('閉じる')
    await page.mouse.click(534, 507)
    await page.getByRole('dialog', { name: '拡大キー' }).waitFor()
    await click('閉じる')
  }
  await click('CYCLE START')
  await waitStatus(page, '運転中')
  await page.locator('.lcd-data').getByText('4800 RPM').first().waitFor()
  await click('FEED HOLD')
  await waitStatus(page, '一時停止')
  const before = await xyz()
  await page.waitForTimeout(950)
  assert.deepEqual(await xyz(), before)
  await shot(page, 'feed-hold')
  await speed(20)
  await click('CYCLE START')
  await waitStatus(page, '加工完了')
  await click('上面')
  await page.waitForTimeout(1200)
  await shot(page, 'pocket')
  assert.deepEqual(await xyz(), ['0.000', '0.000', '70.000'])
  await has('Tool 02')
  await click('加工面を測定')
  const box = await page.locator('.world canvas').boundingBox()
  const probe = async (dx) => page.mouse.click(box.x + box.width / 2 + dx, box.y + box.height / 2)
  await probe(0)
  await page
    .locator('.probe')
    .getByText(/Z -5.00/)
    .waitFor()
  await probe(180)
  await page
    .locator('.probe')
    .getByText(/ΔZ 5.00/)
    .waitFor()
  await page.waitForTimeout(500)
  await shot(page, 'measurement')
  await click('測定を終了')
  await click('設定')
  const cm3 = await page.locator('.material-readout span').innerText()
  assert.ok(parseFloat(cm3.match(/[0-9.]+/)[0]) > 20, cm3)
  await click('ワークを交換')
  await click('交換する')
  await waitStatus(page, '待機中')
  console.log('Cut the complete pocket and four holes, feed hold/resume and stock change passed:', cm3)
  await click('MDI')
  await page.keyboard.type('G90 G00 X12 Y-20 Z40')
  await page.keyboard.press('Enter')
  await click('CYCLE START')
  await waitStatus(page, '待機中')
  assert.deepEqual(await xyz(), ['12.000', '-20.000', '40.000'])
  await click('HANDLE JOG')
  await click('.01 10.')
  await page.getByRole('slider').hover()
  await page.mouse.wheel(0, -100)
  await page.locator('.dro div span').getByText('12.100').first().waitFor()
  await click('OFFSET')
  await click('OFFSET')
  await page.locator('.offsets tbody tr').first().locator('td').first().click()
  await page.keyboard.type('-380.5')
  await page.keyboard.press('Enter')
  await has('-380.500')
  assert.equal((await xyz())[0], '11.600')
  await click('EMERGENCY STOP')
  await waitStatus(page, '非常停止')
  await click('CYCLE START')
  await waitStatus(page, '非常停止')
  await click('EMERGENCY STOP')
  await waitStatus(page, 'アラーム')
  await click('RESET')
  await waitStatus(page, '待機中')
  console.log('MDI, jog wheel, offset, latched stop and recovery passed')
  await click('設定')
  await click('機械とワークを初期状態に戻す')
  await click('初期状態に戻す')
  assert.deepEqual(await xyz(), ['0.000', '0.000', '70.000'])
  await has('Tool 01')
  await page.locator('.file-button').click()
  await page.getByText('O01004.nc', { exact: true }).first().click()
  await click('上面')
  await click('工具経路')
  await click('CYCLE START')
  await waitStatus(page, '加工完了')
  await has('Tool 03')
  await page.waitForTimeout(700)
  await shot(page, 'frame')
  await click('工具経路')
  console.log('Restored the setup and completed the cutter compensation example')
  if (offline) {
    await page.close()
    return
  }
  await click('POWER OFF')
  await waitStatus(page, '電源オフ')
  await click('POWER ON')
  await waitStatus(page, '原点復帰待ち')
  await click('POWER UP')
  await waitStatus(page, '待機中')
  await click('POSITION')
  await click('Machine')
  assert.deepEqual(await page.locator('.axis-read span').allTextContents(), ['0.000', '0.000', '0.000'])
  await click('ドアを開く')
  await waitStatus(page, 'ドア開放')
  await click('CYCLE START')
  await waitStatus(page, 'ドア開放')
  await page.waitForTimeout(1000)
  await shot(page, 'open')
  await click('ドアを閉じる')
  await page.waitForTimeout(1200)
  await click('MEMORY')
  await page.locator('.file-button').click()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'test.nc', mimeType: 'text/plain', buffer: Buffer.from('O1234\nG00 X1000\nM30') })
  await page.locator('.validation.invalid').waitFor()
  await page.getByRole('textbox', { name: 'Gコード' }).fill('O1234\nG90 G54 G00 X2. Y0.\nG43 H02 Z50.\nM30')
  await page.locator('.validation.valid').waitFor()
  await shot(page, 'editor')
  await click('新規保存して選択')
  assert.equal(await page.locator('.file-button b').textContent(), 'test.nc')
  await waitStatus(page, '待機中')
  const held = await xyz()
  await click('GRAPHICS')
  await page.locator('.graphics-view svg path').first().waitFor()
  await click('CYCLE START')
  await waitStatus(page, '待機中')
  assert.deepEqual(await xyz(), held)
  await click('PROGRAM')
  await click('SINGLE BLOCK')
  await click('CYCLE START')
  await waitStatus(page, '一時停止')
  assert.equal((await xyz())[0], '2.000')
  await click('SINGLE BLOCK')
  await click('CYCLE START')
  await waitStatus(page, '加工完了')
  assert.equal((await xyz())[2], '50.000')
  await click('画面を拡大')
  await page.locator('.expanded-lcd').waitFor()
  await click('閉じる')
  await page.reload({ waitUntil: 'networkidle' })
  await click('LIST PROGRAM')
  await has('test.nc')
  await checkScreens(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await click('MEMORY')
  await shot(page, 'laptop')
  await page.close()
  console.log(
    'Power up, homing, door hold, file validation, editing, graphics, single block and storage passed',
  )
}
async function mobile() {
  const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const tap = (name) => labeled(page, name).first().tap()
  await shot(page, 'phone')
  await tap('キーを拡大')
  const modal = page.getByRole('dialog')
  await labeled(modal, 'HANDLE JOG').tap()
  await tap('ジョグ')
  await labeled(modal, '+Z').tap()
  await shot(page, 'phone-jog')
  assert.ok(parseFloat(await modal.locator('.axis-read').nth(2).locator('span').textContent()) > 70)
  await tap('閉じる')
  await checkScreens(page)
  for (const [width, height] of [
    [375, 667],
    [768, 1024],
    [1024, 768],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(200)
    const data = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      screen: document.querySelector('.bezel').getBoundingClientRect().width,
      keys: document.querySelector('.keypad').getBoundingClientRect().width,
      machine: document.querySelector('.world canvas').getBoundingClientRect().height,
    }))
    assert.ok(data.width <= width + 1, JSON.stringify(data))
    assert.ok(data.screen > 196 && data.keys > 196 && data.machine > 200, JSON.stringify(data))
    await shot(page, width + 'x' + height)
  }
  await page.close()
  console.log('Touch and responsive layout checks passed')
}
try {
  await desktop()
  if (!offline) await mobile()
  assert.deepEqual(errors, [])
  console.log('No browser errors or external network requests')
} finally {
  await browser.close()
  if (server) await server.close()
  if (errors.length) console.error(errors)
}
