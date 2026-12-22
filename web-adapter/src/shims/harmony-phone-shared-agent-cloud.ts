import {
  ConnectorShareHeldSchema,
  ConnectorShareHoldSchema,
  sharePath,
  type ConnectorShareHeld,
  type ConnectorShareHoldRequest
} from '@orca-upstream-connector-share-contract'
import type { z } from 'zod'
import { isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'
import { createHarmonyCloudFetch } from './harmony-mobile-feedback-post'

const REQUEST_TIMEOUT_MS = 15_000

export type PhoneSharedAgentCloudAnswer<T> =
  | { ok: true; value: T }
  | { ok: false; status: number | null }

async function call<T>(
  origin: string,
  credential: string,
  path: string,
  schema: z.ZodType<T>,
  body?: unknown,
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>
): Promise<PhoneSharedAgentCloudAnswer<T>> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS)
  const transportFetch =
    fetchImpl ?? (isRunningInHarmonyOS() ? createHarmonyCloudFetch(REQUEST_TIMEOUT_MS) : fetch)
  try {
    const response = await transportFetch(new URL(path, origin).toString(), {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${credential}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' })
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: abort.signal
    })
    if (!response.ok) {
      return { ok: false, status: response.status }
    }
    const value = schema.safeParse(await response.json())
    return value.success ? { ok: true, value: value.data } : { ok: false, status: null }
  } catch {
    return { ok: false, status: null }
  } finally {
    clearTimeout(timer)
  }
}

export function phoneSharedAgentCloud(
  agent: {
    connectorOrigin: string
    credential: string
    shareId: string
  },
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>
) {
  const path = sharePath(agent.shareId, 'messages')
  return {
    hold: (request: ConnectorShareHoldRequest) =>
      call(
        agent.connectorOrigin,
        agent.credential,
        path,
        ConnectorShareHoldSchema,
        request,
        fetchImpl
      ),
    held: (): Promise<PhoneSharedAgentCloudAnswer<ConnectorShareHeld>> =>
      call(
        agent.connectorOrigin,
        agent.credential,
        path,
        ConnectorShareHeldSchema,
        undefined,
        fetchImpl
      )
  }
}
