<template>
  <div class="insights">
    <h1>Граф связей жалоб и ответов</h1>

    <div v-if="loading" class="loading">Загрузка данных...</div>
    <div v-else-if="error" class="error">{{ error }}</div>
    <div v-if="relinkMessage" class="relink-msg">{{ relinkMessage }}</div>
    <template v-if="!loading && !error">
      <div class="toolbar">
        <button class="btn btn-small" @click="doRelink" :disabled="relinking">{{ relinking ? 'Установка связей...' : 'Установить связи' }}</button>
      </div>
      <section class="section">
        <h2>Хронология</h2>
        <div class="graph-legend">
          <span class="legend-item"><span class="legend-dot dot-complaint-answered"></span> Жалобы с ответом</span>
          <span class="legend-item"><span class="legend-dot dot-complaint-unanswered"></span> Жалобы без ответа</span>
          <span class="legend-item"><span class="legend-dot dot-response"></span> Ответы / постановления</span>
          <span class="legend-item"><span class="legend-dot dot-other"></span> Сопроводительные и прочее</span>
          <span class="legend-item"><span class="legend-line"></span> Жалоба → ответ</span>
        </div>
        <div class="graph-wrap" ref="graphWrap">
          <svg :viewBox="`0 0 900 ${svgH}`" class="graph-svg" v-memo="[svgH, raw]">
            <rect x="0" y="0" width="900" :height="svgH" fill="#1e1e2e" />
            <line x1="450" y1="20" :x2="450" :y2="svgH - 20" class="center-line" />
            <text v-for="m in yearMarks" :key="m.year" :x="450" :y="m.y" class="year-label" text-anchor="middle">{{ m.year }}</text>
            <path v-for="(edge, i) in computedEdges" :key="'e' + i"
              :d="edgePath(edge)" class="graph-edge" />
            <g v-for="node in positionedNodes" :key="node.id"
              :transform="`translate(${node.x}, ${node.y})`"
            >
              <g class="node-g"
                @mouseenter="onNodeHover($event, node)"
                @mouseleave="onNodeLeave"
                @click="goTo(node)"
              >
                <circle v-if="node.isComplaint && !node.hasResponse"
                  :r="node.r" class="node node-complaint node-unanswered"
                />
                <circle v-else :r="node.r" :class="['node', 'node-' + node.type]" />
              </g>
            </g>
          </svg>
          <div v-if="tooltip.show" class="tt" :style="ttStyle">
            <div class="tt-date">{{ tooltip.date }}</div>
            <div class="tt-type">{{ typeLabel(tooltip.type) }} · {{ tooltip.direction === 'outgoing' ? 'исх.' : 'вх.' }}</div>
            <div class="tt-topic">{{ tooltip.topic }}</div>
            <div class="tt-from">{{ tooltip.from }}</div>
            <div class="tt-status" v-if="tooltip.isComplaint">
              <span v-if="tooltip.hasResponse" class="status-ok">✓ есть ответ</span>
              <span v-else class="status-missing">✗ нет ответа</span>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { getGraphData, relinkResponses } from '../api.js'

const router = useRouter()

const loading = ref(true)
const error = ref(null)
const raw = ref(null)
const graphWrap = ref(null)

const tooltip = ref({ show: false, x: 0, y: 0 })
const relinking = ref(false)
const relinkMessage = ref('')
const ttStyle = computed(() => ({
  left: tooltip.value.x + 'px',
  top: tooltip.value.y + 'px',
}))

function typeLabel(t) {
  const map = { response: 'Ответ', complaint: 'Жалоба', cover_letter: 'Сопроводительное', payment: 'Платёж', decision: 'Постановление', execution_action: 'Исп. действие' }
  return map[t] || t
}

function formatDate(d) {
  if (!d) return ''
  const [y, m, day] = d.split('-')
  return `${day}.${m}.${y}`
}

onMounted(async () => {
  try {
    const res = await getGraphData()
    raw.value = res.data
  } catch (e) {
    error.value = 'Ошибка загрузки данных'
  } finally {
    loading.value = false
  }
})

