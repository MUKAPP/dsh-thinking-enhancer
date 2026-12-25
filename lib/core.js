/** 英文按半权计，保留 UTF-16 偏移。代码围栏内只允许硬上限切分。 */
export function nextBoundary(text, offset, ended, timed = false) {
  const rest = text.slice(offset)
  const min = offset ? 1000 : 180
  const pivotMin = offset ? 400 : min
  if (!ended && !timed && rest.length < pivotMin) return offset
  const max = offset || ended ? 2400 : 600
  let weight = 0, cut = 0, sentence = 0, fence = ''
  // 硬切长代码后恢复当前围栏状态。
  const marker = /^(?: {0,3})(\x60{3,}|~{3,})/gm
  const toggle = token => {
    if (!fence) fence = token
    else if (token.startsWith(fence)) fence = ''
  }
  for (const match of text.slice(0, offset).matchAll(marker)) toggle(match[1])
  for (const char of rest) {
    if (cut + char.length > max * 2) break
    if (offset + cut === 0 || text[offset + cut - 1] === '\n') {
      const line = rest.slice(cut, cut + 96)
      const token = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1]
      const pivot = /^[ \t]*(?:#{1,6}\s|不过|然而|等等|不对|我发现之前|重新考虑|换个思路|改用|转而|(?:however|instead|wait|actually|on second thought)\b)/i.test(line)
      if (!fence && (weight >= pivotMin && pivot || weight >= min && token)) return offset + cut
      if (token) toggle(token)
    }
    cut += char.length
    weight += char.charCodeAt(0) < 128 ? 0.5 : 1
    if (!fence && (weight >= min || timed && weight >= 80)) {
      if (weight >= min && char === '\n' && (!ended || rest.length - cut >= 400) && /^[ \t]*\r?\n/.test(rest.slice(cut, cut + 64))) return offset + cut
      if (/[。！？]/.test(char) || (/[.!?]/.test(char) && (!rest[cut] || /\s/.test(rest[cut])))) sentence = cut
    }
    if (weight >= max) break
  }
  if (ended && cut === rest.length) return text.length
  if (weight >= max || cut < rest.length) return offset + (sentence || cut)
  if (timed && !fence) return offset + (sentence || cut)
  return offset + (!offset ? sentence : 0)
}

// 只接受已闭合的首字段，不发布半个转义序列或未经解析的 JSON。
export function streamTitle(text) {
  const match = /^\s*(?:\x60{3}(?:json)?\s*)?\{\s*"title"\s*:\s*("(?:[^"\\]|\\.)*")/i.exec(text)
  if (!match) return ''
  try { return shortHeading(JSON.parse(match[1]), 56, 20) } catch { return '' }
}

export function textFingerprint(text) {
  let a = 2166136261
  let b = 5381
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619)
    b = Math.imul(b, 33) ^ text.charCodeAt(i)
  }
  return (a >>> 0).toString(16) + '-' + (b >>> 0).toString(16)
}

export class SummaryError extends Error {
  constructor(kind, code) {
    super(kind)
    this.name = 'SummaryError'
    this.kind = kind
    this.code = code
  }
}

function* jsonObjects(text) {
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    let depth = 0
    let string = false
    let escaped = false
    for (let i = start; i < text.length; i++) {
      const char = text[i]
      if (string) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === '"') string = false
        continue
      }
      if (char === '"') string = true
      else if (char === '{') depth++
      else if (char === '}' && --depth === 0) {
        try { yield JSON.parse(text.slice(start, i + 1)) } catch {}
        break
      }
    }
  }
}

export function parsePhase(text) {
  let parsed = false
  for (const value of jsonObjects(text)) {
    parsed = true
    if (typeof value.title !== 'string' || !value.title.trim() || typeof value.summary !== 'string' || !value.summary.trim()) continue
    const title = shortHeading(value.title, 56, 20)
    const overview = typeof value.overview === 'string' && /[\p{L}\p{N}]/u.test(value.overview) ? shortHeading(value.overview) : title
    return { title, overview, summary: value.summary.trim().slice(0, 4000) }
  }
  throw new SummaryError(parsed ? 'invalid-phase' : 'invalid-json')
}

export function shortHeading(text, limit = 64, chineseLimit = 28) {
  const line = text.trim().replace(/^#+\s*/, '').replaceAll('**', '').replace(/\s+/g, ' ').replace(/[。.!！]+$/, '').trim()
  if (!line) throw new SummaryError('empty-output')
  const chars = Array.from(line)
  if (/[\u3400-\u9fff]/u.test(line)) limit = Math.min(limit, chineseLimit)
  return chars.length <= limit ? line : chars.slice(0, limit - 1).join('').trimEnd() + '…'
}

// 与宿主一致，签名不是可见思考，也不应发送给摘要模型。
export { visibleReasoning } from './reasoning.js'

export function summaryOutput(output, finish) {
  if (finish?.kind === 'error' || finish?.kind === 'aborted') throw new SummaryError('request', finish.failure?.code)
  if (finish?.kind === 'max-tokens') throw new SummaryError('max-tokens')
  if (finish?.kind !== 'stop') throw new SummaryError('incomplete')
  if (!output.trim()) throw new SummaryError('empty-output')
  return output.trim()
}

/** 只保留本插件分类及 DSH 已知错误码，不保存错误消息、cause 或响应正文。 */
export function summaryFailure(stage, error, knownCodes) {
  const kind = stage === 'save' ? 'persistence'
    : error?.name === 'TimeoutError' || error?.code === 'TIMEOUT' ? 'timeout'
    : error instanceof SummaryError ? error.kind : 'request'
  const code = typeof error?.code === 'string'
    && (Object.hasOwn(knownCodes, error.code) || /^HTTP_[1-5]\d{2}$/.test(error.code)) ? error.code : undefined
  return { stage, kind, ...(code ? { code } : {}) }
}

/** 限制并行摘要请求，等待者也遵循取消信号。 */
export class CallQueue {
  active = 0
  waiting = []
  async run(signal, callback) {
    signal.throwIfAborted()
    if (this.active >= 2) {
      await new Promise((resolve, reject) => {
        const item = { resolve, reject }
        const abort = () => {
          this.waiting = this.waiting.filter(entry => entry !== item)
          reject(signal.reason)
        }
        item.resolve = () => { signal.removeEventListener('abort', abort); resolve() }
        this.waiting.push(item)
        signal.addEventListener('abort', abort, { once: true })
      })
    } else this.active++
    try {
      signal.throwIfAborted()
      return await callback()
    } finally {
      const next = this.waiting.shift()
      if (next) next.resolve()
      else this.active--
    }
  }
}
