window.__ModuleLoader__.load({ id: "dsh-thinking-summary", factory: (require) => {
const module = { exports: {} }; const exports = module.exports;
function visibleReasoning(text) {
  if ('<signature>'.startsWith(text)) return ''
  if (!text.startsWith('<signature>')) return text
  const end = text.indexOf('</signature>')
  return end < 0 ? '' : text.slice(end + 12).replace(/^(?:\r?\n)+/, '')
}

function translationAllowed(settings, route) {
  if (!route?.provider || !route.model) return false
  const listed = settings.translationModels.some(m => m.provider === route.provider && m.model === route.model)
  return settings.scope === 'all' || (settings.scope === 'include' ? listed : settings.scope === 'exclude' && !listed)
}

// Host 与 Web 共用原文偏移；仅渲染副本插入空行。
function nativeParts(raw, ended) {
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
      return !gap.trim() && m[1].trim() === m[1] && !/[<>]|https?:|\]\(/.test(m[1])
    })
    const tail = text.slice(pos).trim()
    if (titles.length && standalone && (!tail || (!done && /^\*\*?[^*]*\*?$/.test(tail)))) {
      for (const m of titles) push(start + m.index + 2, m[1], true, true)
      continue
    }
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
      cursor = m.index + m[0].length
    }
    prose(cursor, text.length, done)
  }
  return parts
}

