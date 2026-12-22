import { abilityAccessCtrl, common, Permissions } from '@kit.AbilityKit';
import { audio } from '@kit.AudioKit';
import { util } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  AudioChunkPayload,
  AudioInterruptionPayload,
  BridgeEventEmitter,
  OkPayload,
  PermissionResultPayload
} from './BridgeTypes';

const TAG = 'OrcaAudioBridge';
const DOMAIN = 0x0000;
const PCM_BATCH_TARGET_MS = 120;

/**
 * Captures PCM microphone audio via HarmonyOS AudioKit (`AudioCapturer`)
 * and streams batched base64 chunks (~120 ms) to the Web adapter for Orca voice dictation.
 */
export class AudioBridge {
  private context: common.UIAbilityContext;
  private emitEvent: BridgeEventEmitter;
  private capturer: audio.AudioCapturer | null = null;
  private isRecording: boolean = false;
  private base64Helper: util.Base64Helper = new util.Base64Helper();
  private pcmChunks: Array<Uint8Array> = [];
  private pcmBufferedBytes: number = 0;
  private pcmBatchTargetBytes: number = 3840;

  constructor(context: common.UIAbilityContext, emitEvent: BridgeEventEmitter) {
    this.context = context;
    this.emitEvent = emitEvent;
  }

  private resolveSamplingRate(sampleRate: number): audio.AudioSamplingRate {
    if (sampleRate === 8000) {
      return audio.AudioSamplingRate.SAMPLE_RATE_8000;
    }
    if (sampleRate === 11025) {
      return audio.AudioSamplingRate.SAMPLE_RATE_11025;
    }
    if (sampleRate === 12000) {
      return audio.AudioSamplingRate.SAMPLE_RATE_12000;
    }
    if (sampleRate === 22050) {
      return audio.AudioSamplingRate.SAMPLE_RATE_22050;
    }
    if (sampleRate === 24000) {
      return audio.AudioSamplingRate.SAMPLE_RATE_24000;
    }
    if (sampleRate === 32000) {
      return audio.AudioSamplingRate.SAMPLE_RATE_32000;
    }
    if (sampleRate === 44100) {
      return audio.AudioSamplingRate.SAMPLE_RATE_44100;
    }
    if (sampleRate === 48000) {
      return audio.AudioSamplingRate.SAMPLE_RATE_48000;
    }
    return audio.AudioSamplingRate.SAMPLE_RATE_16000;
  }

  private flushPcmBuffer(): void {
    if (this.pcmBufferedBytes <= 0 || this.pcmChunks.length === 0) {
      this.pcmChunks = [];
      this.pcmBufferedBytes = 0;
      return;
    }
    const merged = new Uint8Array(this.pcmBufferedBytes);
    let offset = 0;
    for (let i = 0; i < this.pcmChunks.length; i++) {
      const part = this.pcmChunks[i];
      merged.set(part, offset);
      offset += part.byteLength;
    }
    this.pcmChunks = [];
    this.pcmBufferedBytes = 0;
    try {
      const encoded = this.base64Helper.encodeToStringSync(merged);
      const payload: AudioChunkPayload = { pcm16Base64: encoded };
      this.emitEvent('audioChunk', JSON.stringify(payload));
    } catch {
      // Drop malformed frame rather than breaking capture stream
    }
  }

  async requestPermission(): Promise<PermissionResultPayload> {
    try {
      const atManager = abilityAccessCtrl.createAtManager();
      const permissions: Array<Permissions> = ['ohos.permission.MICROPHONE'];
      const result = await atManager.requestPermissionsFromUser(this.context, permissions);
      const granted =
        result.authResults.length > 0 &&
        result.authResults[0] === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
      const dialogShown =
        result.dialogShownResults !== undefined &&
        result.dialogShownResults.length > 0 &&
        result.dialogShownResults[0] === true;
      // When denied and the system did not show a prompt (dialogShown === false), the user
      // permanently refused earlier and must enable Microphone in system App Settings.
      return {
        granted: granted,
        canAskAgain: !granted && dialogShown
      };
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Microphone permission request failed: %{public}s', JSON.stringify(err));
      return { granted: false, canAskAgain: false };
    }
  }

