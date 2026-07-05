import { defineStore } from 'pinia'
import { getViolations, checkViolations } from '../api.js'
import { retryApi } from '../composables/retryApi.js'

export const useViolationsStore = defineStore('violations', {
  state: () => ({
    violations: [],
    loading: false,
    error: null,
  }),

  actions: {
    async loadAll() {
      this.loading = true
      try {
        const res = await retryApi(() => getViolations(), 3, 600)
        this.violations = res.data.violations || []
      } catch (err) {
        this.error = err.message
      } finally {
        this.loading = false
      }
    },

    async checkEntry(entryId) {
      try {
        const res = await checkViolations(entryId)
        if (res.data.violations) {
          this.violations.push(...res.data.violations)
        }
        return res.data.violations || []
      } catch (err) {
        this.error = err.message
        return []
      }
    }
  },

  getters: {
    unresolvedViolations(state) {
      return state.violations.filter(v => v.status !== 'resolved')
    },
    bySeverity(state) {
      return (severity) => state.violations.filter(v => v.severity === severity)
    }
  },
})