function nativeDisplay(raw, parts, translations, format) {
  let cursor = 0, text = '', title = ''
  for (const part of parts) {
    const translated = translations.get(part.id)
    if (!part.heading && !translated) continue
    const value = translated || part.value
    if (part.heading) title = value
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

/* Web module factory body. React is supplied by the DSH module loader. */
const React = require('react')
const { createElement: h, useState, useEffect, useMemo, useSyncExternalStore, useCallback } = React
const NS = 'thinking-summary'
const zh = {
  enhanced: '显示增强内容',
  translationFailed: '部分内容未能翻译，已保留原文。',
  native: '原生思考增强',
  formatTitles: '自动整理标题与段落换行',
  previewTitles: '折叠时显示最新标题',
  translate: '启用思考翻译',
  privacy: '保存后，未选作摘要的模型会按以下范围把新思考发送至第三方。翻译仅用于显示，随会话保存。',
  service: '翻译服务',
  google: 'Google 翻译（公开接口）',
  google2: 'Google2 翻译（公开批量）',
  bing: 'Bing / Edge 翻译（公开批量）',
  cloud: 'Google Cloud 翻译（批量）',
  microsoft: 'Microsoft Translator（批量）',
  credentials: '该服务需在宿主环境配置服务密钥，详见说明。',
  target: '翻译目标语言',
  scope: '翻译范围',
  all: '所有未选作摘要的模型',
  include: '仅指定模型',
  exclude: '排除指定模型',
  skipTarget: '跳过疑似目标语言的内容',
  translateTitles: '翻译标题',
  translateBody: '翻译正文',
  invalidTranslation: '请选择翻译内容，并在仅指定模式下选择至少一个非摘要模型。',
  failureNumber: '摘要含有对应片段中未出现的数字，已停止展示该结果。',
  retry: '继续生成摘要', retryBusy: '正在请求…', retryFailed: '暂时无法继续，请确认原回答已结束、摘要未在生成且源模型仍被选中。',
  title: '思考增强', enabled: '启用思考增强', sources: '需要总结思考的模型', failedTitle: '摘要生成失败',
  switchHint: '关闭立即生效，停止当前摘要和翻译并恢复原生显示。开启及其他修改需保存。', disabled: '已关闭思考增强',
  summarizer: '摘要模型', effort: '摘要模型推理强度', defaultEffort: '模型默认',
  language: '摘要语言', save: '保存', discard: '放弃修改', reset: '恢复默认',
  saved: '已保存', failed: '保存失败，请检查设置或重新加载后再试', loading: '正在加载模型…',
  catalogFailed: '模型目录加载失败', refresh: '刷新模型列表', choose: '请选择摘要模型',
  raw: '显示原始思考', summaries: '显示阶段摘要', pending: '正在整理思考',
  summaryFailed: '摘要生成失败，可以查看原始思考。', unfinished: '摘要尚未完成，可以查看原始思考。',
  failurePhase: '阶段摘要失败：', failureMerge: '阶段合并失败：', failureOverview: '最终概述失败：', failureSave: '摘要保存失败：',
  failureRequest: '模型请求失败，请检查摘要模型及供应商配置。', failureTimeout: '摘要请求超时。',
  failureMaxTokens: '模型因输出长度限制结束，请降低摘要模型推理强度或更换模型。', failureEmpty: '模型未返回可用正文。',
  failureIncomplete: '模型未正常结束请求。', failureJson: '阶段正文不是有效 JSON。', failureFields: '阶段 JSON 缺少非空的 title 或 summary。',
  failurePersistence: '无法保存摘要记录。', failureSource: '原始思考被替换，已停止使用此前摘要。', rawAvailable: '可以查看原始思考。',
  notice: '仅勾选模型使用 AI 总结，留空可单独使用原生增强或翻译。原始思考会发送至所选摘要模型，产生额外模型调用费用。摘要仅用于显示，已保存的摘要随会话保留。',
  noSources: '原生思考增强', unavailable: '当前目录不可用', invalid: '请选择摘要模型并填写摘要语言',
  readOnly: '当前配置不可写', configured: '已配置源模型',
  settingsLoading: '正在加载设置…', settingsUnavailable: '设置暂不可用，请确认插件已启用后重新打开详情页。',
}
const en = {
  enhanced: 'Show enhanced reasoning',
  translationFailed: 'Some text could not be translated and was left unchanged.',
  native: 'Native reasoning',
  formatTitles: 'Separate headings and paragraphs',
  previewTitles: 'Show latest heading when collapsed',
  translate: 'Translate reasoning',
  privacy: 'After saving, new reasoning within this scope is sent to a third party, excluding summary sources. Translations are display-only and saved with the session.',
  service: 'Translation service',
  google: 'Google Translate (public endpoint)',
  google2: 'Google2 Translate (public batch)',
  bing: 'Bing / Edge Translate (public batch)',
  cloud: 'Google Cloud Translation (batch)',
  microsoft: 'Microsoft Translator (batch)',
  credentials: 'This service requires credentials in the host environment. See README.',
  target: 'Translation language',
  scope: 'Translation scope',
  all: 'All non-summary models',
  include: 'Only listed models',
  exclude: 'Exclude listed models',
  skipTarget: 'Skip text likely in the target language',
  translateTitles: 'Translate headings',
  translateBody: 'Translate body',
  invalidTranslation: 'Select content to translate and at least one eligible model in include mode.',
  failureNumber: 'The summary included a number absent from the corresponding input. This result was withheld.',
  retry: 'Resume summary', retryBusy: 'Requesting…', retryFailed: 'Cannot resume. Check that the response has finished, no summary is running and the source model is still selected.',
  title: 'Thinking Enhancer', enabled: 'Enable Thinking Enhancer', sources: 'Models whose reasoning is summarized', failedTitle: 'Summary failed',
  switchHint: 'Turning off immediately stops summaries and translations and restores native display. Save to enable or apply other changes.', disabled: 'Thinking Enhancer disabled',
  summarizer: 'Summary model', effort: 'Summary model reasoning effort', defaultEffort: 'Model default',
  language: 'Summary language', save: 'Save', discard: 'Discard changes', reset: 'Restore defaults',
  saved: 'Saved', failed: 'Could not save. Check settings or reload and try again.', loading: 'Loading models…',
  catalogFailed: 'Could not load the model catalog', refresh: 'Refresh models', choose: 'Choose a summary model',
  raw: 'Show original reasoning', summaries: 'Show stage summaries', pending: 'Summarizing reasoning',
  summaryFailed: 'Summary generation failed. Original reasoning is available.', unfinished: 'Summary is unfinished. Original reasoning is available.',
  failurePhase: 'Stage summary failed: ', failureMerge: 'Stage merge failed: ', failureOverview: 'Final overview failed: ', failureSave: 'Summary save failed: ',
  failureRequest: 'Model request failed. Check the summary model and provider configuration.', failureTimeout: 'The summary request timed out.',
  failureMaxTokens: 'The model reached its output limit. Lower the summary reasoning effort or choose another model.', failureEmpty: 'The model returned no usable text.',
  failureIncomplete: 'The model did not finish normally.', failureJson: 'The stage text is not valid JSON.', failureFields: 'Stage JSON requires nonempty title and summary strings.',
  failurePersistence: 'Could not save the summary record.', failureSource: 'Original reasoning was replaced; earlier summaries are no longer used.', rawAvailable: 'Original reasoning is available.',
  notice: 'Only checked models use AI summaries. Leave the list empty for native enhancement or translation only. Original reasoning is sent to the selected summary model and incurs additional model usage. Summaries affect presentation and are saved with the session.',
  noSources: 'Native reasoning', unavailable: 'Unavailable in the current catalog', invalid: 'Choose a summary model and a language.',
  readOnly: 'This configuration is read-only', configured: 'Source models configured',
  settingsLoading: 'Loading settings…', settingsUnavailable: 'Settings are unavailable. Enable the plugin and reopen its details page.',
}

function fingerprint(text) {
  let a = 2166136261, b = 5381
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619)
    b = Math.imul(b, 33) ^ text.charCodeAt(i)
  }
  return (a >>> 0).toString(16) + '-' + (b >>> 0).toString(16)
}

