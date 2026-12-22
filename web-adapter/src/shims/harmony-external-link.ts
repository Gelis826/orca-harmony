import * as Linking from './expo-linking'

export function canOpenExternalLink(url: string): boolean {
  return Boolean(url && /^(https?|mailto|orca):/i.test(url.trim()))
}

export async function openExternalLink(url: string): Promise<boolean> {
  if (!canOpenExternalLink(url)) {
    return false
  }
  try {
    return await Linking.openURL(url)
  } catch (error) {
    console.warn('[harmony] could not open external URL', { url }, error)
    return false
  }
}
