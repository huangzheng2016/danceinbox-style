<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { isTopLayer, pushLayer, removeLayer } from './dialogStack'
import { isComposingEvent } from './keyboard'

// The one floating panel: menus, select dropdowns, and filter panels all render
// through it, so they share position, layering, and close behavior.
// It closes on Esc (topmost layer only, focus back to the anchor), on a press
// outside both panel and anchor, and follows the anchor when the page scrolls.
const props = withDefaults(
  defineProps<{
    open: boolean
    anchor: HTMLElement | null
    // 'anchor' matches the anchor's width (comboboxes); 'min-anchor' is at least that wide
    // and grows to its content (selects in toolbars); 'auto' sizes to content within minWidth/maxWidth;
    // a number fixes it (menus)
    width?: number | 'anchor' | 'min-anchor' | 'auto'
    minWidth?: number
    maxWidth?: number
    align?: 'start' | 'end'
    // preferred side; flips when there is no room
    side?: 'bottom' | 'top'
  }>(),
  { width: 'anchor', minWidth: undefined, maxWidth: undefined, align: 'start', side: 'bottom' },
)
const emit = defineEmits<{ close: [] }>()

const panel = ref<HTMLElement | null>(null)
const style = ref<Record<string, string>>({})
const layer = Symbol('popover')
const GAP = 4
const MARGIN = 8

function place() {
  const a = props.anchor?.getBoundingClientRect()
  if (!a) return
  const viewportMax = Math.max(120, window.innerWidth - 2 * MARGIN)
  const maxW = props.maxWidth !== undefined ? Math.min(props.maxWidth, viewportMax) : viewportMax
  const fluid = props.width === 'min-anchor' || props.width === 'auto'
  const minW =
    props.width === 'min-anchor'
      ? Math.min(Math.max(a.width, props.minWidth ?? 0), maxW)
      : props.width === 'auto' && props.minWidth !== undefined
        ? Math.min(props.minWidth, maxW)
        : undefined
  const fixedWidth = typeof props.width === 'number' ? Math.min(props.width, maxW) : Math.min(a.width, maxW)
  const width = fluid ? Math.min(maxW, Math.max(minW ?? 0, panel.value?.offsetWidth ?? 0)) : fixedWidth

  const height = panel.value?.offsetHeight ?? 0
  const spaceBelow = window.innerHeight - a.bottom - GAP - MARGIN
  const spaceAbove = a.top - GAP - MARGIN
  const fitsBelow = height <= spaceBelow
  const fitsAbove = height <= spaceAbove
  const below = props.side === 'bottom' ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow
  const maxHeight = Math.max(120, below ? spaceBelow : spaceAbove)
  const renderedHeight = Math.min(height, maxHeight)
  const left = props.align === 'end' ? a.right - width : a.left
  const top = below ? a.bottom + GAP : Math.max(MARGIN, a.top - GAP - renderedHeight)

  style.value = {
    ...(fluid
      ? { ...(minW !== undefined ? { minWidth: `${minW}px` } : {}), maxWidth: `${maxW}px` }
      : { width: `${fixedWidth}px` }),
    left: `${Math.max(MARGIN, Math.min(left, window.innerWidth - width - MARGIN))}px`,
    top: `${top}px`,
    maxHeight: `${maxHeight}px`,
  }
}

function onPointerDown(e: PointerEvent) {
  const t = e.target as Node
  if (!panel.value?.contains(t) && !props.anchor?.contains(t)) emit('close')
}

function onKeydown(e: KeyboardEvent) {
  if (isComposingEvent(e)) return
  if (e.key === 'Escape' && isTopLayer(layer)) {
    e.preventDefault()
    e.stopPropagation()
    emit('close')
    const a = props.anchor
    const target = a?.matches('input, button') ? a : a?.querySelector<HTMLElement>('input, button')
    target?.focus()
  }
}

function onScroll(e: Event) {
  if (!panel.value?.contains(e.target as Node)) place()
}

function attach() {
  pushLayer(layer)
  document.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('keydown', onKeydown, true)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', place)
  place()
  // second pass once the panel has its real height, for the flip decision
  void nextTick(place)
}

function detach() {
  removeLayer(layer)
  document.removeEventListener('pointerdown', onPointerDown, true)
  window.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', place)
}

watch(
  () => props.open,
  (open, was) => {
    if (open && !was) attach()
    else if (!open && was) detach()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (props.open) detach()
})

defineExpose({ panel, place })
</script>

<template>
  <Teleport to="body">
    <div v-if="open" ref="panel" class="popover" :style="style" @click.stop>
      <slot />
    </div>
  </Teleport>
</template>

<style scoped>
.popover {
  position: fixed;
  z-index: var(--z-menu);
  display: flex;
  flex-direction: column;
  max-width: calc(100vw - 16px);
  overflow-x: hidden;
  overflow-y: auto;
  padding: 4px;
  background: var(--surface-raised);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-float);
}
</style>