function summaryFailureText(record, t) {
  if (!record.failure) return t('summaryFailed')
  const stageKeys = { phase: 'failurePhase', merge: 'failureMerge', overview: 'failureOverview', save: 'failureSave' }
  const kindKeys = { request: 'failureRequest', timeout: 'failureTimeout', 'max-tokens': 'failureMaxTokens', 'empty-output': 'failureEmpty',
    incomplete: 'failureIncomplete', 'invalid-json': 'failureJson', 'invalid-phase': 'failureFields', 'unsupported-number': 'failureNumber', persistence: 'failurePersistence', 'source-changed': 'failureSource' }
  return t(stageKeys[record.failure.stage]) + t(kindKeys[record.failure.kind])
    + (record.failure.code ? ' (' + record.failure.code + ')' : '') + ' ' + t('rawAvailable')
}

function NativeBody({ raw, display, rawRunning, renderFactorySlot, t, failed }) {
  const [original, setOriginal] = useState(false)
  return h('div', { className: 'dsh-ts-body' },
    renderFactorySlot('conversation.chat.reasoning.content', { text: original ? raw : display, running: rawRunning }),
    failed && !original ? h('p', { className: 'dsh-ts-muted', role: 'status' }, t(failed === 'credentials' ? 'credentials' : 'translationFailed')) : null,
    display !== raw ? h('button', { type: 'button', className: 'dsh-ts-toggle', onClick: () => setOriginal(!original), 'aria-pressed': original }, t(original ? 'enhanced' : 'raw')) : null)
}

function SummaryBody({ raw, record, rawRunning, renderFactorySlot, t, retry }) {
  const [request, setRequest] = useState('')
  useEffect(() => setRequest(''), [record.status, record.phases.length, record.preview])
  const resume = async () => {
    setRequest('retryBusy')
    try { setRequest(await retry(record.key) ? '' : 'retryFailed') }
    catch { setRequest('retryFailed') }
  }
  const [showRaw, setShowRaw] = useState(false)
  const sections = record.phases.map(phase => '**' + phase.title + '**\n\n' + phase.summary)
  if (record.preview) sections.push('**' + record.preview + '**')
  const markdown = sections.join('\n\n')
  return h('div', { className: 'dsh-ts-body' },
    showRaw
      ? renderFactorySlot('conversation.chat.reasoning.content', { text: raw, running: rawRunning })
      : h(React.Fragment, null,
          markdown ? renderFactorySlot('conversation.chat.reasoning.content', { text: markdown, running: record.status === 'running' }) : null,
          !markdown && record.status !== 'error' ? h('p', null, t('pending')) : null,
          record.status === 'error' ? h('p', { role: 'status' }, summaryFailureText(record, t)) : null,
          !rawRunning && record.status === 'running' ? h('p', { className: 'dsh-ts-muted' }, t('unfinished')) : null,
          !rawRunning && record.status !== 'complete' && (record.offset !== undefined || !record.phases.length)
            ? h('button', { type: 'button', className: 'dsh-ts-toggle', disabled: request === 'retryBusy', onClick: resume }, t(request === 'retryBusy' ? request : 'retry')) : null,
          request === 'retryFailed' && record.status !== 'complete' ? h('p', { role: 'status' }, t(request)) : null),
    h('button', { type: 'button', className: 'dsh-ts-toggle', onClick: () => setShowRaw(value => !value), 'aria-pressed': showRaw }, t(showRaw ? 'summaries' : 'raw')))
}

function useSettings(form) {
  return useSyncExternalStore(useCallback(fn => form.subscribe(fn), [form]), useCallback(() => form.getSnapshot(), [form]))
}

