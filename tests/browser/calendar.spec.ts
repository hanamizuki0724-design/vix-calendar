import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.beforeEach(async ({page}) => {
  await page.clock.install({time:new Date('2026-12-17T00:00:00Z')})
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'次のVIX満期まで34日'})).toBeVisible()
})
for (const width of [360,390,1100]) {
  test('表示幅 ' + width + 'px', async ({page}) => {
    await page.setViewportSize({width,height:850})
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const months = await page.locator('.month').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().top))
    if (width <= 390) expect(months[1]).toBeGreaterThan(months[0])
    else expect(months[1]).toBe(months[0])
    await expect(page.getByRole('button',{name:'2027年1月20日（水）、満期日'})).toBeVisible()
    expect(await page.locator('.day').first().evaluate(n => n.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  })
}
test('キーボードで日を選び、指標を絞り込む', async ({page}) => {
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button',{name:'前の月'})).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button',{name:'次の月'})).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading',{name:'2027年2月'})).toBeVisible()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.locator('#selected')).toHaveText(/2027年1月1日/)
  await page.getByRole('button',{name:'星5だけ'}).click()
  await expect(page.locator('#upcoming li')).toHaveCount(6)
  await page.getByRole('button',{name:'すべて見る'}).click()
  expect(await page.locator('#upcoming li').count()).toBeGreaterThan(6)
  await expect(page.locator('#upcoming')).not.toContainText('星4')
})
test('メモを保持・再読込・削除・取り消し・書き出し・読み込みできる', async ({page}) => {
  const memo = page.getByRole('textbox',{name:'この日のメモ'})
  const first = page.locator('[data-date="2026-12-17"]')
  const other = page.locator('[data-date="2026-12-19"]')
  const payload = '<img src=x onerror="window.injected=true">'
  await memo.fill(payload)
  await other.click()
  await expect(memo).toHaveValue('')
  await first.click()
  await expect(memo).toHaveValue(payload)
  await expect(page.locator('#memo-status')).toContainText('まだ保存していません')
  await page.getByRole('button',{name:'メモを保存'}).click()
  await page.reload()
  await expect(memo).toHaveValue(payload)
  await expect(first).toHaveAccessibleName(/メモあり/)
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button',{name:'メモを書き出す'}).click()
  const download = await downloaded
  const path = await download.path()
  expect(JSON.parse(await readFile(path,'utf8')).notes['2026-12-17']).toBe(payload)
  await page.getByRole('button',{name:'削除',exact:true}).click()
  await expect(memo).toHaveValue('')
  await page.getByRole('button',{name:'削除を取り消す'}).click()
  await expect(memo).toHaveValue(payload)
  const importer = page.locator('#file')
  const backup = {name:'memos.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({version:1, notes:{'2026-12-17':'更新したメモ'}}))}
  page.once('dialog',dialog => dialog.dismiss())
  await importer.setInputFiles(backup)
  await expect(page.locator('#memo-status')).toContainText('読み込みを取り消しました')
  await expect(memo).toHaveValue(payload)
  page.once('dialog',dialog => dialog.accept())
  await importer.setInputFiles(backup)
  await expect(memo).toHaveValue('更新したメモ')
  await importer.setInputFiles({...backup,buffer:Buffer.from('{"version":1,"notes":{"2027-02-30":"x"}}')})
  await expect(page.locator('#memo-status')).toContainText('読み込めません')
  expect(await page.evaluate(() => 'injected' in window)).toBe(false)
})
test('メモ保存に失敗しても入力を保持', async ({page}) => {
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('quota') } })
  const memo = page.getByRole('textbox',{name:'この日のメモ'})
  await memo.fill('書きかけ')
  await page.getByRole('button',{name:'メモを保存'}).click()
  await expect(memo).toHaveValue('書きかけ')
  await expect(page.locator('#memo-status')).toContainText('保存に失敗')
})
test('登録した期限を保存し削除できる', async ({page}) => {
  await page.getByText('自分で期限を管理').click()
  await page.getByLabel('期限の日付').fill('2026-12-27')
  await page.getByRole('button',{name:'期限を追加'}).click()
  const date = page.locator('[data-date="2026-12-27"]')
  await expect(date).toHaveAccessibleName(/登録した期限/)
  await page.reload()
  await expect(date).toHaveAccessibleName(/登録した期限/)
  await page.getByText('自分で期限を管理').click()
  await page.getByRole('button',{name:/2026年12月27日.*の期限を削除/}).click()
  await expect(date).not.toHaveAccessibleName(/登録した期限/)
})
test('外部データをテキストとして表示し、古い値を知らせる', async ({page}) => {
  const name = '<img src=x onerror="window.injected=true"> 米CPI'
  await page.route('**/data/snapshot.json',route => route.fulfill({json:{seedChecked:'2026-12-17',status:{},speeches:{},
    events:[{date:'2026-12-18',time:null,name,source:'fixture'}],
    fear:{score:75.7,week:50,month:60,year:40,at:'2026-12-14T21:00:00Z',previous:70},
    vix:{date:'2026-12-16',close:18.3,previous:17.2},
  }}))
  await page.reload()
  await expect(page.getByRole('meter')).toHaveAttribute('aria-valuenow','76')
  await expect(page.getByText('2日前の値です。')).toBeVisible()
  await expect(page.getByText(/18\.30/)).toBeVisible()
  await page.locator('[data-date="2026-12-18"]').click()
  await expect(page.locator('#day-events')).toContainText(name)
  await expect(page.locator('img')).toHaveCount(0)
  expect(await page.evaluate(() => 'injected' in window)).toBe(false)
})

