<script setup>
// A room before anything about it is known: its name, player and controls as grey blocks,
// in the places the real ones take.
import SkeletonRows from './SkeletonRows.vue'
</script>

<template>
  <div class="room-skeleton">
    <div class="rs-blocks" aria-hidden="true">
      <span class="rs rs-name"></span>
      <span class="rs rs-player"></span>
      <span class="rs rs-controls"></span>
    </div>
    <SkeletonRows reload />
  </div>
</template>

<style scoped>
.rs-blocks { animation: ms-fade 0.2s 0.2s both; }
.rs { display: block; background: var(--ms-sunk); }
.rs-name { height: clamp(1.85rem, 4.1vw, 3.3rem); width: min(14rem, 50%); margin: 0.35rem 0 1.85rem; }
/* Same size as .mix-player on phones, and as its column beside the search on wide screens. */
.rs-player { aspect-ratio: 16 / 9; max-width: max(20rem, calc(68vh * 16 / 9)); }
.rs-controls { height: 2.5rem; width: 16rem; max-width: 100%; margin: 1rem 0 2.5rem; }
@media screen and (min-width: 1024px) { .room-skeleton { width: calc(66.66% - 1.5rem); } }
</style>