function matchBlock(record, raw, running) {
  if (!record?.sourceChars) return false
  // 新记录排除供应商签名；兼容旧版包含签名的指纹。
  const end = raw.startsWith('<signature>') ? raw.indexOf('</signature>') : -1
  const visible = end < 0 ? raw : raw.slice(end + 12).replace(/^(?:\r?\n)+/, '')
  if (!visible.trim()) return false
  const matches = text => (record.sourceChars === text.length || ((running || record.offset !== undefined) && record.status !== 'complete' && record.sourceChars < text.length))
    && record.sourceHash === fingerprint(text.slice(0, record.sourceChars))
  return matches(visible) || (visible !== raw && matches(raw))
}

// 原生助手已声明这两个槽。桥接到本插件自己的 session 槽，让宿主完成
// hooks → usePreferences 等绑定、语言注入和独立的组件错误隔离。
const childSlots = {
  'conversation.chat.reasoning.body': 'thinking-summary.reasoning.body',
  'conversation.chat.message.images': 'thinking-summary.message.images',
}

function mirrorChild(slots, source, name) {
  let current, dispose
  const sync = () => {
    const entry = slots.entriesOfSlot(source)[0]
    if (entry === current) return
    dispose?.()
    dispose = undefined
    current = entry
    if (entry) dispose = slots.register({ name, locale: entry.locale, inject: entry.inject }, entry.component)
  }
  sync()
  const unsubscribe = slots.subscribe(source, sync)
  return () => { unsubscribe(); dispose?.() }
}

function AssistantSummary({ native, settingsForm, summaryT, retry, ...props }) {
  const { node, useProjection, usePresentation, renderFactorySlot } = props
  const settings = useSettings(settingsForm)
  const records = useProjection(NS)
  const enabled = settings.status === 'ready' && settings.value?.enabled !== false
  const options = useMemo(() => ({ ...defaults, ...settings.value }), [settings.value])
  const { data } = node
  const { blocks, bodies } = useMemo(() => {
    const bodies = new Map()
    if (!enabled || props.groupPart === 'response') return { blocks: data.blocks, bodies }
    const blocks = data.blocks.map((block, index) => {
      if (block.kind !== 'reasoning') return block
      const key = data.turn + '/' + data.step + '/' + index
      const record = records?.[key]
      const running = data.status === 'running' && index === data.blocks.length - 1
      const matched = matchBlock(record, block.text, running)
      let title, body
      if (matched && !record.translation) {
        title = record.overview || record.preview || record.phases.at(-1)?.title || summaryT(record.status === 'error' ? 'failedTitle' : 'pending')
        body = { record, raw: block.text }
      } else {
        const raw = visibleReasoning(block.text)
        if (!raw.trim()) return block
        const translated = matched && record.translation && options.translate && record.language === options.target
          && !options.sources.some(route => routeKey(route) === routeKey(record)) && translationAllowed(options, record)
        if (!translated && !options.formatTitles && !options.previewTitles) return block
        const parts = nativeParts(raw, !running)
        const entries = new Map(translated ? record.phases.map(p => [p.title, p.summary]) : [])
        if (translated) for (const p of parts) {
          if (!(p.heading ? options.translateTitles : options.translateBody)) entries.delete(p.id)
        }
        const result = nativeDisplay(raw, parts, entries, options.formatTitles)
        title = options.previewTitles && result.title
        if (!translated && !title && result.text === raw) return block
        body = { nativeKey: key, raw, display: result.text, failed: translated && record.error }
      }
      // 仅用于当前节点定位，不向宿主写回替换后的文本。
      let text = title ? title.replace(/\s+/g, ' ') + '\n' + key : body.display
      while (bodies.has(text) || data.blocks.some(item => item !== block && item.kind === 'reasoning' && item.text === text)) text += ' '
      bodies.set(text, body)
      return { ...block, text }
    })
    return { blocks, bodies }
  }, [data, records, options, enabled, props.groupPart, summaryT])
  const presentation = useCallback(selector => usePresentation(policy => selector({ ...policy, settledReasoningPreview: true })), [usePresentation])
  const renderSlot = (name, owner) => {
    const body = name === 'conversation.chat.reasoning.body' && bodies.get(owner.rawText)
    if (body?.nativeKey) return h(NativeBody, { ...body, key: body.nativeKey, rawRunning: owner.running, renderFactorySlot, t: summaryT })
    if (body) return h(SummaryBody, { ...body, key: body.record.attemptId + '/' + body.record.key,
      rawRunning: owner.running, renderFactorySlot, retry, t: summaryT })
    return props.renderSlot(childSlots[name], owner)
  }
  const content = h(native, { ...props, renderSlot, usePresentation: bodies.size ? presentation : usePresentation,
    node: bodies.size ? { ...node, data: { ...data, blocks } } : node })
  return h('div', { style: { display: 'contents' }, 'data-ts-summary': bodies.size ? '' : undefined }, content)
}