const svgH = computed(() => {
  if (!raw.value) return 600
  const dates = [...new Set(raw.value.nodes.map(n => n.date).filter(Boolean))].length
  return Math.max(800, dates * 70 + 80)
})

const yearMarks = computed(() => {
  if (!positionedNodes.value.length) return []
  const byYear = {}
  for (const n of positionedNodes.value) {
    const y = n.date?.slice(0, 4)
    if (!y) continue
    if (!byYear[y]) byYear[y] = { year: y, ySum: 0, count: 0 }
    byYear[y].ySum += n.y
    byYear[y].count++
  }
  return Object.values(byYear).map(g => ({ year: g.year, y: Math.round(g.ySum / g.count) }))
})

const positionedNodes = computed(() => {
  if (!raw.value) return []
  const sorted = [...raw.value.nodes].sort((a, b) => b.date.localeCompare(a.date))
  const pad = 40

  const dateOrder = [...new Set(sorted.map(n => n.date).filter(Boolean))].sort().reverse()
  const dateCount = dateOrder.length
  const dateStep = dateCount > 1 ? (svgH.value - pad * 2) / (dateCount - 1) : 0
  const dateY = {}
  dateOrder.forEach((d, i) => { dateY[d] = pad + i * dateStep })

  const sideCounts = {}
  for (const n of sorted) {
    const side = n.type === 'complaint' && n.direction === 'outgoing' ? 'L' : 'R'
    const key = n.date + ':' + side
    sideCounts[key] = (sideCounts[key] || 0) + 1
  }

  const posCounts = {}
  return sorted.map((n) => {
    const isComplaint = n.type === 'complaint' && n.direction === 'outgoing'
    const isImportant = (n.type === 'response' || n.type === 'decision') && n.direction === 'incoming'
    const side = isComplaint ? 'L' : 'R'
    const key = n.date + ':' + side
    const idx = (posCounts[key] = (posCounts[key] || 0) + 1)
    const total = sideCounts[key]

    const baseX = isComplaint ? 180 : 520
    const x = baseX + (idx - 1) * 24

    let r = 8
    if (isComplaint) r = 14
    else if (isImportant) r = 10

    return { ...n, x, y: dateY[n.date] || pad, r, isComplaint }
  })
})

const nodeMap = computed(() => {
  const map = {}
  if (positionedNodes.value) {
    for (const n of positionedNodes.value) {
      map[n.id] = n
    }
  }
  return map
})

const computedEdges = computed(() => {
  if (!raw.value) return []
  const nm = nodeMap.value
  return raw.value.edges.filter(e => nm[e.source] && nm[e.target])
    .sort((a, b) => {
      const ya = nm[a.source].y
      const yb = nm[b.source].y
      return ya - yb
    })
})

function edgePath(edge) {
  const s = nodeMap.value[edge.source]
  const t = nodeMap.value[edge.target]
  if (!s || !t) return ''
  const x1 = s.x, y1 = s.y
  const x2 = t.x, y2 = t.y
  const cx1 = x1 + 60
  const cy1 = y1
  const cx2 = x2 - 60
  const cy2 = y2
  return `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`
}

function goTo(node) {
  router.push(`/chronicle/${node.id}`)
}

async function doRelink() {
  relinking.value = true
  relinkMessage.value = ''
  try {
    const res = await relinkResponses()
    relinkMessage.value = `Перелинковано: ${res.data.linksCreated} связей, ${res.data.complaintsWithNumbers} жалоб с номерами`
    // Reload graph
    const graphRes = await getGraphData()
    raw.value = graphRes.data
  } catch (e) {
    relinkMessage.value = 'Ошибка перелинковки'
  } finally {
    relinking.value = false
  }
}

