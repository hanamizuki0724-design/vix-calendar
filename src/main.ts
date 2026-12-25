import './style.css'
import { countdown, dateAt, dateLabel, days, local, mood, moveDay, moveMonth, nextExpirations, timeLabel, upcoming, validDate } from './domain.ts'
import type { Data, Event } from './domain.ts'
import { describe, starsLabel } from './indicators.ts'
import { moonPhases } from './moon.ts'
import { mercuryRetrogrades } from './mercury.ts'
import { currentNotes, editNotes, readMemoState, validatedNotes } from './memo-sync.ts'
import type { MemoState, Notes } from './memo-sync.ts'
import { setupMemoConnection } from './memo-connection.ts'

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') => {
  const node = document.createElement(tag)
  node.textContent = text
  if (cls) node.className = cls
  return node
}

let now = new Date()
let today = local(now).date
let selected = today
let month = moveMonth(today, 0)
let data: Data | undefined
let filter = 0
let expanded = false
const noteKey = 'vix-calendar-notes-v1'
const dateKey = 'vix-calendar-dates-v1'
function read<T>(key: string, parse: (raw: unknown) => T, fallback: T) {
  try {
    const raw = localStorage.getItem(key)
    return { value: raw === null ? fallback : parse(JSON.parse(raw)), ok: true }
  } catch { return { value: fallback, ok: false } }
}

const readNotes = read(noteKey, readMemoState, readMemoState({}))
const readDates = read<string[]>(dateKey, value => {
  if (!Array.isArray(value) || !value.every(validDate)) throw Error()
  return [...new Set(value)].sort()
}, [])
let memoState = readNotes.value
let notes = currentNotes(memoState)
let customDates = readDates.value
const drafts = new Map<string, string>()
const deleted = new Map<string, string>()
const memo = get<HTMLTextAreaElement>('memo')
const manualDate = get<HTMLInputElement>('custom-date')
let memoMessage = readNotes.ok ? '' : '保存済みメモを読み出せませんでした。'
let customMessage = readDates.ok ? '' : '登録した期限を読み出せませんでした。'

function updateNoteStatus() {
  get('memo-status').textContent = [memoMessage, drafts.has(selected) ? 'まだ保存していません' : ''].filter(Boolean).join(' ')
  get<HTMLButtonElement>('save').disabled = !drafts.has(selected) || !memo.value.trim()
  get<HTMLButtonElement>('delete').disabled = !notes[selected]
  get<HTMLButtonElement>('undo').disabled = !deleted.has(selected)
}
function saveMemoState(next: MemoState) {
  localStorage.setItem(noteKey, JSON.stringify(next))
  memoState = next
  notes = currentNotes(next)
}
const refreshMemos = setupMemoConnection(() => memoState, fn => {
  const previous = notes
  saveMemoState(fn(memoState))
  const days = new Set([...Object.keys(previous), ...Object.keys(notes)])
  if ([...days].some(day => notes[day] !== previous[day])) {
    renderMonths()
    renderDay()
  }
})