const defaults = {
  enabled: true, sources: [], provider: '', model: '', reasoningEffort: '', language: '简体中文',
  formatTitles: true, previewTitles: true, translate: false, service: 'google', target: 'zh-CN',
  scope: 'all', translationModels: [], translateTitles: true, translateBody: true, skipTarget: true,
}
const routeKey = value => JSON.stringify([value.provider, value.model])

function Settings({ view, settingsForm, loadCatalog, t }) {
  const accepted = useSettings(settingsForm)
  const [draft, setDraft] = useState(null)
  const [baseline, setBaseline] = useState(undefined)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState('')
  const [catalog, setCatalog] = useState(null)
  const [catalogError, setCatalogError] = useState(false)
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [reload, setReload] = useState(0)
  const value = { ...defaults, ...(draft ?? accepted.value) }
  useEffect(() => {
    if (view === 'summary') return
    let live = true
    setCatalogLoading(true)
    setCatalogError(false)
    loadCatalog().then(response => {
      if (!response.ok) throw new Error('catalog failed')
      if (live) setCatalog(response.value)
    }).catch(() => { if (live) setCatalogError(true) }).finally(() => { if (live) setCatalogLoading(false) })
    return () => { live = false }
  }, [loadCatalog, reload, view])
  const routes = useMemo(() => (catalog?.groups ?? []).flatMap(group => group.models.map(model => ({
    provider: group.id, model: model.id, label: (group.name ?? group.id) + ' / ' + model.name, reasoning: model.reasoning,
  }))), [catalog])
  const selected = routes.find(route => route.provider === value.provider && route.model === value.model)
  const editable = accepted.status === 'ready' && accepted.writable && !saving
  const change = patch => {
    if (!editable) return
    if (!draft) setBaseline(accepted.revision)
    setDraft({ ...value, ...patch })
    setResult('')
  }
  const toggleEnabled = async enabled => {
    if (enabled || accepted.value?.enabled === false) return change({ enabled })
    setSaving(true)
    try {
      const saved = await settingsForm.mutate([{ op: 'set', path: ['enabled'], value: false }], baseline ?? accepted.revision)
      if (saved && draft) {
        setDraft({ ...draft, enabled: false })
        setBaseline(settingsForm.getSnapshot().revision)
      }
      setResult(saved ? 'disabled' : 'failed')
    } catch { setResult('failed') } finally { setSaving(false) }
  }
  const save = async () => {
    if (value.enabled && value.translate && ((!value.translateTitles && !value.translateBody) || (value.scope === 'include'
      && !value.translationModels.some(route => !value.sources.some(s => routeKey(s) === routeKey(route)))))) {
      setResult('invalidTranslation')
      return
    }
    if (value.enabled && value.sources.length && (!value.provider || !value.model || !value.language.trim())) {
      setResult('invalid')
      return
    }
    setSaving(true)
    try {
      const operations = Object.entries(value).map(([field, fieldValue]) => ({ op: 'set', path: [field], value: fieldValue }))
      const saved = await settingsForm.mutate(operations, baseline)
      if (saved) { setDraft(null); setBaseline(undefined) }
      setResult(saved ? 'saved' : 'failed')
    } catch { setResult('failed') } finally { setSaving(false) }
  }
  if (view === 'summary') return h('span', null, !value.enabled ? t('disabled') : t(value.sources.length ? 'configured' : 'noSources') + (value.sources.length ? ' · ' + value.sources.length : ''))
  const modelOptions = [h('option', { key: '', value: '' }, t('choose')),
    ...routes.map(route => h('option', { key: routeKey(route), value: routeKey(route) }, route.label))]
  if (value.model && !selected) modelOptions.push(h('option', { key: 'unavailable', value: routeKey(value) }, value.provider + ' / ' + value.model + ' · ' + t('unavailable')))
  const check = field => h('label', null, h('input', { type: 'checkbox', checked: value[field], onChange: e => change({ [field]: e.target.checked }) }), t(field))
  const select = (field, choices, label = t) => h('label', { className: 'dsh-ts-field' }, t(field),
    h('select', { value: value[field], onChange: e => change({ [field]: e.target.value }) },
      ...choices.map(key => h('option', { key, value: key }, label(key)))))
  const sourceRoutes = [...routes]
  for (const route of [...value.sources, ...value.translationModels]) {
    if (!sourceRoutes.some(item => routeKey(item) === routeKey(route))) sourceRoutes.push({ ...route, label: route.provider + ' / ' + route.model + ' · ' + t('unavailable') })
  }
  return h('section', { className: 'dsh-ts-settings' },
    h('h3', null, t('title')),
    h('p', { className: 'dsh-ts-muted' }, t('notice')),
    accepted.status === 'loading' ? h('p', { role: 'status' }, t('settingsLoading')) : null,
    accepted.status === 'unavailable' ? h('p', { role: 'alert' }, t('settingsUnavailable')) : null,
    h('fieldset', { disabled: !editable },
      h('label', null, h('input', { type: 'checkbox', checked: value.enabled, onChange: event => toggleEnabled(event.target.checked) }), t('enabled')),
      h('p', { className: 'dsh-ts-muted' }, t('switchHint')),
      h('label', { className: 'dsh-ts-field' }, t('summarizer'), h('select', {
        value: value.model ? routeKey(value) : '', onChange: event => {
          const route = event.target.value ? JSON.parse(event.target.value) : ['', '']
          change({ provider: route[0], model: route[1], reasoningEffort: '' })
        },
      }, modelOptions)),
      h('label', { className: 'dsh-ts-field' }, t('effort'), h('select', { value: value.reasoningEffort, onChange: event => change({ reasoningEffort: event.target.value }) },
        h('option', { value: '' }, t('defaultEffort')),
        ...(selected?.reasoning?.efforts ?? []).map(effort => h('option', { key: effort.id, value: effort.id }, effort.name)),
        value.reasoningEffort && !(selected?.reasoning?.efforts ?? []).some(effort => effort.id === value.reasoningEffort)
          ? h('option', { value: value.reasoningEffort }, value.reasoningEffort + ' · ' + t('unavailable')) : null)),
      h('label', { className: 'dsh-ts-field' }, t('language'), h('input', { value: value.language, onChange: event => change({ language: event.target.value }), maxLength: 100 })),
      h('div', { className: 'dsh-ts-field' }, h('strong', null, t('sources')),
        h('div', { className: 'dsh-ts-models' }, ...sourceRoutes.map(route => h('label', { key: routeKey(route) },
          h('input', { type: 'checkbox', checked: value.sources.some(item => routeKey(item) === routeKey(route)), onChange: event => change({ sources: event.target.checked ? [...value.sources, { provider: route.provider, model: route.model }] : value.sources.filter(item => routeKey(item) !== routeKey(route)) }) }), route.label)))),
      h('h4', null, t('native')),
      check('formatTitles'), check('previewTitles'),
      h('h4', null, check('translate')),
      h('p', { className: 'dsh-ts-muted' }, t('privacy')),
      value.translate ? h(React.Fragment, null,
        select('service', ['google', 'google2', 'bing', 'cloud', 'microsoft']),
        ['cloud', 'microsoft'].includes(value.service) ? h('p', { className: 'dsh-ts-muted' }, t('credentials')) : null,
        select('target', ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'de', 'fr', 'es', 'ru', 'pt', 'it'], code => new Intl.DisplayNames([code], { type: 'language' }).of(code)),
        select('scope', ['all', 'include', 'exclude']),
        value.scope !== 'all' ? h('div', { className: 'dsh-ts-models' }, ...sourceRoutes.map(route => {
          const matches = item => routeKey(item) === routeKey(route)
          const excluded = value.sources.some(matches)
          return h('label', { key: routeKey(route) }, h('input', { type: 'checkbox', disabled: excluded,
            checked: !excluded && value.translationModels.some(matches), onChange: event => change({ translationModels: event.target.checked
              ? [...value.translationModels.filter(item => !matches(item)), { provider: route.provider, model: route.model }]
              : value.translationModels.filter(item => !matches(item)) }) }), route.label)
        })) : null,
        check('skipTarget'), check('translateTitles'), check('translateBody')) : null),
    catalogLoading ? h('p', { role: 'status' }, t('loading')) : null,
    catalogError ? h('p', { role: 'alert' }, t('catalogFailed')) : null,
    h('div', { className: 'dsh-ts-actions' },
      h('button', { type: 'button', disabled: catalogLoading, onClick: () => setReload(count => count + 1) }, t('refresh')),
      h('button', { type: 'button', disabled: !editable || !draft, onClick: save }, t('save')),
      h('button', { type: 'button', disabled: saving || !draft, onClick: () => { setDraft(null); setBaseline(undefined); setResult('') } }, t('discard')),
      h('button', { type: 'button', disabled: !editable, onClick: () => change(defaults) }, t('reset'))),
    !accepted.writable && accepted.status === 'ready' ? h('p', null, t('readOnly')) : null,
    result ? h('p', { role: result === 'saved' ? 'status' : 'alert' }, t(result)) : null)
}