function onNodeHover(event, node) {
  const rect = graphWrap.value?.getBoundingClientRect()
  if (!rect) return
  const t = tooltip.value
  t.show = true
  t.x = event.clientX - rect.left + 12
  t.y = event.clientY - rect.top - 10
  t.date = formatDate(node.date)
  t.type = node.type
  t.direction = node.direction
  t.topic = node.topic
  t.from = node.from
  t.isComplaint = node.isComplaint
  t.hasResponse = node.hasResponse
}

function onNodeLeave() {
  tooltip.value.show = false
}
</script>

<style scoped>
.insights { padding: 1rem; }
h1 { color: #cdd6f4; margin-bottom: 1.2rem; }
h2 { color: #89b4fa; font-size: 1.1rem; margin-bottom: 0.6rem; }
.loading, .error { padding: 2rem; text-align: center; color: #a6adc8; }
.relink-msg { padding: 0.6rem 1rem; background: #11111b; border: 1px solid #a6e3a1; border-radius: 8px; color: #a6e3a1; margin-bottom: 1rem; }
.toolbar { display: flex; gap: 0.5rem; margin-bottom: 1rem; }
.btn-small { padding: 0.3rem 0.7rem; font-size: 0.8rem; background: #45475a; border: 1px solid #585b70; border-radius: 6px; color: #cdd6f4; cursor: pointer; }
.btn-small:hover { background: #585b70; }
.btn-small:disabled { opacity: 0.5; cursor: default; }
.section { background: #1e1e2e; border: 1px solid #313244; border-radius: 10px; padding: 1rem; margin-bottom: 1.5rem; }

.graph-legend { display: flex; gap: 0.8rem; flex-wrap: wrap; margin-bottom: 0.8rem; font-size: 0.8rem; color: #a6adc8; }
.legend-item { display: flex; align-items: center; gap: 4px; }
.legend-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
.legend-line { width: 18px; height: 2px; background: #a6e3a1; display: inline-block; flex-shrink: 0; border-radius: 1px; }
.dot-complaint-answered { background: #f38ba8; }
.dot-complaint-unanswered { background: #f38ba8; opacity: 0.4; border: 1px dashed #f38ba8; }
.dot-response { background: #a6e3a1; }
.dot-other { background: #6c7086; }

.graph-wrap { position: relative; overflow-x: auto; background: #1e1e2e; }
.graph-svg { width: 100%; min-width: 450px; height: auto; display: block; }
.center-line { stroke: #313244; stroke-width: 1; stroke-dasharray: 4 4; }
.year-label { fill: #585b70; font-size: 22px; font-weight: 700; pointer-events: none; }
.graph-edge { stroke: #a6e3a1; stroke-width: 1.5; fill: none; stroke-opacity: 0.15; }
.node-g { cursor: pointer; transition: transform 0.1s; }
.node-g:hover { transform: scale(1.3); }
.node { stroke: #11111b; stroke-width: 1.5; }
.node-complaint { fill: #f38ba8; }
.node-unanswered { fill: #f38ba8; fill-opacity: 0.35; stroke: #f38ba8; stroke-dasharray: 4 3; stroke-width: 2; }
.node-response { fill: #a6e3a1; }
.node-cover_letter { fill: #89b4fa; }
.node-payment { fill: #f9e2af; }
.node-decision { fill: #cba6f7; }
.node-execution_action { fill: #fab387; }

.tt { position: absolute; pointer-events: none; background: #11111be8; border: 1px solid #313244; border-radius: 8px; padding: 0.5rem 0.75rem; font-size: 0.8rem; max-width: 260px; z-index: 50; }
.tt-date { color: #89b4fa; font-weight: 600; }
.tt-type { color: #6c7086; font-size: 0.7rem; margin-bottom: 2px; }
.tt-topic { color: #cdd6f4; font-weight: 500; }
.tt-from { color: #a6adc8; font-size: 0.75rem; }
.tt-status { font-size: 0.75rem; margin-top: 4px; }
.status-ok { color: #a6e3a1; }
.status-missing { color: #f38ba8; font-weight: 600; }

@media (max-width: 640px) {
  .insights { padding: 0.5rem; }
  .section { padding: 0.6rem; }
}
</style>