import { useEffect, useState } from 'react'
import { getHarmonyInitialState, subscribeHarmonyEvent } from '../bridge/harmony-bridge-client'
import type { HarmonyLocaleEntry } from '../bridge/harmony-bridge-protocol'

export interface Locale {
  languageTag: string
  languageCode: string | null
  languageScriptCode: string | null
  regionCode: string | null
  textDirection: 'ltr' | 'rtl' | null
  digitGroupingSeparator: string | null
  decimalSeparator: string | null
  measurementSystem: 'metric' | 'us' | 'uk' | null
  currencyCode: string | null
  currencySymbol: string | null
  temperatureUnit: 'celsius' | 'fahrenheit' | null
}

function normalizeLocale(entry: HarmonyLocaleEntry): Locale {
  return {
    languageTag: entry.languageTag || 'en-US',
    languageCode: entry.languageCode || 'en',
    languageScriptCode: entry.scriptCode ?? null,
    regionCode: entry.regionCode ?? null,
    textDirection: entry.textDirection ?? 'ltr',
    digitGroupingSeparator: ',',
    decimalSeparator: '.',
    measurementSystem: 'metric',
    currencyCode: null,
    currencySymbol: null,
    temperatureUnit: 'celsius'
  }
}

let currentLocales: Locale[] | null = null

export function getLocales(): Locale[] {
  if (currentLocales && currentLocales.length > 0) {
    return currentLocales
  }
  const initial = getHarmonyInitialState().locales
  if (initial.length > 0) {
    currentLocales = initial.map(normalizeLocale)
    return currentLocales
  }
  return [
    normalizeLocale({
      languageTag: 'en-US',
      languageCode: 'en',
      regionCode: 'US',
      textDirection: 'ltr'
    })
  ]
}

export function useLocales(): Locale[] {
  const [locales, setLocales] = useState<Locale[]>(() => getLocales())
  useEffect(() => {
    return subscribeHarmonyEvent('localeChange', ({ locales: next }) => {
      if (next.length > 0) {
        currentLocales = next.map(normalizeLocale)
        setLocales(currentLocales)
      }
    })
  }, [])
  return locales
}
