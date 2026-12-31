<script setup>
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { NIcon, NPopover } from 'naive-ui'
import ArrowBackIcon from '@vicons/ionicons5/es/ArrowBackOutline'
import ChevronForwardIcon from '@vicons/ionicons5/es/ChevronForwardOutline'
import ChevronDownIcon from '@vicons/ionicons5/es/ChevronDownOutline'
import CloseIcon from '@vicons/ionicons5/es/CloseOutline'
import SearchIcon from '@vicons/ionicons5/es/SearchOutline'
import SparklesIcon from '@vicons/ionicons5/es/SparklesOutline'
import TimeIcon from '@vicons/ionicons5/es/TimeOutline'
import WarningIcon from '@vicons/ionicons5/es/WarningOutline'

import LogBaseMap from '@/components/LogBaseMap.vue'
import LogDailyStatus from '@/components/LogDailyStatus.vue'
import LogInventory from '@/components/LogInventory.vue'
import LogItemToken from '@/components/LogItemToken.vue'
import LogOperator from '@/components/LogOperator.vue'
import LogStage from '@/components/LogStage.vue'
import ScreenshotPreviewImage from '@/components/ScreenshotPreviewImage.vue'
import SessionLink from '@/components/SessionLink.vue'
import TaskActionSubjects from '@/components/TaskActionSubjects.vue'
import { formatFacilityLabel } from '@/utils/base_facilities'
import {
  ALL_ROOM_IDS,
  buildBaseMapRooms,
  buildConsoleFutureTasks,
  buildConsoleLogEntries,
  facilityTone,
  findLatestNotableLog,
  formatGameServerClock,
  nextScheduledSummary,
  roomShortCode,
  scanConsoleWarnings
} from '@/utils/logConsole'
import { publicAsset } from '@/utils/publicAsset'
import { queueTaskRoom, queueTaskRows } from '@/utils/taskPresentation'

const props = defineProps({
  plan: { type: Object, default: () => ({}) },
  operatorNames: { type: Array, default: () => [] },
  logLines: { type: Array, default: () => [] },
  taskList: { type: Array, default: () => [] },
  planCondition: { type: Array, default: () => [] },
  dailyItems: { type: Array, default: () => [] },
  dailyGameDay: { type: String, default: null },
  dailyLoading: Boolean,
  showDailyTasks: Boolean,
  logDate: { type: String, default: '' },
  scPreview: Boolean,
  scBlob: { type: String, default: '' },
  running: Boolean,
  workerStatus: { type: String, default: '' },
  waiting: Boolean,
  maintenancePause: { type: Object, default: null },
  stopAfterRound: Boolean,
  logIdle: Boolean,
  mobile: Boolean,
  theme: { type: String, default: 'light' },
  showTaskNames: Boolean,
  autoScroll: Boolean,
  masteryIcons: { type: Array, default: () => [] },
  concise: Boolean,
  rightSideRoomOrder: { type: Array, default: () => ['contact', 'train', 'recycle'] },
  roomOperators: { type: Object, default: () => ({}) },
  cruiseQuiet: Boolean,
  expanded: Boolean,
  activeTab: { type: String, default: 'timeline' },
  selectedRoom: { type: String, default: null },
  noiseReduction: { type: Boolean, default: true }
})

const emit = defineEmits([
  'update:expanded',
  'update:activeTab',
  'update:selectedRoom',
  'update:noiseReduction',
  'update:popoverOpen'
])

const LOG_THROTTLE_MS = 120
const INITIAL_TIMELINE_LIMIT = 150
const TIMELINE_LOAD_STEP = 150

const nowMs = ref(Date.now())
const throttledLogLines = shallowRef(props.logLines)
let ticker = null
let scrollRafId = null
let logThrottleTimer = null
let logThrottlePending = false

function flushLogLines() {
  if (logThrottleTimer) {
    clearTimeout(logThrottleTimer)
    logThrottleTimer = null
  }
  logThrottlePending = false
  throttledLogLines.value = props.logLines
}

watch(
  () => props.logLines,
  (lines) => {
    if (!props.expanded || !Array.isArray(lines) || lines.length === 0) {
      flushLogLines()
      return
    }
    if (!logThrottleTimer) {
      throttledLogLines.value = lines
      logThrottleTimer = setTimeout(() => {
        logThrottleTimer = null
        if (logThrottlePending) {
          logThrottlePending = false
          throttledLogLines.value = props.logLines
        }
      }, LOG_THROTTLE_MS)
    } else {
      logThrottlePending = true
    }
  }
)

function restartTicker() {
  if (ticker) {
    clearInterval(ticker)
    ticker = null
  }
  const interval = props.expanded ? 15000 : 1000
  ticker = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return
    nowMs.value = Date.now()
  }, interval)
}

function handleVisibilityChange() {
  if (typeof document !== 'undefined' && !document.hidden) {
    nowMs.value = Date.now()
  }
}

onMounted(() => {
  restartTicker()
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }
})

onUnmounted(() => {
  if (ticker) {
    clearInterval(ticker)
    ticker = null
  }
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }
  if (scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(scrollRafId)
    scrollRafId = null
  }
  if (logThrottleTimer) {
    clearTimeout(logThrottleTimer)
    logThrottleTimer = null
  }
  logThrottlePending = false
})

const searchQuery = ref('')
const filterMode = ref('all')
const visibleHistoryLimit = ref(INITIAL_TIMELINE_LIMIT)
const expandedFoldKeys = ref(new Set())
const expandedDetailKeys = ref(new Set())
const toggledForecastKeys = ref(new Set())
const toggledTaskKeys = ref(new Set())
const timelineScrollEl = ref(null)
const nowDividerEl = ref(null)
const dailyPopoverOpen = ref(false)
const subplanPopoverOpen = ref(false)
const hasScreenshot = computed(() => props.scPreview && Boolean(props.scBlob))

watch(
  () => dailyPopoverOpen.value || subplanPopoverOpen.value,
  (open) => {
    emit('update:popoverOpen', open)
  }
)

watch(
  () => props.expanded,
  (open) => {
    nowMs.value = Date.now()
    restartTicker()
    if (open) {
      flushLogLines()
      dailyPopoverOpen.value = false
      subplanPopoverOpen.value = false
    } else {
      visibleHistoryLimit.value = INITIAL_TIMELINE_LIMIT
    }
  }
)

watch([() => props.selectedRoom, filterMode, searchQuery], () => {
  visibleHistoryLimit.value = INITIAL_TIMELINE_LIMIT
  flushLogLines()
})
const isWorking = computed(
  () => props.running && !props.maintenancePause && props.workerStatus === 'working'
)
const serverClock = computed(() => formatGameServerClock(nowMs.value))
const baseMapClockMs = computed(() => Math.floor(nowMs.value / 15000) * 15000)

function toggleExpanded(nextValue) {
  emit('update:expanded', typeof nextValue === 'boolean' ? nextValue : !props.expanded)
}

function setActiveTab(tab) {
  emit('update:activeTab', tab)
}

function selectRoom(roomId) {
  emit('update:selectedRoom', roomId)
  if (props.mobile && roomId) emit('update:activeTab', 'timeline')
}

function clearRoomFilter() {
  emit('update:selectedRoom', null)
}

function toggleNoiseReduction() {
  emit('update:noiseReduction', !props.noiseReduction)
}

function toggleSetKey(targetRef, key) {
  const next = new Set(targetRef.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  targetRef.value = next
}

function toggleFoldedGroup(key) {
  toggleSetKey(expandedFoldKeys, key)
}

function toggleDetailGroup(key) {
  if (key) toggleSetKey(expandedDetailKeys, key)
}

function isForecastExpanded(key) {
  return props.concise ? toggledForecastKeys.value.has(key) : !toggledForecastKeys.value.has(key)
}

function toggleForecastGroup(key) {
  toggleSetKey(toggledForecastKeys, key)
}

function isTaskRoomsExpanded(key) {
  return props.concise ? toggledTaskKeys.value.has(key) : !toggledTaskKeys.value.has(key)
}

function toggleTaskRooms(key) {
  toggleSetKey(toggledTaskKeys, key)
}

const structuredTaskRows = computed(() =>
  queueTaskRows(props.taskList, props.operatorNames, props.plan, false)
)

const warningSummary = computed(() => scanConsoleWarnings(throttledLogLines.value))
const warningCount = computed(() => warningSummary.value.count)
const latestWarning = computed(() => warningSummary.value.latest)

function warningsSignature(byRoom) {
  if (!(byRoom instanceof Map) || byRoom.size === 0) return ''
  return [...byRoom.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, info]) => `${id}:${info.count}:${info.latest ?? ''}`)
    .join('|')
}

const stableWarningsByRoom = shallowRef(warningSummary.value.byRoom)
let lastWarningsSignature = warningsSignature(warningSummary.value.byRoom)

