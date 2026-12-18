<script setup>
// A small animated green "sound bars" mark for a song that is playing now.
import { t } from '../lib/i18n.js'
defineProps({ label: { type: String, default: '' } }) // '' = "Playing now" in the chosen language
</script>

<template>
  <span class="playing-bars" role="img" :aria-label="label || t('np.playingNow')" :title="label || t('np.playingNow')">
    <span></span><span></span><span></span><span></span>
  </span>
</template>

<style scoped>
.playing-bars {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  width: 14px;
  height: 12px;
  vertical-align: baseline;
}
.playing-bars span {
  flex: 1;
  height: 100%;
  border-radius: 1px;
  background: var(--bulma-success, #48c78e);
  transform-origin: bottom;
  animation: playing-bounce 0.9s ease-in-out infinite;
}
.playing-bars span:nth-child(2) { animation-delay: -0.45s; animation-duration: 0.8s; }
.playing-bars span:nth-child(3) { animation-delay: -0.2s; animation-duration: 1.05s; }
.playing-bars span:nth-child(4) { animation-delay: -0.65s; animation-duration: 0.95s; }
@keyframes playing-bounce {
  0%, 100% { transform: scaleY(0.25); }
  50% { transform: scaleY(1); }
}
/* People who ask for less motion get still bars. */
@media (prefers-reduced-motion: reduce) {
  .playing-bars span { animation: none; transform: scaleY(0.7); }
  .playing-bars span:nth-child(2) { transform: scaleY(1); }
  .playing-bars span:nth-child(3) { transform: scaleY(0.5); }
}
</style>
