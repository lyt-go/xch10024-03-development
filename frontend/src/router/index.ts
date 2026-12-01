import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import PendingReviewView from '@/views/PendingReviewView.vue'
import VisitDetailView from '@/views/VisitDetailView.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/pending-review', name: 'pending-review', component: PendingReviewView },
    { path: '/visit-detail', name: 'visit-detail', component: VisitDetailView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
