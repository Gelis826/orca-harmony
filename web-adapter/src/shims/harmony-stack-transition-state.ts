export const POP_TAB_BAR_REVEAL_DELAY_MS = 180

let popTransitionEndsAtMs = 0

export function markStackPopTransition(durationMs: number, now: number = Date.now()): void {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    popTransitionEndsAtMs = 0
    return
  }
  popTransitionEndsAtMs = now + durationMs
}

export function clearStackPopTransition(): void {
  popTransitionEndsAtMs = 0
}

export function getRemainingStackPopMs(now: number = Date.now()): number {
  return Math.max(0, popTransitionEndsAtMs - now)
}

export function isStackPopTransitionActive(now: number = Date.now()): boolean {
  return getRemainingStackPopMs(now) > 0
}

export function __resetStackTransitionStateForTests(): void {
  popTransitionEndsAtMs = 0
}
