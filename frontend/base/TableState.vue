<script setup lang="ts">
import { computed, getCurrentInstance } from 'vue'
import EmptyState from './EmptyState.vue'
import Loading from './Loading.vue'
import type { ErrorKind } from './errors'

// The last row of every <tbody>. A failed request never renders as "no data",
// and a refresh error keeps cached rows on screen instead of blanking the table.
const props = withDefaults(
  defineProps<{
    colspan: number
    loading: boolean
    error: string
    empty: boolean
    emptyText?: string
    filtered?: boolean
    refreshing?: boolean
    errorStatus?: number | null
    errorKind?: ErrorKind | null
    errorDetail?: string
    retryText?: string
    showClearFilter?: boolean
  }>(),
  {
    emptyText: undefined,
    filtered: false,
    refreshing: false,
    errorStatus: null,
    errorKind: null,
    errorDetail: '',
    retryText: '重试',
    showClearFilter: false,
  },
)

const emit = defineEmits<{
  retry: []
  'clear-filter': []
}>()

const instance = getCurrentInstance()
const hasClearFilter = computed(
  () =>
    props.showClearFilter ||
    typeof instance?.vnode.props?.onClearFilter === 'function' ||
    typeof instance?.vnode.props?.['onClear-filter'] === 'function',
)

const errorTitle = computed(() => {
  if (props.errorStatus === 403 || props.errorKind === 'permission') return '无权限查看'
  if (props.errorStatus === 404 || props.errorKind === 'not-found') return '未找到数据'
  return '加载失败'
})
</script>

<template>
  <tr v-if="error && !loading && empty" :aria-busy="false">
    <td :colspan="colspan" class="state-cell">
      <div class="state-error" role="alert">
        <span class="text-danger">{{ errorTitle }}：{{ error }}</span>
        <button type="button" class="btn-sm" @click="emit('retry')">{{ retryText }}</button>
        <details v-if="errorDetail" class="state-detail">
          <summary>技术详情</summary>
          <code>{{ errorDetail }}</code>
        </details>
      </div>
    </td>
  </tr>
  <tr v-else-if="empty && loading" :aria-busy="true">
    <td :colspan="colspan" class="state-cell">
      <Loading :delay="0" />
    </td>
  </tr>
  <tr v-else-if="empty" :aria-busy="refreshing">
    <td :colspan="colspan" class="state-cell">
      <EmptyState :title="emptyText ?? (filtered ? '没有符合条件的数据' : '暂无数据')">
        <slot>
          <button v-if="filtered && hasClearFilter" type="button" class="btn-sm" @click="emit('clear-filter')">
            清除筛选
          </button>
        </slot>
      </EmptyState>
    </td>
  </tr>
</template>

<style scoped>
.state-error {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
}
.state-detail {
  width: 100%;
  font-size: var(--text-xs);
  color: var(--text-muted);
}
.state-detail code {
  display: inline-block;
  max-width: min(640px, 80vw);
  margin-top: var(--space-1);
  overflow-wrap: anywhere;
  text-align: left;
  white-space: normal;
}
</style>