function writeNotes(next: Notes) {
  try {
    saveMemoState(editNotes(memoState,next))
    void refreshMemos()
    return true
  } catch {
    memoMessage = 'メモの保存に失敗しました。入力内容は画面に残っています。'
    updateNoteStatus()
    return false
  }
}
function writeDates(next: string[]) {
  try {
    localStorage.setItem(dateKey, JSON.stringify(next))
    customDates = next
    customMessage = '期限を保存しました。'
    render()
  } catch {
    customMessage = '期限を保存できませんでした。'
    get('custom-status').textContent = customMessage
  }
}
function grouped(events: Event[]) {
  const groups = new Map<string, Event>()
  for (const event of events) {
    const key = event.date + (event.time ?? event.name)
    const first = groups.get(key)
    groups.set(key, first ? {...first, name: first.name + '・' + event.name} : event)
  }
  return [...groups.values()]
}
function select(date: string) {
  selected = date
  memoMessage = readNotes.ok ? '' : '保存済みメモを読み出せませんでした。'
  renderDay()
  document.querySelectorAll<HTMLButtonElement>('[data-date]').forEach(button =>
    button.setAttribute('aria-pressed', String(button.dataset.date === selected)))
}
function renderDay() {
  get('selected').textContent = dateLabel(selected) + ' · ' + countdown(today, selected)
  const block = get('day-events')
  block.replaceChildren()
  const retrograde = mercuryRetrogrades(selected).find(({start,end}) => start.date <= selected && selected <= end.date)
  if (retrograde) {
    const {start,end} = retrograde
    block.append(el('p', '水星逆行　' + dateLabel(start.date) + ' ' + start.time + '頃 ～ ' +
      dateLabel(end.date) + ' ' + end.time + '頃（日本時間）', 'retrograde-detail'))
  }
  const phase = moonPhases(selected).get(selected)
  if (phase) block.append(el('p', phase.symbol + ' ' + phase.name + ' · ' + phase.time + 'ごろ（日本時間）', 'moon-detail'))
  if (nextExpirations(today).some(e => e.date === selected)) {
    block.append(el('p', 'この限月の取引が終わり、最終の清算価格で決済される日です。IGの期限ありCFDは自動で乗り換えません。続けるなら、自分で決済して次の限月で建て直します。'))
  }
  if (customDates.includes(selected)) block.append(el('p', '自分で登録した期限'))
  const events = grouped((data?.events ?? []).filter(e => e.date === selected)
    .sort((a,b) => (a.time ?? '12:00').localeCompare(b.time ?? '12:00')))
  for (const event of events) {
    const info = describe(event.name)
    const card = el('article', '', 'day-event')
    card.append(el('strong', timeLabel(event.time) + ' · ' + starsLabel(info.stars) + ' · ' + event.name))
    for (const part of info.parts) {
      card.append(el('p', part.description), el('p', 'VIXとの関係　' + part.relation))
    }
    block.append(card)
  }
  memo.value = drafts.get(selected) ?? notes[selected] ?? ''
  updateNoteStatus()
}
function renderMonths() {
  const expiries = nextExpirations(today)
  const next = expiries[0]
  get('next-expiry').textContent = '次のVIX満期まで' + days(today, next.date) + '日'
  get('expiry-list').textContent = expiries.map(e => e.date + '（' + (e.official ? 'Cboe公表日' : '計算による予定日') + '）').join('　')
  const root = get('months')
  root.replaceChildren()
  for (const first of [month, moveMonth(month, 1)]) {
    const end = moveMonth(first, 1)
    const phases = moonPhases(first)
    const retrogrades = mercuryRetrogrades(first)
    const article = el('article', '', 'month')
    const date = dateAt(first)
    article.append(el('h3', date.getUTCFullYear() + '年' + (date.getUTCMonth() + 1) + '月'))
    const grid = el('div', '', 'grid')
    for (const ch of '日月火水木金土') grid.append(el('div', ch, 'weekday'))
    for (let i = 0; i < date.getUTCDay(); i++) grid.append(el('span'))
    for (let d = first; d < end; d = moveDay(d, 1)) {
      const expiry = expiries.find(e => e.date === d)
      const phase = phases.get(d)
      const retrograde = retrogrades.some(({start,end}) => start.date <= d && d <= end.date)
      const manual = customDates.includes(d)
      const events = (data?.events ?? []).filter(e => e.date === d)
      const info = events.map(e => describe(e.name))
      const labels = [...new Set(info.flatMap(e => e.parts.filter(p => p.stars >= 4).map(p => p.label)))].join(' ')
      const high = Math.max(0, ...info.map(e => e.stars))
      const button = el('button', '', 'day')
      button.type = 'button'
      button.classList.toggle('range', d > today && d < next.date)
      button.classList.toggle('expiry', Boolean(expiry || manual))
      button.classList.toggle('today', d === today)
      button.classList.toggle('mercury-retrograde', retrograde)
      button.classList.toggle('with-moon', Boolean(phase))
      button.append(el('span', String(Number(d.slice(-2))), 'day-number'))
      if (phase) {
        const mark = el('span', phase.symbol, 'moon-label')
        mark.setAttribute('aria-hidden', 'true')
        button.append(mark)
      }
      if (expiry && d === today) button.append(el('i', '', 'dot expiry'))
      if (notes[d]) button.append(el('i', '', 'dot note'))
      if (labels || high) button.append(el('span', labels || '•', 'abbr star' + high))

      button.dataset.date = d
      button.setAttribute('aria-label', [dateLabel(d), d === today && '今日',
        expiry && '満期日', manual && '登録した期限', notes[d] && 'メモあり',
        high && (labels || '指標あり'), phase?.name, retrograde && '水星逆行'].filter(Boolean).join('、'))
      button.setAttribute('aria-pressed', String(d === selected))
      button.addEventListener('click', () => select(d))
      grid.append(button)
    }
    article.append(grid)
    root.append(article)
  }
}
const sourceNames: Record<string, string> = { bls:'米労働統計局', bea:'米経済分析局', fed:'FRB', boj:'日本銀行', census:'米国勢調査局', ism:'ISM' }

