import { describe, expect, it } from 'vitest'
import {
  buildBaseMapRooms,
  buildConsoleFutureTasks,
  buildConsoleLogEntries,
  extractRoomIdsFromLog,
  facilityTone,
  formatCountdownClock,
  formatRelativeCountdown,
  nextScheduledSummary,
  parseFastMoodCalculation
} from './logConsole'

const samplePlan = {
  room_1_1: { name: '贸易站', plans: [{ agent: '能天使' }, { agent: '德克萨斯' }] },
  room_1_2: { name: '制造站', plans: [{ agent: '砾' }] },
  room_1_3: { name: '发电站', plans: [{ agent: '雷蛇' }] },
  central: { plans: [{ agent: '阿米娅' }] },
  dormitory_4: { plans: [{ agent: '重岳' }] }
}

describe('logConsole helpers', () => {
  it('maps PlanEditor semantic colors for facilities and neutral zones', () => {
    expect(facilityTone('room_1_1', samplePlan)).toBe('info')
    expect(facilityTone('room_1_2', samplePlan)).toBe('warning')
    expect(facilityTone('room_1_3', samplePlan)).toBe('success')
    expect(facilityTone('central', samplePlan)).toBe('neutral')
    expect(facilityTone('dormitory_4', samplePlan)).toBe('neutral')
  })

  it('extracts room IDs from structured fields and Chinese/code text', () => {
    expect(
      extractRoomIdsFromLog({
        text: '2026-12-10 10:15:01 WARNING 刷新B101设施状态失败：OCR 无结果',
        level: 'WARNING',
        msg: '刷新B101设施状态失败：OCR 无结果'
      })
    ).toEqual(['room_1_1'])

    expect(
      extractRoomIdsFromLog({
        text: '10:15:31 已安排重岳进驻宿舍4',
        room: 'dormitory_4_low'
      })
    ).toEqual(['dormitory_4'])
  })

  it('folds consecutive sub-second mood calculations when noise reduction is enabled while keeping slow ones and warnings', () => {
    const lines = [
      {
        id: 1,
        at: 1001,
        text: '2026-12-10 10:15:01 WARNING 刷新B101设施状态失败：OCR 无结果',
        t: '2026-12-10 10:15:01',
        level: 'WARNING',
        msg: '刷新B101设施状态失败：OCR 无结果'
      },
      {
        id: 2,
        at: 1002,
        text: '2026-12-10 10:15:24 INFO 基建调度：心情推算完成，耗时 0.006 秒',
        t: '2026-12-10 10:15:24',
        level: 'INFO',
        msg: '基建调度：心情推算完成，耗时 0.006 秒'
      },
      {
        id: 3,
        at: 1003,
        text: '2026-12-10 10:15:25 INFO 基建调度：心情推算完成，耗时 0.002 秒',
        t: '2026-12-10 10:15:25',
        level: 'INFO',
        msg: '基建调度：心情推算完成，耗时 0.002 秒'
      },
      {
        id: 4,
        at: 1004,
        text: '2026-12-10 10:15:25 INFO 副表切换：心情推算完成，耗时 0.023 秒',
        t: '2026-12-10 10:15:25',
        level: 'INFO',
        msg: '副表切换：心情推算完成，耗时 0.023 秒'
      },
      {
        id: 5,
        at: 1005,
        text: '2026-12-10 10:15:25 INFO 基建调度：心情推算完成，耗时 4.220 秒',
        t: '2026-12-10 10:15:25',
        level: 'INFO',
        msg: '基建调度：心情推算完成，耗时 4.220 秒'
      },
      {
        id: 6,
        at: 1006,
        text: '2026-12-10 10:15:28 INFO 已生成宿舍调整任务，执行时间 2026-12-10 10:15:25.937852',
        t: '2026-12-10 10:15:28',
        level: 'INFO',
        msg: '已生成宿舍调整任务，执行时间 2026-12-10 10:15:25.937852',
        room: 'dormitory_4'
      }
    ]

    expect(parseFastMoodCalculation(lines[1])).toEqual({ scope: '基建调度', durationSec: 0.006 })
    expect(parseFastMoodCalculation(lines[4])).toBeNull()

    const entries = buildConsoleLogEntries(lines, {
      operatorNames: ['重岳', '能天使'],
      facilityPlan: samplePlan,
      noiseReduction: true
    })

    expect(entries.map((item) => item.kind)).toEqual(['log', 'folded-calc', 'log', 'log'])
    expect(entries[0].primaryRoomId).toBe('room_1_1')
    expect(entries[0].primaryRoomTone).toBe('info')
    expect(entries[1].count).toBe(3)
    expect(entries[1].totalSec).toBe(0.031)
    expect(entries[2].rawText).toContain('4.220 秒')
    expect(entries[3].tokens.map((t) => t.text).join('')).not.toContain('.937852')

    const rawEntries = buildConsoleLogEntries(lines, {
      operatorNames: ['重岳'],
      facilityPlan: samplePlan,
      noiseReduction: false
    })
    expect(rawEntries).toHaveLength(6)

    const onlyWarnings = buildConsoleLogEntries(lines, {
      facilityPlan: samplePlan,
      filterMode: 'warn'
    })
    expect(onlyWarnings).toHaveLength(1)
    expect(onlyWarnings[0].primaryRoomId).toBe('room_1_1')
  })

  it('aggregates base map rooms, future tasks, and countdown clocks', () => {
    const nowMs = new Date(2026, 11, 10, 10, 0, 0).getTime()
    expect(formatCountdownClock(14 * 60 * 1000 + 5000)).toBe('14:05')
    expect(formatRelativeCountdown(14 * 60 * 1000)).toBe('+14m')
    expect(formatRelativeCountdown(0)).toBe('即将执行')

    const taskRows = [
      {
        key: 't1',
        clock: '10:14:00',
        day: '2026-12-10',
        task: { time: '2026-12-10T10:14:00' },
        roomEntries: [['room_1_1', ['能天使', '德克萨斯']]],
        refreshTargets: [],
        heading: [{ type: 'text', text: '跑单' }],
        actions: []
      },
      {
        key: 't2',
        clock: '10:30:00',
        day: '2026-12-10',
        task: { time: '2026-12-10T10:30:00' },
        roomEntries: [['room_1_2', ['砾']]],
        refreshTargets: [],
        heading: [{ type: 'text', text: '收菜' }],
        actions: []
      }
    ]
    const logLines = [
      {
        text: '2026-12-10 10:15:01 WARNING 刷新B101设施状态失败：OCR 无结果',
        level: 'WARNING',
        msg: '刷新B101设施状态失败：OCR 无结果',
        room: 'room_1_1'
      }
    ]

    const rooms = buildBaseMapRooms({ plan: samplePlan, logLines, taskRows, nowMs })
    expect(Object.keys(rooms)).toHaveLength(17)
    expect(rooms.room_1_1.tone).toBe('info')
    expect(rooms.room_1_1.warningCount).toBe(1)
    expect(rooms.room_1_1.nextTask.relativeLabel).toBe('+14m')
    expect(rooms.room_1_1.agents).toEqual(['能天使', '德克萨斯'])

    const filteredTasks = buildConsoleFutureTasks(taskRows, {
      facilityPlan: samplePlan,
      selectedRoom: 'room_1_2',
      nowMs
    })
    expect(filteredTasks).toHaveLength(1)
    expect(filteredTasks[0].key).toBe('t2')

    const next = nextScheduledSummary(taskRows, samplePlan, nowMs)
    expect(next.clockText).toBe('14:00')
    expect(next.roomLabel).toBe('贸易站 B101')
    expect(next.operators).toEqual(['能天使', '德克萨斯'])
  })
})
