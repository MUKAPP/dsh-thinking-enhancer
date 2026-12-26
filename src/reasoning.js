export function visibleReasoning(text) {
  if ('<signature>'.startsWith(text)) return ''
  if (!text.startsWith('<signature>')) return text
  const end = text.indexOf('</signature>')
  return end < 0 ? '' : text.slice(end + 12).replace(/^(?:\r?\n)+/, '')
}

export function translationAllowed(settings, route) {
  if (!route?.provider || !route.model) return false
  const listed = settings.translationModels.some(m => m.provider === route.provider && m.model === route.model)
  return settings.scope === 'all' || (settings.scope === 'include' ? listed : settings.scope === 'exclude' && !listed)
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

const escapeMarkdown = text => text.replace(/([\\`*_{}\[\]<>#|~])/g, '\\$1')

// 旧记录保存的是 Markdown 片段，只还原当时添加的一层转义。
export function plainTranslation(text) {
  return text.replace(/\\([\\`*_{}\[\]<>#|~])/g, '$1')
}

// Host 与 Web 共用原文偏移；仅渲染副本插入空行。
export function nativeParts(raw, ended) {
  const parts = []
  const push = (start, text, heading, ready) => {
    const value = text.trim()
    if (!value || !heading && !/[\p{L}]/u.test(value)) return
    start += text.indexOf(value)
    // 防止超长无标点段落超出公开接口的 URL 长度。
    for (let i = 0; i < value.length;) {
      let end = Math.min(i + 640, value.length)
      if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--
      const chunk = value.slice(i, end)
      parts.push({ start: start + i, end: start + end, id: (start + i) + ':' + chunk.length, value: chunk, heading, ready })
      i = end
    }
  }
  let fence = ''
  const validTitle = value => value.trim() === value && !/[<>]|https?:|\]\(/.test(value)
  for (const line of raw.matchAll(/[^\n]+/g)) {
    const text = line[0].replace(/\r$/, '')
    const start = line.index
    const done = ended || start + line[0].length < raw.length
    if (fence) {
      if (text.trim() === fence) { fence = ''; continue }
      if (text.trim().startsWith(fence) && !text.trim().replaceAll(fence[0], '')) fence = ''
      continue
    }
    const open = text.match(/^\s*([~]{3,}|[\x60]{3,}|\$\$\s*$|\\\[\s*$)/)
    if (open) { fence = open[1].trim() === '\\[' ? '\\]' : open[1].trim(); continue }
    if (/^(?: {4}|\t)/.test(text)) continue
    const titles = [...text.matchAll(/\*\*([^*\x60$\n]{1,160})\*\*/g)]
    let pos = 0
    const standalone = titles.every(m => {
      const gap = text.slice(pos, m.index)
      pos = m.index + m[0].length
      return !gap.trim() && validTitle(m[1])
    })
    const tail = text.slice(pos).trim()
    if (titles.length && standalone && (!tail || (!done && /^\*\*?[^*]*\*?$/.test(tail)))) {
      for (const m of titles) push(start + m.index + 2, m[1], true, true)
      continue
    }
    // 部分模型把下一段标题直接拼在句末。等行结束再判断，避免把流式行内加粗误作标题。
    const last = titles.at(-1)
    const attached = done && last?.index > 0 && /[.!?。！？]/.test(text[last.index - 1])
      && !text.slice(last.index + last[0].length).trim() && validTitle(last[1])
    // 保护代码、公式、链接、路径、标识符和 Markdown 定界符。
    const protectedText = /(?:[A-Za-z]:)?[\/\\][\w.\-\/\\]+|\b[a-z]+[A-Z][a-zA-Z0-9]*\b|\x60+[^\x60]*\x60+|\x60.*$|\$+[^$]*\$+|\$.*$|\\\(.*?\\\)|https?:\/\/\S+|<[^>]*>|\]\([^)]*\)|(?:[\w.-]+[\/\\])+[\w.-]+|\b\w+(?:\.\w+)+\b|\b\w+\(\)|\b\w+_\w+\b|[*_~\[\]#>|]+/g
    const prose = (from, to, closed) => {
      let cursor = from
      for (const match of text.slice(from, to).matchAll(/[。！？]|[.!?](?=\s)/g)) {
        const end = from + match.index + 1
        push(start + cursor, text.slice(cursor, end), false, true)
        cursor = end
      }
      push(start + cursor, text.slice(cursor, to), false, closed)
    }
    let cursor = 0
    for (const m of text.matchAll(protectedText)) {
      prose(cursor, m.index, done)
      if (attached && m.index === last.index) {
        push(start + last.index + 2, last[1], true, true)
        cursor = text.length
        break
      }
      cursor = m.index + m[0].length
    }
    prose(cursor, text.length, done)
  }
  return parts
}

export function nativeDisplay(raw, parts, translations, format, markdown = true) {
  let cursor = 0, text = '', title = ''
  for (const part of parts) {
    const translated = translations.get(part.id)
    if (!part.heading && !translated) continue
    if (part.heading) title = translated || part.value
    const value = translated && markdown ? escapeMarkdown(translated) : translated || part.value
    const pad = part.heading && format ? 2 : 0
    text += raw.slice(cursor, part.start - pad)
    if (pad) text = (text ? text.trimEnd() + '\n\n' : '') + '**' + value + '**'
    else text += value
    cursor = part.end + pad
    if (pad && cursor < raw.length) {
      const gap = raw.slice(cursor).match(/^[ \t]*(?:\r?\n)*/)[0]
      cursor += gap.length
      text += '\n\n'
    }
  }
  return { text: text + raw.slice(cursor), title }
}
