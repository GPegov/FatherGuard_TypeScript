import { defineStore } from 'pinia'
import { getComplaints, generateComplaint } from '../api.js'

export const useComplaintsStore = defineStore('complaints', {
  state: () => ({
    complaints: [],
    loading: false,
    currentResult: null,
    error: null,
  }),

  actions: {
    async loadAll() {
      this.loading = true
      try {
        const res = await getComplaints()
        this.complaints = res.data.complaints || []
      } catch (err) {
        this.error = err.message
      } finally {
        this.loading = false
      }
    },

    async generate(data) {
      this.loading = true
      this.currentResult = null
      this.error = null
      try {
        const res = await generateComplaint(data)
        this.currentResult = res.data
        return res.data
      } catch (err) {
        this.error = err.message
        return null
      } finally {
        this.loading = false
      }
    },
  },
})
