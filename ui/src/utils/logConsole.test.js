import { describe, expect, it } from 'vitest'
import {
  buildBaseMapRooms,
  buildConsoleFutureTasks,
  buildConsoleLogEntries,
  calendarDayOffset,
  extractRoomIdsFromLog,
  facilityTone,
  findLatestNotableLog,
  formatCountdownClock,
  formatGameServerClock,
  formatRelativeCountdown,
  nextScheduledSummary,
  orderedRightRooms,
  parseFastMoodCalculation,
  scanConsoleWarnings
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
    expect(Object.keys(rooms)).toHaveLength(19)
    expect(rooms.factory.label).toBe('加工站')
    expect(rooms.recycle.label).toBe('回收站')
    expect(orderedRightRooms(['recycle', 'contact', 'train'])).toEqual([
      'meeting',
      'factory',
      'recycle',
      'contact',
      'train'
    ])
    expect(extractRoomIdsFromLog({ text: '回收站清理完成' })).toEqual(['recycle'])
    expect(extractRoomIdsFromLog({ text: '加工站搓玉开始' })).toEqual(['factory'])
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

  it('uses backend roomOperators when available and falls back to planned roster otherwise', () => {
    const rooms = buildBaseMapRooms({
      plan: samplePlan,
      roomOperators: {
        dormitory_4: ['杜林', 'Current', '重岳', '杜林'],
        room_1_1: ['但书', '龙舌兰']
      },
      logLines: [],
      taskRows: [],
      nowMs: 0
    })
    expect(rooms.dormitory_4.agents).toEqual(['杜林', '重岳'])
    expect(rooms.dormitory_4.agentsSource).toBe('live')
    expect(rooms.room_1_1.agents).toEqual(['但书', '龙舌兰'])
    expect(rooms.room_1_1.agentsSource).toBe('live')
    expect(rooms.room_1_2.agents).toEqual(['砾'])
    expect(rooms.room_1_2.agentsSource).toBe('plan')
  })

  it('preserves subsystem groups, folds Scene hops with waits, deduplicates repeats, and expands details on demand', () => {
    const screenshotLikeLines = [
      {
        id: 1,
        at: 1000,
        t: '2026-12-10 14:13:02',
        level: 'INFO',
        group: 'clue',
        msg: '基建：线索',
        text: '2026-12-10 14:13:02 INFO 基建：线索'
      },
      {
        id: 2,
        at: 2000,
        t: '2026-12-10 14:13:03',
        level: 'INFO',
        group: 'clue',
        msg: 'Scene 205: 基建放大查看',
        text: '2026-12-10 14:13:03 INFO Scene 205: 基建放大查看'
      },
      {
        id: 3,
        at: 5000,
        t: '2026-12-10 14:13:06',
        level: 'INFO',
        group: 'clue',
        msg: 'Scene 203: 线索主界面',
        text: '2026-12-10 14:13:06 INFO Scene 203: 线索主界面'
      },
      {
        id: 4,
        at: 5500,
        t: '2026-12-10 14:13:06',
        level: 'INFO',
        group: 'clue',
        msg: '快速摆放线索',
        text: '2026-12-10 14:13:06 INFO 快速摆放线索'
      },
      {
        id: 5,
        at: 7000,
        t: '2026-12-10 14:13:08',
        level: 'INFO',
        group: 'clue',
        msg: '检测到产物收取提示，等待消失',
        text: '2026-12-10 14:13:08 INFO 检测到产物收取提示，等待消失'
      },
      {
        id: 6,
        at: 8000,
        t: '2026-12-10 14:13:09',
        level: 'INFO',
        group: 'clue',
        msg: '检测到产物收取提示，等待消失',
        text: '2026-12-10 14:13:09 INFO 检测到产物收取提示，等待消失'
      },
      {
        id: 7,
        at: 11000,
        t: '2026-12-10 14:13:13',
        level: 'INFO',
        group: 'clue',
        msg: 'Scene 9: 正在提交反馈至神经',
        text: '2026-12-10 14:13:13 INFO Scene 9: 正在提交反馈至神经'
      },
      {
        id: 8,
        at: 13000,
        t: '2026-12-10 14:13:15',
        level: 'INFO',
        group: 'clue',
        msg: 'Scene 213: 传递线索',
        text: '2026-12-10 14:13:15 INFO Scene 213: 传递线索'
      },
      {
        id: 9,
        at: 14000,
        t: '2026-12-10 14:13:28',
        level: 'INFO',
        group: 'credit-shop',
        msg: 'Start: 信用商店购物',
        text: '2026-12-10 14:13:28 INFO Start: 信用商店购物'
      },
      {
        id: 10,
        at: 15000,
        t: '2026-12-10 14:13:29',
        level: 'INFO',
        group: 'credit-shop',
        msg: 'Scene 5: 导航栏返回',
        text: '2026-12-10 14:13:29 INFO Scene 5: 导航栏返回'
      }
    ]

    const folded = buildConsoleLogEntries(screenshotLikeLines, {
      facilityPlan: samplePlan,
      noiseReduction: true
    })
    expect(folded.map((e) => e.kind)).toEqual([
      'group',
      'log',
      'folded-scene',
      'log',
      'log',
      'folded-scene',
      'group',
      'log',
      'log'
    ])
    expect(folded[0].label).toBe('线索')
    expect(folded[2].count).toBe(2)
    expect(folded[2].lastComment).toBe('线索主界面')
    expect(folded[4].repeatCount).toBe(2)
    expect(folded[4].lastClock).toBe('14:13:09')
    expect(folded[5].totalWaitLabel).toBe('2.0s')
    expect(folded[6].label).toBe('信用商店购物')

    // Structured operation child details expand only when its detailKey is in expandedDetailKeys.
    const opLines = [
      {
        id: 21,
        at: 21000,
        t: '2026-12-10 10:15:24',
        level: 'INFO',
        msg: '基建调度：正在推算干员工作或休息时的心情变化',
        text: '2026-12-10 10:15:24 INFO 基建调度：正在推算干员工作或休息时的心情变化',
        event: {
          type: 'mood-calculation',
          id: 'm10',
          label: '基建调度',
          phase: 'started',
          anchor: true,
          summary: '基建调度：正在推算干员工作或休息时的心情变化'
        }
      },
      {
        id: 22,
        at: 22000,
        t: '2026-12-10 10:15:24',
        level: 'INFO',
        msg: '推算心情和变化速度',
        text: '2026-12-10 10:15:24 INFO 推算心情和变化速度',
        parent: { type: 'mood-calculation', id: 'm10' }
      },
      {
        id: 23,
        at: 23000,
        t: '2026-12-10 10:15:24',
        level: 'INFO',
        msg: '基建调度：心情推算完成，耗时 2.500 秒',
        text: '2026-12-10 10:15:24 INFO 基建调度：心情推算完成，耗时 2.500 秒',
        parent: { type: 'mood-calculation', id: 'm10' },
        event: {
          type: 'mood-calculation',
          id: 'm10',
          label: '基建调度',
          phase: 'completed',
          anchor: false,
          summary: '基建调度：心情推算完成，耗时 2.500 秒'
        }
      }
    ]
    const collapsedOp = buildConsoleLogEntries(opLines, { noiseReduction: true, running: true })
    expect(collapsedOp).toHaveLength(1)
    expect(collapsedOp[0].expandable).toBe(true)

    const expandedOp = buildConsoleLogEntries(opLines, {
      noiseReduction: true,
      running: true,
      expandedDetailKeys: new Set([collapsedOp[0].detailKey])
    })
    expect(expandedOp).toHaveLength(2)
    expect(expandedOp[1].nestedDetail).toBe(true)
    expect(expandedOp[1].rawText).toContain('推算心情和变化速度')
  })

  it('collapses backend mood-calculation lifecycles, folds fast calcs, keeps slow calcs, and suppresses operation details', () => {
    const structuredLines = [
      {
        id: 101,
        at: 2001,
        t: '2026-12-10 10:15:24',
        level: 'INFO',
        msg: '基建调度：正在推算干员工作或休息时的心情变化',
        text: '2026-12-10 10:15:24 INFO 基建调度：正在推算干员工作或休息时的心情变化',
        log_parent: { type: 'mood-calculation', id: 'm1' },
        event: {
          type: 'mood-calculation',
          id: 'm1',
          label: '基建调度',
          phase: 'started',
          anchor: true,
          summary: '基建调度：正在推算干员工作或休息时的心情变化'
        }
      },
      {
        id: 102,
        at: 2002,
        t: '2026-12-10 10:15:24',
        level: 'INFO',
        msg: '推算心情和变化速度（推算从已有心情读数开始）',
        text: '2026-12-10 10:15:24 INFO 推算心情和变化速度（推算从已有心情读数开始）',
        parent: { type: 'mood-calculation', id: 'm1' }
      },
      {
        id: 103,
        at: 2003,
        t: '2026-12-10 10:15:24',
        level: 'INFO',
        msg: '基建调度：心情推算完成，耗时 0.006 秒',
        text: '2026-12-10 10:15:24 INFO 基建调度：心情推算完成，耗时 0.006 秒',
        parent: { type: 'mood-calculation', id: 'm1' },
        event: {
          type: 'mood-calculation',
          id: 'm1',
          label: '基建调度',
          phase: 'completed',
          anchor: false,
          summary: '基建调度：心情推算完成，耗时 0.006 秒'
        }
      },
      {
        id: 104,
        at: 2004,
        t: '2026-12-10 10:15:25',
        level: 'INFO',
        msg: '副表切换：正在推算干员工作或休息时的心情变化',
        text: '2026-12-10 10:15:25 INFO 副表切换：正在推算干员工作或休息时的心情变化',
        event: {
          type: 'mood-calculation',
          id: 'm2',
          label: '副表切换',
          phase: 'started',
          anchor: true,
          summary: '副表切换：正在推算干员工作或休息时的心情变化'
        }
      },
      {
        id: 105,
        at: 2005,
        t: '2026-12-10 10:15:25',
        level: 'INFO',
        msg: '推算心情和变化速度（推算从已有心情读数开始）',
        text: '2026-12-10 10:15:25 INFO 推算心情和变化速度（推算从已有心情读数开始）',
        parent: { type: 'mood-calculation', id: 'm2' }
      },
      {
        id: 106,
        at: 2006,
        t: '2026-12-10 10:15:25',
        level: 'INFO',
        msg: '副表切换：心情推算完成，耗时 0.023 秒',
        text: '2026-12-10 10:15:25 INFO 副表切换：心情推算完成，耗时 0.023 秒',
        parent: { type: 'mood-calculation', id: 'm2' },
        event: {
          type: 'mood-calculation',
          id: 'm2',
          label: '副表切换',
          phase: 'completed',
          anchor: false,
          summary: '副表切换：心情推算完成，耗时 0.023 秒'
        }
      },
      {
        id: 107,
        at: 2007,
        t: '2026-12-10 10:15:25',
        level: 'INFO',
        msg: 'tap: (100, 200)',
        text: '2026-12-10 10:15:25 INFO tap: (100, 200)'
      },
      {
        id: 108,
        at: 2008,
        t: '2026-12-10 10:15:26',
        level: 'INFO',
        msg: '基建调度：正在推算干员工作或休息时的心情变化',
        text: '2026-12-10 10:15:26 INFO 基建调度：正在推算干员工作或休息时的心情变化',
        event: {
          type: 'mood-calculation',
          id: 'm3',
          label: '基建调度',
          phase: 'started',
          anchor: true,
          summary: '基建调度：正在推算干员工作或休息时的心情变化'
        }
      },
      {
        id: 109,
        at: 2009,
        t: '2026-12-10 10:15:26',
        level: 'INFO',
        msg: '基建调度：心情推算完成，耗时 4.220 秒',
        text: '2026-12-10 10:15:26 INFO 基建调度：心情推算完成，耗时 4.220 秒',
        parent: { type: 'mood-calculation', id: 'm3' },
        event: {
          type: 'mood-calculation',
          id: 'm3',
          label: '基建调度',
          phase: 'completed',
          anchor: false,
          summary: '基建调度：心情推算完成，耗时 4.220 秒'
        }
      }
    ]

    const entries = buildConsoleLogEntries(structuredLines, {
      facilityPlan: samplePlan,
      noiseReduction: true,
      running: true
    })
    expect(entries.map((e) => e.kind)).toEqual(['folded-calc', 'log'])
    expect(entries[0].count).toBe(2)
    expect(entries[0].totalSec).toBe(0.029)
    expect(entries[1].slowCalc).toEqual({ scope: '基建调度', durationSec: 4.22 })

    const unfolded = buildConsoleLogEntries(structuredLines, {
      facilityPlan: samplePlan,
      noiseReduction: false,
      running: true
    })
    expect(unfolded.map((e) => e.kind)).toEqual(['log', 'log', 'log', 'log'])
    expect(unfolded.some((e) => e.rawText.includes('tap:'))).toBe(true)
  })

  it('formats Asia/Shanghai server clock and runs lightweight warning/notable log scans', () => {
    const server = formatGameServerClock(Date.UTC(2026, 11, 10, 8, 57, 14))
    expect(server.time).toBe('16:57')
    expect(server.seconds).toBe('14')
    expect(server.fullTime).toBe('16:57:14')
    expect(server.dateLabel).toContain('12月10日')
    expect(server.zoneLabel).toBe('游戏服务器时间 · UTC+8')

    const lines = [
      { id: 1, text: '2026-12-10 16:50:00 INFO 准备巡航' },
      { id: 2, text: '2026-12-10 16:51:00 WARNING 刷新B101设施状态失败' },
      { id: 3, text: '2026-12-10 16:52:00 INFO Scene 205: 基建放大查看' },
      { id: 4, text: '2026-12-10 16:53:00 INFO 基建调度：心情推算完成，耗时 0.005 秒' }
    ]
    const warnings = scanConsoleWarnings(lines)
    expect(warnings.count).toBe(1)
    expect(warnings.latest.primaryRoomId).toBe('room_1_1')
    expect(warnings.byRoom.get('room_1_1')?.count).toBe(1)

    const notable = findLatestNotableLog(lines)
    expect(notable?.rawText).toContain('刷新B101设施状态失败')
    expect(notable?.clock).toBe('16:51:00')
  })

  it('computes calendar day offsets and formats >= 24h countdowns cleanly', () => {
    const baseMs = new Date(2026, 11, 10, 22, 0, 0).getTime()
    const sameDayMs = new Date(2026, 11, 10, 23, 55, 0).getTime()
    const tomorrowMs = new Date(2026, 11, 11, 1, 30, 0).getTime()
    const twoDaysLaterMs = new Date(2026, 11, 12, 8, 0, 0).getTime()

    expect(calendarDayOffset(sameDayMs, baseMs)).toBe(0)
    expect(calendarDayOffset(tomorrowMs, baseMs)).toBe(1)
    expect(calendarDayOffset(twoDaysLaterMs, baseMs)).toBe(2)

    expect(formatCountdownClock((26 * 3600 + 15 * 60) * 1000)).toBe('1d 02:15:00')
    expect(formatRelativeCountdown((26 * 3600 + 15 * 60) * 1000)).toBe('+1d2h15m')

    const rows = [
      {
        key: 'tomorrow',
        clock: '01:30:00',
        day: '2026-12-11',
        heading: [{ type: 'text', text: '跑单' }],
        roomEntries: [['room_1_1', ['能天使']]],
        actions: [],
        task: { time: '2026-12-11T01:30:00' }
      }
    ]
    const future = buildConsoleFutureTasks(rows, { facilityPlan: samplePlan, nowMs: baseMs })
    expect(future[0].dayOffset).toBe(1)
    expect(nextScheduledSummary(rows, samplePlan, baseMs)?.dayOffset).toBe(1)
  })
})
