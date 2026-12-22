import type { RequireContext } from 'expo-router/build/types'

// Replaced at build time by scripts/build-harmony-web.mjs with the full Orca Mobile route table.
const routeContext: RequireContext = Object.assign(
  (id: string): never => {
    throw new Error(`[orca-harmony-web] route manifest was not generated: ${id}`)
  },
  {
    keys: (): string[] => [],
    resolve: (id: string): string => {
      throw new Error(`[orca-harmony-web] cannot resolve route: ${id}`)
    },
    id: 'orca-harmony-web-routes'
  }
)

export default routeContext
