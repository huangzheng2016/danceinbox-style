import {
  computed,
  getCurrentScope,
  onScopeDispose,
  ref,
  shallowRef,
  watch,
  type ComputedRef,
  type Ref,
  type ShallowRef,
} from 'vue'
import { classifyError, errorMessage, errorStatus, isAbort, type ErrorKind } from './errors'

export interface FetchState<T> {
  data: ShallowRef<T | null>
  error: Ref<string>
  loading: Ref<boolean>
  refreshing: Ref<boolean>
  // true once any request has settled; tables use it to tell "first load" from "refresh"
  loaded: Ref<boolean>
  requestedKey: ShallowRef<string>
  loadedKey: ShallowRef<string | null>
  lastRequestedKey: ShallowRef<string>
  lastSettledKey: ShallowRef<string | null>
  stale: ComputedRef<boolean>
  isCurrent: ComputedRef<boolean>
  errorStatus: Ref<number | null>
  errorKind: Ref<ErrorKind | null>
  cause: ShallowRef<unknown>
  refresh: () => Promise<void>
  clear: () => void
  cancel: () => void
}

export interface FetchOptions {
  immediate?: boolean
  timeoutMs?: number
  key?: () => string
}

// A newer refresh aborts the older one, and a stale response never overwrites newer data.
// When `key` is provided, switching keys clears stale data to prevent cross-item flashes.
export function useFetch<T>(fn: (signal: AbortSignal) => Promise<T>, opts: FetchOptions = {}): FetchState<T> {
  const initialKey = opts.key?.() ?? ''
  const data = shallowRef<T | null>(null)
  const error = ref('')
  const loading = ref(false)
  const refreshing = ref(false)
  const loaded = ref(false)
  const requestedKey = shallowRef(initialKey)
  const loadedKey = shallowRef<string | null>(null)
  const errorCode = ref<number | null>(null)
  const errorKind = ref<ErrorKind | null>(null)
  const cause = shallowRef<unknown>(null)
  let seq = 0
  let controller: AbortController | null = null

  function clearError() {
    error.value = ''
    errorCode.value = null
    errorKind.value = null
    cause.value = null
  }

  function cancel() {
    seq++
    controller?.abort()
    controller = null
    loading.value = false
    refreshing.value = false
  }

  function clear() {
    cancel()
    data.value = null
    loaded.value = false
    loadedKey.value = null
    requestedKey.value = opts.key?.() ?? ''
    clearError()
  }

  async function run(preserveData: boolean) {
    cancel()
    const current = seq
    const key = opts.key?.() ?? ''
    requestedKey.value = key
    const hadData = preserveData && data.value !== null
    if (!preserveData) {
      data.value = null
      loaded.value = false
      loadedKey.value = null
    }
    clearError()
    const ctrl = new AbortController()
    controller = ctrl
    loading.value = true
    refreshing.value = hadData
    let timedOut = false
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true
          ctrl.abort(new DOMException('请求超时', 'TimeoutError'))
        }, opts.timeoutMs)
      : undefined
    try {
      const next = await fn(ctrl.signal)
      if (current !== seq || ctrl.signal.aborted) return
      data.value = next
      loadedKey.value = key
    } catch (e) {
      if (current !== seq) return
      cause.value = e
      if (timedOut) {
        error.value = '请求超时'
        errorKind.value = 'timeout'
      } else if (isAbort(e) || ctrl.signal.aborted) {
        return
      } else {
        error.value = errorMessage(e)
        errorCode.value = errorStatus(e) ?? null
        errorKind.value = classifyError(e)
      }
    } finally {
      clearTimeout(timer)
      if (current === seq) {
        loading.value = false
        refreshing.value = false
        loaded.value = true
        controller = null
      }
    }
  }

  if (opts.key) {
    watch(
      () => opts.key?.() ?? '',
      (next, prev) => {
        if (next !== prev) void run(false)
      },
      { flush: 'sync' },
    )
  }
  if (getCurrentScope()) onScopeDispose(cancel)
  if (opts.immediate) void run(false)

  return {
    data,
    error,
    loading,
    refreshing,
    loaded,
    requestedKey,
    loadedKey,
    lastRequestedKey: requestedKey,
    lastSettledKey: loadedKey,
    stale: computed(() => data.value !== null && loadedKey.value !== requestedKey.value),
    isCurrent: computed(() => data.value !== null && loadedKey.value === requestedKey.value),
    errorStatus: errorCode,
    errorKind,
    cause,
    refresh: () => run(true),
    clear,
    cancel,
  }
}
