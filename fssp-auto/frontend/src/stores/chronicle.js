import { defineStore } from 'pinia'
import { getChronicle, getEntries, getStatistics, addEntry, updateEntry, getEntry, deleteEntry } from '../api.js'
import { retryApi } from '../composables/retryApi.js'

export const useChronicleStore = defineStore('chronicle', {
  state: () => ({
    meta: null,
    applicant: null,
    entries: [],
    statistics: {},
    loading: false,
    error: null,
  }),

  actions: {
    async loadAll() {
      this.loading = true
      this.error = null
      try {
        const res = await retryApi(() => getChronicle(), 3, 600)
        this.meta = res.data.meta
        this.applicant = res.data.applicant
        this.entries = res.data.entries.sort((a, b) => b.date.localeCompare(a.date))
        await this.loadStatistics()
      } catch (err) {
        this.error = err.message
      } finally {
        this.loading = false
      }
    },

    async loadStatistics() {
      try {
        const res = await getStatistics()
        this.statistics = res.data
      } catch {
        // ignore
      }
    },

    async addEntry(entry) {
      const res = await addEntry(entry)
      this.entries.push(res.data)
      this.entries.sort((a, b) => b.date.localeCompare(a.date))
      await this.loadStatistics()
      return res.data
    },

    async removeEntry(id) {
      await deleteEntry(id)
      this.entries = this.entries.filter(e => e.id !== id)
      await this.loadStatistics()
    },

    async updateEntry(id, data) {
      const res = await updateEntry(id, data)
      const idx = this.entries.findIndex(e => e.id === id)
      if (idx !== -1) this.entries[idx] = res.data
      return res.data
    },

    getEntryById(id) {
      return this.entries.find(e => e.id === id) || null
    },

    getEntriesByYear(year) {
      return this.entries.filter(e => e.date?.startsWith(String(year)))
    },

    getEntriesByType(type) {
      return this.entries.filter(e => e.type === type)
    },

    getFiltered({ type, direction, from, officer, tag, year, search }) {
      let result = [...this.entries]
      if (type) result = result.filter(e => e.type === type)
      if (direction) result = result.filter(e => e.direction === direction)
      if (from) result = result.filter(e => e.from?.toLowerCase().includes(from.toLowerCase()))
      if (officer) result = result.filter(e => e.officer?.toLowerCase().includes(officer.toLowerCase()))
      if (tag) result = result.filter(e => e.tags?.includes(tag))
      if (year) result = result.filter(e => e.date?.startsWith(String(year)))
      if (search) {
        const q = search.toLowerCase()
        result = result.filter(e =>
          e.summary?.toLowerCase().includes(q) ||
          e.topic?.toLowerCase().includes(q) ||
          e.from?.toLowerCase().includes(q) ||
          e.officer?.toLowerCase().includes(q)
        )
      }
      return result
    }
  },

  getters: {
    yearGroups(state) {
      const groups = {}
      for (const entry of state.entries) {
        const year = entry.date?.slice(0, 4)
        if (!year) continue
        if (!groups[year]) groups[year] = []
        groups[year].push(entry)
      }
      return Object.keys(groups).sort().map(year => ({
        year,
        entries: groups[year],
      }))
    },

    latestEntries(state) {
      return [...state.entries].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10)
    }
  },
})
