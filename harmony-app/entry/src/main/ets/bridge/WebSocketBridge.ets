import { url, util } from '@kit.ArkTS';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { webSocket } from '@kit.NetworkKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  OkPayload,
  WsChannelSink,
  WsConnectResultPayload,
  WsEventPayload
} from './BridgeTypes';

const TAG = 'OrcaWebSocketBridge';
const DOMAIN = 0x0000;
const MAX_CONCURRENT_SOCKETS = 16;
const MAX_HEADER_VALUE_LENGTH = 4096;
const MAX_SEND_QUEUE_LENGTH = 512;
const DEFAULT_PING_INTERVAL_SEC = 25;
const DEFAULT_PONG_TIMEOUT_SEC = 15;
const MAX_URL_LEN_LEGACY = 2048;
const MAX_URL_LEN_API26 = 8196;

interface WsOutboundFrame {
  text?: string;
  binary?: ArrayBuffer;
}

class ManagedWebSocket {
  readonly socketId: string;
  readonly ws: webSocket.WebSocket;
  opened: boolean = false;
  closing: boolean = false;
  closed: boolean = false;
  sending: boolean = false;
  sendQueue: Array<WsOutboundFrame> = [];

  constructor(socketId: string, ws: webSocket.WebSocket) {
    this.socketId = socketId;
    this.ws = ws;
  }
}

/**
 * Native `@kit.NetworkKit` WebSocket bridge that preserves HTTP Upgrade headers
 * (`authorization`, `x-orca-e2ee-hello`, etc.) so Relay connections authenticate and forward
 * `e2ee_hello` in a single WebSocket upgrade handshake instead of burning 1-2 extra RTTs.
 *
 * Once the `WebMessagePort` channel handshake completes, both inbound control/binary events and
 * outbound text/binary frames travel in strict FIFO order over the bidirectional `WebMessagePort`
 * with zero Base64 or `runJavaScript` overhead; before port readiness, frames seamlessly fall back
 * to `ws.send` / `wsEvent`.
 */
export class WebSocketBridge {
  private wsSink: WsChannelSink;
  private sockets: Map<string, ManagedWebSocket> = new Map();
  private base64Helper: util.Base64Helper = new util.Base64Helper();

  constructor(wsSink: WsChannelSink) {
    this.wsSink = wsSink;
  }

