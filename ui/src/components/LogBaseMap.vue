<script setup>
import { computed } from 'vue'
import WarningIcon from '@vicons/ionicons5/es/WarningOutline'
import LogOperator from '@/components/LogOperator.vue'
import { orderedRightRooms, ROOM_ZONES } from '@/utils/logConsole'

const props = defineProps({
  rooms: { type: Object, required: true },
  selectedRoom: { type: String, default: null },
  compact: Boolean,
  rightSideRoomOrder: {
    type: Array,
    default: () => ['contact', 'train', 'recycle']
  }
})

const emit = defineEmits(['select-room'])

const leftRows = computed(() =>
  ROOM_ZONES.left.map((row) => row.map((id) => props.rooms[id]).filter(Boolean))
)
const middleRooms = computed(() => ROOM_ZONES.middle.map((id) => props.rooms[id]).filter(Boolean))
const rightRooms = computed(() =>
  orderedRightRooms(props.rightSideRoomOrder)
    .map((id) => props.rooms[id])
    .filter(Boolean)
)

const SHORT_FACILITY_KINDS = {
  贸易站: '贸易',
  制造站: '制造',
  发电站: '发电'
}

function shortFacilityKind(name) {
  return SHORT_FACILITY_KINDS[name] ?? name
}

function compactCountdownLabel(relativeLabel) {
  return relativeLabel === '即将执行' ? '即将' : relativeLabel
}

const hasLiveRoster = computed(() =>
  Object.values(props.rooms).some((room) => room?.agentsSource === 'live')
)

function roomTitle(room) {
  if (room.latestWarning) return room.latestWarning
  const sourceLabel = room.agentsSource === 'live' ? '当前进驻' : '排班预设'
  const roster = room.agents?.length ? room.agents.join('、') : '空闲'
  return `${room.label} · ${sourceLabel}：${roster}`
}

function selectRoom(roomId) {
  emit('select-room', props.selectedRoom === roomId ? null : roomId)
}
</script>

