export function isComposingEvent(event: Event): boolean {
  const e = event as KeyboardEvent & {
    isComposing?: boolean
    keyCode?: number
  }
  return Boolean(e.isComposing || e.keyCode === 229)
}