watch(warningSummary, (summary) => {
  const signature = warningsSignature(summary.byRoom)
  if (signature !== lastWarningsSignature) {
    lastWarningsSignature = signature
    stableWarningsByRoom.value = summary.byRoom
  }
})

const baseRooms = computed(() => {
  if (!props.expanded) return {}
  return buildBaseMapRooms({
    plan: props.plan,
    roomOperators: props.roomOperators,
    warningsByRoom: stableWarningsByRoom.value,
    taskRows: structuredTaskRows.value,
    nowMs: baseMapClockMs.value
  })
})

const consoleLogEntries = computed(() => {
  if (!props.expanded) return []
  return buildConsoleLogEntries(throttledLogLines.value, {
    operatorNames: props.operatorNames,
    facilityPlan: props.plan,
    noiseReduction: props.noiseReduction,
    concise: props.concise,
    running: props.running,
    expandedDetailKeys: expandedDetailKeys.value,
    filterMode: filterMode.value,
    selectedRoom: props.selectedRoom,
    searchQuery: searchQuery.value
  })
})

const slicedConsoleHistory = computed(() => {
  const all = consoleLogEntries.value
  if (all.length <= visibleHistoryLimit.value) {
    return { entries: all, hiddenCount: 0 }
  }
  const start = all.length - visibleHistoryLimit.value
  const tail = all.slice(start)
  let hiddenCount = 0
  let precedingGroup = null
  for (let i = 0; i < start; i += 1) {
    if (all[i].kind === 'group') precedingGroup = all[i]
    else hiddenCount += 1
  }
  const entries =
    tail[0]?.kind !== 'group' && precedingGroup ? [precedingGroup, ...tail] : tail
  return { entries, hiddenCount }
})

const visibleConsoleLogEntries = computed(() => slicedConsoleHistory.value.entries)
const hiddenConsoleLogCount = computed(() => slicedConsoleHistory.value.hiddenCount)

function showMoreHistory() {
  visibleHistoryLimit.value += TIMELINE_LOAD_STEP
}

const futureTasks = computed(() => {
  if (!props.expanded) return []
  return buildConsoleFutureTasks(structuredTaskRows.value, {
    facilityPlan: props.plan,
    selectedRoom: props.selectedRoom,
    searchQuery: searchQuery.value,
    nowMs: baseMapClockMs.value
  })
})

const nextTaskSummary = computed(() => {
  if (props.expanded) return null
  return nextScheduledSummary(structuredTaskRows.value, props.plan, nowMs.value)
})

const latestNotableLog = computed(() => {
  if (!props.expanded) return findLatestNotableLog(throttledLogLines.value)
  const reversed = [...consoleLogEntries.value].reverse()
  return (
    reversed.find((entry) => entry.kind === 'log' && !entry.fastCalc && !entry.scene) ??
    reversed.find((entry) => entry.kind !== 'group') ??
    null
  )
})

function dailyItemState(item) {
  if (item?.state === 'done' || item?.done || item?.status === 'done') return 'done'
  if (item?.state === 'attempted' || item?.status === 'attempted') return 'attempted'
  return 'pending'
}

const dailyStats = computed(() => {
  const total = props.dailyItems.length
  const done = props.dailyItems.filter((item) => dailyItemState(item) === 'done').length
  return { total, done }
})

const mobileQuickRooms = computed(() =>
  ALL_ROOM_IDS.map((id) => baseRooms.value[id]).filter(
    (room) =>
      room &&
      (room.warningCount > 0 ||
        room.nextTask ||
        room.agents.length > 0 ||
        props.selectedRoom === room.id)
  )
)

const selectedRoomLabel = computed(() =>
  props.selectedRoom ? formatFacilityLabel(props.selectedRoom, props.plan) : ''
)

function inspectWarning() {
  if (latestWarning.value?.primaryRoomId) {
    emit('update:selectedRoom', latestWarning.value.primaryRoomId)
    filterMode.value = 'all'
  } else {
    emit('update:selectedRoom', null)
    filterMode.value = 'warn'
  }
  if (props.mobile) emit('update:activeTab', 'timeline')
  emit('update:expanded', true)
}

function applyAutoScroll() {
  if (!props.autoScroll || !props.expanded) return
  if (props.mobile && props.activeTab !== 'timeline') return
  const el = timelineScrollEl.value
  if (!el) return
  if (futureTasks.value.length === 0) {
    el.scrollTop = el.scrollHeight
    return
  }
  const nowDivider = nowDividerEl.value ?? el.querySelector('.timeline-now-divider')
  if (nowDivider) {
    if (Number.isFinite(nowDivider.offsetTop) && el.clientHeight > 0) {
      el.scrollTop = Math.max(0, nowDivider.offsetTop - Math.round(el.clientHeight * 0.72))
    } else if (nowDivider.scrollIntoView) {
      nowDivider.scrollIntoView({ block: 'end' })
    }
  }
}

function scheduleAutoScroll() {
  if (typeof requestAnimationFrame !== 'function') {
    applyAutoScroll()
    return
  }
  if (scrollRafId !== null) cancelAnimationFrame(scrollRafId)
  scrollRafId = requestAnimationFrame(() => {
    scrollRafId = null
    applyAutoScroll()
  })
}

watch(
  () => [
    props.autoScroll,
    props.expanded,
    props.activeTab,
    visibleConsoleLogEntries.value.length,
    visibleConsoleLogEntries.value.at(-1)?.repeatCount ?? 0,
    visibleConsoleLogEntries.value.at(-1)?.count ?? 0
  ],
  ([follow, open, tab]) => {
    if (!follow || !open) return
    if (props.mobile && tab !== 'timeline') return
    scheduleAutoScroll()
  },
  { flush: 'post' }
)
</script>