<template>
  <section class="base-map" :class="{ 'base-map--compact': compact }" aria-label="基建实时平面图">
    <div class="base-map-header">
      <div class="base-map-title-group">
        <span class="base-map-title">基建实时态</span>
        <span class="roster-source-pill" :class="{ 'roster-source-pill--live': hasLiveRoster }">
          {{ hasLiveRoster ? '实时驻员' : '排班预设' }}
        </span>
        <span class="base-map-subtitle">点击房间联动筛选右侧时间轴</span>
      </div>
      <div class="base-map-legend" aria-hidden="true">
        <span class="legend-item legend-item--info"><i />贸易</span>
        <span class="legend-item legend-item--warning"><i />制造</span>
        <span class="legend-item legend-item--success"><i />发电</span>
      </div>
    </div>

    <div class="base-map-grid">
      <!-- 左侧 3x3 生产区 -->
      <div class="base-zone base-zone--left">
        <div v-for="(row, rowIndex) in leftRows" :key="rowIndex" class="base-left-row">
          <button
            v-for="room in row"
            :key="room.id"
            type="button"
            class="room-tile"
            :class="[
              `room-tile--${room.tone}`,
              {
                'room-tile--active': selectedRoom === room.id,
                'room-tile--warn': room.warningCount > 0
              }
            ]"
            :aria-pressed="selectedRoom === room.id"
            :aria-label="`${room.label}${room.warningCount ? `，${room.warningCount}条告警` : ''}`"
            :title="roomTitle(room)"
            @click="selectRoom(room.id)"
          >
            <div class="room-top">
              <span class="room-code">{{ room.code }}</span>
              <span v-if="room.warningCount > 0" class="room-warn-dot" title="存在告警">
                <WarningIcon />
              </span>
              <span
                v-else-if="room.nextTask"
                class="room-next-chip"
                :title="
                  room.nextTask.heading
                    ? `${room.nextTask.relativeLabel} · ${room.nextTask.heading}`
                    : room.nextTask.relativeLabel
                "
              >
                {{ compactCountdownLabel(room.nextTask.relativeLabel) }}
              </span>
              <span v-else class="room-kind">{{ shortFacilityKind(room.facilityName) }}</span>
            </div>
            <div class="room-bottom">
              <div class="room-avatars">
                <LogOperator
                  v-for="agent in room.agents"
                  :key="agent"
                  :name="agent"
                  :size="18"
                  hide-hint
                />
              </div>
            </div>
          </button>
        </div>
      </div>

      <!-- 中部控制中枢与宿舍 -->
      <div class="base-zone base-zone--middle">
        <button
          v-for="room in middleRooms"
          :key="room.id"
          type="button"
          class="room-tile room-tile--neutral room-tile--strip"
          :class="{
            'room-tile--active': selectedRoom === room.id,
            'room-tile--warn': room.warningCount > 0
          }"
          :aria-pressed="selectedRoom === room.id"
          :aria-label="`${room.label}${room.warningCount ? `，${room.warningCount}条告警` : ''}`"
          :title="roomTitle(room)"
          @click="selectRoom(room.id)"
        >
          <span class="room-code">{{ room.code }}</span>
          <div class="room-avatars">
            <LogOperator
              v-for="agent in room.agents"
              :key="agent"
              :name="agent"
              :size="compact ? 17 : 18"
              hide-hint
            />
          </div>
          <span v-if="room.warningCount > 0" class="room-warn-dot" title="存在告警">
            <WarningIcon />
          </span>
          <span
            v-else-if="room.nextTask"
            class="room-next-chip"
            :title="
              room.nextTask.heading
                ? `${room.nextTask.relativeLabel} · ${room.nextTask.heading}`
                : room.nextTask.relativeLabel
            "
          >
            {{ compactCountdownLabel(room.nextTask.relativeLabel) }}
          </span>
        </button>
      </div>

      <!-- 右侧辅助设施（会客室 / 加工站 + 办公室 / 训练室 / 回收站） -->
      <div class="base-zone base-zone--right">
        <button
          v-for="room in rightRooms"
          :key="room.id"
          type="button"
          class="room-tile room-tile--neutral room-tile--strip"
          :class="{
            'room-tile--active': selectedRoom === room.id,
            'room-tile--warn': room.warningCount > 0
          }"
          :aria-pressed="selectedRoom === room.id"
          :aria-label="`${room.label}${room.warningCount ? `，${room.warningCount}条告警` : ''}`"
          :title="roomTitle(room)"
          @click="selectRoom(room.id)"
        >
          <span class="room-code">{{ room.code }}</span>
          <div class="room-avatars">
            <LogOperator
              v-for="agent in room.agents"
              :key="agent"
              :name="agent"
              :size="compact ? 17 : 18"
              hide-hint
            />
          </div>
          <span v-if="room.warningCount > 0" class="room-warn-dot" title="存在告警">
            <WarningIcon />
          </span>
          <span
            v-else-if="room.nextTask"
            class="room-next-chip"
            :title="
              room.nextTask.heading
                ? `${room.nextTask.relativeLabel} · ${room.nextTask.heading}`
                : room.nextTask.relativeLabel
            "
          >
            {{ compactCountdownLabel(room.nextTask.relativeLabel) }}
          </span>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.base-map {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--mower-radius-lg, 14px);
  background: color-mix(in srgb, var(--mower-surface, #fff) 64%, transparent);
  backdrop-filter: blur(18px) saturate(1.1);
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 75%, transparent);
  box-shadow: var(--mower-shadow-1, 0 2px 10px rgba(0, 0, 0, 0.06));
}

.base-map--compact {
  padding: 10px;
}

.base-map-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.base-map-title-group {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.base-map-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--mower-text);
}

.roster-source-pill {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  background: color-mix(in srgb, var(--mower-text) 8%, transparent);
  color: var(--mower-text-muted);
}

