import { createRouter, createWebHistory } from 'vue-router'

import DashboardView from '../views/DashboardView.vue'
import ChronicleView from '../views/ChronicleView.vue'
import ChronicleDetailView from '../views/ChronicleDetailView.vue'
import DocumentView from '../views/DocumentView.vue'
import ViolationsView from '../views/ViolationsView.vue'
import ComplaintView from '../views/ComplaintView.vue'
import SettingsView from '../views/SettingsView.vue'
import BackupView from '../views/BackupView.vue'

const routes = [
  { path: '/', name: 'Dashboard', component: DashboardView },
  { path: '/chronicle', name: 'Chronicle', component: ChronicleView },
  { path: '/chronicle/:id', name: 'ChronicleDetail', component: ChronicleDetailView },
  { path: '/documents', name: 'Documents', component: DocumentView },
  { path: '/insights', name: 'Insights', component: () => import('../views/InsightsView.vue') },
  { path: '/emails', name: 'Emails', component: () => import('../views/EmailView.vue') },
  { path: '/violations', name: 'Violations', component: ViolationsView },
  { path: '/complaints', name: 'Complaints', component: ComplaintView },
  { path: '/backups', name: 'Backups', component: BackupView },
  { path: '/settings', name: 'Settings', component: SettingsView },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

export default router