  async initialize(sampleRate: number, channels: number): Promise<OkPayload> {
    await this.tearDown();
    try {
      const resolvedRate = this.resolveSamplingRate(sampleRate);
      const effectiveChannels = channels === 2 ? 2 : 1;
      // 16-bit PCM = 2 bytes per sample per channel; target ~120ms per JSBridge batch.
      this.pcmBatchTargetBytes = Math.max(
        1024,
        Math.round((Number(resolvedRate) * effectiveChannels * 2 * PCM_BATCH_TARGET_MS) / 1000)
      );
      this.pcmChunks = [];
      this.pcmBufferedBytes = 0;
      const streamInfo: audio.AudioStreamInfo = {
        samplingRate: resolvedRate,
        channels:
          effectiveChannels === 2
            ? audio.AudioChannel.CHANNEL_2
            : audio.AudioChannel.CHANNEL_1,
        sampleFormat: audio.AudioSampleFormat.SAMPLE_FORMAT_S16LE,
        encodingType: audio.AudioEncodingType.ENCODING_TYPE_RAW
      };
      const capturerInfo: audio.AudioCapturerInfo = {
        source: audio.SourceType.SOURCE_TYPE_VOICE_RECOGNITION,
        capturerFlags: 0
      };
      const options: audio.AudioCapturerOptions = {
        streamInfo: streamInfo,
        capturerInfo: capturerInfo
      };
      const capturer = await audio.createAudioCapturer(options);
      capturer.on('readData', (buffer: ArrayBuffer) => {
        if (!this.isRecording || buffer.byteLength === 0) {
          return;
        }
        const copy = new Uint8Array(buffer.byteLength);
        copy.set(new Uint8Array(buffer));
        this.pcmChunks.push(copy);
        this.pcmBufferedBytes += copy.byteLength;
        if (this.pcmBufferedBytes >= this.pcmBatchTargetBytes) {
          this.flushPcmBuffer();
        }
      });
      capturer.on('audioInterrupt', (interruptEvent: audio.InterruptEvent) => {
        const isBegin = interruptEvent.eventType === audio.InterruptType.INTERRUPT_TYPE_BEGIN;
        const hint = interruptEvent.hintType;
        if (isBegin) {
          if (
            hint === audio.InterruptHint.INTERRUPT_HINT_DUCK ||
            hint === audio.InterruptHint.INTERRUPT_HINT_UNDUCK
          ) {
            return;
          }
          const wasRecording = this.isRecording;
          this.isRecording = false;
          this.flushPcmBuffer();
          if (wasRecording && this.capturer && this.capturer.state === audio.AudioState.STATE_RUNNING) {
            this.capturer.stop().catch(() => {});
          }
          const payload: AudioInterruptionPayload = {
            type: 'begin',
            shouldResume: false
          };
          this.emitEvent('audioInterruption', JSON.stringify(payload));
          return;
        }
        const payload: AudioInterruptionPayload = {
          type: 'end',
          shouldResume: hint === audio.InterruptHint.INTERRUPT_HINT_RESUME
        };
        this.emitEvent('audioInterruption', JSON.stringify(payload));
      });
      this.capturer = capturer;
      return { ok: true };
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'createAudioCapturer failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'audio-init-failed' };
    }
  }

  async setRecording(recording: boolean): Promise<OkPayload> {
    if (!this.capturer) {
      return { ok: false, reason: 'not-initialized' };
    }
    try {
      this.isRecording = recording;
      if (recording) {
        if (this.capturer.state !== audio.AudioState.STATE_RUNNING) {
          await this.capturer.start();
        }
      } else {
        if (this.capturer.state === audio.AudioState.STATE_RUNNING) {
          await this.capturer.stop();
        }
        this.flushPcmBuffer();
      }
      return { ok: true };
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'setRecording(%{public}s) failed: %{public}s', String(recording), JSON.stringify(err));
      return { ok: false, reason: 'recording-toggle-failed' };
    }
  }

  stopRecordingOnBackground(): void {
    if (!this.isRecording) {
      return;
    }
    hilog.info(DOMAIN, TAG, 'Stopping active microphone capture on background transition');
    const payload: AudioInterruptionPayload = {
      type: 'begin',
      shouldResume: false
    };
    this.emitEvent('audioInterruption', JSON.stringify(payload));
    this.setRecording(false).catch(() => {});
  }

  async tearDown(): Promise<OkPayload> {
    this.isRecording = false;
    this.pcmChunks = [];
    this.pcmBufferedBytes = 0;
    const cap = this.capturer;
    this.capturer = null;
    if (!cap) {
      return { ok: true };
    }
    try {
      if (cap.state === audio.AudioState.STATE_RUNNING) {
        await cap.stop();
      }
      await cap.release();
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'tearDown warning: %{public}s', JSON.stringify(err));
    }
    return { ok: true };
  }
}
