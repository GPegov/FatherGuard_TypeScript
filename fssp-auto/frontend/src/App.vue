<template>
  <div class="app-shell">
    <nav class="nav">
      <router-link to="/" class="nav-brand">FatherGuard</router-link>
      <button class="nav-toggle" @click="menuOpen = !menuOpen" aria-label="Меню">
        <span class="bar"></span>
        <span class="bar"></span>
        <span class="bar"></span>
      </button>
      <div class="nav-links" :class="{ open: menuOpen }">
        <router-link to="/" class="nav-link" :class="{ active: $route.path === '/' }" @click="menuOpen = false">Дашборд</router-link>
        <router-link to="/chronicle" class="nav-link" :class="{ active: $route.path === '/chronicle' }" @click="menuOpen = false">Хронология</router-link>
        <router-link to="/documents" class="nav-link" :class="{ active: $route.path === '/documents' }" @click="menuOpen = false">+ Документ</router-link>
        <router-link to="/insights" class="nav-link" :class="{ active: $route.path === '/insights' }" @click="menuOpen = false">Граф</router-link>
        <router-link to="/complaints" class="nav-link" :class="{ active: $route.path === '/complaints' }" @click="menuOpen = false">Жалобы</router-link>
        <router-link to="/emails" class="nav-link" :class="{ active: $route.path === '/emails' }" @click="menuOpen = false">Почта</router-link>
        <router-link to="/backups" class="nav-link" :class="{ active: $route.path === '/backups' }" @click="menuOpen = false">Бэкапы</router-link>
        <router-link to="/settings" class="nav-link" :class="{ active: $route.path === '/settings' }" @click="menuOpen = false">Настройки</router-link>
      </div>
    </nav>
    <main class="main">
      <router-view />
      <div class="nav-spacer"></div>
    </main>
    <ToastContainer />
    <BottomNav />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import ToastContainer from './components/ToastContainer.vue'
import BottomNav from './components/BottomNav.vue'

const menuOpen = ref(false)
</script>

<style scoped>
.app-shell { min-height: 100vh; display: flex; flex-direction: column; }
.main { flex: 1; width: 100%; max-width: 1200px; margin: 0 auto; padding: 0 0.5rem; }

.nav {
  background: #11111b;
  border-bottom: 1px solid var(--border);
  padding: 0.6rem 1rem;
  display: flex;
  align-items: center;
  gap: 1rem;
  position: sticky;
  top: 0;
  z-index: 100;
}
.nav-brand { color: var(--blue); font-weight: 700; font-size: 1.1rem; text-decoration: none; white-space: nowrap; }
.nav-links { display: flex; gap: 0.25rem; flex-wrap: wrap; }
.nav-link {
  color: var(--text2); text-decoration: none; padding: 0.4rem 0.75rem;
  border-radius: 6px; font-size: 0.85rem; font-weight: 500; white-space: nowrap;
}
.nav-link:hover { background: var(--surface); color: var(--text); }
.nav-link.active { background: var(--surface); color: var(--blue); }

.nav-toggle { display: none; background: none; border: none; cursor: pointer; padding: 0.25rem; flex-direction: column; gap: 4px; }
.bar { display: block; width: 22px; height: 2px; background: var(--text2); border-radius: 2px; }

.nav-spacer { display: none; }

@media (max-width: 768px) {
  .nav { flex-wrap: wrap; }
  .nav-toggle { display: flex; margin-left: auto; }
  .nav-links {
    display: none; width: 100%; flex-direction: column; gap: 0;
    padding-top: 0.5rem; border-top: 1px solid var(--border); margin-top: 0.25rem;
  }
  .nav-links.open { display: flex; }
  .nav-link { padding: 0.6rem 0.5rem; border-radius: 4px; }
  .main { padding: 0 0.25rem; }
  .nav-spacer { display: block; height: 56px; }
}
</style>