<template>
  <section
    class="console-view"
    :class="{
      'console-view--mobile': mobile,
      'console-view--expanded': expanded
    }"
    aria-label="新版基建运行控制台"
  >
    <!-- 状态 1：锁屏式巡航 HUD（默认只占极小空间，让立绘充分呈现） -->
    <Transition name="console-morph">
      <div v-if="!expanded" class="cruise-layer" :class="{ 'cruise-layer--quiet': cruiseQuiet }">
        <div v-if="!logIdle" class="cruise-top-right">
          <button
            v-if="warningCount > 0"
            type="button"
            class="cruise-pill cruise-pill--warn"
            :title="latestWarning?.rawText || '点击查看告警详情'"
            @click="inspectWarning"
          >
            <span class="cruise-pill-dot cruise-pill-dot--warn" />
            <n-icon :size="14"><WarningIcon /></n-icon>
            <span>{{ warningCount }} 告警</span>
            <span v-if="latestWarning?.primaryRoomId" class="cruise-pill-room">
              {{ roomShortCode(latestWarning.primaryRoomId) }}
            </span>
          </button>

          <n-popover
            v-if="showDailyTasks && dailyStats.total > 0"
            v-model:show="dailyPopoverOpen"
            trigger="click"
            placement="bottom-end"
            :show-arrow="false"
          >
            <template #trigger>
              <button type="button" class="cruise-pill" @click.stop>
                <span class="daily-dots" aria-hidden="true">
                  <i
                    v-for="(item, idx) in dailyItems.slice(0, 6)"
                    :key="idx"
                    class="daily-dot"
                    :class="`daily-dot--${dailyItemState(item)}`"
                  />
                </span>
                <span>今日 {{ dailyStats.done }}/{{ dailyStats.total }}</span>
              </button>
            </template>
            <div class="cruise-popover-body">
              <LogDailyStatus
                :items="dailyItems"
                :game-day="dailyGameDay"
                :log-date="logDate"
                :loading="dailyLoading"
                standalone
              />
            </div>
          </n-popover>

          <n-popover
            v-if="planCondition.length > 0"
            v-model:show="subplanPopoverOpen"
            trigger="click"
            placement="bottom-end"
            :show-arrow="false"
          >
            <template #trigger>
              <button type="button" class="cruise-pill" @click.stop>
                <span>副表 ×{{ planCondition.length }}</span>
              </button>
            </template>
            <div class="cruise-popover-body">
              <div class="subplan-popover-title">当前激活的副表</div>
              <div class="subplan-chips">
                <span v-for="(cond, idx) in planCondition" :key="idx" class="subplan-chip">
                  {{ cond }}
                </span>
              </div>
            </div>
          </n-popover>
        </div>

        <div v-if="logIdle" class="cruise-lockscreen cruise-lockscreen--idle">
          <div class="cruise-server-eyebrow">
            <span>{{ serverClock.zoneLabel }}</span>
            <span aria-hidden="true">·</span>
            <span>{{ serverClock.dateLabel }}</span>
          </div>
          <div class="cruise-server-clock" aria-label="游戏服务器时间">
            <span class="cruise-server-hm">{{ serverClock.time }}</span>
            <span class="cruise-server-seconds">:{{ serverClock.seconds }}</span>
          </div>
          <div v-if="!running" class="cruise-standby-pill">
            {{ waiting ? '正在启动 Mower…' : 'Mower 未开启' }}
          </div>
        </div>

        <!-- 左下角：服务器时间与战术巡航 HUD（启动或有内容后收拢至左下角，中央完整留给立绘） -->
        <div v-else class="cruise-bottom-stack">
          <div class="cruise-lockscreen cruise-lockscreen--docked">
            <div class="cruise-server-eyebrow">
              <span>{{ serverClock.zoneLabel }}</span>
              <span aria-hidden="true">·</span>
              <span>{{ serverClock.dateLabel }}</span>
            </div>
            <div class="cruise-server-clock" aria-label="游戏服务器时间">
              <span class="cruise-server-hm">{{ serverClock.time }}</span>
              <span class="cruise-server-seconds">:{{ serverClock.seconds }}</span>
            </div>
          </div>

          <div class="cruise-hud" :class="{ 'cruise-hud--mobile': mobile }">
            <div class="cruise-countdown-block">
              <div
                class="cruise-countdown-value cruise-ring-text"
                :class="{ 'cruise-countdown-value--working': isWorking }"
              >
                {{
                  isWorking
                    ? '工作中'
                    : nextTaskSummary
                      ? nextTaskSummary.clockText
                      : running
                        ? maintenancePause
                          ? '已暂停'
                          : 'RUN'
                        : 'IDLE'
                }}
              </div>
              <div class="cruise-countdown-track" aria-hidden="true">
                <div
                  class="cruise-countdown-fill"
                  :class="{ 'cruise-countdown-fill--working': isWorking }"
                  :style="{
                    width: isWorking
                      ? '100%'
                      : `${Math.round((nextTaskSummary?.progress ?? 0) * 100)}%`
                  }"
                />
              </div>
            </div>

            <div class="cruise-hud-main">
              <div class="cruise-hud-top">
                <span class="cruise-hud-label">
                  {{
                    isWorking
                      ? nextTaskSummary
                        ? '工作中 · 下一排班'
                        : '正在执行调度'
                      : nextTaskSummary
                        ? '下一排班'
                        : running
                          ? maintenancePause
                            ? '计划暂停中'
                            : '调度巡航中'
                          : 'Mower 未开启'
                  }}
                </span>
                <span
                  v-if="nextTaskSummary?.roomLabel"
                  class="room-badge"
                  :class="`room-badge--${nextTaskSummary.primaryRoomTone}`"
                >
                  {{ nextTaskSummary.roomLabel }}
                </span>
                <span v-else-if="stopAfterRound" class="cruise-flag">本轮结束后停止</span>
              </div>

              <div class="cruise-hud-task">
                <template v-if="nextTaskSummary">
                  <span class="cruise-task-clock">
                    <span v-if="nextTaskSummary.dayOffset > 0" class="cruise-day-tag">
                      {{ nextTaskSummary.dayOffset }}d
                    </span>
                    {{ nextTaskSummary.clock }}
                  </span>
                  <span class="cruise-task-title">
                    {{
                      nextTaskSummary.row.heading?.map((t) => t.name ?? t.text ?? '').join('') ||
                      '排班任务'
                    }}
                  </span>
                  <span v-if="nextTaskSummary.operators.length" class="cruise-hud-avatars">
                    <LogOperator
                      v-for="name in nextTaskSummary.operators"
                      :key="name"
                      :name="name"
                      :size="mobile ? 18 : 20"
                    />
                  </span>
                </template>
                <template v-else-if="latestNotableLog">
                  <span class="cruise-task-title">{{ latestNotableLog.rawText }}</span>
                </template>
                <template v-else>
                  <span class="cruise-task-title">等待下一次调度触发</span>
                </template>
              </div>

              <div v-if="!mobile && latestNotableLog" class="cruise-hud-recent">
                <n-icon :size="13"><TimeIcon /></n-icon>
                <span class="recent-clock">{{ latestNotableLog.clock }}</span>
                <span class="recent-text">
                  {{
                    latestNotableLog.kind === 'folded-calc'
                      ? `已折叠 ${latestNotableLog.count} 条快速心情推算`
                      : latestNotableLog.kind === 'folded-scene'
                        ? `界面跳转 ×${latestNotableLog.count} · ${latestNotableLog.lastComment}`
                        : latestNotableLog.rawText
                  }}
                </span>
              </div>
            </div>

            <button type="button" class="cruise-expand-btn" @click="toggleExpanded(true)">
              <span>{{ mobile ? '控制台' : '展开基建控制台' }}</span>
              <n-icon :size="15"><ChevronForwardIcon /></n-icon>
            </button>
          </div>
        </div>
      </div>

      <!-- 状态 2：基建控制台（桌面端左右双栏不滚外页 / 移动端原生三页签） -->
      <div v-else class="console-panel">
        <header class="console-topbar">
          <div class="console-topbar-left">
            <button
              type="button"
              class="console-back-btn"
              aria-label="收起回巡航 HUD"
              @click="toggleExpanded(false)"
            >
              <n-icon :size="15"><ArrowBackIcon /></n-icon>
              <span>{{ mobile ? '巡航' : '巡航 HUD' }}</span>
            </button>

            <div v-if="mobile" class="mobile-tab-bar" role="tablist" aria-label="控制台分区">
              <button
                type="button"
                role="tab"
                class="mobile-tab"
                :class="{ 'mobile-tab--active': activeTab === 'timeline' }"
                :aria-selected="activeTab === 'timeline'"
                @click="setActiveTab('timeline')"
              >
                时间轴
              </button>
              <button
                type="button"
                role="tab"
                class="mobile-tab"
                :class="{ 'mobile-tab--active': activeTab === 'map' }"
                :aria-selected="activeTab === 'map'"
                @click="setActiveTab('map')"
              >
                基建图
              </button>
              <button
                type="button"
                role="tab"
                class="mobile-tab"
                :class="{ 'mobile-tab--active': activeTab === 'media' }"
                :aria-selected="activeTab === 'media'"
                @click="setActiveTab('media')"
              >
                画面与副表
              </button>
            </div>
            <span v-else class="console-heading">基建控制台</span>
          </div>

          <div class="console-topbar-right">
            <button
              v-if="selectedRoom"
              type="button"
              class="active-room-filter"
              :class="`active-room-filter--${facilityTone(selectedRoom, plan)}`"
              title="点击清除房间筛选"
              @click="clearRoomFilter"
            >
              <span>仅看 {{ selectedRoomLabel }}</span>
              <n-icon :size="13"><CloseIcon /></n-icon>
            </button>
          </div>
        </header>

        <div class="console-body">
          <!-- 左栏（桌面常驻；移动端按页签分布） -->
          <div
            v-show="!mobile || activeTab === 'map' || activeTab === 'media'"
            class="console-left"
          >
            <LogBaseMap
              v-show="!mobile || activeTab === 'map'"
              :rooms="baseRooms"
              :selected-room="selectedRoom"
              :compact="mobile"
              :right-side-room-order="rightSideRoomOrder"
              @select-room="selectRoom"
            />

            <section
              v-if="planCondition.length > 0"
              v-show="!mobile || activeTab === 'media'"
              class="console-card subplan-card"
              aria-label="当前激活的副表"
            >
              <div class="console-card-header">
                <span>当前激活的副表</span>
                <span class="console-card-count">{{ planCondition.length }}</span>
              </div>
              <div class="subplan-chips">
                <span v-for="(cond, idx) in planCondition" :key="idx" class="subplan-chip">
                  {{ cond }}
                </span>
              </div>
            </section>

            <section
              v-if="hasScreenshot"
              v-show="!mobile || activeTab === 'media'"
              class="console-card screenshot-card"
              aria-label="实时游戏画面"
            >
              <div class="console-card-header">
                <span class="live-badge"><i />LIVE 画面</span>
              </div>
              <div class="screenshot-frame">
                <ScreenshotPreviewImage :src="scBlob" />
              </div>
            </section>

            <section
              v-if="mobile && showDailyTasks && dailyItems.length > 0"
              v-show="activeTab === 'media'"
              class="console-card"
              aria-label="今日任务"
            >
              <LogDailyStatus
                :items="dailyItems"
                :game-day="dailyGameDay"
                :log-date="logDate"
                :loading="dailyLoading"
                standalone
              />
            </section>
          </div>

          <!-- 右栏：统一「过去 ← NOW → 未来」时间轴 -->
          <div v-show="!mobile || activeTab === 'timeline'" class="console-right">
            <div v-if="mobile && mobileQuickRooms.length > 0" class="mobile-room-chips">
              <button
                type="button"
                class="room-quick-chip"
                :class="{ 'room-quick-chip--active': !selectedRoom }"
                @click="clearRoomFilter"
              >
                全部
              </button>
              <button
                v-for="room in mobileQuickRooms"
                :key="room.id"
                type="button"
                class="room-quick-chip"
                :class="[
                  `room-quick-chip--${room.tone}`,
                  {
                    'room-quick-chip--active': selectedRoom === room.id,
                    'room-quick-chip--warn': room.warningCount > 0
                  }
                ]"
                @click="selectRoom(selectedRoom === room.id ? null : room.id)"
              >
                <span>{{ room.code }}</span>
                <span v-if="room.warningCount > 0" class="chip-warn-dot" />
              </button>
            </div>

            <div class="timeline-controls">
              <label class="timeline-search">
                <n-icon :size="14" class="timeline-search-icon"><SearchIcon /></n-icon>
                <input
                  v-model="searchQuery"
                  type="search"
                  class="timeline-search-input"
                  placeholder="筛选房间、干员或日志..."
                  aria-label="筛选日志或排班任务"
                />
              </label>

              <div class="timeline-filter-group" role="group" aria-label="日志级别过滤">
                <button
                  type="button"
                  class="filter-pill"
                  :class="{ 'filter-pill--active': filterMode === 'all' }"
                  :aria-pressed="filterMode === 'all'"
                  @click="filterMode = 'all'"
                >
                  全部
                </button>
                <button
                  type="button"
                  class="filter-pill filter-pill--warn"
                  :class="{ 'filter-pill--active': filterMode === 'warn' }"
                  :aria-pressed="filterMode === 'warn'"
                  @click="filterMode = 'warn'"
                >
                  告警{{ warningCount ? ` (${warningCount})` : '' }}
                </button>
              </div>

              <button
                type="button"
                class="noise-pill"
                :class="{ 'noise-pill--active': noiseReduction }"
                :aria-pressed="noiseReduction"
                title="开启后将连续的亚秒级「心情推算完成」折叠成一行，并清理多余微秒与占位文字"
                @click="toggleNoiseReduction"
              >
                <n-icon :size="13"><SparklesIcon /></n-icon>
                <span>降噪: {{ noiseReduction ? '开' : '关' }}</span>
              </button>
            </div>

            <div ref="timelineScrollEl" class="timeline-scroll">
              <!-- 过去：运行日志 -->
              <div v-if="consoleLogEntries.length > 0" class="timeline-section-label">
                过去 · 已发生
              </div>
              <div v-else class="timeline-empty">
                {{ selectedRoom ? '该房间暂无匹配日志' : '暂无日志记录' }}
              </div>

              <button
                v-if="hiddenConsoleLogCount > 0"
                type="button"
                class="timeline-load-more"
                @click="showMoreHistory"
              >
                加载更早的 {{ Math.min(TIMELINE_LOAD_STEP, hiddenConsoleLogCount) }} 条（共隐藏
                {{ hiddenConsoleLogCount }} 条）
              </button>

              <template v-for="entry in visibleConsoleLogEntries" :key="entry.key">
                <div
                  v-if="entry.kind === 'group'"
                  class="timeline-group-divider"
                  :data-group="entry.group"
                >
                  <span class="timeline-rail" aria-hidden="true" />
                  <span class="timeline-group-label">{{ entry.label }}</span>
                  <span class="timeline-group-rule" aria-hidden="true" />
                </div>

                <div
                  v-else-if="entry.kind === 'folded-calc' || entry.kind === 'folded-scene'"
                  v-memo="[
                    entry.key,
                    entry.count,
                    entry.totalSec,
                    entry.totalWaitLabel,
                    expandedFoldKeys.has(entry.key)
                  ]"
                  class="timeline-node timeline-node--past timeline-node--fold"
                >
                  <span class="timeline-rail" aria-hidden="true" />
                  <span class="timeline-dot timeline-dot--fold" aria-hidden="true" />
                  <div class="timeline-row">
                    <span class="entry-clock entry-clock--muted">{{ entry.firstClock }}</span>
                    <div class="entry-main">
                      <button
                        type="button"
                        class="folded-calc-pill"
                        :aria-expanded="expandedFoldKeys.has(entry.key)"
                        @click="toggleFoldedGroup(entry.key)"
                      >
                        <n-icon v-if="entry.kind === 'folded-calc'" :size="12"
                          ><SparklesIcon
                        /></n-icon>
                        <span v-if="entry.kind === 'folded-calc'">
                          心情推算 ×{{ entry.count }} · {{ entry.totalSec.toFixed(3) }}秒
                        </span>
                        <span v-else>
                          界面跳转 ×{{ entry.count }} · {{ entry.lastComment || entry.firstComment
                          }}{{ entry.totalWaitLabel ? ` · 等 ${entry.totalWaitLabel}` : '' }}
                        </span>
                        <n-icon
                          :size="12"
                          class="folded-chevron"
                          :class="{ 'folded-chevron--open': expandedFoldKeys.has(entry.key) }"
                        >
                          <ChevronDownIcon />
                        </n-icon>
                      </button>
                      <div v-if="expandedFoldKeys.has(entry.key)" class="folded-calc-details">
                        <div
                          v-for="sub in entry.items"
                          :key="sub.key"
                          class="timeline-node timeline-node--nested"
                        >
                          <span class="timeline-rail" aria-hidden="true" />
                          <span class="timeline-dot timeline-dot--fold" aria-hidden="true" />
                          <div class="timeline-row">
                            <span class="entry-clock entry-clock--muted">{{ sub.clock }}</span>
                            <span class="entry-msg">{{ sub.rawText }}</span>
                            <span v-if="sub.waitLabel" class="wait-duration-badge">{{
                              sub.waitLabel
                            }}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  v-else
                  v-memo="[
                    entry.key,
                    entry.repeatCount,
                    entry.expandable ? expandedDetailKeys.has(entry.detailKey) : false,
                    entry.warning,
                    entry.forecast ? isForecastExpanded(entry.key) : false
                  ]"
                  class="timeline-node timeline-node--past"
                  :class="{
                    'timeline-node--nested': entry.nestedDetail,
                    'timeline-node--warn': entry.warning,
                    'timeline-node--arrange': entry.category === 'arrange',
                    'timeline-node--slow': Boolean(entry.slowCalc),
                    'timeline-node--dim': Boolean(entry.fastCalc)
                  }"
                >
                  <span class="timeline-rail" aria-hidden="true" />
                  <span
                    class="timeline-dot"
                    :class="{
                      'timeline-dot--warn': entry.warning || Boolean(entry.slowCalc),
                      'timeline-dot--arrange':
                        entry.category === 'arrange' || Boolean(entry.forecast)
                    }"
                    aria-hidden="true"
                  />
                  <div class="timeline-row">
                    <span class="entry-clock" :class="{ 'entry-clock--warn': entry.warning }">
                      {{ entry.clock || '--:--:--' }}
                    </span>
                    <div class="entry-main">
                      <div v-if="entry.forecast" class="forecast-block">
                        <div class="log-entry">
                          <div class="entry-body">
                            <span v-if="entry.warning" class="level-tag">{{ entry.level }}</span>
                            <button
                              type="button"
                              class="forecast-toggle"
                              :aria-expanded="isForecastExpanded(entry.key)"
                              @click="toggleForecastGroup(entry.key)"
                            >
                              <span class="forecast-toggle-text">
                                <template
                                  v-for="(token, tIdx) in entry.forecast.tokens"
                                  :key="`ft:${tIdx}`"
                                >
                                  <span
                                    v-if="token.type === 'room'"
                                    class="token-room"
                                    :class="`token-room--${token.tone}`"
                                  >
                                    {{ token.label }}
                                  </span>
                                  <span
                                    v-else-if="token.type === 'operator'"
                                    class="token-operator"
                                  >
                                    <LogOperator :name="token.name" :size="18" :show-name="true" />
                                  </span>
                                  <span v-else>{{ token.text }}</span>
                                </template>
                              </span>
                              <n-icon
                                v-if="entry.forecast.rooms?.length"
                                :size="12"
                                class="folded-chevron"
                                :class="{ 'folded-chevron--open': isForecastExpanded(entry.key) }"
                              >
                                <ChevronDownIcon />
                              </n-icon>
                            </button>
                          </div>
                          <SessionLink
                            v-if="entry.at"
                            class="entry-history-link"
                            :to="{ name: 'log_schedule', query: { at: String(entry.at) } }"
                            title="在日志调度中查看"
                            aria-label="在日志调度中查看这条记录"
                          >
                            <n-icon :size="13"><TimeIcon /></n-icon>
                          </SessionLink>
                        </div>
                        <div
                          v-if="entry.forecast.rooms?.length && isForecastExpanded(entry.key)"
                          class="forecast-rooms"
                        >
                          <div
                            v-for="room in entry.forecast.rooms"
                            :key="room.id"
                            class="forecast-room-row"
                          >
                            <span class="token-room" :class="`token-room--${room.tone}`">
                              {{ room.label }}
                            </span>
                            <span class="future-agents">
                              <LogOperator
                                v-for="(agent, aIdx) in room.agents"
                                :key="`${room.id}:${aIdx}:${agent}`"
                                :name="agent || '_'"
                                :size="18"
                                :show-name="
                                  Boolean(agent) && !['_', 'Current', 'Free'].includes(agent)
                                "
                              />
                            </span>
                          </div>
                        </div>
                      </div>

                      <div
                        v-else
                        class="log-entry"
                        :class="{
                          'log-entry--warn': entry.warning,
                          'log-entry--arrange': entry.category === 'arrange',
                          'log-entry--scene': Boolean(entry.scene),
                          'log-entry--dim': Boolean(entry.fastCalc)
                        }"
                      >
                        <div class="entry-body">
                          <span v-if="entry.warning" class="level-tag">{{ entry.level }}</span>
                          <template v-for="(token, tokenIdx) in entry.tokens" :key="tokenIdx">
                            <span
                              v-if="token.type === 'room'"
                              class="token-room"
                              :class="`token-room--${token.tone}`"
                            >
                              {{ token.label }}
                            </span>
                            <span v-else-if="token.type === 'operator'" class="token-operator">
                              <LogOperator :name="token.name" :size="18" :show-name="true" />
                            </span>
                            <LogInventory
                              v-else-if="token.type === 'inventory'"
                              :items="token.items"
                            />
                            <LogItemToken
                              v-else-if="token.type === 'item' || token.type === 'order-operator'"
                              :token="token"
                              mute-experience
                            />
                            <LogStage
                              v-else-if="token.type === 'stage'"
                              :code="token.code"
                              :drops="token.drops ?? []"
                            />
                            <span v-else>{{ token.text }}</span>
                          </template>
                          <LogInventory
                            v-if="
                              entry.inventory &&
                              !entry.tokens.some((token) => token.type === 'inventory')
                            "
                            :items="entry.inventory"
                          />
                          <span
                            v-if="entry.repeatCount > 1"
                            class="repeat-count-badge"
                            :title="`${entry.clock}–${entry.lastClock}`"
                          >
                            ×{{ entry.repeatCount }}
                          </span>
                          <span v-if="entry.waitLabel" class="wait-duration-badge">
                            {{ entry.waitLabel }}
                          </span>
                          <span v-if="entry.slowCalc" class="slow-calc-badge">
                            {{ entry.slowCalc.durationSec.toFixed(3) }} 秒
                          </span>
                        </div>
                        <button
                          v-if="entry.expandable"
                          type="button"
                          class="entry-detail-toggle"
                          :aria-expanded="expandedDetailKeys.has(entry.detailKey)"
                          :title="expandedDetailKeys.has(entry.detailKey) ? '收起详情' : '展开详情'"
                          :aria-label="
                            expandedDetailKeys.has(entry.detailKey) ? '收起详情' : '展开详情'
                          "
                          @click="toggleDetailGroup(entry.detailKey)"
                        >
                          <n-icon
                            :size="12"
                            class="folded-chevron"
                            :class="{
                              'folded-chevron--open': expandedDetailKeys.has(entry.detailKey)
                            }"
                          >
                            <ChevronDownIcon />
                          </n-icon>
                        </button>
                        <SessionLink
                          v-if="entry.at"
                          class="entry-history-link"
                          :to="{ name: 'log_schedule', query: { at: String(entry.at) } }"
                          title="在日志调度中查看"
                          aria-label="在日志调度中查看这条记录"
                        >
                          <n-icon :size="13"><TimeIcon /></n-icon>
                        </SessionLink>
                      </div>
                    </div>
                  </div>
                </div>
              </template>

              <!-- NOW 分界线 -->
              <div
                v-if="filterMode !== 'warn'"
                ref="nowDividerEl"
                class="timeline-now-divider"
                role="separator"
                aria-label="当前时间分界线"
              >
                <span class="now-dot" :class="{ 'now-dot--live': running && !waiting }" />
                <span class="now-pill">NOW</span>
                <span class="now-line" />
                <span class="now-meta">
                  <span v-if="logDate">{{ logDate }} · </span>
                  <span>{{
                    isWorking
                      ? '工作中'
                      : running
                        ? maintenancePause
                          ? '计划暂停'
                          : '运行中'
                        : '待机'
                  }}</span>
                </span>
              </div>

              <!-- 未来：即将执行的排班任务 -->
              <template v-if="filterMode !== 'warn'">
                <div
                  v-if="futureTasks.length > 0"
                  class="timeline-section-label timeline-section-label--future"
                >
                  未来 · 即将执行
                </div>
                <div v-else class="timeline-empty">
                  {{ selectedRoom ? '该房间暂无待执行任务' : '暂无后续排班任务' }}
                </div>

                <div
                  v-for="(item, taskIdx) in futureTasks"
                  :key="item.key"
                  class="timeline-node timeline-node--future future-task-row"
                  :class="{ 'future-task-row--next': taskIdx === 0 }"
                >
                  <span class="timeline-rail timeline-rail--dashed" aria-hidden="true" />
                  <span
                    class="timeline-dot timeline-dot--future"
                    :class="{ 'timeline-dot--next': taskIdx === 0 }"
                    aria-hidden="true"
                  />
                  <div class="future-task-box" :class="{ 'future-task-box--next': taskIdx === 0 }">
                    <div class="future-task-time">
                      <span class="future-rel" :class="{ 'future-rel--next': taskIdx === 0 }">
                        {{ item.relativeLabel }}
                      </span>
                      <span class="future-clock">
                        <span v-if="item.dayOffset > 0" class="future-day-tag">
                          {{ item.dayOffset }}d
                        </span>
                        {{ item.clock.slice(0, 5) || item.clock }}
                      </span>
                    </div>

                    <div class="future-task-card">
                      <div class="future-task-title">
                        <TaskActionSubjects
                          v-if="item.row.actions?.length"
                          :actions="item.row.actions"
                          :facility-plan="plan"
                          :size="20"
                        />
                        <template v-for="(token, idx) in item.row.heading" :key="idx">
                          <span
                            v-if="!item.row.actions?.length && token.type === 'operator'"
                            class="token-operator"
                          >
                            <LogOperator :name="token.name" :size="20" :show-name="true" />
                          </span>
                          <span v-else-if="!item.row.actions?.length">{{ token.text }}</span>
                        </template>
                        <button
                          v-if="item.row.roomEntries?.length > 1"
                          type="button"
                          class="future-rooms-toggle"
                          :aria-expanded="isTaskRoomsExpanded(item.key)"
                          @click="toggleTaskRooms(item.key)"
                        >
                          {{
                            isTaskRoomsExpanded(item.key)
                              ? `收起 ${item.row.roomEntries.length} 间`
                              : `展开 ${item.row.roomEntries.length} 间`
                          }}
                        </button>
                      </div>

                      <div v-if="item.row.productSwitch" class="future-product-switch">
                        <span class="token-room token-room--info">{{
                          item.row.productSwitch.label
                        }}</span>
                        <span
                          v-for="(product, idx) in [
                            item.row.productSwitch.previous,
                            item.row.productSwitch.target
                          ]"
                          :key="idx"
                          class="product-item"
                        >
                          <span v-if="idx">→</span>
                          <img
                            v-if="product"
                            :src="publicAsset(`/product/${product.icon ?? product.value}.png`)"
                            width="16"
                            height="16"
                            alt=""
                          />
                          <span>{{ product?.label ?? '未知' }}</span>
                        </span>
                      </div>

                      <div
                        v-if="
                          item.row.roomEntries?.length &&
                          (item.row.roomEntries.length === 1 || isTaskRoomsExpanded(item.key))
                        "
                        class="future-room-list"
                      >
                        <div
                          v-for="[roomId, agents] in item.row.roomEntries"
                          :key="roomId"
                          class="future-room-row"
                        >
                          <span
                            class="token-room"
                            :class="`token-room--${facilityTone(roomId, plan)}`"
                          >
                            {{ queueTaskRoom(item.row.task, roomId, plan) }}
                          </span>
                          <div class="future-agents">
                            <span
                              v-for="(agent, agentIdx) in agents"
                              :key="`${roomId}:${agentIdx}:${agent}`"
                              class="token-operator"
                            >
                              <LogOperator
                                :name="agent || '_'"
                                :size="20"
                                :show-name="showTaskNames"
                              />
                            </span>
                          </div>
                        </div>
                      </div>

                      <div v-if="item.row.refreshTargets?.length" class="future-room-list">
                        <span
                          v-for="(target, idx) in item.row.refreshTargets"
                          :key="`${target.id}:${idx}`"
                          class="token-room"
                          :class="`token-room--${facilityTone(target.id, plan)}`"
                        >
                          {{ target.label }}
                        </span>
                      </div>

                      <div v-if="item.row.mastery" class="future-mastery">
                        <span v-if="item.row.mastery.room" class="token-room token-room--neutral">
                          {{ item.row.mastery.label }}
                        </span>
                        <template v-for="(token, idx) in item.row.mastery.tokens" :key="idx">
                          <LogOperator
                            v-if="token.type === 'operator'"
                            :name="token.name"
                            :size="20"
                            :show-name="true"
                          />
                          <span v-else-if="token.type === 'mastery'" class="future-mastery-icons">
                            <template v-for="(level, pos) in token.levels" :key="pos">
                              <span v-if="pos">→</span>
                              <img
                                v-if="masteryIcons[level]"
                                :src="masteryIcons[level]"
                                width="18"
                                height="16"
                                alt=""
                              />
                            </template>
                          </span>
                          <span v-else>{{ token.text }}</span>
                        </template>
                      </div>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.console-view {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  width: 100%;
  box-sizing: border-box;
  pointer-events: none;
}

