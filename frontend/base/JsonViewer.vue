<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { app } from './app'
import { writeClipboard } from './clipboard'
import Icon from './Icon.vue'
import { toast } from './toast'
import { vTip } from './tooltip'

const props = defineProps<{
  text: string
  rawMaxHeight?: string
  collapsedSummary?: string
  nested?: boolean
  defaultExpandKeys?: string[]
  defaultExpandDepth?: number
  keyLabels?: Record<string, string>
  filterQuery?: string
  expandAllEpoch?: number
  expandAllTarget?: boolean
}>()

const MODE_KEY = `${app.storagePrefix}.jsonviewer.mode`

function loadMode(): 'list' | 'raw' {
  try {
    return localStorage.getItem(MODE_KEY) === 'raw' ? 'raw' : 'list'
  } catch {
    return 'list'
  }
}

const mode = ref<'list' | 'raw'>(loadMode())
const isRaw = computed(() => mode.value === 'raw')

function setMode(next: 'list' | 'raw') {
  mode.value = next
  try {
    localStorage.setItem(MODE_KEY, next)
  } catch {}
}

const parsed = computed<{ ok: boolean; value: unknown }>(() => {
  try {
    return { ok: true, value: JSON.parse(props.text) }
  } catch {
    return { ok: false, value: null }
  }
})

function isObjectValue(value: unknown): value is Record<string, unknown> | unknown[] {
  return value !== null && typeof value === 'object'
}

const isStructured = computed(() => parsed.value.ok && isObjectValue(parsed.value.value))

function parseEmbeddedJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (trimmed.length <= 2) return value
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return value
  try {
    const inner = JSON.parse(trimmed)
    if (Array.isArray(inner)) return inner.length > 0 ? inner : value
    if (inner !== null && typeof inner === 'object' && Object.keys(inner as Record<string, unknown>).length > 0) {
      return inner
    }
    return value
  } catch {
    return value
  }
}

const entries = computed<Array<[string, unknown]>>(() => {
  if (!isStructured.value) return []
  const v = parsed.value.value
  if (Array.isArray(v)) return v.map((item, i) => [String(i), parseEmbeddedJson(item)])
  return Object.entries(v as Record<string, unknown>).map(([k, item]) => [k, parseEmbeddedJson(item)])
})

const objectKeys = computed(() => entries.value.filter(([, value]) => isObjectValue(value)).map(([key]) => key))

const totalLeafEstimate = computed(() => {
  let count = entries.value.length
  for (const [, value] of entries.value) {
    if (Array.isArray(value)) count += value.length
    else if (isObjectValue(value)) count += Object.keys(value).length
  }
  return count
})

const localFilter = ref('')
const activeFilter = computed(() => (props.nested ? (props.filterQuery ?? '') : localFilter.value).trim().toLowerCase())

const localExpandEpoch = ref(0)
const localExpandTarget = ref(false)
const activeExpandEpoch = computed(() => (props.nested ? (props.expandAllEpoch ?? 0) : localExpandEpoch.value))
const activeExpandTarget = computed(() => (props.nested ? Boolean(props.expandAllTarget) : localExpandTarget.value))

const expanded = ref<Record<string, boolean>>({})
function toggle(key: string) {
  expanded.value[key] = !expanded.value[key]
}

watch(
  () => [props.text, props.defaultExpandKeys, props.defaultExpandDepth] as const,
  () => {
    if (activeExpandEpoch.value > 0) {
      const forced: Record<string, boolean> = {}
      if (activeExpandTarget.value) {
        for (const [key, value] of entries.value) {
          if (isObjectValue(value)) forced[key] = true
        }
      }
      expanded.value = forced
      return
    }
    const hasKeys = Boolean(props.defaultExpandKeys && props.defaultExpandKeys.length > 0)
    const keySet = hasKeys ? new Set(props.defaultExpandKeys) : null
    const depth = props.defaultExpandDepth ?? 0
    if (!keySet && depth <= 0) {
      if (Object.keys(expanded.value).length > 0) expanded.value = {}
      return
    }
    const next: Record<string, boolean> = {}
    for (const [key, value] of entries.value) {
      if (!isObjectValue(value)) continue
      if (keySet ? keySet.has(key) : depth > 0) next[key] = true
    }
    expanded.value = next
  },
  { immediate: true },
)

watch(activeExpandEpoch, (epoch) => {
  if (epoch <= 0) return
  const next: Record<string, boolean> = {}
  if (activeExpandTarget.value) {
    for (const key of objectKeys.value) next[key] = true
  }
  expanded.value = next
})

const allExpanded = computed(
  () => objectKeys.value.length > 0 && objectKeys.value.every((key) => Boolean(expanded.value[key])),
)