.roster-source-pill--live {
  background: var(
    --mower-success-block,
    color-mix(in srgb, var(--mower-success, #2d8a64) 14%, transparent)
  );
  color: var(--mower-success-text, var(--mower-success, #2d8a64));
}

.base-map-subtitle {
  font-size: 11px;
  color: var(--mower-text-muted);
}

.base-map-legend {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  color: var(--mower-text-muted);
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.legend-item i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.legend-item--info i {
  background: var(--mower-info, #2e6f9e);
}

.legend-item--warning i {
  background: var(--mower-warning, #b77729);
}

.legend-item--success i {
  background: var(--mower-success, #2d8a64);
}

.base-map-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.52fr) minmax(0, 1.2fr) minmax(0, 0.78fr);
  gap: 7px;
  align-items: stretch;
}

@container (max-width: 560px) {
  .base-map-grid {
    grid-template-columns: minmax(0, 1.32fr) minmax(0, 1fr);
  }

  .base-zone--left {
    grid-column: 1 / -1;
  }
}

.base-map--compact .base-map-grid {
  grid-template-columns: minmax(0, 1fr);
}

.base-map--compact .base-zone--left {
  grid-column: auto;
}

.base-zone--left {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.base-left-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}

.base-zone--middle,
.base-zone--right {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.base-map--compact .base-zone--right {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(105px, 1fr));
  gap: 6px;
}

.room-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 5px;
  min-width: 0;
  min-height: 54px;
  padding: 5px 6px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 78%, transparent);
  background: color-mix(in srgb, var(--mower-control-surface, #f5f2ec) 62%, transparent);
  color: var(--mower-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 140ms ease,
    background-color 140ms ease,
    box-shadow 140ms ease,
    transform 120ms ease;
}

.room-tile:hover {
  border-color: color-mix(in srgb, var(--mower-primary, #8b2942) 45%, transparent);
  background: color-mix(in srgb, var(--mower-surface, #fff) 86%, transparent);
}

.room-tile--strip {
  flex-direction: row;
  align-items: center;
  min-height: 31px;
  padding: 4px 7px;
  gap: 5px;
}

.room-tile--info {
  border-left: 3px solid var(--mower-info, #2e6f9e);
  background: color-mix(in srgb, var(--mower-info, #2e6f9e) 10%, var(--mower-surface, #fff) 72%);
}

.room-tile--warning {
  border-left: 3px solid var(--mower-warning, #b77729);
  background: color-mix(in srgb, var(--mower-warning, #b77729) 10%, var(--mower-surface, #fff) 72%);
}

.room-tile--success {
  border-left: 3px solid var(--mower-success, #2d8a64);
  background: color-mix(in srgb, var(--mower-success, #2d8a64) 10%, var(--mower-surface, #fff) 72%);
}

.room-tile--active {
  border-color: var(--mower-primary, #8b2942);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--mower-primary, #8b2942) 28%, transparent);
  background: color-mix(in srgb, var(--mower-primary, #8b2942) 10%, var(--mower-surface, #fff) 84%);
}

.room-tile--warn {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mower-warning, #b77729) 55%, transparent);
}

.room-tile--active.room-tile--warn {
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--mower-warning, #b77729) 55%, transparent),
    0 0 0 2px color-mix(in srgb, var(--mower-primary, #8b2942) 28%, transparent);
}

.room-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
  min-width: 0;
}

.room-code {
  font-size: 10.5px;
  font-weight: 700;
  color: var(--mower-text);
  white-space: nowrap;
}

.room-kind {
  font-size: 10.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.room-tile--info .room-kind {
  color: var(--mower-info, #2e6f9e);
}

.room-tile--warning .room-kind {
  color: var(--mower-warning, #b77729);
}

.room-tile--success .room-kind {
  color: var(--mower-success, #2d8a64);
}

.room-tile--neutral .room-kind {
  color: var(--mower-text-muted);
}

.room-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}

.room-avatars {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
  line-height: 0;
  min-width: 0;
}

.room-tile--strip .room-avatars {
  margin-inline-end: auto;
  gap: 1.5px;
}

.room-warn-dot {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mower-warning, #b77729) 20%, transparent);
  color: var(--mower-warning, #b77729);
}

.room-warn-dot svg {
  width: 12px;
  height: 12px;
}

.room-next-chip {
  flex: none;
  padding: 0 4px;
  border-radius: 999px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 9.5px;
  line-height: 15px;
  white-space: nowrap;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  background: color-mix(in srgb, var(--mower-text) 8%, transparent);
  color: var(--mower-text);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .base-map {
  background: color-mix(in srgb, var(--mower-surface, #3b4252) 62%, transparent);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .room-tile {
  background: color-mix(in srgb, var(--mower-control-surface, #434c5e) 56%, transparent);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .room-tile--info {
  background: color-mix(in srgb, var(--mower-info, #88c0d0) 14%, var(--mower-surface, #3b4252) 62%);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .room-tile--warning {
  background: color-mix(
    in srgb,
    var(--mower-warning, #ebcb8b) 14%,
    var(--mower-surface, #3b4252) 62%
  );
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .room-tile--success {
  background: color-mix(
    in srgb,
    var(--mower-success, #a3be8c) 14%,
    var(--mower-surface, #3b4252) 62%
  );
}
</style>