.cruise-layer,
.console-panel {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  width: 100%;
}

/* 巡航 HUD：只让交互悬浮层接管指针，其余空间透给背景 */
.cruise-layer {
  position: relative;
  justify-content: space-between;
  padding: 6px 2px 14px;
}

.cruise-lockscreen {
  align-self: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  margin-top: clamp(8px, 3vh, 26px);
  text-align: center;
  user-select: none;
}

.cruise-lockscreen--idle {
  margin-top: auto;
  margin-bottom: 0;
  padding-bottom: clamp(76px, calc(6vh + 56px), 116px);
}

.console-view--mobile .cruise-lockscreen--idle {
  padding-bottom: clamp(72px, calc(6vh + 54px), 106px);
}

.cruise-bottom-stack {
  align-self: flex-start;
  margin-top: auto;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  max-width: 100%;
}

.console-view--mobile .cruise-bottom-stack {
  width: 100%;
}

.cruise-lockscreen--docked {
  align-self: flex-start;
  align-items: flex-start;
  text-align: left;
  margin-top: 0;
  gap: 4px;
  padding-left: 2px;
}

.cruise-lockscreen--docked .cruise-server-hm {
  font-size: clamp(30px, 3.8vw, 42px);
}

.cruise-lockscreen--docked .cruise-server-seconds {
  font-size: clamp(15px, 1.8vw, 20px);
}

