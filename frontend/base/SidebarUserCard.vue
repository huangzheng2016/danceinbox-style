<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import Icon from './Icon.vue'
import Popover from './Popover.vue'
import UserAvatar from './UserAvatar.vue'
import { isComposingEvent } from './keyboard'
import { vTip } from './tooltip'

const props = withDefaults(
  defineProps<{
    name: string
    email?: string
    roleLabel?: string
    avatarUrl?: string
    collapsed?: boolean
    refreshing?: boolean
    showRefresh?: boolean
    showLogout?: boolean
  }>(),
  {
    email: '',
    roleLabel: '',
    avatarUrl: '',
    collapsed: false,
    refreshing: false,
    showRefresh: false,
    showLogout: false,
  },
)

const emit = defineEmits<{
  refresh: []
  logout: []
}>()

const open = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const popover = ref<InstanceType<typeof Popover> | null>(null)

function isEmailAddress(value: string): boolean {
  const at = value.indexOf('@')
  return at > 0 && !/\s/.test(value) && value.indexOf('@', at + 1) === -1 && at < value.length - 1
}

function localPart(value: string): string {
  const at = value.indexOf('@')
  return at > 0 ? value.slice(0, at) : value
}

const trimmedName = computed(() => props.name.trim())
const trimmedEmail = computed(() => props.email?.trim() ?? '')
const trimmedAvatarUrl = computed(() => props.avatarUrl?.trim() ?? '')
const hasAvatar = computed(() => Boolean(trimmedAvatarUrl.value))

// Keep the sidebar trigger concise: show a short display name, stripping @domain if name is an email.
const displayName = computed(() => {
  if (trimmedName.value) {
    return isEmailAddress(trimmedName.value) ? localPart(trimmedName.value) : trimmedName.value
  }
  if (trimmedEmail.value) {
    return isEmailAddress(trimmedEmail.value) ? localPart(trimmedEmail.value) : trimmedEmail.value
  }
  return ''
})

// Full email appears only inside the upward popover when it adds information beyond displayName.
const subText = computed(() => {
  if (trimmedEmail.value && trimmedEmail.value !== displayName.value) return trimmedEmail.value
  if (isEmailAddress(trimmedName.value) && trimmedName.value !== displayName.value) return trimmedName.value
  return ''
})

const tooltipText = computed(() => {
  if (!displayName.value) return ''
  return props.roleLabel ? `${displayName.value} · ${props.roleLabel}` : displayName.value
})

const hasActions = computed(() => props.showRefresh || props.showLogout)

function menuItems() {
  return [...(popover.value?.panel?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])]
}

function move(step: number) {
  const items = menuItems()
  if (items.length === 0) return
  const i = items.indexOf(document.activeElement as HTMLElement)
  items[(i + step + items.length) % items.length].focus()
}

async function toggle() {
  if (open.value) {
    open.value = false
    return
  }
  open.value = true
  await nextTick()
  popover.value?.place()
}

function onMenuKeydown(e: KeyboardEvent) {
  if (isComposingEvent(e)) return
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    move(e.key === 'ArrowDown' ? 1 : -1)
  } else if (e.key === 'Tab') {
    open.value = false
  }
}

async function onRefresh() {
  if (props.refreshing) return
  emit('refresh')
  await nextTick()
  if (!props.refreshing) open.value = false
}

function onLogout() {
  open.value = false
  trigger.value?.focus()
  emit('logout')
}

function close() {
  open.value = false
}

watch(
  () => props.refreshing,
  (now, prev) => {
    if (prev && !now) open.value = false
  },
)

defineExpose({ close })
</script>

