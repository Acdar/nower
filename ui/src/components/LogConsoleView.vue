<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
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
  nextScheduledSummary,
  roomShortCode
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
  waiting: Boolean,
  maintenancePause: { type: Object, default: null },
  stopAfterRound: Boolean,
  logIdle: Boolean,
  mobile: Boolean,
  theme: { type: String, default: 'light' },
  showTaskNames: Boolean,
  autoScroll: Boolean,
  masteryIcons: { type: Array, default: () => [] },
  expanded: Boolean,
  activeTab: { type: String, default: 'timeline' },
  selectedRoom: { type: String, default: null },
  noiseReduction: { type: Boolean, default: true }
})

const emit = defineEmits([
  'update:expanded',
  'update:activeTab',
  'update:selectedRoom',
  'update:noiseReduction'
])

const nowMs = ref(Date.now())
let ticker = null

onMounted(() => {
  ticker = setInterval(() => {
    nowMs.value = Date.now()
  }, 1000)
})

onUnmounted(() => {
  if (ticker) {
    clearInterval(ticker)
    ticker = null
  }
})

const searchQuery = ref('')
const filterMode = ref('all')
const expandedFoldKeys = ref(new Set())
const timelineScrollEl = ref(null)
const hasScreenshot = computed(() => props.scPreview && Boolean(props.scBlob))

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

