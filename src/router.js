import { createRouter, createWebHistory } from 'vue-router'
import HomeView from './views/HomeView.vue'
import MixView from './views/MixView.vue'
import MeView from './views/MeView.vue'
import DiscoverView from './views/DiscoverView.vue'
import NotFoundView from './views/NotFoundView.vue'
import UserFavoritesView from './views/UserFavoritesView.vue'

export const routes = [
  { path: '/', name: 'home', component: HomeView },
  { path: '/g/:slug', name: 'mix', component: MixView },
  // The old separate player screen: the mix page plays the music now.
  { path: '/g/:slug/speaker', redirect: (to) => `/g/${to.params.slug}` },
  // History lives on the mix page now (beside the video, or its tab on phones).
  { path: '/g/:slug/history', redirect: (to) => `/g/${to.params.slug}` },
  { path: '/me', name: 'me', component: MeView },
  { path: '/discover', name: 'discover', component: DiscoverView },
  { path: '/u/:uid', name: 'user-favorites', component: UserFavoritesView },
  { path: '/:rest(.*)*', name: 'not-found', component: NotFoundView },
]

const PAGE_LEAVE_MS = 130

export default createRouter({
  history: createWebHistory(),
  routes,
  // A new page starts at its top; Back returns to where you were.
  // It waits for the old page to fade out (--ms-t-fast), or that page would jump first.
  scrollBehavior: async (to, from, saved) => {
    if (!saved && to.path === from.path) return undefined
    if (from.matched.length) await new Promise((done) => setTimeout(done, PAGE_LEAVE_MS))
    return saved ?? { top: 0 }
  },
})
