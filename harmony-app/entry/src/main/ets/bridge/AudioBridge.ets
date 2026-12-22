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

/**
 * Captures 16 kHz mono 16-bit PCM microphone audio via HarmonyOS AudioKit (`AudioCapturer`)
 * and streams base64 chunks to the Web adapter for Orca voice dictation.
 */
export class AudioBridge {
  private context: common.UIAbilityContext;
  private emitEvent: BridgeEventEmitter;
  private capturer: audio.AudioCapturer | null = null;
  private isRecording: boolean = false;
  private base64Helper: util.Base64Helper = new util.Base64Helper();

  constructor(context: common.UIAbilityContext, emitEvent: BridgeEventEmitter) {
    this.context = context;
    this.emitEvent = emitEvent;
  }

  async requestPermission(): Promise<PermissionResultPayload> {
    try {
      const atManager = abilityAccessCtrl.createAtManager();
      const permissions: Array<Permissions> = ['ohos.permission.MICROPHONE'];
      const result = await atManager.requestPermissionsFromUser(this.context, permissions);
      const granted =
        result.authResults.length > 0 &&
        result.authResults[0] === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
      return {
        granted: granted,
        canAskAgain: !granted
      };
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Microphone permission request failed: %{public}s', JSON.stringify(err));
      return { granted: false, canAskAgain: false };
    }
  }

  async initialize(sampleRate: number, channels: number): Promise<OkPayload> {
    await this.tearDown();
    try {
      const streamInfo: audio.AudioStreamInfo = {
        samplingRate:
          sampleRate === 16000
            ? audio.AudioSamplingRate.SAMPLE_RATE_16000
            : audio.AudioSamplingRate.SAMPLE_RATE_16000,
        channels:
          channels === 2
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
        try {
          const encoded = this.base64Helper.encodeToStringSync(new Uint8Array(buffer));
          const payload: AudioChunkPayload = { pcm16Base64: encoded };
          this.emitEvent('audioChunk', JSON.stringify(payload));
        } catch {
          // Drop malformed frame rather than breaking capture stream
        }
      });
      capturer.on('audioInterrupt', (interruptEvent: audio.InterruptEvent) => {
        const isBegin = interruptEvent.eventType === audio.InterruptType.INTERRUPT_TYPE_BEGIN;
        const payload: AudioInterruptionPayload = {
          type: isBegin ? 'begin' : 'end',
          shouldResume: !isBegin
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
