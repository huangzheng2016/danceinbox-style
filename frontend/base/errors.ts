export type ErrorKind = 'not-found' | 'permission' | 'timeout' | 'network' | 'error'

export function errorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const e = error as {
    status?: unknown
    statusCode?: unknown
    response?: { status?: unknown }
  }
  for (const value of [e.response?.status, e.status, e.statusCode]) {
    const n = Number(value)
    if (Number.isInteger(n) && n >= 100 && n <= 599) return n
  }
  return undefined
}

export function classifyError(error: unknown): ErrorKind {
  const status = errorStatus(error)
  if (status === 403) return 'permission'
  if (status === 404) return 'not-found'
  if (isTimeout(error)) return 'timeout'
  if (status === undefined && isNetworkError(error)) return 'network'
  if (status === undefined && statusOfMessage(error) === undefined) {
    const message = rawMessage(error)
    if (/network|fetch|连接/i.test(message)) return 'network'
  }
  return 'error'
}

// Prefer the backend envelope message ({ code, msg }) over transport text like
// "Request failed with status code 500".
export function errorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const e = error as { response?: { data?: { msg?: unknown } }; code?: string; message?: unknown }
    const msg = e.response?.data?.msg
    if (typeof msg === 'string' && msg.trim()) return msg.trim()
    if (isTimeout(error)) return '请求超时'
    if (isNetworkError(error)) return '网络连接失败'
    if (typeof e.message === 'string' && e.message) return normalizeMessage(e.message, errorStatus(error))
  }
  if (typeof error === 'string') return normalizeMessage(error)
  return '未知错误'
}

export function errorDetail(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`.trim()
  if (error && typeof error === 'object') {
    try {
      return JSON.stringify(error)
    } catch {
      return String(error)
    }
  }
  return error == null ? '' : String(error)
}

export function isAbort(error: unknown): boolean {
  const name = error && typeof error === 'object' ? (error as { name?: string }).name : ''
  return name === 'CanceledError' || name === 'AbortError'
}

function isTimeout(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { name?: string; code?: string }
  return e.name === 'TimeoutError' || e.code === 'ECONNABORTED' || e.code === 'ETIMEDOUT'
}

function isNetworkError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string; message?: unknown }
  // fetch() (event streams) rejects with an English TypeError when the network is down
  return e.code === 'ERR_NETWORK' || (error instanceof TypeError && /fetch|network/i.test(String(e.message ?? '')))
}

function rawMessage(error: unknown): string {
  return error && typeof error === 'object' && 'message' in error
    ? String((error as { message?: unknown }).message ?? '')
    : String(error ?? '')
}

function statusOfMessage(error: unknown): number | undefined {
  const match = /\b(\d{3})\b/.exec(rawMessage(error))
  return match ? Number(match[1]) : undefined
}

// "rpc error: code = InvalidArgument desc = 端口无效" -> "端口无效"
function normalizeMessage(message: string, status?: number): string {
  const text = message.trim().replace(/^rpc error: code = \w+ desc = /, '')
  const code = status ?? statusOfText(text)
  if (/^request failed with status code \d+$/i.test(text) || /^http\s+\d{3}$/i.test(text)) {
    if (code === 403) return '当前账号没有权限'
    if (code === 404) return '请求的内容不存在'
    if (code && code >= 500) return '服务暂时不可用'
    return code ? `请求失败（状态码 ${code}）` : '请求失败'
  }
  return text || '未知错误'
}

function statusOfText(text: string): number | undefined {
  const match = /\b(\d{3})\b/.exec(text)
  return match ? Number(match[1]) : undefined
}
