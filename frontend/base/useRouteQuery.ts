import { computed, getCurrentScope, onScopeDispose, watch } from 'vue'
import { useRoute, useRouter, type LocationQuery } from 'vue-router'

export type QueryValue = string | number
export type Shape = Record<string, QueryValue>
export type RouteQueryMode = 'replace' | 'push'

export interface RouteQueryOptions<T extends Shape> {
  locked?: Partial<T>
  normalize?: (value: T) => Partial<T>
}

// URL-backed state. Values equal to their default stay out of the URL, keys owned by
// other composables are preserved, and writes use replace by default so filters do not pile up history.
export function useRouteQuery<T extends Shape>(defaults: T, opts: RouteQueryOptions<T> = {}) {
  const route = useRoute()
  const router = useRouter()
  const locked = opts.locked ?? {}

  const query = computed(() => {
    const readValue = read(route.query, defaults)
    const normalized = opts.normalize ? { ...readValue, ...opts.normalize(readValue) } : readValue
    return { ...normalized, ...locked } as T
  })

  function write(patch: Partial<T>, mode: RouteQueryMode = 'replace') {
    const next: LocationQuery = { ...route.query }
    for (const key of Object.keys(defaults) as (keyof T & string)[]) {
      if (key in locked) delete next[key]
    }
    for (const key of Object.keys(patch) as (keyof T & string)[]) {
      if (key in locked) continue
      const value = patch[key]
      if (value === undefined || value === '' || value === defaults[key]) delete next[key]
      else next[key] = String(value)
    }
    return mode === 'push' ? router.push({ query: next }) : router.replace({ query: next })
  }

  function set(patch: Partial<T>, mode: RouteQueryMode = 'replace') {
    return write(patch, mode)
  }

  function reset(mode: RouteQueryMode = 'replace') {
    return write({ ...defaults }, mode)
  }

  if (getCurrentScope() && (opts.locked || opts.normalize)) {
    const stop = watch(
      query,
      (canonical) => {
        const desired: Partial<T> = {}
        let dirty = false
        for (const key of Object.keys(defaults) as (keyof T & string)[]) {
          if (key in locked) {
            if (route.query[key] !== undefined) dirty = true
            continue
          }
          const value = canonical[key]
          const raw = route.query[key]
          const expected = value === undefined || value === '' || value === defaults[key] ? undefined : String(value)
          if (raw !== expected && !(Array.isArray(raw) && expected !== undefined && raw[0] === expected)) dirty = true
          desired[key] = value
        }
        if (dirty) void write(desired, 'replace')
      },
      { immediate: true, flush: 'post' },
    )
    onScopeDispose(stop)
  }

  return { query, set, reset }
}

function read<T extends Shape>(raw: LocationQuery, defaults: T): T {
  const out = { ...defaults }
  for (const key of Object.keys(defaults) as (keyof T & string)[]) {
    const v = raw[key]
    const s = Array.isArray(v) ? v[0] : v
    if (s == null || s === '') continue
    if (typeof defaults[key] === 'number') {
      const n = Number(s)
      if (Number.isFinite(n)) out[key] = n as T[typeof key]
    } else {
      out[key] = s as T[typeof key]
    }
  }
  return out
}
