<script setup>
import { computed } from 'vue'
import WarningIcon from '@vicons/ionicons5/es/WarningOutline'
import LogOperator from '@/components/LogOperator.vue'
import { ROOM_ZONES } from '@/utils/logConsole'

const props = defineProps({
  rooms: { type: Object, required: true },
  selectedRoom: { type: String, default: null },
  compact: Boolean
})

const emit = defineEmits(['select-room'])

const leftRows = computed(() =>
  ROOM_ZONES.left.map((row) => row.map((id) => props.rooms[id]).filter(Boolean))
)
const middleRooms = computed(() => ROOM_ZONES.middle.map((id) => props.rooms[id]).filter(Boolean))
const rightRooms = computed(() => ROOM_ZONES.right.map((id) => props.rooms[id]).filter(Boolean))

function selectRoom(roomId) {
  emit('select-room', props.selectedRoom === roomId ? null : roomId)
}
</script>

<template>
  <section class="base-map" :class="{ 'base-map--compact': compact }" aria-label="基建实时平面图">
    <div class="base-map-header">
      <div class="base-map-title-group">
        <span class="base-map-title">基建实时态</span>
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
            :title="room.latestWarning || room.label"
            @click="selectRoom(room.id)"
          >
            <div class="room-top">
              <span class="room-code">{{ room.code }}</span>
              <span class="room-kind">{{ room.facilityName }}</span>
            </div>
            <div class="room-bottom">
              <div class="room-avatars">
                <LogOperator
                  v-for="agent in room.agents.slice(0, compact ? 2 : 3)"
                  :key="agent"
                  :name="agent"
                  :size="compact ? 18 : 20"
                  hide-hint
                />
              </div>
              <span v-if="room.warningCount > 0" class="room-warn-dot" title="存在告警">
                <WarningIcon />
              </span>
              <span v-else-if="room.nextTask" class="room-next-chip">
                {{ room.nextTask.relativeLabel }}
              </span>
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
          :title="room.latestWarning || room.label"
          @click="selectRoom(room.id)"
        >
          <span class="room-code">{{ room.code }}</span>
          <div class="room-avatars">
            <LogOperator
              v-for="agent in room.agents.slice(0, compact ? 3 : 4)"
              :key="agent"
              :name="agent"
              :size="compact ? 16 : 18"
              hide-hint
            />
          </div>
          <span v-if="room.warningCount > 0" class="room-warn-dot" title="存在告警">
            <WarningIcon />
          </span>
          <span v-else-if="room.nextTask" class="room-next-chip">
            {{ room.nextTask.relativeLabel }}
          </span>
        </button>
      </div>

      <!-- 右侧辅助设施 -->
      <div class="base-zone base-zone--right">
        <button
          v-for="room in rightRooms"
          :key="room.id"
          type="button"
          class="room-tile room-tile--neutral"
          :class="{
            'room-tile--active': selectedRoom === room.id,
            'room-tile--warn': room.warningCount > 0
          }"
          :aria-pressed="selectedRoom === room.id"
          :aria-label="`${room.label}${room.warningCount ? `，${room.warningCount}条告警` : ''}`"
          :title="room.latestWarning || room.label"
          @click="selectRoom(room.id)"
        >
          <div class="room-top">
            <span class="room-code">{{ room.code }}</span>
          </div>
          <div class="room-bottom">
            <div class="room-avatars">
              <LogOperator
                v-for="agent in room.agents.slice(0, 2)"
                :key="agent"
                :name="agent"
                :size="compact ? 16 : 18"
                hide-hint
              />
            </div>
            <span v-if="room.warningCount > 0" class="room-warn-dot" title="存在告警">
              <WarningIcon />
            </span>
            <span v-else-if="room.nextTask" class="room-next-chip">
              {{ room.nextTask.relativeLabel }}
            </span>
          </div>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.base-map {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--mower-radius-lg, 14px);
  background: color-mix(in srgb, var(--mower-surface, #fff) 72%, transparent);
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
  grid-template-columns: minmax(0, 1.55fr) minmax(0, 1.05fr) minmax(0, 0.62fr);
  gap: 8px;
  align-items: stretch;
}

.base-map--compact .base-map-grid {
  grid-template-columns: minmax(0, 1fr);
}

.base-zone--left {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.base-left-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.base-zone--middle {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.base-zone--right {
  display: grid;
  grid-template-rows: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.base-map--compact .base-zone--right {
  grid-template-rows: none;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.room-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 5px;
  min-width: 0;
  min-height: 54px;
  padding: 6px 8px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--mower-border, #e2e4ea) 78%, transparent);
  background: color-mix(in srgb, var(--mower-surface-muted, #f6f4ef) 62%, transparent);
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
  padding: 4px 8px;
  gap: 6px;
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
  gap: 4px;
  min-width: 0;
}

.room-code {
  font-size: 11px;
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
  gap: 2px;
  min-width: 0;
  overflow: hidden;
}

.room-tile--strip .room-avatars {
  margin-inline-end: auto;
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
  padding: 1px 5px;
  border-radius: 999px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  background: color-mix(in srgb, var(--mower-text) 8%, transparent);
  color: var(--mower-text-2);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .base-map {
  background: color-mix(in srgb, var(--mower-surface, #3b4252) 66%, transparent);
}

:is(html[data-mower-theme='dark'], html[data-window-shell-theme='dark']) .room-tile {
  background: color-mix(in srgb, var(--mower-surface-muted, #434c5e) 56%, transparent);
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
