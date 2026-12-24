/** 按完整段落优先切分，超长段落在句末或长度上限处分段。返回 UTF-16 偏移。 */
export function nextBoundary(text, offset, ended, timed = false) {
  const minChars = timed ? 80 : offset === 0 ? 180 : 700
  const maxChars = offset === 0 ? 600 : 2400
  const rest = text.slice(offset)
  if (!rest.length) return offset
  if (ended && rest.length <= 2400) return text.length
  if (rest.length < minChars) return offset
  const window = rest.slice(0, maxChars)
  const paragraphs = [...window.matchAll(/\r?\n\s*\r?\n/g)]
  const paragraph = paragraphs.find(match => match.index >= minChars)
  if (paragraph) return offset + paragraph.index + paragraph[0].length
  const sentences = [...window.matchAll(/[。！？]+[”’」』）]*|[.!?]+(?=\s|$)/g)].filter(match => match.index + match[0].length >= minChars)
  if (!timed && rest.length < maxChars && (offset || !sentences.length)) return offset
  let cut = sentences.length ? sentences.at(-1).index + sentences.at(-1)[0].length : window.length
  // 不在代理项对中间切断。
  if (/[\uD800-\uDBFF]/.test(rest.charAt(cut - 1))) cut--
  return offset + cut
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

export function parsePhase(text) {
  let value
  try {
    value = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''))
  } catch {
    throw new SummaryError('invalid-json')
  }
  if (!value || typeof value.title !== 'string' || !value.title.trim() || typeof value.summary !== 'string' || !value.summary.trim()) {
    throw new SummaryError('invalid-phase')
  }
  const title = shortHeading(value.title, 56, 20)
  const overview = typeof value.overview === 'string' && /[\p{L}\p{N}]/u.test(value.overview) ? shortHeading(value.overview) : title
  return { title, overview, summary: value.summary.trim().slice(0, 4000), extend: value.extend === true }
}

export function shortHeading(text, limit = 64, chineseLimit = 28) {
  const line = text.trim().replace(/^#+\s*/, '').replaceAll('**', '').replace(/\s+/g, ' ').replace(/[。.!！]+$/, '').trim()
  if (!line) throw new SummaryError('empty-output')
  const chars = Array.from(line)
  if (/[\u3400-\u9fff]/u.test(line)) limit = Math.min(limit, chineseLimit)
  return chars.length <= limit ? line : chars.slice(0, limit - 1).join('').trimEnd() + '…'
}

// 与宿主一致，签名不是可见思考，也不应发送给摘要模型。
export function visibleReasoning(text) {
  if ('<signature>'.startsWith(text)) return ''
  if (!text.startsWith('<signature>')) return text
  const end = text.indexOf('</signature>')
  return end < 0 ? '' : text.slice(end + 12).replace(/^(?:\r?\n)+/, '')
}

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
