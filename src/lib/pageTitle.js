// The browser tab's title. Every page calls this once; it follows the language
// and, in a room, the song that's playing.
import { watchEffect } from 'vue'

export function usePageTitle(getText = () => '') {
  watchEffect(() => {
    const text = getText()
    document.title = text ? `${text} · Music Space` : 'Music Space'
  })
}