<template>
  <button
    ref="trigger"
    v-tip.right="collapsed && tooltipText"
    type="button"
    class="sidebar-user-btn"
    :class="{ collapsed, open }"
    :aria-label="collapsed ? tooltipText || '当前用户' : undefined"
    aria-haspopup="menu"
    :aria-expanded="open"
    @click.stop="toggle"
  >
    <UserAvatar v-if="hasAvatar" :name="displayName" :avatar-url="trimmedAvatarUrl" size="sm" />
    <Icon v-else-if="collapsed" name="user" :size="16" class="sidebar-user-icon" />
    <template v-if="!collapsed">
      <span class="sidebar-user-meta">
        <span class="sidebar-user-name truncate">{{ displayName }}</span>
        <span v-if="roleLabel" class="sidebar-user-role truncate">{{ roleLabel }}</span>
      </span>
      <Icon name="chevron-up" :size="14" class="sidebar-user-cue" />
    </template>
  </button>

  <Popover
    ref="popover"
    :open="open"
    :anchor="trigger"
    width="auto"
    :min-width="228"
    :max-width="280"
    align="start"
    side="top"
    @close="open = false"
  >
    <div class="sidebar-user-pop" role="menu" @keydown="onMenuKeydown">
      <div class="sidebar-user-pop-head">
        <UserAvatar v-if="hasAvatar" :name="displayName" :avatar-url="trimmedAvatarUrl" size="md" />
        <div class="sidebar-user-pop-id">
          <div class="sidebar-user-pop-name truncate">{{ displayName }}</div>
          <div v-if="subText" v-tip="subText" class="sidebar-user-pop-email truncate">{{ subText }}</div>
        </div>
      </div>

      <div v-if="roleLabel" class="sidebar-user-pop-role">
        <span class="pill">{{ roleLabel }}</span>
      </div>

      <div v-if="hasActions" class="sidebar-user-pop-divider" role="separator" />

      <div v-if="hasActions" class="sidebar-user-pop-actions">
        <button
          v-if="showRefresh"
          type="button"
          role="menuitem"
          class="menu-item"
          :disabled="refreshing"
          @click="onRefresh"
        >
          <Icon name="refresh-cw" :size="14" :class="{ spinning: refreshing }" />
          <span>{{ refreshing ? '刷新中…' : '刷新身份' }}</span>
        </button>
        <button v-if="showLogout" type="button" role="menuitem" class="menu-item danger" @click="onLogout">
          <Icon name="log-out" :size="14" />
          <span>退出登录</span>
        </button>
      </div>
    </div>
  </Popover>
</template>

<style scoped>
.sidebar-user-btn {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: var(--space-2);
  width: 100%;
  height: auto;
  min-height: 44px;
  padding: 6px 8px;
  text-align: left;
  color: var(--text);
  background: transparent;
  border: 0;
  border-radius: var(--radius-sm);
}
.sidebar-user-btn:hover:not(:disabled),
.sidebar-user-btn.open {
  background: var(--surface-hover);
  border-color: transparent;
}
.sidebar-user-btn.collapsed {
  justify-content: center;
  padding: 6px 0;
}
.sidebar-user-icon {
  flex-shrink: 0;
  color: var(--text-secondary);
}

.sidebar-user-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  flex: 1;
  min-width: 0;
  line-height: 1.25;
}
.sidebar-user-name {
  max-width: 100%;
  font-size: var(--text-md);
  font-weight: 500;
  color: var(--text);
}
.sidebar-user-role {
  max-width: 100%;
  font-size: var(--text-xs);
  font-weight: 400;
  color: var(--text-muted);
}
.sidebar-user-cue {
  flex-shrink: 0;
  color: var(--text-muted);
  transition: transform var(--dur-fast) var(--ease);
}
.sidebar-user-btn.open .sidebar-user-cue {
  transform: rotate(180deg);
}

.sidebar-user-pop {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-2);
}
.sidebar-user-pop-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 2px;
}
.sidebar-user-pop-id {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}
.sidebar-user-pop-name {
  max-width: 100%;
  font-size: var(--text-base);
  font-weight: 600;
  line-height: 1.3;
  color: var(--text);
}
.sidebar-user-pop-email {
  max-width: 100%;
  font-size: var(--text-sm);
  line-height: 1.3;
  color: var(--text-muted);
}
.sidebar-user-pop-role {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1);
  padding: 0 2px;
}
.sidebar-user-pop-divider {
  height: 1px;
  margin: 2px calc(var(--space-2) * -1);
  background: var(--border);
}
.sidebar-user-pop-actions {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0 calc(var(--space-1) * -1);
}

.menu-item {
  width: 100%;
  height: 32px;
  justify-content: flex-start;
  padding: 0 var(--space-2);
  color: var(--text);
  background: transparent;
  border: 0;
}
.menu-item:hover:not(:disabled),
.menu-item:focus-visible {
  background: var(--surface-hover);
  border-color: transparent;
  outline: none;
}
.menu-item.danger {
  color: var(--danger-text);
}
.menu-item.danger:hover:not(:disabled),
.menu-item.danger:focus-visible {
  background: var(--danger-soft);
  border-color: transparent;
}
.spinning {
  animation: sidebar-user-spin 0.8s linear infinite;
}
@keyframes sidebar-user-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