  private validateWsUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    const maxUrlLen = deviceInfo.sdkApiVersion >= 26 ? MAX_URL_LEN_API26 : MAX_URL_LEN_LEGACY;
    if (trimmed.length === 0 || trimmed.length > maxUrlLen) {
      throw new Error('Rejected invalid WebSocket URL length');
    }
    let parsed: url.URL;
    try {
      parsed = url.URL.parseURL(trimmed);
    } catch {
      throw new Error('Rejected malformed WebSocket URL');
    }
    if (
      parsed.protocol !== 'wss:' ||
      parsed.hostname.length === 0 ||
      parsed.username.length > 0 ||
      parsed.password.length > 0
    ) {
      throw new Error('Rejected disallowed WebSocket URL');
    }
    return trimmed;
  }

  private isAllowedUpgradeHeader(lowerName: string): boolean {
    if (
      lowerName === 'authorization' ||
      lowerName === 'origin' ||
      lowerName === 'user-agent' ||
      lowerName === 'sec-websocket-protocol'
    ) {
      return true;
    }
    return lowerName.startsWith('x-orca-');
  }

  private sanitizeHeaders(rawHeaders: Record<string, string> | undefined): Record<string, string> | undefined {
    if (!rawHeaders) {
      return undefined;
    }
    const out: Record<string, string> = {};
    let count = 0;
    const keys = Object.keys(rawHeaders);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const lower = key.toLowerCase();
      if (!this.isAllowedUpgradeHeader(lower)) {
        continue;
      }
      const val = rawHeaders[key];
      if (
        typeof val !== 'string' ||
        val.length === 0 ||
        val.length > MAX_HEADER_VALUE_LENGTH ||
        val.includes('\r') ||
        val.includes('\n')
      ) {
        continue;
      }
      out[key] = val;
      count += 1;
    }
    return count > 0 ? out : undefined;
  }

  private decodeBase64Exact(b64: string): ArrayBuffer {
    if (!b64 || b64.length === 0) {
      return new ArrayBuffer(0);
    }
    const bytes = this.base64Helper.decodeSync(b64);
    if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
      return bytes.buffer;
    }
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }

  private emitWsEvent(payload: WsEventPayload): void {
    this.wsSink.emitControl(JSON.stringify(payload));
  }

  private detachAndForget(entry: ManagedWebSocket): void {
    if (this.sockets.get(entry.socketId) === entry) {
      this.sockets.delete(entry.socketId);
    }
    entry.sendQueue = [];
    try {
      entry.ws.off('open');
      entry.ws.off('message');
      entry.ws.off('close');
      entry.ws.off('error');
    } catch {
      // Ignore cleanup errors on closed socket
    }
  }

  private finishClosed(entry: ManagedWebSocket, code: number, reason: string): void {
    if (entry.closed) {
      return;
    }
    entry.closed = true;
    this.detachAndForget(entry);
    this.emitWsEvent({
      socketId: entry.socketId,
      type: 'close',
      code: code,
      reason: reason
    });
  }

  async connect(
    socketId: string,
    rawUrl: string,
    rawHeaders?: Record<string, string>,
    pingIntervalSec?: number,
    pongTimeoutSec?: number
  ): Promise<WsConnectResultPayload> {
    if (!canIUse('SystemCapability.Communication.NetStack')) {
      return { ok: false, error: 'ws_unavailable: NetStack capability missing' };
    }
    if (!socketId || socketId.length === 0) {
      return { ok: false, error: 'Invalid socketId' };
    }
    if (this.sockets.has(socketId)) {
      this.close(socketId, 1000, 'replaced');
    }
    if (this.sockets.size >= MAX_CONCURRENT_SOCKETS) {
      return { ok: false, error: 'Too many concurrent native WebSocket connections' };
    }

    let validatedUrl: string;
    try {
      validatedUrl = this.validateWsUrl(rawUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `ws_url_rejected: ${msg}` };
    }

    const ws = webSocket.createWebSocket();
    const entry = new ManagedWebSocket(socketId, ws);
    this.sockets.set(socketId, entry);

    // Subscribe BEFORE calling connect() per NetworkKit contract.
    ws.on('open', (err: BusinessError, _value: Object) => {
      if (entry.closed || entry.closing) {
        return;
      }
      if (err) {
        this.emitWsEvent({
          socketId: entry.socketId,
          type: 'error',
          error: err.message || `open error ${err.code}`
        });
        this.finishClosed(entry, 1006, err.message || '');
        return;
      }
      entry.opened = true;
      this.emitWsEvent({
        socketId: entry.socketId,
        type: 'open'
      });
      this.drainSendQueue(entry);
    });

    ws.on('message', (err: BusinessError, value: string | ArrayBuffer) => {
      if (entry.closed || entry.closing) {
        return;
      }
      if (err) {
        this.emitWsEvent({
          socketId: entry.socketId,
          type: 'error',
          error: err.message || `message error ${err.code}`
        });
        return;
      }
      if (typeof value === 'string') {
        this.emitWsEvent({
          socketId: entry.socketId,
          type: 'message',
          text: value
        });
      } else if (value instanceof ArrayBuffer) {
        if (this.wsSink.emitBinary(entry.socketId, value)) {
          return;
        }
        try {
          const encoded =
            value.byteLength > 0
              ? this.base64Helper.encodeToStringSync(new Uint8Array(value))
              : '';
          this.emitWsEvent({
            socketId: entry.socketId,
            type: 'message',
            binaryBase64: encoded
          });
        } catch (encodeErr) {
          hilog.warn(
            DOMAIN,
            TAG,
            'Binary WS frame encode failed for %{public}s: %{public}s',
            entry.socketId,
            JSON.stringify(encodeErr)
          );
        }
      }
    });

    ws.on('close', (err: BusinessError, value: webSocket.CloseResult) => {
      const code = value && typeof value.code === 'number' ? value.code : 1006;
      const reason =
        value && typeof value.reason === 'string'
          ? value.reason
          : err && err.message
            ? err.message
            : '';
      this.finishClosed(entry, code, reason);
    });

    ws.on('error', (err: BusinessError) => {
      if (entry.closed) {
        return;
      }
      const message = err && err.message ? err.message : `ws error ${err ? err.code : -1}`;
      hilog.warn(DOMAIN, TAG, 'Native WS error on %{public}s: %{public}s', entry.socketId, message);
      this.emitWsEvent({
        socketId: entry.socketId,
        type: 'error',
        error: message
      });
    });

    const sanitizedHeaders = this.sanitizeHeaders(rawHeaders);
    const options: webSocket.WebSocketRequestOptions = {};
    if (sanitizedHeaders) {
      options.header = sanitizedHeaders;
    }
    if (deviceInfo.sdkApiVersion >= 21) {
      const safePing =
        typeof pingIntervalSec === 'number' && Number.isFinite(pingIntervalSec) && pingIntervalSec >= 0
          ? Math.min(30000, Math.round(pingIntervalSec))
          : DEFAULT_PING_INTERVAL_SEC;
      const safePong =
        typeof pongTimeoutSec === 'number' && Number.isFinite(pongTimeoutSec) && pongTimeoutSec >= 0
          ? Math.min(safePing, Math.round(pongTimeoutSec))
          : Math.min(safePing, DEFAULT_PONG_TIMEOUT_SEC);
      options.pingInterval = safePing;
      options.pongTimeout = safePong;
    }

    try {
      const started = await ws.connect(validatedUrl, options);
      if (!started) {
        this.finishClosed(entry, 1006, 'connect returned false');
        return { ok: false, error: 'connect returned false' };
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : JSON.stringify(err);
      hilog.warn(DOMAIN, TAG, 'Native WS connect failed for %{public}s: %{public}s', socketId, msg);
      if (!entry.closed) {
        this.emitWsEvent({
          socketId: entry.socketId,
          type: 'error',
          error: msg
        });
        this.finishClosed(entry, 1006, msg);
      }
      return { ok: false, error: msg };
    }
  }

  private drainSendQueue(entry: ManagedWebSocket): void {
    if (entry.sending || entry.closed || entry.closing || !entry.opened) {
      return;
    }
    const next = entry.sendQueue.shift();
    if (!next) {
      return;
    }
    entry.sending = true;
    const payload: string | ArrayBuffer =
      next.text !== undefined ? next.text : next.binary ?? new ArrayBuffer(0);
    try {
      entry.ws
        .send(payload)
        .then(() => {
          entry.sending = false;
          this.drainSendQueue(entry);
        })
        .catch((err: BusinessError) => {
          entry.sending = false;
          hilog.warn(
            DOMAIN,
            TAG,
            'Native WS send failed for %{public}s: %{public}s',
            entry.socketId,
            err && err.message ? err.message : String(err)
          );
          if (!entry.closed) {
            this.emitWsEvent({
              socketId: entry.socketId,
              type: 'error',
              error: err && err.message ? err.message : 'send failed'
            });
            this.drainSendQueue(entry);
          }
        });
    } catch (err) {
      entry.sending = false;
      const syncMsg = err instanceof Error ? err.message : String(err);
      hilog.warn(
        DOMAIN,
        TAG,
        'Native WS send threw synchronously for %{public}s: %{public}s',
        entry.socketId,
        syncMsg
      );
      if (!entry.closed) {
        this.emitWsEvent({
          socketId: entry.socketId,
          type: 'error',
          error: syncMsg
        });
        this.drainSendQueue(entry);
      }
    }
  }

  private enqueueFrame(socketId: string, frame: WsOutboundFrame): OkPayload {
    const entry = this.sockets.get(socketId);
    if (!entry || entry.closed || entry.closing) {
      return { ok: false, reason: 'not-open' };
    }
    if (entry.sendQueue.length >= MAX_SEND_QUEUE_LENGTH) {
      return { ok: false, reason: 'queue-full' };
    }
    entry.sendQueue.push(frame);
    this.drainSendQueue(entry);
    return { ok: true };
  }

  sendText(socketId: string, text: string): OkPayload {
    return this.enqueueFrame(socketId, { text: text });
  }

  sendBinary(socketId: string, data: ArrayBuffer): OkPayload {
    return this.enqueueFrame(socketId, { binary: data });
  }

  send(socketId: string, text?: string, binaryBase64?: string): OkPayload {
    if (typeof text === 'string') {
      return this.enqueueFrame(socketId, { text: text });
    }
    if (typeof binaryBase64 === 'string') {
      try {
        return this.enqueueFrame(socketId, { binary: this.decodeBase64Exact(binaryBase64) });
      } catch {
        return { ok: false, reason: 'invalid-base64' };
      }
    }
    return { ok: false, reason: 'empty-frame' };
  }

  close(socketId: string, code?: number, reason?: string): OkPayload {
    const entry = this.sockets.get(socketId);
    if (!entry || entry.closed) {
      return { ok: true };
    }
    entry.closing = true;
    entry.sendQueue = [];
    const closeOpts: webSocket.WebSocketCloseOptions = {
      code: typeof code === 'number' && code >= 1000 && code <= 1015 ? Math.round(code) : 1000,
      reason: typeof reason === 'string' && reason.length > 0 ? reason : 'CLOSE_NORMAL'
    };
    entry.ws
      .close(closeOpts)
      .then(() => {
        this.finishClosed(entry, closeOpts.code ?? 1000, closeOpts.reason ?? '');
      })
      .catch(() => {
        this.finishClosed(entry, closeOpts.code ?? 1000, closeOpts.reason ?? '');
      });
    return { ok: true };
  }

  closeAll(): void {
    const entries: Array<ManagedWebSocket> = [];
    this.sockets.forEach((entry: ManagedWebSocket) => {
      entries.push(entry);
    });
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      entry.closing = true;
      entry.closed = true;
      this.detachAndForget(entry);
      try {
        entry.ws.close({ code: 1001, reason: 'going away' }).catch(() => {});
      } catch {
        // Ignore teardown errors
      }
    }
  }
}
