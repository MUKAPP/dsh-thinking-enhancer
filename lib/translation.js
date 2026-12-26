import { setTimeout as delay } from 'node:timers/promises'
import { nativeParts } from './reasoning.js'
import { CallQueue } from './core.js'

const requests = new CallQueue()
// Google2 公开接口（translate-pa.googleapis.com/v1/translateHtml）的内置默认密钥留空；
// 可通过宿主环境变量 DSH_THINKING_GOOGLE2_KEY 提供，或按需在此填入公开密钥后重新构建。
const GOOGLE2_KEY = 'AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520'
const htmlEntities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

const microsoftLang = target => ({ 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant' })[target] || target
const encodeHtml = text => text.replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]).replace(/\r\n|\r|\n/g, '<br>')

function decodeHtml(text) {
  return text.replace(/<br\s*\/?>[\t ]*/gi, '\n').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code = entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : match
    }
    return htmlEntities[entity.toLowerCase()] ?? match
  })
}

async function fetchTranslation(url, options) {
  const response = await fetch(url, options)
  if (response.ok) return response
  const { status } = response
  if (status === 401 || status === 403) throw new Error('access')
  throw new Error(status === 408 || status === 429 || status >= 500 ? 'temporary' : 'rejected')
}

async function request(service, target, values, signal) {
  const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), redirect: 'error' }
  let response, output
  if (service === 'google') {
    const params = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: target, dt: 't', q: values[0] })
    response = await fetchTranslation('https://translate.googleapis.com/translate_a/single?' + params, options)
    const data = await response.json()
    output = [data[0].map(row => row[0]).join('')]
  } else if (service === 'google2') {
    const key = process.env.DSH_THINKING_GOOGLE2_KEY || GOOGLE2_KEY
    if (!key) throw new Error('credentials')
    response = await fetchTranslation('https://translate-pa.googleapis.com/v1/translateHtml', {
      ...options, method: 'POST',
      headers: { 'Content-Type': 'application/json+protobuf', 'X-Goog-API-Key': key },
      body: JSON.stringify([[values.map(encodeHtml), 'auto', target], 'wt_lib']),
    })
    const data = await response.json()
    if (!Array.isArray(data?.[0])) throw new Error('response')
    output = data[0].map(row => typeof row === 'string' ? decodeHtml(row) : '')
  } else if (service === 'bing') {
    const params = new URLSearchParams({ from: '', to: microsoftLang(target), isEnterpriseClient: 'false' })
    response = await fetchTranslation('https://edge.microsoft.com/translate/translatetext?' + params, {
      ...options, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    })
    const data = await response.json()
    if (!Array.isArray(data)) throw new Error('response')
    output = data.map(row => Array.isArray(row?.translations) ? row.translations.map(item => item?.text ?? '').join(' ') : '')
  } else if (service === 'cloud') {
    const key = process.env.DSH_THINKING_GOOGLE_KEY
    if (!key) throw new Error('credentials')
    response = await fetchTranslation('https://translation.googleapis.com/language/translate/v2', {
      ...options, method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
      body: JSON.stringify({ q: values, target, format: 'text' }),
    })
    output = (await response.json()).data.translations.map(row => row.translatedText)
  } else if (service === 'microsoft') {
    const key = process.env.DSH_THINKING_MICROSOFT_KEY
    if (!key) throw new Error('credentials')
    const headers = { 'Content-Type': 'application/json', 'Ocp-Apim-Subscription-Key': key }
    const region = process.env.DSH_THINKING_MICROSOFT_REGION
    if (region) headers['Ocp-Apim-Subscription-Region'] = region
    const to = microsoftLang(target)
    response = await fetchTranslation('https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=' + encodeURIComponent(to), {
      ...options, method: 'POST', headers, body: JSON.stringify(values.map(Text => ({ Text }))),
    })
    output = (await response.json()).map(row => row.translations[0].text)
  } else throw new Error('service')
  if (output.length !== values.length || output.some(s => typeof s !== 'string' || !s.trim())) throw new Error('response')
  return output.map(s => s.trim().replace(/\s+/g, ' '))
}

function alreadyTarget(text, target) {
  if (target.startsWith('zh')) {
    const han = (text.match(/\p{Script=Han}/gu) || []).length
    const latin = (text.match(/[a-z]/gi) || []).length
    return han > 0 && han >= latin * 0.15 && !/[ぁ-ヿ가-힣]/i.test(text)
  }
  if (target === 'ja') return /[ぁ-ヿ]/.test(text) && !/[a-z]{3}/i.test(text)
  if (target === 'ko') return /[가-힣]/.test(text) && !/[a-z]{3}/i.test(text)
  return target === 'en' && /^[\x00-\x7f]+$/.test(text) && /\b(the|and|this|that|with|for|we|is|are|to)\b/i.test(text)
}

// 一个块同时只有一个消费者；等待期间到达的增量会在下一批重新解析。
export function scheduleTranslation(job, persist, track) {
  if (job.busy || job.signal.aborted) return
  if (job.ended) { clearTimeout(job.timer); job.timer = undefined }
  if (job.timer) return
  const start = () => {
    job.timer = undefined
    track(translate(job, persist))
  }
  if (job.ended) start()
  else job.timer = setTimeout(start, 180)
}

async function translate(job, persist) {
  job.busy = true
  const { service, target, translateTitles, translateBody, skipTarget } = job.translation
  const seen = job.seen ??= new Set()
  try {
    let snapshot, finished, all
    while (!job.signal.aborted) {
      if (snapshot !== job.raw || finished !== job.ended) {
        snapshot = job.raw
        finished = job.ended
        all = nativeParts(snapshot, finished)
      }
      const pending = all.filter(p => p.ready && !seen.has(p.id) && (p.heading ? translateTitles : translateBody)
        && !(skipTarget && alreadyTarget(p.value, target)))
      pending.sort((a, b) => Number(b.heading) - Number(a.heading))
      if (!pending.length || (job.error && job.error !== 'translation')) {
        if (job.ended) {
          job.status = 'complete'
          await persist(job)
        }
        return
      }
      const batch = []
      let size = 0
      for (const p of pending) {
        if (batch.length && (service === 'google' || batch.length >= 32 || size + p.value.length > 4500)) break
        batch.push(p)
        size += p.value.length
        seen.add(p.id)
      }
      job.submittedEnd = job.raw.length
      const values = batch.map(p => p.value)
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const results = await requests.run(job.signal, () => request(service, target, values, job.signal))
          if (job.signal.aborted) return
          batch.forEach((p, i) => job.phases.push({ title: p.id, summary: results[i] }))
          break
        } catch (error) {
          if (job.signal.aborted) return
          if (['credentials', 'access', 'service'].includes(error.message)) {
            job.error = error.message
            break
          }
          if (error.message === 'rejected' || attempt === 2) {
            job.error = 'translation'
            break
          }
          // 退避不占用并发名额，关闭翻译或切换配置时立即取消。
          await delay(500 * 2 ** attempt, undefined, { signal: job.signal })
        }
      }
      await persist(job)
    }
  } catch {
    if (!job.signal.aborted) job.error = 'save'
  } finally {
    job.busy = false
    if (job.ended || job.signal.aborted) job.release()
  }
}
