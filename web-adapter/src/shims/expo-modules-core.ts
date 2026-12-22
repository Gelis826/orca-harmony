export class NativeModule<_TEvents = Record<string, never>> {
  addListener(_eventName: string, _listener: (...args: unknown[]) => void) {
    return { remove: () => {} }
  }
  removeAllListeners(_eventName?: string) {}
}

export function requireOptionalNativeModule<T = unknown>(_moduleName: string): T | null {
  return null
}

export function requireNativeModule<T = unknown>(moduleName: string): T {
  throw new Error(`[expo-modules-core shim] Native module "${moduleName}" is not available on web`)
}

export function requireNativeViewManager(_viewName: string): never {
  throw new Error('[expo-modules-core shim] Native view managers are not available on web')
}

export class EventEmitter {
  addListener() {
    return { remove: () => {} }
  }
}