function toggleExpandAll() {
  localExpandTarget.value = !allExpanded.value
  localExpandEpoch.value += 1
}

function scalarText(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'string') return value
  return String(value)
}

function keyMatches(key: string, q: string): boolean {
  if (key.toLowerCase().includes(q)) return true
  const label = props.keyLabels?.[key]
  return Boolean(label && label.toLowerCase().includes(q))
}

function valueTreeMatches(value: unknown, q: string): boolean {
  const unwrapped = parseEmbeddedJson(value)
  if (!isObjectValue(unwrapped)) return scalarText(unwrapped).toLowerCase().includes(q)
  if (Array.isArray(unwrapped)) {
    return unwrapped.some((item, idx) => keyMatches(String(idx), q) || valueTreeMatches(item, q))
  }
  return Object.entries(unwrapped).some(([k, item]) => keyMatches(k, q) || valueTreeMatches(item, q))
}

const visibleEntries = computed<Array<[string, unknown]>>(() => {
  const q = activeFilter.value
  if (!q) return entries.value
  return entries.value.filter(([key, value]) => keyMatches(key, q) || valueTreeMatches(value, q))
})

function childFilter(key: string): string {
  const q = activeFilter.value
  if (!q || keyMatches(key, q)) return ''
  return q
}

function isRowOpen(key: string): boolean {
  return Boolean(activeFilter.value) || Boolean(expanded.value[key])
}

const expandedVals = ref<Record<string, boolean>>({})
const copiedKey = ref<string | null>(null)
let copyTimer: ReturnType<typeof setTimeout> | null = null
let unmounted = false

onBeforeUnmount(() => {
  unmounted = true
  if (copyTimer) {
    clearTimeout(copyTimer)
    copyTimer = null
  }
})

function isLongString(value: unknown): value is string {
  return typeof value === 'string' && (value.length > 160 || value.split('\n').length > 3)
}

async function copyValue(key: string, text: string) {
  if (!(await writeClipboard(text))) {
    toast.error('复制失败：浏览器未允许访问剪贴板')
    return
  }
  if (unmounted) return
  copiedKey.value = key
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copyTimer = null
    if (!unmounted) copiedKey.value = null
  }, 1500)
}

