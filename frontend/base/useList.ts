import { computed, getCurrentScope, onScopeDispose, reactive, watch } from 'vue'
import { useFetch } from './useFetch'
import { useRouteQuery, type QueryValue } from './useRouteQuery'

export const PAGE_SIZES = [20, 50] as const

export interface Page<T> {
  items: T[]
  total: number
}

type Filters = Record<string, string | number>

export interface ListOptions<F extends Filters> {
  search?: keyof F & string
  searchKeys?: readonly (keyof F & string)[]
  debounceKeys?: readonly (keyof F & string)[]
  debounceMs?: number
  locked?: Partial<F>
  normalize?: (
    value: F & { page: number; size: number; sort: string },
  ) => Partial<F & { page: number; size: number; sort: string }>
}

// One list page = one useList. Filters, page and size live in the URL, so a shared
// link reproduces the view and back/forward restores it.
export function useList<T, F extends Filters>(
  fetcher: (params: F & { page: number; size: number; sort: string }, signal: AbortSignal) => Promise<Page<T>>,
  defaults: F,
  opts: ListOptions<F> = {},
) {
  type Params = F & { page: number; size: number; sort: string }
  type RouteShape = Record<string, QueryValue>
  const debounceKeys = new Set<string>([
    ...(opts.search ? [opts.search] : []),
    ...(opts.searchKeys ?? []),
    ...(opts.debounceKeys ?? []),
  ])
  // sort: 'field' ascending, '-field' descending, '' the server's default order (see SortTh)
  const routeDefaults: RouteShape = {
    ...defaults,
    page: 1,
    size: PAGE_SIZES[0] as number,
    sort: '',
  }
  const { query, set } = useRouteQuery<RouteShape>(routeDefaults, {
    locked: opts.locked as RouteShape | undefined,
    normalize: (value) => {
      const typed = value as Params
      const page = Number.isSafeInteger(typed.page) && typed.page > 0 ? typed.page : 1
      const size = PAGE_SIZES.includes(typed.size as (typeof PAGE_SIZES)[number]) ? typed.size : PAGE_SIZES[0]
      const next: RouteShape = { ...value }
      for (const [key, item] of Object.entries(opts.normalize?.({ ...typed, page, size }) ?? {})) {
        if (item !== undefined) next[key] = item
      }
      next.page = Number.isSafeInteger(Number(next.page)) && Number(next.page) > 0 ? Number(next.page) : page
      next.size = PAGE_SIZES.includes(Number(next.size) as (typeof PAGE_SIZES)[number]) ? Number(next.size) : size
      return next
    },
  })

  const params = computed(() => ({ ...query.value }) as Params)
  // Bound to the filter controls with v-model. Edits flow to the URL; URL changes
  // (back/forward, links) flow back here.
  const filters = reactive({ ...defaults }) as F
  let timer: ReturnType<typeof setTimeout> | undefined
  let syncing = false
  let batching = false

  function clearTimer() {
    clearTimeout(timer)
    timer = undefined
  }

  watch(
    query,
    (q) => {
      clearTimer()
      syncing = true
      for (const key of Object.keys(defaults)) {
        const field = key as keyof F
        if (filters[field] !== q[key]) filters[field] = q[key] as F[keyof F]
      }
      void Promise.resolve().then(() => (syncing = false))
    },
    { immediate: true, flush: 'sync' },
  )

  watch(
    () => ({ ...filters }),
    (next, prev) => {
      if (syncing || batching) return
      const changed = (Object.keys(defaults) as (keyof F & string)[]).filter((k) => next[k] !== query.value[k])
      if (changed.length === 0) return
      clearTimer()
      const apply = () => {
        timer = undefined
        void set({ ...next, page: 1 }, 'replace')
      }
      if (prev && changed.every((k) => debounceKeys.has(k))) timer = setTimeout(apply, opts.debounceMs ?? 300)
      else apply()
    },
    { flush: 'sync' },
  )

  const key = computed(() => JSON.stringify(params.value))
  const state = useFetch((signal) => fetcher(params.value, signal), {
    immediate: true,
    key: () => key.value,
  })
  const items = computed(() => (state.isCurrent.value ? (state.data.value?.items ?? []) : []))
  const total = computed(() => (state.isCurrent.value ? (state.data.value?.total ?? 0) : 0))

  // Deleting the last row of the last page would otherwise strand the user on an empty page.
  watch(state.data, (d) => {
    if (!d || !state.isCurrent.value) return
    const last = Math.max(1, Math.ceil(d.total / params.value.size))
    if (params.value.page > last) void set({ page: last }, 'replace')
  })

  function flushSearch() {
    clearTimer()
    return set({ ...filters, page: 1 }, 'replace')
  }

  function setFilters(patch: Partial<F>) {
    clearTimer()
    batching = true
    try {
      for (const key of Object.keys(patch) as (keyof F & string)[]) {
        if (opts.locked && key in opts.locked) continue
        filters[key] = patch[key] as F[typeof key]
      }
    } finally {
      batching = false
    }
    return set({ ...filters, page: 1 }, 'replace')
  }

  function reset() {
    clearTimer()
    return set(
      {
        ...defaults,
        page: 1,
        size: params.value.size,
        sort: params.value.sort,
      },
      'replace',
    )
  }

  if (getCurrentScope()) onScopeDispose(clearTimer)

  return {
    filters,
    items,
    total,
    page: computed(() => params.value.page),
    size: computed(() => params.value.size),
    sort: computed(() => params.value.sort),
    loading: state.loading,
    refreshing: state.refreshing,
    loaded: state.loaded,
    error: state.error,
    errorStatus: state.errorStatus,
    errorKind: state.errorKind,
    cause: state.cause,
    requestedKey: state.requestedKey,
    loadedKey: state.loadedKey,
    lastRequestedKey: state.lastRequestedKey,
    lastSettledKey: state.lastSettledKey,
    stale: state.stale,
    isCurrent: state.isCurrent,
    refresh: state.refresh,
    flushSearch,
    setFilters,
    setPage: (page: number) => set({ page }, 'replace'),
    setSize: (size: number) => set({ size, page: 1 }, 'replace'),
    setSort: (sort: string) => set({ sort, page: 1 }, 'replace'),
    reset,
    clearFilters: reset,
  }
}
