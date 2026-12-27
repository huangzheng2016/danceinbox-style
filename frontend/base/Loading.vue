<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

// Shows after `delay` ms so fast requests never flash a spinner.
// inline: next to a toolbar button. Default: centered in its container.
const props = withDefaults(
  defineProps<{
    visible?: boolean
    inline?: boolean
    label?: string
    delay?: number
    skeleton?: boolean
    lines?: number
  }>(),
  {
    visible: true,
    inline: false,
    label: '加载中',
    delay: 200,
    skeleton: false,
    lines: 3,
  },
)

const shown = ref(false)
const lineItems = computed(() => Array.from({ length: Math.max(1, props.lines) }, (_, index) => index))
let timer: ReturnType<typeof setTimeout> | undefined

watch(
  () => [props.visible, props.delay] as const,
  ([v, delay]) => {
    clearTimeout(timer)
    if (!v) shown.value = false
    else if (delay <= 0) shown.value = true
    else timer = setTimeout(() => (shown.value = true), delay)
  },
  { immediate: true },
)

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <span v-if="shown" :class="inline ? 'loading-inline' : 'loading-block'" role="status" aria-live="polite">
    <span v-if="!skeleton" class="spinner" aria-hidden="true" />
    <span v-else class="skeleton-lines" aria-hidden="true">
      <span
        v-for="line in lineItems"
        :key="line"
        class="skeleton-line"
        :class="{ short: line === lineItems.length - 1 }"
      />
    </span>
    <span v-if="label">{{ label }}</span>
  </span>
</template>

<style scoped>
.loading-inline,
.loading-block {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--text-muted);
}

.loading-block {
  display: flex;
  justify-content: center;
  padding: var(--space-6);
}

.spinner {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  border: 2px solid var(--accent-soft);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

.skeleton-lines {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--space-2);
  min-width: min(240px, 60vw);
}

.skeleton-line {
  display: block;
  width: 100%;
  height: var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--skeleton);
}

.skeleton-line.short {
  width: 64%;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