function renderEvents() {
  const all = grouped(upcoming(data?.events ?? [], now)).filter(event => describe(event.name).stars >= filter)
  const root = get('upcoming')
  root.replaceChildren()
  for (const event of expanded ? all : all.slice(0, 6)) {
    const info = describe(event.name)
    const item = el('li')
    item.append(el('div', dateLabel(event.date) + ' ' + timeLabel(event.time) + ' · ' + countdown(today, event.date), 'event-meta'),
      el('span', starsLabel(info.stars), 'event-stars star' + info.stars),
      el('strong', event.name), el('p', info.parts.map(p => p.description).join(' ')))
    root.append(item)
  }
  if (!all.length) root.append(el('li', data ? '該当する予定はありません。' : '予定データを読み込めません。'))
  const more = get<HTMLButtonElement>('show-all')
  more.hidden = all.length <= 6
  more.textContent = expanded ? '最初の6件に戻す' : 'すべて見る'
  more.setAttribute('aria-expanded', String(expanded))
  const statuses = Object.keys(sourceNames).map(key => data?.status[key])
  const checks = statuses.flatMap(status => status?.succeededAt ? [local(new Date(status.succeededAt)).date] : [])
  get('checked').textContent = '最終確認日（直近の確認）　' + ([...checks, data?.seedChecked ?? ''].sort().at(-1) || '未確認')
  const needs = Object.entries(sourceNames).filter(([key]) => {
    const status = data?.status[key]
    return !status?.ok || !status.succeededAt || days(local(new Date(status.succeededAt)).date, today) > 8
  }).map(([, label]) => label)
  get('source-warning').textContent = needs.length ? '日程の確認が必要です。' + needs.join('、') : ''
  document.querySelectorAll<HTMLButtonElement>('#filters button').forEach(button =>
    button.setAttribute('aria-pressed', String(Number(button.dataset.stars) === filter)))
}

function renderMarket() {
  const root = get('market')
  root.replaceChildren()
  const fear = data?.fear
  if (fear) {
    const score = Math.round(fear.score)
    root.append(el('div', String(score), 'score'), el('strong', mood(score)))
    const track = el('div', '', 'scale')
    track.setAttribute('role', 'meter')
    track.setAttribute('aria-label', 'Fear & Greed')
    track.setAttribute('aria-valuemin', '0')
    track.setAttribute('aria-valuemax', '100')
    track.setAttribute('aria-valuenow', String(score))
    const pointer = el('span', '', 'pointer')
    pointer.style.left = score + '%'
    track.append(pointer)
    const marks = el('div', '', 'marks')
    for (const n of [0,25,50,75,100]) marks.append(el('span', String(n)))
    const at = local(new Date(fear.at))
    const age = days(at.date, today)
    root.append(track, marks, el('p', '1週間前 ' + Math.round(fear.week) + ' ／ 1か月前 ' + Math.round(fear.month) +
      ' ／ 1年前 ' + Math.round(fear.year)), el('p', (fear.via ? '参照先の更新時点　' : '取得値の時点　') + at.date + ' ' + at.time, 'footnote'))
    if (age >= 2) root.append(el('p', age + '日前の値です。', 'footnote'))
  } else root.append(el('p', 'Fear & Greed の値はまだ取得されていません。'))
  const source = el('a', 'CNN')
  source.href = 'https://www.cnn.com/markets/fear-and-greed'
  const citation = el('p', '出典　', 'footnote')
  citation.append(source)
  if (fear?.via === 'financial-context') {
    const reference = el('a', 'Financial Context')
    reference.href = 'https://fcontext.com/en/fear-and-greed'
    citation.append(' ／ 確認先　', reference)
  }
  root.append(citation)
  if (data?.status.fear?.ok === false) root.append(el('p', fear
    ? '最新値の取得に失敗したため、保存済みの値を表示しています。'
    : '最新値の取得に失敗しました。', 'footnote'))
  const vix = data?.vix
  root.append(el('p', vix ? 'VIXの直近終値　' + vix.close.toFixed(2) + '（米国市場 ' + vix.date + '）' : 'VIXの直近終値　未取得', 'close'))
  if (data?.status.vix?.ok === false || vix && days(vix.date, today) >= 5)
    root.append(el('p', 'VIX終値の更新状況を確認してください。', 'footnote'))
}