.console-view--mobile .cruise-lockscreen--docked .cruise-server-hm {
  font-size: 28px;
}

.console-view--mobile .cruise-lockscreen--docked .cruise-server-seconds {
  font-size: 14px;
}

.cruise-server-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 11px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mower-surface, #fff) 68%, transparent);
  backdrop-filter: blur(8px);
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 70%, transparent);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--mower-text-muted);
  letter-spacing: 0.02em;
}

.cruise-server-clock {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  color: var(--mower-text);
  text-shadow: 0 2px 14px color-mix(in srgb, var(--mower-page, #fbf9f5) 85%, transparent);
}

.cruise-server-hm {
  font-size: clamp(44px, 6.2vw, 68px);
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.02em;
}

.cruise-server-seconds {
  font-size: clamp(20px, 2.5vw, 28px);
  font-weight: 600;
  opacity: 0.72;
}

.cruise-standby-pill {
  margin-top: 2px;
  padding: 3px 12px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mower-surface, #fff) 72%, transparent);
  backdrop-filter: blur(8px);
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 70%, transparent);
  font-size: 12px;
  font-weight: 600;
  color: var(--mower-text);
}

@media (prefers-reduced-motion: no-preference) {
  .console-morph-enter-active {
    transition:
      opacity 280ms cubic-bezier(0.22, 1, 0.36, 1),
      transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .console-morph-leave-active {
    position: absolute;
    inset: 0;
    pointer-events: none;
    transition:
      opacity 200ms ease,
      transform 200ms ease;
  }

  .console-morph-enter-from {
    opacity: 0;
    transform: translateY(12px) scale(0.985);
  }

  .console-morph-leave-to {
    opacity: 0;
    transform: translateY(-8px) scale(0.985);
  }
}

.cruise-top-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  pointer-events: auto;
  align-self: flex-end;
}

.cruise-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 75%, transparent);
  background: color-mix(in srgb, var(--mower-surface, #fff) 76%, transparent);
  backdrop-filter: blur(8px);
  color: var(--mower-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--mower-shadow-1);
  transition:
    transform 120ms ease,
    border-color 140ms ease,
    background-color 140ms ease;
}

.cruise-pill:hover {
  border-color: color-mix(in srgb, var(--mower-primary, #8b2942) 45%, transparent);
  background: color-mix(in srgb, var(--mower-surface, #fff) 92%, transparent);
}

.cruise-pill--warn {
  color: var(--mower-warning, #b77729);
  border-color: color-mix(in srgb, var(--mower-warning, #b77729) 45%, transparent);
}

.cruise-pill--primary {
  color: var(--mower-primary-text, #fff);
  background: var(--mower-primary-block, var(--mower-primary, #8b2942));
  border-color: transparent;
}

.cruise-pill-dot--warn {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--mower-warning, #b77729);
}

.cruise-pill-room {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 11px;
  background: color-mix(in srgb, var(--mower-warning, #b77729) 16%, transparent);
}

.daily-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.daily-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mower-text-muted) 42%, transparent);
}

.daily-dot--done {
  background: var(--mower-success, #2d8a64);
}

.daily-dot--attempted {
  background: var(--mower-warning, #c47222);
}

.cruise-popover-body {
  max-width: 340px;
}

.subplan-popover-title {
  margin-bottom: 8px;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--mower-text-muted);
}

.cruise-hud {
  pointer-events: auto;
  align-self: flex-start;
  display: flex;
  align-items: center;
  gap: 14px;
  max-width: 470px;
  padding: 12px 16px;
  border-radius: 16px;
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 78%, transparent);
  background: color-mix(in srgb, var(--mower-surface, #fff) 78%, transparent);
  backdrop-filter: blur(10px);
  box-shadow: var(--mower-shadow-2, 0 8px 24px rgba(0, 0, 0, 0.12));
}

.cruise-hud--mobile {
  width: 100%;
  max-width: none;
  box-sizing: border-box;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 14px;
}

.cruise-countdown-block {
  flex: none;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  min-width: 96px;
}

.cruise-hud--mobile .cruise-countdown-block {
  min-width: 78px;
}

.cruise-countdown-value {
  font-family:
    ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'PingFang SC', 'Microsoft YaHei UI',
    'Microsoft YaHei', sans-serif;
  font-size: clamp(26px, 3vw, 34px);
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
  color: var(--mower-primary, #8b2942);
}

.cruise-hud--mobile .cruise-countdown-value {
  font-size: 24px;
}

.cruise-countdown-value--working {
  font-size: clamp(20px, 2.2vw, 24px);
  letter-spacing: 0.04em;
  white-space: nowrap;
}

.cruise-hud--mobile .cruise-countdown-value--working {
  font-size: 18px;
}

.cruise-countdown-track {
  width: 100%;
  height: 3px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mower-text) 12%, transparent);
  overflow: hidden;
}

.cruise-countdown-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--mower-primary, #8b2942);
  transition: width 400ms ease;
}

.cruise-countdown-fill--working {
  background: var(--mower-success, #2d8a64);
}

.cruise-hud-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cruise-hud-top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cruise-hud-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--mower-text-muted);
}

.cruise-flag {
  font-size: 11px;
  color: var(--mower-warning, #b77729);
  font-weight: 600;
}

.cruise-hud-task {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  user-select: text;
  -webkit-user-select: text;
}

.cruise-task-clock {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--mower-primary, #8b2942);
  flex: none;
  white-space: nowrap;
}

.cruise-day-tag,
.future-day-tag {
  margin-right: 3px;
  font-weight: 700;
  color: var(--mower-primary-text, var(--mower-primary, #8b2942));
}

.cruise-task-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--mower-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cruise-hud-avatars {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
}

.cruise-hud-recent {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 12px;
  color: var(--mower-text-muted);
  user-select: text;
  -webkit-user-select: text;
}

.recent-clock {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  flex: none;
}

.recent-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cruise-expand-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 0;
  background: var(--mower-primary-block, var(--mower-primary, #8b2942));
  color: var(--mower-primary-text, #fff);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.cruise-expand-btn:hover {
  filter: brightness(1.06);
}

/* 状态 2：基建控制台 */
.console-panel {
  pointer-events: auto;
  gap: 10px;
  padding: 4px 0 8px;
}

.console-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex: none;
}

.console-topbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.console-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 4px 10px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 75%, transparent);
  background: color-mix(in srgb, var(--mower-surface, #fff) 86%, transparent);
  color: var(--mower-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.console-back-btn:hover {
  border-color: color-mix(in srgb, var(--mower-primary, #8b2942) 45%, transparent);
}

.console-heading {
  font-size: 14px;
  font-weight: 700;
  color: var(--mower-text);
}

.mobile-tab-bar {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--mower-surface, #fff) 72%, transparent);
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 75%, transparent);
}

.mobile-tab {
  padding: 4px 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--mower-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.mobile-tab--active {
  background: var(--mower-primary-block, var(--mower-primary, #8b2942));
  color: var(--mower-primary-text, #fff);
}

.active-room-filter {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--mower-primary, #8b2942) 40%, transparent);
  background: color-mix(in srgb, var(--mower-surface, #fff) 84%, transparent);
  color: var(--mower-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.console-body {
  display: flex;
  flex: 1 1 0;
  min-height: 0;
  gap: 14px;
  overflow: hidden;
}

.console-left {
  flex: 0 0 52%;
  min-width: 340px;
  max-width: 660px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-y: auto;
  padding-right: 2px;
}

.console-view--mobile .console-left {
  flex: 1 1 0;
  min-width: 0;
  max-width: none;
  padding-right: 0;
}

.console-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: var(--mower-radius-lg, 14px);
  background: color-mix(in srgb, var(--mower-surface, #fff) 82%, transparent);
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 75%, transparent);
  box-shadow: var(--mower-shadow-1);
}

.console-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 700;
  color: var(--mower-text);
}

.console-card-count {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  background: color-mix(in srgb, var(--mower-primary, #8b2942) 12%, transparent);
  color: var(--mower-primary, #8b2942);
}

.subplan-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  user-select: text;
  -webkit-user-select: text;
}

.subplan-chip {
  display: inline-flex;
  align-items: center;
  padding: 5px 11px;
  border-radius: 8px;
  font-size: 13.5px;
  line-height: 1.35;
  font-weight: 600;
  background: color-mix(in srgb, var(--mower-primary, #8b2942) 10%, var(--mower-surface, #fff) 80%);
  color: var(--mower-primary, #8b2942);
  border: 1px solid color-mix(in srgb, var(--mower-primary, #8b2942) 22%, transparent);
}

.live-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.live-badge i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--mower-success, #2d8a64);
}

.screenshot-frame {
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 10px;
  overflow: hidden;
  background: rgba(0, 0, 0, 0.12);
}

.screenshot-frame :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}

/* 右栏时间轴 */
.console-right {
  position: relative;
  isolation: isolate;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 12px;
  border-radius: var(--mower-radius-lg, 14px);
  background: transparent;
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 75%, transparent);
  box-shadow: var(--mower-shadow-1);
  overflow: hidden;
}

.console-right::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: color-mix(in srgb, var(--mower-surface, #fff) 82%, transparent);
  pointer-events: none;
}

.console-view--mobile .console-right {
  padding: 10px;
}

.mobile-room-chips {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  flex: none;
  padding-bottom: 2px;
  scrollbar-width: none;
}

.mobile-room-chips::-webkit-scrollbar {
  display: none;
}

.room-quick-chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 80%, transparent);
  background: color-mix(in srgb, var(--mower-control-surface, #f5f2ec) 68%, transparent);
  color: var(--mower-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.room-quick-chip--active {
  background: var(--mower-primary-block, var(--mower-primary, #8b2942));
  color: var(--mower-primary-text, #fff);
  border-color: transparent;
}

.chip-warn-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mower-warning, #b77729);
}

.timeline-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex: none;
}

.timeline-search {
  flex: 1 1 160px;
  min-width: 120px;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 85%, transparent);
  background: color-mix(in srgb, var(--mower-surface, #fff) 84%, transparent);
}

.timeline-search-icon {
  color: var(--mower-text-muted);
  flex: none;
}

.timeline-search-input {
  width: 100%;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--mower-text);
  font: inherit;
  font-size: 12.5px;
}

.timeline-filter-group {
  display: inline-flex;
  padding: 2px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--mower-text) 6%, transparent);
}

.filter-pill,
.noise-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--mower-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.filter-pill--active {
  background: var(--mower-surface, #fff);
  color: var(--mower-text);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}

.filter-pill--warn.filter-pill--active {
  color: var(--mower-warning, #b77729);
}

.noise-pill {
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 80%, transparent);
}

.noise-pill--active {
  color: var(--mower-primary-text, var(--mower-primary, #8b2942));
  border-color: color-mix(in srgb, var(--mower-primary, #8b2942) 34%, transparent);
  background: var(
    --mower-primary-block,
    color-mix(in srgb, var(--mower-primary, #8b2942) 10%, transparent)
  );
}

.timeline-scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  overflow-anchor: none;
  contain: layout style;
  display: flex;
  flex-direction: column;
  gap: 0;
  padding-right: 4px;
  user-select: text;
  -webkit-user-select: text;
}

.timeline-section-label {
  padding: 1px 0 3px 22px;
  font-size: 11px;
  font-weight: 600;
  color: var(--mower-text-muted);
  user-select: none;
  -webkit-user-select: none;
}

.timeline-section-label--future {
  color: var(--mower-primary-text, var(--mower-primary, #8b2942));
}

.timeline-group-divider {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 18px;
  padding: 2px 0 2px 22px;
  contain: layout style;
  content-visibility: auto;
  contain-intrinsic-size: auto 18px;
  color: var(--mower-text-muted);
  font-size: 11px;
  font-weight: 600;
  user-select: none;
  -webkit-user-select: none;
}

.timeline-load-more {
  align-self: flex-start;
  margin: 2px 0 6px 22px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 80%, transparent);
  background: color-mix(in srgb, var(--mower-control-surface, #f5f2ec) 76%, transparent);
  color: var(--mower-text-muted);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}

.timeline-load-more:hover {
  color: var(--mower-text);
  border-color: color-mix(in srgb, var(--mower-primary, #8b2942) 40%, transparent);
}

.timeline-group-label {
  flex: none;
  padding: 0 4px;
  letter-spacing: 0.03em;
}

.timeline-group-rule {
  flex: 1 1 auto;
  height: 1px;
  background: var(--mower-divider, color-mix(in srgb, var(--mower-text) 14%, transparent));
}

.timeline-empty {
  padding: 10px 8px;
  text-align: center;
  font-size: 12px;
  color: var(--mower-text-muted);
}

/* 左侧时间轴节点 */
.timeline-node {
  position: relative;
  padding: 1px 0 1px 22px;
  contain: layout style;
  content-visibility: auto;
  contain-intrinsic-size: auto 26px;
}

.timeline-node--nested {
  padding: 1px 0 1px 32px;
}

.timeline-rail {
  position: absolute;
  left: 7px;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--mower-divider, color-mix(in srgb, var(--mower-text) 14%, transparent));
}

.timeline-rail--dashed {
  width: 0;
  background: transparent;
  border-left: 1px dashed var(--mower-border, #e2e4ea);
}

.timeline-dot {
  position: absolute;
  left: 4.5px;
  top: 8px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mower-divider, color-mix(in srgb, var(--mower-text) 20%, transparent));
}

.timeline-dot--warn {
  background: var(--mower-warning, #c47222);
}

.timeline-dot--arrange {
  background: var(--mower-primary, #8b2942);
}

.timeline-dot--fold {
  left: 5px;
  top: 9px;
  width: 5px;
  height: 5px;
  background: var(--mower-text-muted);
}

.timeline-dot--future {
  top: 11px;
  width: 6px;
  height: 6px;
  background: var(--mower-page, #fbf9f5);
  border: 1.5px solid var(--mower-primary, #8b2942);
}

.timeline-dot--next {
  background: var(--mower-primary, #8b2942);
}

.timeline-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
}

.entry-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.entry-clock {
  flex: none;
  width: 52px;
  padding-top: 1px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  color: var(--mower-primary-text, var(--mower-primary, #8b2942));
  font-variant-numeric: tabular-nums;
}

.entry-clock--warn {
  color: var(--mower-warning, #c47222);
}

.entry-clock--muted {
  color: var(--mower-text-muted);
}

.folded-calc-pill {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--mower-divider, color-mix(in srgb, var(--mower-text) 14%, transparent));
  background: var(--mower-control-surface, color-mix(in srgb, var(--mower-text) 5%, transparent));
  color: var(--mower-text-muted);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
}

.folded-calc-pill:hover {
  border-color: color-mix(in srgb, var(--mower-primary, #8b2942) 35%, transparent);
  color: var(--mower-text);
}

.folded-chevron {
  transition: transform 140ms ease;
}

.folded-chevron--open {
  transform: rotate(180deg);
}

.folded-calc-details {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 2px;
}

.entry-msg {
  font-size: 12px;
  color: var(--mower-text-muted);
  overflow-wrap: anywhere;
}

.log-entry {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 1px 5px;
  border-radius: 6px;
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--mower-text);
}

.log-entry:hover {
  background: color-mix(in srgb, var(--mower-text) 4%, transparent);
}

.log-entry--warn {
  padding: 4px 8px;
  background: color-mix(in srgb, var(--mower-warning, #b77729) 10%, transparent);
  border-left: 3px solid var(--mower-warning, #b77729);
}

.log-entry--arrange {
  padding: 2px 6px;
  background: color-mix(in srgb, var(--mower-text) 4.5%, transparent);
}

.log-entry--scene {
  font-style: italic;
  color: var(--mower-text-muted);
}

.log-entry--dim {
  opacity: 0.78;
  font-size: 12px;
}

.entry-body {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.repeat-count-badge,
.wait-duration-badge {
  display: inline-block;
  margin-left: 5px;
  padding: 0 5px;
  border-radius: 999px;
  font-family:
    ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'PingFang SC', 'Microsoft YaHei UI',
    'Microsoft YaHei', sans-serif;
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  background: var(--mower-control-surface, color-mix(in srgb, var(--mower-text) 8%, transparent));
  color: var(--mower-text-muted);
}

.entry-detail-toggle {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--mower-text-muted);
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
}

.entry-detail-toggle:hover {
  background: color-mix(in srgb, var(--mower-text) 8%, transparent);
  color: var(--mower-text);
}

.slow-calc-badge {
  display: inline-block;
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 4px;
  font-family:
    ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'PingFang SC', 'Microsoft YaHei UI',
    'Microsoft YaHei', sans-serif;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  background: var(
    --mower-warning-block,
    color-mix(in srgb, var(--mower-warning, #c47222) 15%, transparent)
  );
  color: var(--mower-warning, #c47222);
}

.forecast-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0 6px 2px;
}

.forecast-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mower-text);
  font: inherit;
  font-size: 12px;
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
  user-select: text;
  -webkit-user-select: text;
}

.forecast-toggle-text {
  overflow-wrap: anywhere;
  user-select: text;
  -webkit-user-select: text;
}

.forecast-rooms {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-left: 2px;
}

.forecast-room-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
}

.entry-history-link {
  flex: none;
  color: var(--mower-text-muted);
  display: inline-flex;
  align-items: center;
  user-select: none;
  -webkit-user-select: none;
}

.entry-history-link:hover {
  color: var(--mower-primary, #8b2942);
}

.level-tag {
  display: inline-block;
  margin-right: 6px;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 700;
  background: var(
    --mower-warning-block,
    color-mix(in srgb, var(--mower-warning, #b77729) 18%, transparent)
  );
  color: var(--mower-warning, #b77729);
}

/* 房间名沿用 PlanEditor 语义色；干员名保持正文自然对比度 */
.token-room,
.room-badge {
  display: inline-block;
  padding: 0 5px;
  margin: 0 2px;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 600;
  vertical-align: baseline;
}

.token-room--info,
.room-badge--info {
  color: var(--mower-info, #2e6f9e);
  background: color-mix(in srgb, var(--mower-info, #2e6f9e) 12%, transparent);
}

.token-room--warning,
.room-badge--warning {
  color: var(--mower-warning, #b77729);
  background: color-mix(in srgb, var(--mower-warning, #b77729) 12%, transparent);
}

.token-room--success,
.room-badge--success {
  color: var(--mower-success, #2d8a64);
  background: color-mix(in srgb, var(--mower-success, #2d8a64) 12%, transparent);
}

.token-room--neutral,
.room-badge--neutral {
  color: var(--mower-text);
  background: color-mix(in srgb, var(--mower-text) 8%, transparent);
}

.token-operator {
  display: inline-flex;
  align-items: center;
  margin: 0 2px;
  color: var(--mower-text);
  font-weight: 500;
  vertical-align: middle;
}

/* NOW 分界线 */
.timeline-now-divider {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 0 5px 22px;
  margin: 2px 0;
  user-select: none;
  -webkit-user-select: none;
}

.now-dot {
  position: absolute;
  left: 3px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--mower-text-muted);
}

.now-dot--live {
  background: var(--mower-primary, #8b2942);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mower-primary, #8b2942) 22%, transparent);
}

.now-pill {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--mower-primary, #8b2942);
  color: var(--mower-primary-contrast, #fff);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.now-line {
  flex: 1 1 auto;
  height: 1px;
  background: color-mix(in srgb, var(--mower-primary, #8b2942) 65%, transparent);
}

.now-meta {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  color: var(--mower-text-muted);
}

/* 未来排班任务 */
.future-task-row {
  padding: 2px 0 2px 22px;
}

.future-task-box {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  padding: 2px 4px;
}

.future-task-box--next {
  padding: 7px 10px;
  border-radius: 10px;
  background: var(
    --mower-primary-block,
    color-mix(in srgb, var(--mower-primary, #8b2942) 12%, transparent)
  );
  border: 1px solid color-mix(in srgb, var(--mower-primary, #8b2942) 70%, transparent);
}

.future-task-time {
  flex: none;
  min-width: 64px;
  width: auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-variant-numeric: tabular-nums;
}

.future-rel {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--mower-text);
}

.future-rel--next {
  font-weight: 700;
  color: var(--mower-primary-text, var(--mower-primary, #8b2942));
}

.future-clock {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  color: var(--mower-text-muted);
  white-space: nowrap;
}

.future-task-card {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.future-task-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--mower-text);
}

.future-rooms-toggle {
  padding: 1px 6px;
  border: 0;
  border-radius: 5px;
  background: var(--mower-control-surface, color-mix(in srgb, var(--mower-text) 7%, transparent));
  color: var(--mower-text-muted);
  font: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
}

.future-rooms-toggle:hover {
  color: var(--mower-text);
}

.future-room-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.future-room-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.future-agents {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.future-product-switch,
.future-mastery {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12.5px;
}

.product-item,
.future-mastery-icons {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

/* 暗色主题微调 */
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .cruise-pill,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .cruise-server-eyebrow,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .cruise-standby-pill,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .cruise-hud,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .console-back-btn,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .mobile-tab-bar,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .console-card,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .console-right::before {
  background: color-mix(in srgb, var(--mower-surface, #3b4252) 62%, transparent);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .cruise-server-clock {
  text-shadow: 0 2px 16px rgba(18, 22, 30, 0.72);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .cruise-pill--primary {
  background: var(--mower-primary-block, var(--mower-primary, #8b2942));
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .subplan-chip {
  background: color-mix(in srgb, var(--mower-primary, #8b2942) 22%, var(--mower-surface, #3b4252));
  color: var(--mower-text);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .room-quick-chip {
  background: color-mix(in srgb, var(--mower-control-surface, #434c5e) 68%, transparent);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .filter-pill--active {
  background: color-mix(in srgb, var(--mower-control-surface, #434c5e) 95%, transparent);
}

@media (prefers-reduced-motion: no-preference) {
  .cruise-top-right,
  .cruise-hud-main,
  .cruise-expand-btn {
    transition:
      opacity 260ms cubic-bezier(0.22, 1, 0.36, 1),
      transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .cruise-bottom-stack,
  .cruise-lockscreen--idle {
    transition: transform 320ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .cruise-hud {
    transition:
      background-color 260ms cubic-bezier(0.22, 1, 0.36, 1),
      border-color 260ms cubic-bezier(0.22, 1, 0.36, 1),
      box-shadow 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }
}

.cruise-layer--quiet .cruise-top-right {
  opacity: 0;
  transform: translateY(-6px);
  pointer-events: none;
}

.cruise-layer--quiet .cruise-bottom-stack {
  transform: translateY(34px);
}

.cruise-layer--quiet .cruise-lockscreen--idle {
  transform: translateY(24px);
}

.cruise-layer--quiet .cruise-hud,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark'])
  .cruise-layer--quiet
  .cruise-hud {
  background: transparent;
  border-color: transparent;
  box-shadow: none;
  backdrop-filter: none;
  pointer-events: none;
}

.cruise-layer--quiet .cruise-hud-main,
.cruise-layer--quiet .cruise-expand-btn {
  opacity: 0;
  transform: translateX(-6px);
  pointer-events: none;
}

.cruise-layer--quiet .cruise-countdown-value {
  text-shadow: 0 2px 14px color-mix(in srgb, var(--mower-page, #fbf9f5) 88%, transparent);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark'])
  .cruise-layer--quiet
  .cruise-countdown-value {
  text-shadow: 0 2px 16px rgba(18, 22, 30, 0.78);
}
</style>
