import {
  invokeHarmonyAsync,
  isRunningInHarmonyOS,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'

export type MicrophoneDataEvent = {
  data: Uint8Array
}

export type AudioInterruptionEvent = {
  data: 'began' | 'ended' | 'blocked'
}

export type SpeechAvailabilityStatus =
  | 'ready'
  | 'downloadable'
  | 'unsupported'
  | 'denied'
  | 'unavailable'

type EventMap = {
  onMicrophoneData: MicrophoneDataEvent
  onAudioInterruption: AudioInterruptionEvent
  onSpeechPartial: { text: string }
  onSpeechFinal: { text: string }
  onSpeechError: { code: string; message: string }
  onSpeechDownloadProgress: { progress: number }
}

const listeners = new Map<keyof EventMap, Set<(event: unknown) => void>>()
let bridgeSubscribed = false
let unsubChunk: (() => void) | null = null
let unsubInterrupt: (() => void) | null = null

// Browser Web Audio fallback state
let browserStream: MediaStream | null = null
let browserAudioCtx: AudioContext | null = null
let browserProcessor: ScriptProcessorNode | null = null
let browserRecording = false

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64')
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  }
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function emit<K extends keyof EventMap>(name: K, event: EventMap[K]): void {
  const set = listeners.get(name)
  if (!set) return
  for (const fn of [...set]) {
    try {
      fn(event)
    } catch (error) {
      console.warn(`[expo-two-way-audio shim] listener error for ${name}`, error)
    }
  }
}

function ensureBridgeAudioSubscriptions(): void {
  if (bridgeSubscribed) return
  bridgeSubscribed = true
  unsubChunk = subscribeHarmonyEvent('audioChunk', ({ pcm16Base64 }) => {
    if (pcm16Base64) {
      emit('onMicrophoneData', { data: base64ToBytes(pcm16Base64) })
    }
  })
  unsubInterrupt = subscribeHarmonyEvent('audioInterruption', ({ type }) => {
    emit('onAudioInterruption', { data: type === 'begin' ? 'began' : 'ended' })
  })
}

export function addExpoTwoWayAudioEventListener<K extends keyof EventMap>(
  eventName: K,
  listener: (event: EventMap[K]) => void
): { remove: () => void } {
  ensureBridgeAudioSubscriptions()
  let set = listeners.get(eventName)
  if (!set) {
    set = new Set()
    listeners.set(eventName, set)
  }
  const wrapped = listener as (event: unknown) => void
  set.add(wrapped)
  return {
    remove: () => {
      set?.delete(wrapped)
    }
  }
}

export async function requestMicrophonePermissionsAsync(): Promise<{
  granted: boolean
  canAskAgain: boolean
  status: 'granted' | 'denied'
}> {
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('audio.requestPermission', {}, 30_000)
    return {
      granted: res.granted,
      canAskAgain: res.canAskAgain,
      status: res.granted ? 'granted' : 'denied'
    }
  }
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((t) => t.stop())
      return { granted: true, canAskAgain: true, status: 'granted' }
    } catch {
      return { granted: false, canAskAgain: false, status: 'denied' }
    }
  }
  return { granted: false, canAskAgain: false, status: 'denied' }
}

export async function initialize(): Promise<boolean> {
  ensureBridgeAudioSubscriptions()
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('audio.initialize', { sampleRate: 16000, channels: 1 })
    return res.ok
  }
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      browserStream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true }
      })
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      browserAudioCtx = new AudioCtx({ sampleRate: 16000 })
      const source = browserAudioCtx.createMediaStreamSource(browserStream)
      browserProcessor = browserAudioCtx.createScriptProcessor(4096, 1, 1)
      browserProcessor.onaudioprocess = (event) => {
        if (!browserRecording) return
        const input = event.inputBuffer.getChannelData(0)
        const pcm16 = new Int16Array(input.length)
        for (let i = 0; i < input.length; i += 1) {
          const s = Math.max(-1, Math.min(1, input[i]!))
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
        }
        emit('onMicrophoneData', {
          data: new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength)
        })
      }
      source.connect(browserProcessor)
      browserProcessor.connect(browserAudioCtx.destination)
      return true
    } catch {
      return false
    }
  }
  return false
}

export function toggleRecording(recording: boolean): void {
  if (isRunningInHarmonyOS()) {
    void invokeHarmonyAsync('audio.setRecording', { recording }).catch(() => {})
    return
  }
  browserRecording = recording
}

export function tearDown(): void {
  browserRecording = false
  if (isRunningInHarmonyOS()) {
    void invokeHarmonyAsync('audio.tearDown', {}).catch(() => {})
    return
  }
  if (browserProcessor) {
    browserProcessor.disconnect()
    browserProcessor = null
  }
  if (browserAudioCtx) {
    void browserAudioCtx.close().catch(() => {})
    browserAudioCtx = null
  }
  if (browserStream) {
    browserStream.getTracks().forEach((t) => t.stop())
    browserStream = null
  }
}

export function speechFeed(_pcmBytes: Uint8Array): void {
  // Desktop transcription receives PCM over RPC; on-device speech is optional.
}

export function hasNativeSpeech(): boolean {
  return false
}

export async function speechAvailability(_locale: string): Promise<SpeechAvailabilityStatus> {
  return 'unsupported'
}

export async function speechStart(_locale: string): Promise<boolean> {
  return false
}

export async function speechFinish(): Promise<void> {}

export function speechCancel(): void {}

export async function speechDownload(_locale: string): Promise<boolean> {
  return false
}

export function __cleanupAudioShimForTests(): void {
  unsubChunk?.()
  unsubInterrupt?.()
  unsubChunk = null
  unsubInterrupt = null
  bridgeSubscribed = false
  listeners.clear()
}