exports.inject = ['slots', 'locale', 'configForms', 'remote', 'remote.models', 'remote.commands']
exports.apply = function apply(ctx) {
  const loadCatalog = () => ctx.remote.models.catalog()
  ctx.effect(() => ctx.locale.register(NS, { zh, en }))
  ctx.effect(() => {
    const style = document.createElement('style')
    style.textContent = [
      '[data-ts-summary] [data-variant="think"][data-preview] [data-streaming]{mask-image:none}',
      '[data-ts-summary] [data-variant="think"][data-preview] [data-streaming]>span{overflow:hidden;text-overflow:ellipsis}',
      '.dsh-ts-settings{max-width:760px;color:var(--dsw-alias-label-primary);font:inherit}',
      '.dsh-ts-settings fieldset{border:0;padding:0;margin:0;min-width:0}',
      '.dsh-ts-field{display:flex;flex-direction:column;gap:8px;margin:18px 0}',
      '.dsh-ts-settings select,.dsh-ts-settings input:not([type=checkbox]){background:transparent;color:inherit;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px;font:inherit}',
      '.dsh-ts-settings fieldset>label:not(.dsh-ts-field){display:block;margin:6px 0}',
      '.dsh-ts-settings label input[type=checkbox]{margin-right:8px;accent-color:var(--dsw-alias-brand-primary)}',
      '.dsh-ts-models{max-height:280px;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px}',
      '.dsh-ts-actions{display:flex;flex-wrap:wrap;gap:8px}',
      '.dsh-ts-settings button,.dsh-ts-toggle{font:inherit;color:inherit;background:transparent;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;padding:6px 10px;cursor:pointer}',
      '.dsh-ts-settings button:disabled{opacity:.45;cursor:default}',
      '.dsh-ts-muted{color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1.6}',
      '.dsh-ts-toggle{margin:8px 6px 0 0;padding:3px 8px;font-size:11px;line-height:16px;border-radius:5px}',
      '.dsh-ts-body{overflow-wrap:anywhere}',
    ].join('\n')
    document.head.appendChild(style)
    return () => style.remove()
  })
  ctx.slots.inject('conversation.chat.reasoning.body', () => {
    const name = 'conversation.chat.node'
    const native = ctx.slots.entries(name).find(entry => entry.options.key === 'assistant-step'
      && entry.children?.['conversation.chat.reasoning.body'] && entry.children?.['conversation.chat.message.images'])
    if (!native) return () => {}
    const summaryT = ctx.locale.bind(NS)
    return ctx.slots.register({
      name, key: 'assistant-step', priority: -10, locale: native.locale,
      children: Object.fromEntries(Object.values(childSlots).map(key => [key, { kind: 'single', scope: 'session' }])),
      inject: sessionId => ({ ...native.inject(sessionId), native: native.component,
        settingsForm: ctx.configForms.get(NS), summaryT,
        retry: async key => {
          const result = await ctx.remote.commands.execute(sessionId, '/thinking-summary-retry ' + key, [])
          return result.ok && result.value?.result.kind === 'success'
        } }),
    }, AssistantSummary)
  })
  for (const [source, name] of Object.entries(childSlots)) {
    ctx.slots.inject(name, () => mirrorChild(ctx.slots, source, name))
  }
  ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
    name: 'plugins.bundle.config', key: 'dsh-thinking-summary', locale: NS,
    inject: () => ({ settingsForm: ctx.configForms.get(NS), loadCatalog }),
  }, Settings))
}

return module.exports;
} });