function toggleFoldedGroup(key) {
  const next = new Set(expandedFoldKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expandedFoldKeys.value = next
}

const structuredTaskRows = computed(() =>
  queueTaskRows(props.taskList, props.operatorNames, props.plan, false)
)

const baseRooms = computed(() =>
  buildBaseMapRooms({
    plan: props.plan,
    logLines: props.logLines,
    taskRows: structuredTaskRows.value,
    nowMs: nowMs.value
  })
)

const warningEntries = computed(() =>
  buildConsoleLogEntries(props.logLines, {
    operatorNames: props.operatorNames,
    facilityPlan: props.plan,
    noiseReduction: false,
    filterMode: 'warn'
  })
)

const warningCount = computed(() => warningEntries.value.length)
const latestWarning = computed(() => warningEntries.value.at(-1) ?? null)

const consoleLogEntries = computed(() =>
  buildConsoleLogEntries(props.logLines, {
    operatorNames: props.operatorNames,
    facilityPlan: props.plan,
    noiseReduction: props.noiseReduction,
    filterMode: filterMode.value,
    selectedRoom: props.selectedRoom,
    searchQuery: searchQuery.value
  })
)

const futureTasks = computed(() =>
  buildConsoleFutureTasks(structuredTaskRows.value, {
    facilityPlan: props.plan,
    selectedRoom: props.selectedRoom,
    searchQuery: searchQuery.value,
    nowMs: nowMs.value
  })
)

const nextTaskSummary = computed(() =>
  nextScheduledSummary(structuredTaskRows.value, props.plan, nowMs.value)
)

const latestNotableLog = computed(() => {
  const reversed = [...consoleLogEntries.value].reverse()
  return reversed.find((entry) => entry.kind === 'log' && !entry.fastCalc) ?? reversed[0] ?? null
})

const dailyStats = computed(() => {
  const total = props.dailyItems.length
  const done = props.dailyItems.filter((item) => item?.done || item?.status === 'done').length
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

const ringRadius = 21
const ringCircumference = 2 * Math.PI * ringRadius
const ringDashOffset = computed(() => {
  const progress = nextTaskSummary.value?.progress ?? 0
  return ringCircumference * (1 - progress)
})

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

watch(
  () => [props.autoScroll, consoleLogEntries.value.length, props.expanded, props.activeTab],
  ([follow, , open, tab]) => {
    if (!follow || !open) return
    if (props.mobile && tab !== 'timeline') return
    const el = timelineScrollEl.value
    if (!el) return
    const nowDivider = el.querySelector('.timeline-now-divider')
    if (nowDivider?.scrollIntoView) {
      nowDivider.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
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
    <!-- 状态 1：巡航 HUD（默认只占极小空间，让立绘充分呈现） -->
    <div v-if="!expanded" class="cruise-layer">
      <div class="cruise-top-right">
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
                  :class="{ 'daily-dot--done': item.done || item.status === 'done' }"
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

        <button
          v-if="logIdle"
          type="button"
          class="cruise-pill cruise-pill--primary"
          @click="toggleExpanded(true)"
        >
          <span>基建控制台</span>
          <n-icon :size="14"><ChevronForwardIcon /></n-icon>
        </button>
      </div>

      <!-- 左下角战术巡航 HUD（仅在有运行态、日志或任务时出现；空闲态留给立绘） -->
      <div v-if="!logIdle" class="cruise-hud" :class="{ 'cruise-hud--mobile': mobile }">
        <div class="cruise-ring-wrap" aria-hidden="true">
          <svg class="cruise-ring-svg" viewBox="0 0 52 52">
            <circle class="cruise-ring-track" cx="26" cy="26" :r="ringRadius" />
            <circle
              class="cruise-ring-progress"
              cx="26"
              cy="26"
              :r="ringRadius"
              :stroke-dasharray="ringCircumference"
              :stroke-dashoffset="ringDashOffset"
            />
          </svg>
          <span class="cruise-ring-text">
            {{ nextTaskSummary ? nextTaskSummary.clockText : running ? 'RUN' : 'IDLE' }}
          </span>
        </div>

        <div class="cruise-hud-main">
          <div class="cruise-hud-top">
            <span class="cruise-hud-label">
              {{
                nextTaskSummary
                  ? '下一排班'
                  : running
                    ? maintenancePause
                      ? '计划暂停中'
                      : '调度巡航中'
                    : '已就绪'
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
              <span class="cruise-task-clock">{{ nextTaskSummary.clock }}</span>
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
        <div v-show="!mobile || activeTab === 'map' || activeTab === 'media'" class="console-left">
          <LogBaseMap
            v-show="!mobile || activeTab === 'map'"
            :rooms="baseRooms"
            :selected-room="selectedRoom"
            :compact="mobile"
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
            <div v-if="consoleLogEntries.length === 0" class="timeline-empty">
              {{ selectedRoom ? '该房间暂无匹配日志' : '暂无日志记录' }}
            </div>

            <template v-for="entry in consoleLogEntries" :key="entry.key">
              <div v-if="entry.kind === 'folded-calc'" class="folded-calc-block">
                <button
                  type="button"
                  class="folded-calc-pill"
                  :aria-expanded="expandedFoldKeys.has(entry.key)"
                  @click="toggleFoldedGroup(entry.key)"
                >
                  <n-icon :size="13"><SparklesIcon /></n-icon>
                  <span>
                    已折叠 {{ entry.count }} 条快速心情推算（{{ entry.firstClock }}–{{
                      entry.lastClock
                    }}，共 {{ entry.totalSec }}s）
                  </span>
                  <n-icon
                    :size="13"
                    class="folded-chevron"
                    :class="{ 'folded-chevron--open': expandedFoldKeys.has(entry.key) }"
                  >
                    <ChevronDownIcon />
                  </n-icon>
                </button>
                <div v-if="expandedFoldKeys.has(entry.key)" class="folded-calc-details">
                  <div v-for="sub in entry.items" :key="sub.key" class="log-entry log-entry--dim">
                    <span class="entry-clock">{{ sub.clock }}</span>
                    <span class="entry-msg">{{ sub.rawText }}</span>
                  </div>
                </div>
              </div>

              <div
                v-else
                class="log-entry"
                :class="{
                  'log-entry--warn': entry.warning,
                  'log-entry--dim': Boolean(entry.fastCalc)
                }"
              >
                <span class="entry-clock">{{ entry.clock || '--:--:--' }}</span>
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
                    <LogInventory v-else-if="token.type === 'inventory'" :items="token.items" />
                    <LogItemToken
                      v-else-if="token.type === 'item'"
                      :name="token.name"
                      :count="token.count"
                    />
                    <LogStage
                      v-else-if="token.type === 'stage'"
                      :code="token.code"
                      :name="token.name"
                    />
                    <span v-else>{{ token.text }}</span>
                  </template>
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
            </template>

            <!-- NOW 分界线 -->
            <div class="timeline-now-divider" role="separator" aria-label="当前时间分界线">
              <span class="now-line" />
              <span class="now-pill">
                <i class="now-dot" :class="{ 'now-dot--live': running && !waiting }" />
                <span>NOW</span>
                <span v-if="logDate" class="now-date">{{ logDate }}</span>
                <span class="now-status">
                  {{ running ? (maintenancePause ? '计划暂停' : '运行中') : '待机' }}
                </span>
              </span>
              <span class="now-line" />
            </div>

            <!-- 未来：即将执行的排班任务 -->
            <div v-if="futureTasks.length === 0" class="timeline-empty">
              {{ selectedRoom ? '该房间暂无待执行任务' : '暂无后续排班任务' }}
            </div>

            <div v-for="item in futureTasks" :key="item.key" class="future-task-row">
              <div class="future-task-time">
                <span class="future-rel">{{ item.relativeLabel }}</span>
                <span class="future-clock">{{ item.clock }}</span>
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

                <div v-if="item.row.roomEntries?.length" class="future-room-list">
                  <div
                    v-for="[roomId, agents] in item.row.roomEntries"
                    :key="roomId"
                    class="future-room-row"
                  >
                    <span class="token-room" :class="`token-room--${facilityTone(roomId, plan)}`">
                      {{ queueTaskRoom(item.row.task, roomId, plan) }}
                    </span>
                    <div class="future-agents">
                      <span
                        v-for="(agent, agentIdx) in agents"
                        :key="`${roomId}:${agentIdx}:${agent}`"
                        class="token-operator"
                      >
                        <LogOperator :name="agent || '_'" :size="20" :show-name="showTaskNames" />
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
        </div>
      </div>
    </div>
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
  justify-content: space-between;
  padding: 6px 2px 14px;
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
  backdrop-filter: blur(16px) saturate(1.1);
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
  backdrop-filter: blur(20px) saturate(1.15);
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

.cruise-ring-wrap {
  position: relative;
  flex: none;
  width: 52px;
  height: 52px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.cruise-hud--mobile .cruise-ring-wrap {
  width: 46px;
  height: 46px;
}

.cruise-ring-svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

.cruise-ring-track {
  fill: none;
  stroke: color-mix(in srgb, var(--mower-text) 12%, transparent);
  stroke-width: 4;
}

.cruise-ring-progress {
  fill: none;
  stroke: var(--mower-primary, #8b2942);
  stroke-width: 4;
  stroke-linecap: round;
  transition: stroke-dashoffset 400ms ease;
}

.cruise-ring-text {
  position: absolute;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--mower-text);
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
}

.cruise-task-clock {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--mower-primary, #8b2942);
  flex: none;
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
  background: color-mix(in srgb, var(--mower-surface, #fff) 78%, transparent);
  backdrop-filter: blur(16px);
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
  flex: 0 0 51%;
  min-width: 340px;
  max-width: 620px;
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
  background: color-mix(in srgb, var(--mower-surface, #fff) 72%, transparent);
  backdrop-filter: blur(18px) saturate(1.1);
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
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: var(--mower-radius-lg, 14px);
  background: color-mix(in srgb, var(--mower-surface, #fff) 74%, transparent);
  backdrop-filter: blur(18px) saturate(1.1);
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 75%, transparent);
  box-shadow: var(--mower-shadow-1);
  overflow: hidden;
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
  background: color-mix(in srgb, var(--mower-surface-muted, #f6f4ef) 68%, transparent);
  color: var(--mower-text-2);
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
  color: var(--mower-primary, #8b2942);
  border-color: color-mix(in srgb, var(--mower-primary, #8b2942) 34%, transparent);
  background: color-mix(in srgb, var(--mower-primary, #8b2942) 10%, transparent);
}

.timeline-scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-right: 4px;
}

.timeline-empty {
  padding: 14px 8px;
  text-align: center;
  font-size: 12.5px;
  color: var(--mower-text-muted);
}

.folded-calc-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.folded-calc-pill {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px dashed color-mix(in srgb, var(--mower-primary, #8b2942) 32%, transparent);
  background: color-mix(in srgb, var(--mower-primary, #8b2942) 7%, transparent);
  color: var(--mower-text-2);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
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
  gap: 3px;
  padding-left: 14px;
  border-left: 2px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 75%, transparent);
}

.log-entry {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 4px 6px;
  border-radius: 7px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--mower-text);
}

.log-entry:hover {
  background: color-mix(in srgb, var(--mower-text) 4%, transparent);
}

.log-entry--warn {
  background: color-mix(in srgb, var(--mower-warning, #b77729) 12%, transparent);
  border-left: 3px solid var(--mower-warning, #b77729);
}

.log-entry--dim {
  opacity: 0.72;
  font-size: 12.5px;
}

.entry-clock {
  flex: none;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  color: var(--mower-text-muted);
  font-variant-numeric: tabular-nums;
}

.entry-body {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}

.entry-history-link {
  flex: none;
  color: var(--mower-text-muted);
  display: inline-flex;
  align-items: center;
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
  background: color-mix(in srgb, var(--mower-warning, #b77729) 22%, transparent);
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
  color: var(--mower-text-2);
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
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 0;
}

.now-line {
  flex: 1 1 auto;
  height: 1px;
  background: linear-gradient(
    90deg,
    transparent,
    color-mix(in srgb, var(--mower-primary, #8b2942) 55%, transparent),
    transparent
  );
}

.now-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mower-primary, #8b2942) 14%, var(--mower-surface, #fff) 86%);
  color: var(--mower-primary, #8b2942);
  font-size: 11px;
  font-weight: 700;
}

.now-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--mower-text-muted);
}

.now-dot--live {
  background: var(--mower-success, #2d8a64);
}

.now-date,
.now-status {
  font-weight: 500;
  color: var(--mower-text-2);
}

/* 未来排班任务 */
.future-task-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--mower-surface-muted, #f6f4ef) 58%, transparent);
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 65%, transparent);
}

.future-task-time {
  flex: none;
  width: 62px;
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

.future-rel {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--mower-primary, #8b2942);
}

.future-clock {
  font-size: 11px;
  color: var(--mower-text-muted);
}

.future-task-card {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.future-task-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  font-size: 13px;
  font-weight: 600;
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
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .cruise-hud,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .console-back-btn,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .mobile-tab-bar,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .console-card,
:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .console-right {
  background: color-mix(in srgb, var(--mower-surface, #3b4252) 68%, transparent);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .cruise-pill--primary {
  background: var(--mower-primary-block, var(--mower-primary, #8b2942));
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .subplan-chip {
  background: color-mix(in srgb, var(--mower-primary, #8b2942) 22%, var(--mower-surface, #3b4252));
  color: var(--mower-text);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .future-task-row {
  background: color-mix(in srgb, var(--mower-surface-muted, #434c5e) 54%, transparent);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .filter-pill--active {
  background: color-mix(in srgb, var(--mower-surface-muted, #434c5e) 95%, transparent);
}
</style>