function nestedText(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

function scalarClass(value: unknown): string {
  if (value === null) return 'jv-null'
  switch (typeof value) {
    case 'number':
      return 'jv-number'
    case 'boolean':
      return 'jv-boolean'
    default:
      return 'jv-string'
  }
}

function badgeText(value: unknown): string {
  if (Array.isArray(value)) return `[ ${value.length} 项 ]`
  return `{ ${Object.keys(value as Record<string, unknown>).length} 项 }`
}

type Token = { cls: string; text: string }

function tokenize(src: string): Token[] {
  const tokens: Token[] = []
  const re =
    /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(\btrue\b|\bfalse\b)|(\bnull\b)|(\s+)|([{}[\],:])/g
  let match: RegExpExecArray | null
  let last = 0
  while ((match = re.exec(src)) !== null) {
    if (match.index > last) tokens.push({ cls: '', text: src.slice(last, match.index) })
    const [full, str, colon, num, bool, nil, ws, punct] = match
    if (str !== undefined) {
      tokens.push({ cls: colon !== undefined ? 'jv-key' : 'jv-string', text: str })
      if (colon) tokens.push({ cls: '', text: colon })
    } else if (num !== undefined) tokens.push({ cls: 'jv-number', text: num })
    else if (bool !== undefined) tokens.push({ cls: 'jv-boolean', text: bool })
    else if (nil !== undefined) tokens.push({ cls: 'jv-null', text: nil })
    else if (ws !== undefined) tokens.push({ cls: '', text: ws })
    else if (punct !== undefined) tokens.push({ cls: 'jv-punct', text: punct })
    last = match.index + full.length
  }
  if (last < src.length) tokens.push({ cls: '', text: src.slice(last) })
  return tokens
}

const pretty = computed(() => {
  if (!parsed.value.ok) return props.text
  try {
    return JSON.stringify(parsed.value.value, null, 2)
  } catch {
    return props.text
  }
})
const rawTokens = computed(() => tokenize(pretty.value))
const rawStyle = computed(() => (props.rawMaxHeight ? { maxHeight: props.rawMaxHeight, overflow: 'auto' } : {}))
</script>

<template>
  <details v-if="collapsedSummary" class="json-viewer jv-collapse">
    <summary class="jv-collapse-summary">{{ collapsedSummary }}</summary>
    <JsonViewer
      :text="text"
      :raw-max-height="rawMaxHeight"
      :default-expand-keys="defaultExpandKeys"
      :default-expand-depth="defaultExpandDepth"
      :key-labels="keyLabels"
      class="jv-collapse-body"
    />
  </details>
  <div v-else class="json-viewer">
    <div v-if="isStructured && !nested" class="jv-toolbar">
      <input
        v-if="mode === 'list' && totalLeafEstimate >= 4"
        v-model="localFilter"
        type="search"
        class="jv-filter"
        placeholder="筛选字段或值…"
        aria-label="筛选字段或值"
      />
      <div class="jv-toolbar-actions">
        <button
          v-if="mode === 'list' && objectKeys.length > 0 && !activeFilter"
          type="button"
          class="jv-tool-btn"
          @click="toggleExpandAll"
        >
          {{ allExpanded ? '全部收起' : '全部展开' }}
        </button>
        <div class="jv-mode-group">
          <button type="button" class="jv-mode" :class="{ active: !isRaw }" @click="setMode('list')">字段</button>
          <button type="button" class="jv-mode" :class="{ active: isRaw }" @click="setMode('raw')">原文</button>
        </div>
      </div>
    </div>
    <template v-if="isStructured && (nested || !isRaw)">
      <div v-if="entries.length === 0" class="jv-empty text-muted">
        {{ Array.isArray(parsed.value) ? '[ ]' : '{ }' }}
      </div>
      <div v-else-if="visibleEntries.length === 0" class="jv-empty text-muted">无匹配字段</div>
      <div v-else class="jv-list" :class="{ 'jv-list-nested': nested }">
        <div
          v-for="[key, value] in visibleEntries"
          :key="key"
          class="jv-row"
          :class="{ 'jv-row-scalar': !isObjectValue(value) }"
        >
          <template v-if="isObjectValue(value)">
            <button type="button" class="jv-row-head" :aria-expanded="isRowOpen(key)" @click="toggle(key)">
              <Icon name="chevron-right" :size="12" class="jv-caret" :class="{ open: isRowOpen(key) }" />
              <span class="jv-key-text">{{ key }}</span>
              <span v-if="keyLabels?.[key]" class="jv-key-label text-muted">{{ keyLabels[key] }}</span>
              <span class="jv-badge">{{ badgeText(value) }}</span>
            </button>
            <div v-if="isRowOpen(key)" class="jv-nested">
              <JsonViewer
                :text="nestedText(value)"
                :default-expand-depth="(props.defaultExpandDepth ?? 0) > 1 ? (props.defaultExpandDepth ?? 0) - 1 : 0"
                :key-labels="keyLabels"
                :filter-query="childFilter(key)"
                :expand-all-epoch="activeExpandEpoch"
                :expand-all-target="activeExpandTarget"
                nested
              />
            </div>
          </template>
          <template v-else>
            <div class="jv-scalar-head">
              <span class="jv-key-text">{{ key }}</span>
              <span v-if="keyLabels?.[key]" class="jv-key-label text-muted">{{ keyLabels[key] }}</span>
            </div>
            <div class="jv-value-wrap">
              <span
                class="jv-value"
                :class="[scalarClass(value), { 'jv-clamped': isLongString(value) && !expandedVals[key] }]"
                >{{ scalarText(value) }}</span
              >
              <span class="jv-value-actions">
                <button
                  v-if="isLongString(value)"
                  type="button"
                  class="jv-mini-btn"
                  @click="expandedVals[key] = !expandedVals[key]"
                >
                  {{ expandedVals[key] ? '收起' : '展开' }}
                </button>
                <button
                  v-tip="copiedKey === key ? '已复制' : '复制'"
                  type="button"
                  class="jv-mini-btn jv-copy"
                  :aria-label="copiedKey === key ? '已复制' : '复制'"
                  @click="copyValue(key, scalarText(value))"
                >
                  <Icon :name="copiedKey === key ? 'check' : 'copy'" :size="12" />
                </button>
              </span>
            </div>
          </template>
        </div>
      </div>
    </template>
    <pre
      v-else-if="isStructured"
      class="jv-raw"
      :style="rawStyle"
    ><span v-for="(t, i) in rawTokens" :key="i" :class="t.cls">{{ t.text }}</span></pre>
    <pre v-else class="jv-raw" :style="rawStyle">{{ text }}</pre>
  </div>
</template>

<style scoped>
.json-viewer {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  min-width: 0;
}
.jv-collapse-summary {
  cursor: pointer;
  user-select: none;
  font-size: var(--text-sm);
  color: var(--text-secondary);
  min-height: 22px;
  line-height: 22px;
}
.jv-collapse-summary:hover {
  color: var(--text);
}
.jv-collapse[open] > .jv-collapse-summary {
  margin-bottom: 4px;
}
.jv-collapse-body {
  margin-left: var(--space-2);
}
.jv-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.jv-toolbar-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.jv-filter {
  flex: 1 1 160px;
  max-width: 260px;
  height: var(--control-h-sm);
  padding: 0 var(--space-2);
  font-size: var(--text-xs);
  border-radius: var(--radius-sm);
}
.jv-tool-btn {
  height: var(--control-h-sm);
  padding: 0 var(--space-2);
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--text-secondary);
  background: var(--surface-raised);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.jv-tool-btn:hover {
  color: var(--text);
  background: var(--surface-hover);
  border-color: var(--border-strong);
}
.jv-mode-group {
  display: inline-flex;
  align-items: center;
}
.jv-mode {
  height: var(--control-h-sm);
  padding: 0 10px;
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--text-muted);
  background: var(--surface-raised);
  border: 1px solid var(--border);
}
.jv-mode:first-child {
  border-radius: var(--radius-sm) 0 0 var(--radius-sm);
}
.jv-mode:last-child {
  margin-left: -1px;
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
}
.jv-mode:hover {
  color: var(--text);
  background: var(--surface-hover);
}
.jv-mode.active,
.jv-mode.active:hover {
  position: relative;
  color: var(--accent-text);
  background: var(--accent-soft);
  border-color: var(--accent);
}
.jv-empty {
  font-size: var(--text-sm);
}
.jv-list {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-raised);
}
.jv-list.jv-list-nested {
  border: 0;
  border-radius: 0;
  background: transparent;
}
.jv-row {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-bottom: 1px solid var(--border);
  padding: var(--space-1) var(--space-2);
}
.jv-list-nested > .jv-row {
  padding: 3px var(--space-1);
}
.jv-row:last-child {
  border-bottom: 0;
}
.jv-row.jv-row-scalar {
  display: grid;
  grid-template-columns: minmax(112px, 184px) minmax(0, 1fr);
  gap: 2px var(--space-3);
  align-items: baseline;
}
.jv-row.jv-row-scalar:hover {
  background: var(--surface-muted);
}
@media (max-width: 560px) {
  .jv-row.jv-row-scalar {
    grid-template-columns: minmax(0, 1fr);
  }
}
.jv-row-head {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  width: calc(100% + 8px);
  height: auto;
  min-height: 24px;
  padding: 2px var(--space-1);
  margin: 0 -4px;
  text-align: left;
  font-weight: 500;
  font-size: var(--text-sm);
  color: var(--text);
  background: transparent;
  border: 0;
  border-radius: var(--radius-sm);
}
.jv-row-head > .jv-key-text {
  min-width: 0;
}
.jv-row-head:hover {
  color: var(--text);
  background: var(--surface-muted);
}
.jv-caret {
  flex-shrink: 0;
  transition: transform var(--dur-fast) var(--ease);
  color: var(--text-muted);
}
.jv-caret.open {
  transform: rotate(90deg);
}
.jv-scalar-head {
  display: flex;
  align-items: baseline;
  gap: var(--space-1);
  flex-wrap: wrap;
  min-width: 0;
}
.jv-key-text {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  color: var(--accent-text);
  overflow-wrap: anywhere;
  word-break: break-word;
}
.jv-key-label {
  font-size: var(--text-xs);
  font-weight: 400;
  white-space: nowrap;
}
.jv-badge {
  font-size: var(--text-xs);
  color: var(--text-muted);
  background: var(--surface-muted);
  border-radius: var(--radius-sm);
  padding: 0 6px;
  white-space: nowrap;
}
.jv-value-wrap {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
}
.jv-value {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  line-height: 1.45;
  overflow-wrap: anywhere;
  word-break: break-word;
  white-space: pre-wrap;
  min-width: 0;
}
.jv-value.jv-clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
.jv-value-actions {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  flex-shrink: 0;
  margin-left: auto;
}
.jv-mini-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 20px;
  padding: 0 6px;
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--text-muted);
  background: transparent;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.jv-mini-btn:hover {
  color: var(--text);
  background: var(--surface-hover);
}
.jv-copy {
  min-width: 22px;
  padding-inline: 4px;
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease);
}
.jv-row:hover .jv-copy,
.jv-copy:focus-visible {
  opacity: 1;
}
.jv-nested {
  margin: 2px 0 2px 10px;
  padding-left: var(--space-2);
  border-left: 2px solid var(--border);
  min-width: 0;
}
.jv-raw {
  margin: 0;
  font-size: var(--text-sm);
}
.jv-key {
  color: var(--accent-text);
}
.jv-string {
  color: var(--success);
}
.jv-number {
  color: var(--warning);
}
.jv-boolean {
  color: var(--info);
}
.jv-null {
  color: var(--text-muted);
}
.jv-punct {
  color: var(--text-secondary);
}
</style>
