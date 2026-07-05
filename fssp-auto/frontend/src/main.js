import { createApp } from 'vue'
import { createPinia } from 'pinia'
import router from './router/index.js'
import App from './App.vue'
import { setErrorHandler } from './api.js'
import { useToast } from './composables/useToast.js'
import './style.css'

setErrorHandler((msg) => {
  useToast().toast(msg, 'error')
})

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.mount('#app')
