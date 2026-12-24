import { nativeParts } from './reasoning.js'
import { CallQueue } from './core.js'

const requests = new CallQueue()

async function request(service, target, values, signal) {
  const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), redirect: 'error' }
  let response, output
  if (service === 'google') {
    const params = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: target, dt: 't', q: values[0] })
    response = await fetch('https://translate.googleapis.com/translate_a/single?' + params, options)
    if (!response.ok) throw new Error('google')
    const data = await response.json()
    output = [data[0].map(row => row[0]).join('')]
  } else if (service === 'cloud') {
    const key = process.env.DSH_THINKING_GOOGLE_KEY
    if (!key) throw new Error('credentials')
    response = await fetch('https://translation.googleapis.com/language/translate/v2', {
      ...options, method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
      body: JSON.stringify({ q: values, target, format: 'text' }),
    })
    if (!response.ok) throw new Error('cloud')
    output = (await response.json()).data.translations.map(row => row.translatedText)
  } else if (service === 'microsoft') {
    const key = process.env.DSH_THINKING_MICROSOFT_KEY
    if (!key) throw new Error('credentials')
    const headers = { 'Content-Type': 'application/json', 'Ocp-Apim-Subscription-Key': key }
    const region = process.env.DSH_THINKING_MICROSOFT_REGION
    if (region) headers['Ocp-Apim-Subscription-Region'] = region
    const to = ({ 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant' })[target] || target
    response = await fetch('https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=' + encodeURIComponent(to), {
      ...options, method: 'POST', headers, body: JSON.stringify(values.map(Text => ({ Text }))),
    })
    if (!response.ok) throw new Error('microsoft')
    output = (await response.json()).map(row => row.translations[0].text)
  } else throw new Error('service')
  if (output.length !== values.length || output.some(s => typeof s !== 'string' || !s.trim())) throw new Error('response')
  return output.map(s => s.trim().replace(/\s+/g, ' ').replace(/([\\\x60*_{}\[\]<>#|~])/g, '\\$1'))
}

function alreadyTarget(text, target) {
  if (target.startsWith('zh')) return /\p{Script=Han}/u.test(text) && !/[a-z]{3}|[ぁ-ヿ가-힣]/i.test(text)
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
      if (!pending.length || job.error) {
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
      try {
        const results = await requests.run(job.signal, () => request(service, target, batch.map(p => p.value), job.signal))
        if (job.signal.aborted) return
        batch.forEach((p, i) => job.phases.push({ title: p.id, summary: results[i] }))
      } catch (error) {
        if (job.signal.aborted) return
        job.error = error.message === 'credentials' ? 'credentials' : 'translation'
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