test('満月と新月がカレンダーに表示され、日本時間の時刻を確認できる', async ({page}) => {
  await page.setViewportSize({width:360,height:850})
  const full = page.locator('[data-date="2026-12-24"]')
  await expect(full.getByText('🌕', {exact:true})).toBeVisible()
  await expect(full).toHaveAccessibleName(/満月/)
  await full.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#day-events')).toContainText(/満月 · 10:(2[6-9]|30)ごろ（日本時間）/)
  const newMoon = page.locator('[data-date="2027-01-08"]')
  await expect(newMoon.getByText('🌑', {exact:true})).toBeVisible()
  await expect(newMoon).toHaveAccessibleName(/新月/)
  await newMoon.click()
  await expect(page.locator('#day-events')).toContainText(/新月 · 05:2[2-6]ごろ（日本時間）/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('Fear & Greedをスマホ幅で表示し、開いたまま自動更新する', async ({page}) => {
  await page.setViewportSize({width:360,height:850})
  await page.clock.install({time:new Date('2026-12-18T03:00:00Z')})
  let score = 32
  await page.route('**/data/snapshot.json', route => route.fulfill({json:{
    seedChecked:'2026-12-17',status:{},speeches:{},events:[],vix:null,
    fear:{score,week:24,month:26,year:38,previous:null,at:'2026-12-17T23:59:00Z',via:'financial-context'},
  }}))
  await page.reload()
  await expect(page.getByRole('meter')).toHaveAttribute('aria-valuenow','32')
  await expect(page.locator('#market')).toContainText('1週間前 24 ／ 1か月前 26 ／ 1年前 38')
  await expect(page.locator('#market')).toContainText('2026-12-18 08:59')
  await expect(page.getByRole('link',{name:'Financial Context'})).toHaveAttribute('href','https://fcontext.com/en/fear-and-greed')
  score = 45
  await page.clock.fastForward(15 * 60_000)
  await expect(page.getByRole('meter')).toHaveAttribute('aria-valuenow','45')
})

test('月のマークは日付の枠の右下に収まる', async ({page}) => {
  await page.setViewportSize({width:360,height:850})
  const day = page.locator('[data-date="2027-01-08"]')
  const [cell, number, mark] = await Promise.all([
    day.boundingBox(),
    day.locator('.day-number').boundingBox(),
    day.locator('.moon-label').boundingBox(),
  ])
  if (!cell || !number || !mark) throw Error('日付または月のマークが表示されていません')
  expect(mark.y).toBeGreaterThan(number.y)
  const rightGap = cell.x + cell.width - (mark.x + mark.width)
  const bottomGap = cell.y + cell.height - (mark.y + mark.height)
  expect(rightGap).toBeGreaterThanOrEqual(0)
  expect(rightGap).toBeLessThanOrEqual(5)
  expect(bottomGap).toBeGreaterThanOrEqual(3)
  expect(bottomGap).toBeLessThanOrEqual(7)
  expect(await day.locator('.moon-label').evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(14)
})

test('逆行の期間を月またぎで表示し、選んだ日に全期間が見える', async ({page}) => {
  await page.clock.setFixedTime(new Date('2027-02-01T00:00:00Z'))
  await page.reload()
  const day = (date: string) => page.locator('[data-date="' + date + '"]')
  await expect(day('2027-02-09')).not.toHaveClass(/mercury-retrograde/)
  await expect(day('2027-02-10')).toHaveClass(/mercury-retrograde/)
  await expect(day('2027-02-18')).toHaveAccessibleName(/水星逆行/)
  await expect(day('2027-03-03')).toHaveClass(/mercury-retrograde/)
  await expect(day('2027-03-04')).not.toHaveClass(/mercury-retrograde/)
  await day('2027-03-03').click()
  await expect(page.locator('#day-events')).toContainText(/水星逆行.*2027年2月10日.*2027年3月3日.*日本時間/)
})

test('保存したログインからページ再読込時に同期を自動で再開する', async ({page}) => {
  await page.route('**/data/memo-sync.json', route=>route.fulfill({json:{firebase:{
    apiKey:'test-key',projectId:'memo-test',authDomain:'memo-test.firebaseapp.com',appId:'1:123:web:deadbeef',
  }}}))
  const sdk:Record<string,string>={
    'firebase-app.js':'export const initializeApp=()=>({});',
    'firebase-auth.js':[
      'let listener;',
      'export const getAuth=()=>({});',
      'export const browserLocalPersistence={};',
      'export const setPersistence=async()=>{};',
      'export const isSignInWithEmailLink=(_auth,url)=>url.includes("mode=signIn");',
      'export const sendSignInLinkToEmail=async()=>{};',
      'export const signInWithEmailLink=async()=>{localStorage.setItem("mock-signed-in","yes");listener({uid:"test-owner"});};',
      'export const signOut=async()=>{localStorage.removeItem("mock-signed-in");listener(null);};',
      'export const onAuthStateChanged=(_auth,callback)=>{listener=callback;queueMicrotask(()=>callback(localStorage.getItem("mock-signed-in")?{uid:"test-owner"}:null));return ()=>{};};',
    ].join(''),
    'firebase-firestore.js':[
      'export const getFirestore=()=>({});',
      'export const collection=()=>({});',
      'export const onSnapshot=(_ref,_options,callback)=>{queueMicrotask(()=>callback({metadata:{fromCache:false,hasPendingWrites:false},docs:[{id:"2026-12-17",data:()=>({day:"2026-12-17",text:"同期済みのメモ",stamp:10,id:"remote"})}]}));return ()=>{};};',
    ].join(''),
  }
  await page.route('https://www.gstatic.com/firebasejs/**',route=>route.fulfill({
    contentType:'text/javascript',
    headers:{'access-control-allow-origin':'*'},
    body:sdk[new URL(route.request().url()).pathname.split('/').at(-1)!] ?? '',
  }))
  await page.reload()
  const connect=page.getByRole('button',{name:'メールでメモを同期',exact:true})
  await connect.click()
  await page.getByLabel('同期に使うメールアドレス').fill('owner@example.test')
  await page.getByRole('button',{name:'ログインリンクを送る'}).click()
  await expect(page.locator('#memo-sync-status')).toContainText('ログインリンクを送りました')
  await page.goto('/?mode=signIn&oobCode=mock')
  await expect(page.getByRole('textbox',{name:'この日のメモ'})).toHaveValue('同期済みのメモ')
  await page.reload()
  await expect(page.locator('#memo-sync-status')).toContainText('同期しました')
  await expect(page.getByRole('textbox',{name:'この日のメモ'})).toHaveValue('同期済みのメモ')
  await expect(connect).toBeHidden()
})
