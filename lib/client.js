window.__ModuleLoader__.load({ id: "dsh-thinking-enhancer", factory: (require) => {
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

function textFingerprint(text) {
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
function plainTranslation(text) {
  return text.replace(/\\([\\`*_{}\[\]<>#|~])/g, '$1')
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

function nativeDisplay(raw, parts, translations, format, markdown = true) {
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

/* Web module factory body. React is supplied by the DSH module loader. */
const React = require('react')
const { createElement: h, useState, useEffect, useMemo, useSyncExternalStore, useCallback } = React
const NS = 'thinking-enhancer'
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
  aiSummary: 'AI 阶段摘要',
  nativeBadge: '本地处理',
  statusOn: '已启用',
  statusOff: '已关闭',
  unsaved: '有未保存的更改',
  selected: '已选',
  optional: '按需开启',
  clearSelection: '清空',
  searchModels: '筛选模型或供应商…',
  noModels: '暂无可选模型',
  noMatch: '没有匹配的模型',
  usedForSummary: '已用于摘要',
  translateShort: '翻译',
  translateOptions: '翻译内容与策略',
  translationModelsLabel: '指定模型列表',
  refreshing: '刷新中…',
  saving: '保存中…',
  formatTitlesHint: '按标题拆分段落并规整换行，提升长思考可读性',
  previewTitlesHint: '折叠思考卡片时在标题栏实时预览最新小节',
  translateOffHint: '开启后可将非摘要模型的思考过程自动翻译为目标语言',
  failureNumber: '摘要含有对应片段中未出现的数字，已停止展示该结果。',
  retry: '继续生成摘要', retryBusy: '正在请求…', retryFailed: '暂时无法继续，请确认原回答已结束、摘要未在生成且源模型仍被选中。',
  overviewOnly: '重新生成概述', fullSummary: '重新生成全部摘要', cancel: '取消',
  overviewHint: '将现有摘要和思考末尾发给摘要模型，只更新折叠概述。会产生额外用量。',
  fullHint: '将原始思考重新发给当前摘要模型，按当前语言生成全部摘要和概述。长思考可能需要多次调用，产生额外用量。',
  confirmFull: '确认重新生成全部摘要', confirmOverview: '确认重新生成概述',
  overviewBusy: '正在重新生成概述…', fullBusy: '正在重新生成全部摘要，完成前仍显示原结果…',
  updated: '已更新，可折叠查看概述。', regenerateFailed: '重新生成未成功，请检查是否已有请求在运行、摘要模型和会话是否可用。',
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
  aiSummary: 'AI stage summaries',
  nativeBadge: 'Local',
  statusOn: 'Enabled',
  statusOff: 'Disabled',
  unsaved: 'Unsaved changes',
  selected: 'Selected',
  optional: 'Optional',
  clearSelection: 'Clear',
  searchModels: 'Filter models or providers…',
  noModels: 'No models available',
  noMatch: 'No matching models',
  usedForSummary: 'Summary source',
  translateShort: 'Translate',
  translateOptions: 'Content & behavior',
  translationModelsLabel: 'Model list',
  refreshing: 'Refreshing…',
  saving: 'Saving…',
  formatTitlesHint: 'Split headings and paragraphs for easier reading',
  previewTitlesHint: 'Preview the latest heading in the collapsed header',
  translateOffHint: 'Automatically translate reasoning for non-summary models',
  failureNumber: 'The summary included a number absent from the corresponding input. This result was withheld.',
  retry: 'Resume summary', retryBusy: 'Requesting…', retryFailed: 'Cannot resume. Check that the response has finished, no summary is running and the source model is still selected.',
  overviewOnly: 'Regenerate overview', fullSummary: 'Regenerate all summaries', cancel: 'Cancel',
  overviewHint: 'Send the existing summaries and the end of the reasoning to the summary model to update only the collapsed overview. Extra usage applies.',
  fullHint: 'Resend the original reasoning to the current summary model to replace all summaries and the overview in the current language. Long blocks may incur multiple calls and additional usage.',
  confirmFull: 'Confirm full regeneration', confirmOverview: 'Confirm overview regeneration',
  overviewBusy: 'Regenerating overview…', fullBusy: 'Regenerating all summaries. Previous results remain visible until complete…',
  updated: 'Updated. Collapse to see the overview.', regenerateFailed: 'Could not regenerate. Check for a running request and verify the model and session are available.',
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

function SummaryBody({ raw, record, rawRunning, renderFactorySlot, t, retry, canRegenerate, request, setRequest }) {
  const [confirm, setConfirm] = useState('')
  const [showRaw, setShowRaw] = useState(false)
  const busy = request?.mode
  const notice = request?.key === record.key && request.status === record.status ? request.notice : ''
  const run = async mode => {
    if (busy) return
    setConfirm('')
    const { attemptId, key, status } = record
    setRequest({ attemptId, key, mode })
    let ok = false
    try { ok = await retry(key, mode) } catch { /* 连接中断也显示操作反馈。 */ }
    const notice = mode === 'retry' ? (ok ? '' : 'retryFailed') : (ok ? 'updated' : 'regenerateFailed')
    setRequest(current => current?.attemptId === attemptId ? { attemptId, key, status, notice } : current)
  }
  const button = (label, onClick) => h('button', { type: 'button', className: 'dsh-ts-toggle', disabled: !!busy, onClick }, t(label))
  const choose = mode => { setRequest(null); setConfirm(mode) }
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
            ? button('retry', () => run('retry')) : null,
          !rawRunning && canRegenerate && record.status === 'complete' && record.phases.length > 0
            ? confirm ? h('div', null,
                h('p', { className: 'dsh-ts-muted', role: 'status' }, t(confirm === 'full' ? 'fullHint' : 'overviewHint')),
                button(confirm === 'full' ? 'confirmFull' : 'confirmOverview', () => run(confirm)),
                button('cancel', () => setConfirm('')))
              : h(React.Fragment, null, button('overviewOnly', () => choose('overview')), button('fullSummary', () => choose('full')))
            : null,
          (busy && request.key === record.key) || notice ? h('p', { role: 'status', className: 'dsh-ts-muted' }, busy
            ? t(busy === 'retry' ? 'retryBusy' : busy === 'overview' ? 'overviewBusy' : 'fullBusy')
            : t(notice)) : null),
    h('button', { type: 'button', className: 'dsh-ts-toggle', onClick: () => { setConfirm(''); setShowRaw(value => !value) }, 'aria-pressed': showRaw }, t(showRaw ? 'summaries' : 'raw')))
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
    && record.sourceHash === textFingerprint(text.slice(0, record.sourceChars))
  return matches(visible) || (visible !== raw && matches(raw))
}

// 原生助手已声明这两个槽。桥接到本插件自己的 session 槽，让宿主完成
// hooks → usePreferences 等绑定、语言注入和独立的组件错误隔离。
const childSlots = {
  'conversation.chat.reasoning.body': 'thinking-enhancer.reasoning.body',
  'conversation.chat.message.images': 'thinking-enhancer.message.images',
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
  // 折叠会卸载正文。请求状态跟随助手节点，同次尝试的思考块共用忙碌状态。
  const [request, setRequest] = useState(null)
  const enabled = settings.status === 'ready' && settings.value?.enabled !== false
  const options = useMemo(() => ({ ...defaults, ...settings.value }), [settings.value])
  const { data } = node
  const { blocks, bodies } = useMemo(() => {
    const bodies = new Map()
    if (!enabled || props.groupPart === 'response') return { blocks: data.blocks, bodies }
    const originals = new Set(data.blocks.filter(b => b.kind === 'reasoning').map(b => b.text.trim()))
    const blocks = data.blocks.map((block, index) => {
      if (block.kind !== 'reasoning') return block
      const key = data.turn + '/' + data.step + '/' + index
      const record = records?.[key]
      const running = data.status === 'running' && index === data.blocks.length - 1
      const matched = matchBlock(record, block.text, running)
      let title, body, preview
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
        const entries = new Map(translated ? record.phases.map(p => [p.title, record.plainTranslation ? p.summary : plainTranslation(p.summary)]) : [])
        if (translated) for (const p of parts) {
          if (!(p.heading ? options.translateTitles : options.translateBody)) entries.delete(p.id)
        }
        const result = nativeDisplay(raw, parts, entries, options.formatTitles)
        title = options.previewTitles && result.title
        if (!translated && !title && result.text === raw) return block
        // 无标题预览时，宿主从正文中提取纯文本首行；展开区仍使用转义后的 Markdown。
        if (!title && entries.size && result.text.includes('\\')) {
          preview = nativeDisplay(raw, parts, entries, options.formatTitles, false).text
        }
        body = { nativeKey: key, raw, display: result.text, failed: translated && record.error }
      }
      // 预览副本只用于当前节点。冲突时用 trim 不会移除的不可见分隔符，避免串到原生块。
      let text = title ? title.replace(/\s+/g, ' ') + '\n' + key : preview ?? body.display
      while (bodies.has(text.trim()) || originals.has(text.trim())) text += '\u2063'
      bodies.set(text.trim(), body)
      return { ...block, text }
    })
    return { blocks, bodies }
  }, [data, records, options, enabled, props.groupPart, summaryT])
  const presentation = useCallback(selector => usePresentation(policy => selector({ ...policy, settledReasoningPreview: true })), [usePresentation])
  const renderSlot = (name, owner) => {
    const body = name === 'conversation.chat.reasoning.body' && bodies.get(owner.rawText.trim())
    if (body?.nativeKey) return h(NativeBody, { ...body, key: body.nativeKey, rawRunning: owner.running, renderFactorySlot, t: summaryT })
    if (body) return h(SummaryBody, { ...body, key: body.record.attemptId + '/' + body.record.key,
      request: request?.attemptId === body.record.attemptId ? request : null, setRequest,
      canRegenerate: options.provider && options.model && options.sources.some(route => routeKey(route) === routeKey(body.record)),
      rawRunning: owner.running, renderFactorySlot, retry, t: summaryT })
    return props.renderSlot(childSlots[name], owner)
  }
  const content = h(native, { ...props, renderSlot, usePresentation: bodies.size ? presentation : usePresentation,
    node: bodies.size ? { ...node, data: { ...data, blocks } } : node })
  return h('div', { style: { display: 'contents' }, 'data-ts-summary': bodies.size ? '' : undefined }, content)
}

const defaults = {
  enabled: true, sources: [], provider: '', model: '', reasoningEffort: '', language: '简体中文',
  formatTitles: true, previewTitles: true, translate: false, service: 'google2', target: 'zh-CN',
  scope: 'all', translationModels: [], translateTitles: true, translateBody: true, skipTarget: true,
}
const routeKey = value => JSON.stringify([value.provider, value.model])
const serviceShort = { google: 'Google', google2: 'Google2', bing: 'Bing', cloud: 'Google Cloud', microsoft: 'Microsoft' }

function Switch({ checked, onChange, disabled, ariaLabel }) {
  return h('span', { className: 'dsh-ts-switch' + (checked ? ' is-checked' : '') + (disabled ? ' is-disabled' : '') },
    h('input', {
      type: 'checkbox', role: 'switch', 'aria-checked': checked, 'aria-label': ariaLabel,
      checked, disabled, onChange: event => onChange(event.target.checked),
    }),
    h('span', { className: 'dsh-ts-switch-thumb', 'aria-hidden': true }))
}

function SwitchRow({ checked, onChange, disabled, title, description }) {
  return h('label', { className: 'dsh-ts-switch-row' + (disabled ? ' is-disabled' : '') },
    h('span', { className: 'dsh-ts-switch-copy' },
      h('span', { className: 'dsh-ts-switch-title' }, title),
      description ? h('span', { className: 'dsh-ts-switch-desc' }, description) : null),
    h(Switch, { checked, onChange, disabled }))
}

function CheckChip({ checked, onChange, disabled, label }) {
  return h('label', { className: 'dsh-ts-chip' + (checked ? ' is-checked' : '') + (disabled ? ' is-disabled' : '') },
    h('input', { type: 'checkbox', checked, disabled, onChange: event => onChange(event.target.checked) }),
    h('span', { className: 'dsh-ts-chip-box', 'aria-hidden': true },
      checked ? h('svg', { viewBox: '0 0 12 12', width: 10, height: 10, fill: 'none' },
        h('path', { d: 'M2.2 6.2 4.8 8.8 9.8 3.4', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' })) : null),
    h('span', null, label))
}

function Notice({ tone = 'info', role, children }) {
  return h('div', { className: 'dsh-ts-notice dsh-ts-notice-' + tone, role }, children)
}

function ModelPicker({ groups, selectedKeys, disabledKeys, disabledTag, onToggle, onClear, disabled, t }) {
  const [query, setQuery] = useState('')
  const keyword = query.trim().toLowerCase()
  const filtered = useMemo(() => {
    if (!keyword) return groups
    return groups.map(group => {
      const groupHit = group.name.toLowerCase().includes(keyword) || group.id.toLowerCase().includes(keyword)
      const models = groupHit ? group.models : group.models.filter(item =>
        item.name.toLowerCase().includes(keyword) || item.model.toLowerCase().includes(keyword) || item.provider.toLowerCase().includes(keyword))
      return models.length ? { ...group, models } : null
    }).filter(Boolean)
  }, [groups, keyword])
  const totalCount = useMemo(() => groups.reduce((sum, group) => sum + group.models.length, 0), [groups])
  const activeCount = selectedKeys.size
  return h('div', { className: 'dsh-ts-picker' },
    h('div', { className: 'dsh-ts-picker-bar' },
      h('div', { className: 'dsh-ts-search-wrap' },
        h('svg', { className: 'dsh-ts-search-icon', viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true },
          h('circle', { cx: 7, cy: 7, r: 4.5, stroke: 'currentColor', strokeWidth: 1.4 }),
          h('path', { d: 'm10.5 10.5 3 3', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' })),
        h('input', {
          type: 'search', className: 'dsh-ts-search', value: query, placeholder: t('searchModels'),
          onChange: event => setQuery(event.target.value),
        })),
      h('div', { className: 'dsh-ts-picker-meta' },
        h('span', { className: 'dsh-ts-pill' + (activeCount ? ' is-accent' : '') }, t('selected') + ' ' + activeCount),
        activeCount > 0 ? h('button', { type: 'button', className: 'dsh-ts-link-btn', disabled, onClick: onClear }, t('clearSelection')) : null)),
    h('div', { className: 'dsh-ts-models' },
      !totalCount ? h('div', { className: 'dsh-ts-empty' }, t('noModels'))
        : !filtered.length ? h('div', { className: 'dsh-ts-empty' }, t('noMatch'))
        : filtered.map(group => h('div', { key: group.id, className: 'dsh-ts-group' },
          h('div', { className: 'dsh-ts-group-title' }, group.name),
          h('div', { className: 'dsh-ts-group-list' }, group.models.map(route => {
            const key = routeKey(route)
            const rowDisabled = Boolean(disabledKeys?.has(key))
            const checked = !rowDisabled && selectedKeys.has(key)
            return h('label', {
              key,
              className: 'dsh-ts-model-row' + (checked ? ' is-checked' : '') + (rowDisabled ? ' is-excluded' : ''),
              title: route.provider + ' / ' + route.model,
            },
            h('input', {
              type: 'checkbox', checked, disabled: disabled || rowDisabled,
              onChange: event => onToggle(route, event.target.checked),
            }),
            h('span', { className: 'dsh-ts-model-name' }, group.unavailable ? route.provider + ' / ' + route.model : route.name),
            rowDisabled && disabledTag ? h('span', { className: 'dsh-ts-tag' }, disabledTag) : null)
          }))))))
}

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
  const groupedRoutes = useMemo(() => {
    const list = (catalog?.groups ?? []).map(group => ({
      id: group.id,
      name: group.name ?? group.id,
      models: group.models.map(model => ({ provider: group.id, model: model.id, name: model.name, reasoning: model.reasoning })),
    })).filter(group => group.models.length)
    const known = new Set(routes.map(routeKey))
    const missing = []
    for (const route of [...value.sources, ...value.translationModels]) {
      const key = routeKey(route)
      if (!known.has(key)) {
        known.add(key)
        missing.push({ provider: route.provider, model: route.model, name: route.provider + ' / ' + route.model })
      }
    }
    if (missing.length) list.push({ id: '__unavailable__', name: t('unavailable'), unavailable: true, models: missing })
    return list
  }, [catalog, routes, value.sources, value.translationModels, t])
  const sourceKeys = useMemo(() => new Set(value.sources.map(routeKey)), [value.sources])
  const translationKeys = useMemo(() => new Set(value.translationModels.map(routeKey).filter(key => !sourceKeys.has(key))), [value.translationModels, sourceKeys])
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
  if (view === 'summary') {
    if (!value.enabled) return h('span', null, t('disabled'))
    const parts = [t(value.sources.length ? 'configured' : 'noSources') + (value.sources.length ? ' · ' + value.sources.length : '')]
    if (value.translate) parts.push(t('translateShort') + ' · ' + (serviceShort[value.service] ?? value.service))
    return h('span', null, parts.join(' · '))
  }
  const select = (field, choices, label = t) => h('label', { className: 'dsh-ts-field' },
    h('span', { className: 'dsh-ts-label' }, t(field)),
    h('select', { value: value[field], onChange: e => change({ [field]: e.target.value }) },
      ...choices.map(key => h('option', { key, value: key }, label(key)))))
  const summaryGroups = (catalog?.groups ?? []).filter(group => group.models.length)
  const isStatusOk = result === 'saved' || result === 'disabled'
  return h('section', { className: 'dsh-ts-settings' },
    h('div', { className: 'dsh-ts-card dsh-ts-hero' },
      h('div', { className: 'dsh-ts-card-head' },
        h('div', { className: 'dsh-ts-title-row' },
          h('h3', { className: 'dsh-ts-title' }, t('title')),
          h('span', { className: 'dsh-ts-pill ' + (value.enabled ? 'is-success' : 'is-idle') }, t(value.enabled ? 'statusOn' : 'statusOff')),
          draft ? h('span', { className: 'dsh-ts-pill is-warn' }, t('unsaved')) : null),
        h(Switch, { checked: value.enabled, onChange: toggleEnabled, disabled: !editable, ariaLabel: t('enabled') })),
      h('p', { className: 'dsh-ts-muted dsh-ts-hero-desc' }, t('switchHint'))),
    accepted.status === 'loading' ? h(Notice, { tone: 'info', role: 'status' }, t('settingsLoading')) : null,
    accepted.status === 'unavailable' ? h(Notice, { tone: 'error', role: 'alert' }, t('settingsUnavailable')) : null,
    !accepted.writable && accepted.status === 'ready' ? h(Notice, { tone: 'warn', role: 'status' }, t('readOnly')) : null,
    h('fieldset', { disabled: !editable, className: 'dsh-ts-stack' + (!value.enabled ? ' is-muted' : '') },
      h('div', { className: 'dsh-ts-card' },
        h('div', { className: 'dsh-ts-card-head' },
          h('div', { className: 'dsh-ts-title-row' },
            h('h4', { className: 'dsh-ts-card-title' }, t('native')),
            h('span', { className: 'dsh-ts-pill' }, t('nativeBadge')))),
        h('div', { className: 'dsh-ts-list' },
          h(SwitchRow, { checked: value.formatTitles, disabled: !editable, title: t('formatTitles'), description: t('formatTitlesHint'), onChange: checked => change({ formatTitles: checked }) }),
          h(SwitchRow, { checked: value.previewTitles, disabled: !editable, title: t('previewTitles'), description: t('previewTitlesHint'), onChange: checked => change({ previewTitles: checked }) }))),
      h('div', { className: 'dsh-ts-card' },
        h('div', { className: 'dsh-ts-card-head' },
          h('div', { className: 'dsh-ts-title-row' },
            h('h4', { className: 'dsh-ts-card-title' }, t('translate')),
            value.translate ? h('span', { className: 'dsh-ts-pill is-accent' }, (serviceShort[value.service] ?? value.service) + ' · ' + value.target) : null),
          h(Switch, { checked: value.translate, onChange: checked => change({ translate: checked }), disabled: !editable, ariaLabel: t('translate') })),
        value.translate
          ? h('div', { className: 'dsh-ts-card-body' },
              h(Notice, { tone: 'info' }, t('privacy')),
              h('div', { className: 'dsh-ts-grid dsh-ts-grid-3' },
                select('service', ['google2', 'google', 'bing', 'cloud', 'microsoft']),
                select('target', ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'de', 'fr', 'es', 'ru', 'pt', 'it'], code => new Intl.DisplayNames([code], { type: 'language' }).of(code)),
                select('scope', ['all', 'include', 'exclude'])),
              ['cloud', 'microsoft'].includes(value.service) ? h(Notice, { tone: 'warn' }, t('credentials')) : null,
              h('div', { className: 'dsh-ts-subblock' },
                h('span', { className: 'dsh-ts-label' }, t('translateOptions')),
                h('div', { className: 'dsh-ts-chips' },
                  h(CheckChip, { checked: value.translateTitles, disabled: !editable, label: t('translateTitles'), onChange: checked => change({ translateTitles: checked }) }),
                  h(CheckChip, { checked: value.translateBody, disabled: !editable, label: t('translateBody'), onChange: checked => change({ translateBody: checked }) }),
                  h(CheckChip, { checked: value.skipTarget, disabled: !editable, label: t('skipTarget'), onChange: checked => change({ skipTarget: checked }) }))),
              value.scope !== 'all'
                ? h('div', { className: 'dsh-ts-subblock' },
                    h('span', { className: 'dsh-ts-label' }, t('translationModelsLabel')),
                    h(ModelPicker, {
                      groups: groupedRoutes, selectedKeys: translationKeys, disabledKeys: sourceKeys,
                      disabledTag: t('usedForSummary'), disabled: !editable, t,
                      onClear: () => change({ translationModels: [] }),
                      onToggle: (route, checked) => {
                        const matches = item => routeKey(item) === routeKey(route)
                        change({
                          translationModels: checked
                            ? [...value.translationModels.filter(item => !matches(item)), { provider: route.provider, model: route.model }]
                            : value.translationModels.filter(item => !matches(item)),
                        })
                      },
                    }))
                : null)
          : h('p', { className: 'dsh-ts-muted dsh-ts-card-hint' }, t('translateOffHint'))),
      h('div', { className: 'dsh-ts-card' },
        h('div', { className: 'dsh-ts-card-head' },
          h('div', { className: 'dsh-ts-title-row' },
            h('h4', { className: 'dsh-ts-card-title' }, t('aiSummary')),
            h('span', { className: 'dsh-ts-pill' + (value.sources.length ? ' is-accent' : '') },
              value.sources.length ? t('selected') + ' ' + value.sources.length : t('optional'))),
          h('button', { type: 'button', className: 'dsh-ts-btn dsh-ts-btn-sm', disabled: catalogLoading, onClick: () => setReload(count => count + 1) },
            catalogLoading ? t('refreshing') : t('refresh'))),
        h('div', { className: 'dsh-ts-card-body' },
          h(Notice, { tone: 'info' }, t('notice')),
          catalogError ? h(Notice, { tone: 'error', role: 'alert' }, t('catalogFailed')) : null,
          h('div', { className: 'dsh-ts-grid dsh-ts-grid-summary' },
            h('label', { className: 'dsh-ts-field' },
              h('span', { className: 'dsh-ts-label' }, t('summarizer')),
              h('select', {
                value: value.model ? routeKey(value) : '',
                onChange: event => {
                  const route = event.target.value ? JSON.parse(event.target.value) : ['', '']
                  change({ provider: route[0], model: route[1], reasoningEffort: '' })
                },
              },
              h('option', { value: '' }, t('choose')),
              ...summaryGroups.map(group => h('optgroup', { key: group.id, label: group.name ?? group.id },
                group.models.map(model => h('option', { key: routeKey({ provider: group.id, model: model.id }), value: routeKey({ provider: group.id, model: model.id }) }, model.name)))),
              value.model && !selected ? h('option', { value: routeKey(value) }, value.provider + ' / ' + value.model + ' · ' + t('unavailable')) : null)),
            h('label', { className: 'dsh-ts-field' },
              h('span', { className: 'dsh-ts-label' }, t('effort')),
              h('select', { value: value.reasoningEffort, onChange: event => change({ reasoningEffort: event.target.value }) },
                h('option', { value: '' }, t('defaultEffort')),
                ...(selected?.reasoning?.efforts ?? []).map(effort => h('option', { key: effort.id, value: effort.id }, effort.name)),
                value.reasoningEffort && !(selected?.reasoning?.efforts ?? []).some(effort => effort.id === value.reasoningEffort)
                  ? h('option', { value: value.reasoningEffort }, value.reasoningEffort + ' · ' + t('unavailable')) : null)),
            h('label', { className: 'dsh-ts-field' },
              h('span', { className: 'dsh-ts-label' }, t('language')),
              h('input', { value: value.language, onChange: event => change({ language: event.target.value }), maxLength: 100 }))),
          h('div', { className: 'dsh-ts-subblock' },
            h('span', { className: 'dsh-ts-label' }, t('sources')),
            h(ModelPicker, {
              groups: groupedRoutes, selectedKeys: sourceKeys, disabled: !editable, t,
              onClear: () => change({ sources: [] }),
              onToggle: (route, checked) => change({
                sources: checked
                  ? [...value.sources, { provider: route.provider, model: route.model }]
                  : value.sources.filter(item => routeKey(item) !== routeKey(route)),
              }),
            }))))),
    h('div', { className: 'dsh-ts-bar' },
      h('div', { className: 'dsh-ts-bar-status' },
        result ? h('span', { className: 'dsh-ts-feedback ' + (isStatusOk ? 'is-success' : 'is-error'), role: isStatusOk ? 'status' : 'alert' }, t(result))
          : draft ? h('span', { className: 'dsh-ts-feedback is-warn' }, t('unsaved'))
          : catalogLoading ? h('span', { className: 'dsh-ts-muted', role: 'status' }, t('loading')) : null),
      h('div', { className: 'dsh-ts-actions' },
        h('button', { type: 'button', className: 'dsh-ts-btn dsh-ts-btn-ghost', disabled: !editable, onClick: () => change(defaults) }, t('reset')),
        h('button', { type: 'button', className: 'dsh-ts-btn', disabled: saving || !draft, onClick: () => { setDraft(null); setBaseline(undefined); setResult('') } }, t('discard')),
        h('button', { type: 'button', className: 'dsh-ts-btn dsh-ts-btn-primary', disabled: !editable || !draft, onClick: save }, saving ? t('saving') : t('save')))))
}

exports.inject = ['slots', 'locale', 'configForms', 'remote', 'remote.models', 'remote.commands']
exports.apply = function apply(ctx) {
  const loadCatalog = () => ctx.remote.models.catalog()
  ctx.effect(() => ctx.locale.register(NS, { zh, en }))
  ctx.effect(() => {
    const style = document.createElement('style')
    style.textContent = [
      '[data-ts-summary] [data-variant="think"][data-preview] [data-streaming]{mask-image:none}',
      '[data-ts-summary] [data-variant="think"][data-preview] [data-streaming]>span{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}',
      '.dsh-ts-settings{max-width:780px;display:flex;flex-direction:column;gap:12px;color:var(--dsw-alias-label-primary);font:inherit;box-sizing:border-box}',
      '.dsh-ts-settings *,.dsh-ts-settings *::before,.dsh-ts-settings *::after{box-sizing:border-box}',
      '.dsh-ts-stack{border:0;padding:0;margin:0;min-width:0;display:flex;flex-direction:column;gap:12px;transition:opacity .16s ease}',
      '.dsh-ts-stack.is-muted{opacity:.68}',
      '.dsh-ts-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:12px}',
      '.dsh-ts-hero{gap:8px}',
      '.dsh-ts-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}',
      '.dsh-ts-title-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}',
      '.dsh-ts-title{margin:0;font-size:16px;font-weight:600;line-height:1.35}',
      '.dsh-ts-card-title{margin:0;font-size:14px;font-weight:600;line-height:1.4}',
      '.dsh-ts-card-body{display:flex;flex-direction:column;gap:14px}',
      '.dsh-ts-hero-desc,.dsh-ts-card-hint{margin:0}',
      '.dsh-ts-muted{color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:1.55}',
      '.dsh-ts-pill{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:500;line-height:18px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-ts-pill.is-accent{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 30%,transparent)}',
      '.dsh-ts-pill.is-success{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 30%,transparent)}',
      '.dsh-ts-pill.is-warn{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 30%,transparent)}',
      '.dsh-ts-pill.is-idle{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-idle-primary)}',
      '.dsh-ts-notice{padding:10px 12px;border-radius:8px;font-size:12.5px;line-height:1.55;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}',
      '.dsh-ts-notice-warn{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,var(--dsw-alias-bg-layer-1));border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 30%,transparent);color:var(--dsw-alias-state-warn-primary)}',
      '.dsh-ts-notice-error{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,var(--dsw-alias-bg-layer-1));border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 30%,transparent);color:var(--dsw-alias-state-error-primary)}',
      '.dsh-ts-list{display:flex;flex-direction:column}',
      '.dsh-ts-switch-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 4px;cursor:pointer;border-top:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-ts-switch-row:first-child{border-top:0;padding-top:2px}',
      '.dsh-ts-switch-row:last-child{padding-bottom:2px}',
      '.dsh-ts-switch-row.is-disabled{cursor:default;opacity:.55}',
      '.dsh-ts-switch-copy{display:flex;flex-direction:column;gap:2px;min-width:0}',
      '.dsh-ts-switch-title{font-size:13.5px;font-weight:500;line-height:1.4;color:var(--dsw-alias-label-primary)}',
      '.dsh-ts-switch-desc{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary)}',
      '.dsh-ts-switch{position:relative;display:inline-flex;align-items:center;width:36px;height:20px;flex:0 0 36px;border-radius:999px;background:var(--dsw-alias-border-l2);transition:background-color .16s ease}',
      '.dsh-ts-switch.is-checked{background:var(--dsw-alias-brand-primary)}',
      '.dsh-ts-switch.is-disabled{opacity:.5}',
      '.dsh-ts-switch input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}',
      '.dsh-ts-switch.is-disabled input{cursor:default}',
      '.dsh-ts-switch:has(input:focus-visible){outline:2px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,transparent);outline-offset:2px}',
      '.dsh-ts-switch-thumb{width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-bg-base);transform:translateX(2px);transition:transform .16s cubic-bezier(.22,1,.36,1);pointer-events:none}',
      '.dsh-ts-switch.is-checked .dsh-ts-switch-thumb{transform:translateX(18px)}',
      '.dsh-ts-grid{display:grid;gap:12px}',
      '.dsh-ts-grid-3{grid-template-columns:repeat(auto-fit,minmax(190px,1fr))}',
      '.dsh-ts-grid-summary{grid-template-columns:minmax(220px,1.5fr) minmax(150px,1fr) minmax(150px,1fr)}',
      '@media (max-width:640px){.dsh-ts-grid-summary{grid-template-columns:1fr}}',
      '.dsh-ts-field{display:flex;flex-direction:column;gap:6px;min-width:0;margin:0}',
      '.dsh-ts-subblock{display:flex;flex-direction:column;gap:8px;min-width:0}',
      '.dsh-ts-label{font-size:12.5px;font-weight:500;color:var(--dsw-alias-label-secondary);line-height:1.4}',
      '.dsh-ts-settings select,.dsh-ts-settings input:not([type=checkbox]){width:100%;min-height:36px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:7px 10px;font:inherit;font-size:13px;transition:border-color .14s ease,box-shadow .14s ease}',
      '.dsh-ts-settings select:hover:not(:disabled),.dsh-ts-settings input:not([type=checkbox]):hover:not(:disabled){border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,var(--dsw-alias-border-l2))}',
      '.dsh-ts-settings select:focus-visible,.dsh-ts-settings input:not([type=checkbox]):focus-visible{outline:none;border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 22%,transparent)}',
      '.dsh-ts-settings select option{background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary)}',
      '.dsh-ts-settings select optgroup{background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-secondary);font-weight:600}',
      '.dsh-ts-chips{display:flex;flex-wrap:wrap;gap:8px}',
      '.dsh-ts-chip{position:relative;display:inline-flex;align-items:center;gap:7px;padding:6px 11px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);font-size:12.5px;color:var(--dsw-alias-label-primary);cursor:pointer;user-select:none;transition:border-color .14s ease,background-color .14s ease}',
      '.dsh-ts-chip input{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}',
      '.dsh-ts-chip:has(input:focus-visible){outline:2px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,transparent);outline-offset:1px}',
      '.dsh-ts-chip.is-checked{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,var(--dsw-alias-border-l2));background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,var(--dsw-alias-bg-base))}',
      '.dsh-ts-chip.is-disabled{opacity:.55;cursor:default}',
      '.dsh-ts-chip-box{width:14px;height:14px;border-radius:4px;border:1px solid var(--dsw-alias-border-l2);display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-bg-base);background:transparent;flex:0 0 14px}',
      '.dsh-ts-chip.is-checked .dsh-ts-chip-box{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary)}',
      '.dsh-ts-picker{display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-base);overflow:hidden}',
      '.dsh-ts-picker-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;background:var(--dsw-alias-bg-layer-2);border-bottom:1px solid var(--dsw-alias-border-l1);flex-wrap:wrap}',
      '.dsh-ts-search-wrap{position:relative;flex:1 1 180px;min-width:140px;display:flex;align-items:center}',
      '.dsh-ts-search-icon{position:absolute;left:9px;color:var(--dsw-alias-label-secondary);pointer-events:none}',
      '.dsh-ts-settings input.dsh-ts-search{min-height:30px;padding:4px 8px 4px 28px;font-size:12.5px;border-radius:7px}',
      '.dsh-ts-picker-meta{display:flex;align-items:center;gap:8px}',
      '.dsh-ts-link-btn{background:transparent;border:0;padding:2px 4px;font:inherit;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer;border-radius:4px}',
      '.dsh-ts-link-btn:hover:not(:disabled){color:var(--dsw-alias-label-primary)}',
      '.dsh-ts-link-btn:disabled{opacity:.45;cursor:default}',
      '.dsh-ts-models{max-height:256px;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:10px}',
      '.dsh-ts-empty{padding:18px 8px;text-align:center;font-size:12.5px;color:var(--dsw-alias-label-secondary)}',
      '.dsh-ts-group{display:flex;flex-direction:column;gap:4px}',
      '.dsh-ts-group-title{font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary);padding:2px 6px;letter-spacing:.01em}',
      '.dsh-ts-group-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px}',
      '.dsh-ts-model-row{display:flex;align-items:center;gap:8px;padding:6px 9px;border-radius:7px;border:1px solid transparent;font-size:12.5px;line-height:1.35;cursor:pointer;transition:background-color .12s ease,border-color .12s ease;min-width:0}',
      '.dsh-ts-model-row:hover:not(.is-excluded){background:var(--dsw-alias-bg-layer-2)}',
      '.dsh-ts-model-row.is-checked{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,var(--dsw-alias-bg-base));border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 35%,transparent)}',
      '.dsh-ts-model-row.is-excluded{opacity:.58;cursor:default}',
      '.dsh-ts-model-row input[type=checkbox]{margin:0;flex:0 0 auto;accent-color:var(--dsw-alias-brand-primary)}',
      '.dsh-ts-model-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1 1 auto;min-width:0}',
      '.dsh-ts-tag{flex:0 0 auto;font-size:11px;padding:1px 6px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-ts-bar{position:sticky;bottom:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 16px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px}',
      '.dsh-ts-bar-status{min-width:0;flex:1 1 180px}',
      '.dsh-ts-feedback{display:inline-flex;align-items:center;font-size:12.5px;font-weight:500;line-height:1.4}',
      '.dsh-ts-feedback.is-success{color:var(--dsw-alias-state-success-primary)}',
      '.dsh-ts-feedback.is-error{color:var(--dsw-alias-state-error-primary)}',
      '.dsh-ts-feedback.is-warn{color:var(--dsw-alias-state-warn-primary)}',
      '.dsh-ts-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
      '.dsh-ts-btn,.dsh-ts-toggle{font:inherit;font-size:13px;font-weight:500;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:6px 13px;cursor:pointer;transition:background-color .14s ease,border-color .14s ease,opacity .14s ease}',
      '.dsh-ts-btn:hover:not(:disabled),.dsh-ts-toggle:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}',
      '.dsh-ts-btn:focus-visible,.dsh-ts-toggle:focus-visible{outline:2px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,transparent);outline-offset:1px}',
      '.dsh-ts-btn-sm{padding:4px 10px;font-size:12px;border-radius:7px}',
      '.dsh-ts-btn-ghost{background:transparent;border-color:transparent;color:var(--dsw-alias-label-secondary)}',
      '.dsh-ts-btn-ghost:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}',
      '.dsh-ts-btn-primary{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 15%,var(--dsw-alias-bg-layer-1));border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,var(--dsw-alias-border-l2));color:var(--dsw-alias-brand-primary);font-weight:600}',
      '.dsh-ts-btn-primary:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-brand-primary) 23%,var(--dsw-alias-bg-layer-1))}',
      '.dsh-ts-btn:disabled,.dsh-ts-toggle:disabled{opacity:.42;cursor:default}',
      '.dsh-ts-toggle{margin:8px 6px 0 0;padding:3px 8px;font-size:11px;line-height:16px;border-radius:5px;background:transparent}',
      '.dsh-ts-body{overflow-wrap:anywhere}',
      '@media (prefers-reduced-motion:reduce){.dsh-ts-settings *,.dsh-ts-settings *::before,.dsh-ts-settings *::after{transition:none!important}}',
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
        retry: async (key, mode) => {
          const command = '/thinking-enhancer-retry ' + key + (mode === 'retry' ? '' : ' ' + mode)
          const result = await ctx.remote.commands.execute(sessionId, command, [])
          return result.ok && result.value?.result.kind === 'success'
        } }),
    }, AssistantSummary)
  })
  for (const [source, name] of Object.entries(childSlots)) {
    ctx.slots.inject(name, () => mirrorChild(ctx.slots, source, name))
  }
  ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
    name: 'plugins.bundle.config', key: 'dsh-thinking-enhancer', locale: NS,
    inject: () => ({ settingsForm: ctx.configForms.get(NS), loadCatalog }),
  }, Settings))
}

return module.exports;
} });
