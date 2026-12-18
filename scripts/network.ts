import { setTimeout as sleep } from 'node:timers/promises'

const AGENT = 'VixCalendar'
type Request = typeof fetch
function wildcard(pattern: string) {
  const final = pattern.endsWith('$')
  const raw = final ? pattern.slice(0, -1) : pattern
  const escaped = [...raw].map(ch => ch === '*' ? '.*' : /[.\\+?^$(){}|\[\]]/.test(ch) ? '\\' + ch : ch).join('')
  return new RegExp('^' + escaped + (final ? '$' : ''))
}

export function robotsPolicy(body: string, url: URL) {
  type Group = {agents: string[]; rules: {allow: boolean; path: string}[]; delay: number}
  const groups: Group[] = []
  let group: Group | undefined
  let started = false
  for (const line of body.split(/\r?\n/)) {
    const field = line.split('#')[0].match(/^\s*([^:]+):\s*(.*?)\s*$/)
    if (!field) continue
    const [, rawKey, value] = field
    const key = rawKey.toLowerCase().trim()
    if (key === 'user-agent') {
      if (!group || started) { group = {agents:[],rules:[],delay:0}; groups.push(group); started = false }
      group.agents.push(value.toLowerCase())
    } else if (group && /^(?:allow|disallow|crawl-delay)$/.test(key)) {
      started = true
      if (key === 'crawl-delay') {
        const delay = Number(value)
        if (Number.isFinite(delay) && delay >= 0) group.delay = Math.max(group.delay, delay * 1000)
      } else if (value) group.rules.push({ allow:key === 'allow', path:value })
    }
  }
  const exact = groups.filter(g => g.agents.includes(AGENT.toLowerCase()))
  const matching = exact.length ? exact : groups.filter(g => g.agents.includes('*'))
  const rules = matching.flatMap(g => g.rules).filter(r => wildcard(r.path).test(url.pathname + url.search))
  const rank = (path: string) => path.replace(/[\*$]/g, '').length
  rules.sort((a,b) => rank(b.path) - rank(a.path) || Number(b.allow) - Number(a.allow))
  return {allow:rules[0]?.allow ?? true, delay:Math.max(0, ...matching.map(g => g.delay))}
}

class Blocked extends Error {}
export function createReader(request: Request = fetch, pause = sleep) {
  const robots = new Map<string, string>()
  const lastAccess = new Map<string, number>()
  async function call(target: URL, delay = 1000) {
    const wait = delay - (Date.now() - (lastAccess.get(target.origin) ?? 0))
    if (wait > 0) await pause(wait)
    const response = await request(target, {
      headers:{'User-Agent':AGENT + '/1.0', Accept:'application/json,text/csv,text/calendar,text/html,application/rss+xml,application/xml,text/plain,*/*'},
      redirect:'manual', signal:AbortSignal.timeout(12_000),
    }).finally(() => lastAccess.set(target.origin, Date.now()))
    return response
  }
  async function body(response: Response) {
    const reader = response.body?.getReader()
    if (!reader) return ''
    let size = 0
    let text = ''
    const decoder = new TextDecoder()
    try {
      for (;;) {
        const part = await reader.read()
        if (part.done) break
        size += part.value.length
        if (size > 8_000_000) throw new Blocked('応答が大きすぎます')
        text += decoder.decode(part.value, {stream:true})
      }
      return text + decoder.decode()
    } finally { await reader.cancel().catch(() => undefined) }
  }
  return async (address: string) => {
    const original = new URL(address)
    for (let attempt = 0; attempt <= 3; attempt++) {
      try {
        let target = original
        for (let redirects = 0; redirects <= 3; redirects++) {
          if (!robots.has(target.origin)) {
            const r = await call(new URL('/robots.txt', target))
            if (r.status === 404 || r.status === 410) {
              await r.body?.cancel()
              robots.set(target.origin, '')
            } else if (r.ok) {
              const rules = await body(r)
              if (/^\s*<!doctype html|^\s*<html/i.test(rules)) throw new Blocked('robots.txt の形式を確認できません')
              robots.set(target.origin, rules)
            } else {
              await r.body?.cancel()
              if (r.status >= 500) throw Error('robots.txt の取得に失敗しました')
              throw new Blocked('robots.txt を確認できません')
            }
          }
          const policy = robotsPolicy(robots.get(target.origin)!, target)
          if (!policy.allow || policy.delay > 30_000) throw new Blocked('robots.txt の制限')
          const r = await call(target, Math.max(1000, policy.delay))
          if (r.ok) return await body(r)
          await r.body?.cancel()
          if ([301,302,303,307,308].includes(r.status)) {
            const next = new URL(r.headers.get('location') ?? '', target)
            if (next.origin !== original.origin || next.username || next.password) throw new Blocked('取得先が別のサイトへ移動しました')
            target = next
            continue
          }
          if (r.status < 500 && r.status !== 408) throw new Blocked('HTTP ' + r.status)
          throw Error('HTTP ' + r.status)
        }
        throw new Blocked('リダイレクト回数の上限')
      } catch (error) {
        if (error instanceof Blocked || attempt === 3) throw error
        await pause(1000 * 2 ** attempt)
      }
    }
    throw Error('取得に失敗しました')
  }
}
