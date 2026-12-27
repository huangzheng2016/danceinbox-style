<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import BaseDialog from './BaseDialog.vue'
import { isComposingEvent } from './keyboard'
import { confirmState, resolveConfirm } from './useConfirm'

const contentEl = ref<HTMLElement | null>(null)

function focusInside(): boolean {
  const dialog = contentEl.value?.closest('[role="dialog"]')
  if (!dialog) return false
  const active = document.activeElement as HTMLElement | null
  return Boolean(active && dialog.contains(active) && !active.hidden && getComputedStyle(active).display !== 'none')
}

function onKeydown(e: KeyboardEvent) {
  if (!confirmState.open || isComposingEvent(e)) return
  if (e.key !== 'Enter' || !focusInside()) return
  if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return
  e.preventDefault()
  resolveConfirm(!confirmState.danger)
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <BaseDialog :open="confirmState.open" :title="confirmState.title" width="420px" @close="resolveConfirm(false)">
    <p ref="contentEl" class="confirm-message">{{ confirmState.message }}</p>
    <template #footer>
      <!-- Destructive confirms focus 取消 so a stray Enter does not delete. -->
      <button type="button" :autofocus="confirmState.danger" @click="resolveConfirm(false)">取消</button>
      <button
        type="button"
        :class="confirmState.danger ? 'confirm-danger' : 'primary'"
        :autofocus="!confirmState.danger"
        @click="resolveConfirm(true)"
      >
        {{ confirmState.confirmText }}
      </button>
    </template>
  </BaseDialog>
</template>

<style scoped>
.confirm-message {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--text-secondary);
}

.confirm-danger {
  color: var(--on-danger);
  background: var(--danger);
  border-color: var(--danger);
  font-weight: 600;
}
.confirm-danger:hover:not(:disabled) {
  background: var(--danger-hover);
  border-color: var(--danger-hover);
}
</style>
