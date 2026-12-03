<script lang="ts">
import MarkdownIt from 'markdown-it'
import { healStreamingMarkdown } from './agent'

const md = new MarkdownIt({ html: false, linkify: true, breaks: true })
const defaultLink =
  md.renderer.rules.link_open ?? ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts))
md.renderer.rules.link_open = (tokens, idx, opts, env, self) => {
  tokens[idx].attrSet('target', '_blank')
  tokens[idx].attrSet('rel', 'noopener noreferrer')
  return defaultLink(tokens, idx, opts, env, self)
}
md.renderer.rules.table_open = () => '<div class="md-table"><table>'
md.renderer.rules.table_close = () => '</table></div>'
</script>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { writeClipboard } from './clipboard'
import { toast } from './toast'

// Renders Markdown from models or users. Raw HTML in the source is shown as text,
// links open in a new tab without access to this page, and wide tables scroll.
// While streaming, re-rendering is coalesced to one per animation frame.
const props = withDefaults(defineProps<{ source: string; streaming?: boolean }>(), { streaming: false })

const root = ref<HTMLElement | null>(null)
const html = ref('')
let frame = 0
const copyTimers = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>()

function render(src: string, streaming: boolean) {
  return md.render(streaming ? healStreamingMarkdown(src) : src)
}

function clearCopyTimers() {
  for (const t of copyTimers.values()) clearTimeout(t)
  copyTimers.clear()
}

function attachCopyButtons() {
  if (props.streaming || !root.value) return
  for (const pre of root.value.querySelectorAll('pre')) {
    if (pre.querySelector('.md-copy')) continue
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'md-copy'
    btn.setAttribute('aria-label', '复制代码')
    btn.textContent = '复制'
    pre.appendChild(btn)
  }
}

async function onClick(e: MouseEvent) {
  const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.md-copy')
  if (!btn) return
  const code = btn.parentElement?.querySelector('code')?.textContent ?? ''
  if (!(await writeClipboard(code))) {
    toast.error('复制失败：浏览器未允许访问剪贴板')
    return
  }
  btn.textContent = '已复制'
  btn.classList.add('copied')
  clearTimeout(copyTimers.get(btn))
  copyTimers.set(
    btn,
    setTimeout(() => {
      btn.textContent = '复制'
      btn.classList.remove('copied')
      copyTimers.delete(btn)
    }, 1500),
  )
}

watch(
  () => props.source,
  (src) => {
    if (!props.streaming) {
      cancelAnimationFrame(frame)
      html.value = render(src, false)
      return
    }
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => (html.value = render(src, true)))
  },
  { immediate: true },
)
watch(
  () => props.streaming,
  (s) => {
    if (!s) {
      cancelAnimationFrame(frame)
      html.value = render(props.source, false)
    }
  },
)
watch(
  [html, () => props.streaming],
  () => {
    clearCopyTimers()
    attachCopyButtons()
  },
  { flush: 'post', immediate: true },
)
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  clearCopyTimers()
})
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div ref="root" class="md" :class="{ streaming }" @click="onClick" v-html="html" />
</template>

<style scoped>
.md {
  min-width: 0;
  max-width: 100%;
  font-size: var(--text-base);
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.md :deep(> :first-child) {
  margin-top: 0;
}
.md :deep(> :last-child) {
  margin-bottom: 0;
}
.md :deep(:is(p, ul, ol, blockquote, pre, .md-table)) {
  margin: 0 0 var(--space-3);
}
.md :deep(:is(h1, h2, h3, h4)) {
  margin: var(--space-4) 0 var(--space-2);
}
.md :deep(h1) {
  font-size: var(--text-xl);
}
.md :deep(h2) {
  font-size: var(--text-lg);
}
.md :deep(:is(ul, ol)) {
  padding-left: 1.4em;
}
.md :deep(blockquote) {
  padding-left: var(--space-3);
  color: var(--text-secondary);
  border-left: 3px solid var(--border-strong);
}
.md :deep(img) {
  max-width: 100%;
  height: auto;
}
.md :deep(pre) {
  position: relative;
}
.md :deep(.md-copy) {
  position: absolute;
  top: 6px;
  right: 6px;
  height: var(--control-h-sm);
  padding: 0 var(--space-2);
  font-size: var(--text-xs);
  color: var(--text-secondary);
  background: var(--surface-raised);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.md :deep(pre:hover .md-copy),
.md :deep(.md-copy:focus-visible),
.md :deep(.md-copy.copied) {
  opacity: 1;
}
.md :deep(.md-copy.copied) {
  color: var(--success);
}
.md :deep(.md-table) {
  overflow-x: auto;
}
.md :deep(table) {
  width: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.md :deep(:is(th, td)) {
  height: 32px;
  white-space: normal;
}
.md :deep(th) {
  position: static;
}
.md.streaming :deep(> :last-child)::after {
  content: '';
  display: inline-block;
  width: 7px;
  height: 1em;
  margin-left: 2px;
  vertical-align: text-bottom;
  background: var(--accent);
  animation: blink 1s steps(2) infinite;
}
@keyframes blink {
  50% {
    opacity: 0;
  }
}
</style>