function renderCustom() {
  const list = get('custom-list')
  list.replaceChildren()
  for (const day of customDates) {
    const li = el('li', dateLabel(day) + ' ')
    const btn = el('button', '削除')
    btn.type = 'button'
    btn.setAttribute('aria-label', dateLabel(day) + 'の期限を削除')
    btn.onclick = () => {
      writeDates(customDates.filter(d => d !== day))
      manualDate.focus()
    }
    li.append(btn)
    list.append(li)
  }
  get('custom-status').textContent = customMessage
}
function render() { renderMonths(); renderDay(); renderMarket(); renderEvents(); renderCustom() }

get('prev').onclick = () => { month = moveMonth(month, -1); renderMonths() }
get('next').onclick = () => { month = moveMonth(month, 1); renderMonths() }
get('current').onclick = () => { month = moveMonth(today, 0); renderMonths(); select(today) }
memo.oninput = () => {
  if (memo.value === (notes[selected] ?? '')) drafts.delete(selected)
  else drafts.set(selected, memo.value)
  memoMessage = ''
  updateNoteStatus()
}
get('save').onclick = () => {
  if (!memo.value.trim() || !writeNotes({...notes, [selected]: memo.value})) return
  drafts.delete(selected)
  deleted.delete(selected)
  memoMessage = 'メモを保存しました。'
  renderMonths()
  updateNoteStatus()
}
get('delete').onclick = () => {
  const next = {...notes}
  const old = next[selected]
  delete next[selected]
  if (!writeNotes(next)) return
  deleted.set(selected, old)
  memoMessage = 'メモを削除しました。'
  renderMonths()
  renderDay()
  get('undo').focus()
}
get('undo').onclick = () => {
  const old = deleted.get(selected)
  if (!old || !writeNotes({...notes, [selected]: old})) return
  deleted.delete(selected)
  memoMessage = '削除を取り消しました。'
  renderMonths()
  renderDay()
  memo.focus()
}
get('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({version: 1, notes}, null, 2)], {type:'application/json'}))
  const a = el('a')
  a.href = url
  a.download = 'vix-memos.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const file = get<HTMLInputElement>('file')
get('import').onclick = () => file.click()
file.onchange = async () => {
  const input = file.files?.[0]
  file.value = ''
  if (!input) return
  try {
    if (input.size > 2_000_000) throw Error()
    const payload: unknown = JSON.parse(await input.text())
    if (!payload || typeof payload !== 'object' || !('version' in payload) || payload.version !== 1 || !('notes' in payload)) throw Error()
    const incoming = validatedNotes(payload.notes)
    const conflicts = Object.keys(incoming).filter(d => notes[d] !== undefined && notes[d] !== incoming[d])
    if (conflicts.length && !window.confirm(conflicts.length + '日分の保存済みメモを上書きしますか？')) {
      memoMessage = '読み込みを取り消しました。'
      updateNoteStatus()
      return
    }
    if (!writeNotes(validatedNotes({...notes, ...incoming}))) return
    for (const d of Object.keys(incoming)) deleted.delete(d)
    memoMessage = 'メモを読み込みました。'
    renderMonths()
    renderDay()
  } catch {
    memoMessage = '読み込めませんでした。書き出した形式のJSONを選んでください。'
    updateNoteStatus()
  }
}
get<HTMLFormElement>('custom-form').onsubmit = event => {
  event.preventDefault()
  if (!validDate(manualDate.value)) return
  writeDates([...new Set([...customDates, manualDate.value])].sort())
}
get('filters').onclick = event => {
  const target = event.target
  if (!(target instanceof HTMLButtonElement)) return
  filter = Number(target.dataset.stars)
  expanded = false
  renderEvents()
}
get('show-all').onclick = () => { expanded = !expanded; renderEvents() }

let loadingSnapshot = false
async function load(marketOnly = false) {
  if (loadingSnapshot) return
  loadingSnapshot = true
  try {
    const response = await fetch(import.meta.env.BASE_URL + 'data/snapshot.json', {cache:'no-cache'})
    if (!response.ok) throw Error()
    const hadData = Boolean(data)
    data = await response.json() as Data
    if (marketOnly && hadData) renderMarket()
    else render()
  } catch { /* Keep the last successfully loaded data. */ }
  finally { loadingSnapshot = false }
}
render()
void load()
function refreshVisibleMarket() {
  if (document.visibilityState === 'visible') void load(true)
}
document.addEventListener('visibilitychange', refreshVisibleMarket)
setInterval(refreshVisibleMarket, 15 * 60_000)
setInterval(() => {
  now = new Date()
  const date = local(now).date
  if (date !== today) {
    if (month === moveMonth(today, 0)) month = moveMonth(date, 0)
    today = date
    render()
  } else renderEvents()
}, 60_000)
