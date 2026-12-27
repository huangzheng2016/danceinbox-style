<script lang="ts">
import { ref } from 'vue'

const failedAvatarUrls = new Set<string>()
const failedVersion = ref(0)
const TONES = ['tone-accent', 'tone-info', 'tone-success', 'tone-warning', 'tone-danger'] as const

function cleanDisplayName(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const at = trimmed.indexOf('@')
  if (at > 0 && !/\s/.test(trimmed) && trimmed.indexOf('@', at + 1) === -1 && at < trimmed.length - 1) {
    return trimmed.slice(0, at)
  }
  return trimmed
}
</script>

<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    name: string
    avatarUrl?: string
    size?: 'sm' | 'md'
  }>(),
  {
    avatarUrl: '',
    size: 'sm',
  },
)

const displayName = computed(() => cleanDisplayName(props.name))
const normalizedUrl = computed(() => props.avatarUrl?.trim() ?? '')

const showImage = computed(() => {
  void failedVersion.value
  return Boolean(normalizedUrl.value) && !failedAvatarUrls.has(normalizedUrl.value)
})

const initial = computed(() => Array.from(displayName.value)[0]?.toUpperCase() || '?')

const toneClass = computed(() => {
  const text = displayName.value
  if (!text) return TONES[0]
  let hash = 0
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0
  }
  return TONES[hash % TONES.length]
})

function onError() {
  if (!normalizedUrl.value) return
  failedAvatarUrls.add(normalizedUrl.value)
  failedVersion.value++
}
</script>

<template>
  <img
    v-if="showImage"
    :src="normalizedUrl"
    alt=""
    aria-hidden="true"
    referrerpolicy="no-referrer"
    class="user-avatar user-avatar-img"
    :class="`size-${size}`"
    @error="onError"
  />
  <span v-else class="user-avatar user-avatar-initials" :class="[`size-${size}`, toneClass]" aria-hidden="true">
    {{ initial }}
  </span>
</template>

<style scoped>
.user-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border-radius: 50%;
  overflow: hidden;
  user-select: none;
}
.size-sm {
  width: 28px;
  height: 28px;
  font-size: var(--text-sm);
}
.size-md {
  width: 34px;
  height: 34px;
  font-size: var(--text-base);
}
.user-avatar-img {
  display: block;
  object-fit: cover;
  background: var(--surface-muted);
  border: 1px solid var(--border);
}
.user-avatar-initials {
  font-weight: 600;
  line-height: 1;
  border: 1px solid var(--border);
}
.tone-accent {
  background: var(--accent-soft);
  color: var(--accent-text);
}
.tone-info {
  background: var(--info-soft);
  color: var(--info-text);
}
.tone-success {
  background: var(--success-soft);
  color: var(--success-text);
}
.tone-warning {
  background: var(--warning-soft);
  color: var(--warning-text);
}
.tone-danger {
  background: var(--danger-soft);
  color: var(--danger-text);
}
</style>
