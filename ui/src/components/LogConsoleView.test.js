import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compile, createRenderer, h, nextTick, reactive, watch } from 'vue'
import LogBaseMap from './LogBaseMap.vue'
import LogConsoleView from './LogConsoleView.vue'

vi.mock('vue', async (original) => ({
  ...(await original()),
  Transition: (_, { slots }) => slots.default?.(),
  useSSRContext: () => ({ modules: new Set() })
}))

vi.mock('naive-ui', async () => {
  const { h: renderH } = await import('vue')
  return {
    NIcon: {
      setup:
        (_, { slots }) =>
        () =>
          renderH('span', { class: 'n-icon' }, slots.default?.())
    },
    NPopover: {
      setup:
        (_, { slots }) =>
        () =>
          renderH('div', { class: 'n-popover' }, [slots.trigger?.(), slots.default?.()])
    }
  }
})

const baseMapTemplate = parse(readFileSync(new URL('./LogBaseMap.vue', import.meta.url), 'utf8'))
  .descriptor.template.content
const consoleTemplate = parse(
  readFileSync(new URL('./LogConsoleView.vue', import.meta.url), 'utf8')
)
  .descriptor.template.content.replace(/<Transition\b[^>]*>/gu, '')
  .replace(/<\/Transition>/gu, '')

function createNode(tag = 'root') {
  return {
    tag,
    props: {},
    children: [],
    text: '',
    parent: null,
    style: {},
    value: '',
    classList: { add() {}, remove() {}, contains: () => false },
    addEventListener: () => {},
    removeEventListener: () => {}
  }
}

const renderer = createRenderer({
  createElement: (tag) => createNode(tag),
  createText: (text) => ({ ...createNode('#text'), text }),
  createComment: () => createNode('#comment'),
  insert(child, parent, anchor = null) {
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
    child.parent = parent
    const idx = anchor ? parent.children.indexOf(anchor) : -1
    parent.children.splice(idx < 0 ? parent.children.length : idx, 0, child)
  },
  remove: (child) => {
    const idx = child.parent?.children.indexOf(child) ?? -1
    if (idx >= 0) child.parent.children.splice(idx, 1)
  },
  setText: (node, text) => (node.text = text),
  setElementText: (node, text) => (node.text = text),
  parentNode: (node) => node.parent,
  nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
  patchProp: (node, key, _prev, next) => (node.props[key] = next)
})

function collectNodes(root) {
  return [root, ...root.children.flatMap(collectNodes)]
}

function textContent(node) {
  if (node.tag === '#text') return node.text
  return [node.text, ...node.children.map(textContent)].join('')
}

describe('LogConsoleView', () => {
  let app = null

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 10, 10, 0, 0))
  })

  afterEach(() => {
    app?.unmount()
    app = null
    vi.useRealTimers()
  })

  function mountConsole(initialProps = {}) {
    const state = reactive({
      plan: {
        room_1_1: { name: '贸易站', plans: [{ agent: '能天使' }] },
        room_1_2: { name: '制造站', plans: [{ agent: '砾' }] }
      },
      operatorNames: ['能天使', '砾'],
      logLines: [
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
          text: '2026-12-10 10:15:25 INFO 基建调度：心情推算完成，耗时 0.004 秒',
          t: '2026-12-10 10:15:25',
          level: 'INFO',
          msg: '基建调度：心情推算完成，耗时 0.004 秒'
        }
      ],
      taskList: [
        {
          time: '2026-12-10T10:14:00',
          type: 'run_order',
          display_name: '跑单',
          plan: { room_1_1: ['能天使'] }
        }
      ],
      planCondition: ['线索交流', '但书心情'],
      dailyItems: [
        { id: 'report', title: '读取基报', state: 'done' },
        { id: 'skland', title: '森空岛', state: 'attempted' },
        { id: 'rewards', title: '领取奖励', state: 'pending' }
      ],
      dailyGameDay: '2026-12-10',
      showDailyTasks: true,
      logDate: '2026-12-10',
      scPreview: true,
      scBlob: 'blob:sc',
      running: true,
      workerStatus: '',
      mobile: false,
      concise: false,
      rightSideRoomOrder: ['recycle', 'contact', 'train'],
      roomOperators: {},
      cruiseQuiet: false,
      expanded: false,
      activeTab: 'timeline',
      selectedRoom: null,
      noiseReduction: true,
      ...initialProps
    })

    const ConsoleComponent = {
      ...LogConsoleView,
      ssrRender: undefined,
      render: compile(consoleTemplate, { hoistStatic: false }),
      setup: (props, ctx) => ({ ...LogConsoleView.setup(props, ctx) })
    }

    app = renderer.createApp({
      setup: () => () =>
        h(ConsoleComponent, {
          ...state,
          'onUpdate:expanded': (v) => (state.expanded = v),
          'onUpdate:activeTab': (v) => (state.activeTab = v),
          'onUpdate:selectedRoom': (v) => (state.selectedRoom = v),
          'onUpdate:noiseReduction': (v) => (state.noiseReduction = v),
          'onUpdate:popoverOpen': () => {}
        })
    })

    app.component('n-icon', {
      props: ['size', 'component'],
      setup:
        (props, { slots }) =>
        () =>
          h('span', { class: 'n-icon' }, slots.default?.())
    })
    app.component('n-popover', {
      props: ['trigger', 'placement', 'showArrow'],
      setup:
        (_, { slots }) =>
        () =>
          h('div', { class: 'n-popover' }, [slots.trigger?.(), slots.default?.()])
    })
    app.component('WarningIcon', { setup: () => () => h('span') })
    app.component('ChevronForwardIcon', { setup: () => () => h('span') })
    app.component('ArrowBackIcon', { setup: () => () => h('span') })
    app.component('CloseIcon', { setup: () => () => h('span') })
    app.component('SearchIcon', { setup: () => () => h('span') })
    app.component('SparklesIcon', { setup: () => () => h('span') })
    app.component('TimeIcon', { setup: () => () => h('span') })
    app.component('ChevronDownIcon', { setup: () => () => h('span') })
    const baseMapRoomsHistory = []
    app.component('LogBaseMap', {
      ...LogBaseMap,
      ssrRender: undefined,
      render: compile(baseMapTemplate, { hoistStatic: false }),
      setup: (props, ctx) => {
        watch(
          () => props.rooms,
          (rooms) => baseMapRoomsHistory.push(rooms),
          { immediate: true }
        )
        return { ...LogBaseMap.setup(props, ctx) }
      }
    })
    app.component('LogDailyStatus', {
      props: ['items', 'gameDay', 'logDate', 'loading', 'standalone'],
      setup: (props) => () => h('div', { 'data-daily-status': true }, `今日:${props.items.length}`)
    })
    app.component('LogOperator', {
      props: ['name', 'showName', 'size', 'hideHint'],
      setup: (props) => () => h('span', { 'data-op': props.name }, props.showName ? props.name : '')
    })
    app.component('LogInventory', {
      props: ['items'],
      setup: () => () => h('span')
    })
    app.component('LogItemToken', {
      props: ['token', 'muteExperience'],
      setup: () => () => h('span')
    })
    app.component('LogStage', {
      props: ['code', 'drops'],
      setup: () => () => h('span')
    })
    app.component('ScreenshotPreviewImage', {
      props: ['src'],
      setup: (props) => () => h('img', { src: props.src })
    })
    app.component('SessionLink', {
      props: ['to'],
      setup:
        (_, { slots }) =>
        () =>
          h('a', slots.default?.())
    })
    app.component('TaskActionSubjects', {
      props: ['actions', 'facilityPlan', 'size'],
      setup: () => () => h('span')
    })

    const root = createNode('root')
    app.mount(root)
    const nodes = () => collectNodes(root)
    const findByClass = (cls) =>
      nodes().find((n) =>
        String(n.props.class ?? '')
          .split(' ')
          .includes(cls)
      )
    return { root, state, nodes, findByClass, baseMapRoomsHistory }
  }

  it('shows Cruise HUD by default with colored daily status dots and opens Console filtered to a warning room when warning pill is clicked', async () => {
    const { state, nodes, findByClass } = mountConsole()
    expect(findByClass('cruise-hud')).toBeTruthy()
    expect(findByClass('console-panel')).toBeUndefined()
    expect(textContent(findByClass('cruise-ring-text'))).toBe('14:00')

    const dailyDots = nodes().filter((n) =>
      String(n.props.class ?? '')
        .split(' ')
        .includes('daily-dot')
    )
    expect(dailyDots.map((d) => d.props.class)).toEqual([
      'daily-dot daily-dot--done',
      'daily-dot daily-dot--attempted',
      'daily-dot daily-dot--pending'
    ])
    expect(textContent(findByClass('cruise-top-right'))).toContain('今日 1/3')

    const warnBtn = findByClass('cruise-pill--warn')
    warnBtn.props.onClick()
    await nextTick()

    expect(state.expanded).toBe(true)
    expect(state.selectedRoom).toBe('room_1_1')
    expect(findByClass('console-panel')).toBeTruthy()
    const roomTiles = nodes().filter((n) => String(n.props.class ?? '').includes('room-tile'))
    expect(roomTiles).toHaveLength(19)
    expect(
      roomTiles
        .filter((n) => ['会客', '加工', '回收', '办公', '训练'].includes(textContent(n)))
        .map((n) => textContent(n))
    ).toEqual(['会客', '加工', '回收', '办公', '训练'])
  })

  it('folds fast calculations cleanly along the timeline rail and lets folded pills expand or unfilter by room', async () => {
    const { state, nodes, findByClass } = mountConsole({ expanded: true })
    expect(textContent(findByClass('timeline-scroll'))).toContain('过去 · 已发生')
    expect(textContent(findByClass('timeline-scroll'))).toContain('未来 · 即将执行')
    expect(findByClass('future-task-row--next')).toBeTruthy()

    const foldBtn = findByClass('folded-calc-pill')
    expect(textContent(foldBtn)).toContain('心情推算 ×2')
    expect(findByClass('folded-calc-details')).toBeUndefined()

    foldBtn.props.onClick()
    await nextTick()
    expect(findByClass('folded-calc-details')).toBeTruthy()

    // 点击基建图制造站 B102，应隐藏 B101 的告警和 B101 的跑单任务。
    const b102 = nodes().find((n) => String(n.props['aria-label'] ?? '').includes('B102'))
    b102.props.onClick()
    await nextTick()
    expect(state.selectedRoom).toBe('room_1_2')
    expect(nodes().some((n) => String(n.props.class ?? '').includes('log-entry--warn'))).toBe(false)
    expect(nodes().some((n) => String(n.props.class ?? '').includes('future-task-row'))).toBe(false)
  })

  it('switches mobile tabs cleanly and jumps to timeline when selecting a room in map tab', async () => {
    const { state, nodes, findByClass } = mountConsole({
      mobile: true,
      expanded: true,
      activeTab: 'map'
    })
    const tabs = nodes().filter((n) => n.props.role === 'tab')
    expect(tabs.map((t) => textContent(t).trim())).toEqual(['时间轴', '基建图', '画面与副表'])

    const b101 = nodes().find((n) => String(n.props['aria-label'] ?? '').includes('B101'))
    b101.props.onClick()
    await nextTick()

    expect(state.selectedRoom).toBe('room_1_1')
    expect(state.activeTab).toBe('timeline')
    expect(findByClass('mobile-room-chips')).toBeTruthy()
  })

  it('renders forecast header once and toggles its room roster cleanly', async () => {
    const { findByClass, nodes } = mountConsole({
      expanded: true,
      operatorNames: ['重岳'],
      logLines: [
        {
          id: 50,
          at: 5000,
          t: '2026-12-10 10:15:28',
          level: 'INFO',
          msg: '当前没有可用空床，已生成宿舍调整任务',
          text: '2026-12-10 10:15:28 INFO 当前没有可用空床，已生成宿舍调整任务',
          task: {
            title: '重岳休息',
            header:
              '当前没有可用空床，已生成宿舍调整任务「重岳休息」，执行时间 2026-12-10 10:15:25.937852',
            rooms: [{ id: 'dormitory_4', label: '宿舍4', agents: ['Current', '重岳'] }],
            targets: [],
            backups: [],
            actions: []
          }
        }
      ]
    })

    const forecastBlock = findByClass('forecast-block')
    expect(forecastBlock).toBeTruthy()
    expect(textContent(forecastBlock).match(/已生成宿舍调整任务/g)).toHaveLength(1)
    expect(textContent(forecastBlock)).not.toContain('.937852')
    expect(findByClass('forecast-rooms')).toBeTruthy()
    expect(nodes().find((n) => n.props['data-op'] === 'Current').text).toBe('')

    const toggleBtn = findByClass('forecast-toggle')
    toggleBtn.props.onClick()
    await nextTick()
    expect(findByClass('forecast-rooms')).toBeUndefined()
  })

  it('displays live roster badge, subsystem group dividers, folded scenes, repeat badges, and operation detail toggles', async () => {
    const { findByClass, nodes } = mountConsole({
      expanded: true,
      roomOperators: { room_1_1: ['但书', '龙舌兰'] },
      logLines: [
        {
          id: 1,
          at: 1000,
          t: '2026-12-10 14:13:02',
          level: 'INFO',
          group: 'clue',
          msg: 'Scene 205: 基建放大查看',
          text: '2026-12-10 14:13:02 INFO Scene 205: 基建放大查看'
        },
        {
          id: 2,
          at: 2000,
          t: '2026-12-10 14:13:06',
          level: 'INFO',
          group: 'clue',
          msg: 'Scene 203: 线索主界面',
          text: '2026-12-10 14:13:06 INFO Scene 203: 线索主界面'
        },
        {
          id: 3,
          at: 3000,
          t: '2026-12-10 14:13:08',
          level: 'INFO',
          group: 'clue',
          msg: '检测到产物收取提示，等待消失',
          text: '2026-12-10 14:13:08 INFO 检测到产物收取提示，等待消失'
        },
        {
          id: 4,
          at: 4000,
          t: '2026-12-10 14:13:09',
          level: 'INFO',
          group: 'clue',
          msg: '检测到产物收取提示，等待消失',
          text: '2026-12-10 14:13:09 INFO 检测到产物收取提示，等待消失'
        },
        {
          id: 5,
          at: 5000,
          t: '2026-12-10 14:13:15',
          level: 'INFO',
          msg: '基建调度：正在推算干员工作或休息时的心情变化',
          text: '2026-12-10 14:13:15 INFO 基建调度：正在推算干员工作或休息时的心情变化',
          event: {
            type: 'mood-calculation',
            id: 'op1',
            label: '基建调度',
            phase: 'started',
            anchor: true,
            summary: '基建调度：正在推算干员工作或休息时的心情变化'
          }
        },
        {
          id: 6,
          at: 6000,
          t: '2026-12-10 14:13:15',
          level: 'INFO',
          msg: '推算心情和变化速度',
          text: '2026-12-10 14:13:15 INFO 推算心情和变化速度',
          parent: { type: 'mood-calculation', id: 'op1' }
        },
        {
          id: 7,
          at: 7000,
          t: '2026-12-10 14:13:17',
          level: 'INFO',
          msg: '基建调度：心情推算完成，耗时 2.000 秒',
          text: '2026-12-10 14:13:17 INFO 基建调度：心情推算完成，耗时 2.000 秒',
          parent: { type: 'mood-calculation', id: 'op1' },
          event: {
            type: 'mood-calculation',
            id: 'op1',
            label: '基建调度',
            phase: 'completed',
            anchor: false,
            summary: '基建调度：心情推算完成，耗时 2.000 秒'
          }
        }
      ]
    })

    expect(textContent(findByClass('roster-source-pill'))).toBe('实时驻员')
    expect(textContent(findByClass('timeline-group-label'))).toBe('线索')
    expect(textContent(findByClass('folded-calc-pill'))).toContain('界面跳转 ×2 · 线索主界面')
    expect(textContent(findByClass('repeat-count-badge')).trim()).toBe('×2')

    const detailToggle = findByClass('entry-detail-toggle')
    expect(detailToggle).toBeTruthy()
    expect(nodes().some((n) => textContent(n).includes('推算心情和变化速度'))).toBe(false)

    detailToggle.props.onClick()
    await nextTick()
    expect(nodes().some((n) => textContent(n).includes('推算心情和变化速度'))).toBe(true)
  })

  it('renders every stationed operator across all zones without slice caps and moves due countdown to tile header', async () => {
    const centralOps = ['夕', '令', '重岳', '黍', '余']
    const dorm1Ops = ['玛恩纳', '澄闪', '鸿雪', '维什戴尔', '逻各斯']
    const b101Ops = ['能天使', '拉普兰德', '德克萨斯']

    const { state, nodes } = mountConsole({
      expanded: true,
      mobile: false,
      logLines: [],
      taskList: [
        {
          time: '2026-12-10T10:00:00',
          type: 'run_order',
          display_name: '跑单',
          plan: { room_1_1: b101Ops }
        }
      ],
      roomOperators: {
        room_1_1: b101Ops,
        room_1_2: ['砾', '槐琥', '泡泡'],
        central: centralOps,
        dormitory_1: dorm1Ops
      }
    })

    const tileByCode = (code) =>
      nodes().find(
        (n) =>
          String(n.props.class ?? '')
            .split(' ')
            .includes('room-tile') &&
          collectNodes(n).some(
            (child) =>
              String(child.props.class ?? '')
                .split(' ')
                .includes('room-code') && textContent(child).trim() === code
          )
      )

    const avatarNamesIn = (rootNode) =>
      collectNodes(rootNode)
        .filter((n) => n.props['data-op'])
        .map((n) => n.props['data-op'])

    const findChildByClass = (rootNode, cls) =>
      collectNodes(rootNode).find((n) =>
        String(n.props.class ?? '')
          .split(' ')
          .includes(cls)
      )

    expect(avatarNamesIn(tileByCode('中枢'))).toEqual(centralOps)
    expect(avatarNamesIn(tileByCode('宿舍1'))).toEqual(dorm1Ops)

    const b101 = tileByCode('B101')
    expect(avatarNamesIn(b101)).toEqual(b101Ops)
    expect(avatarNamesIn(findChildByClass(b101, 'room-bottom'))).toEqual(b101Ops)
    expect(
      textContent(findChildByClass(findChildByClass(b101, 'room-top'), 'room-next-chip')).trim()
    ).toBe('即将')

    const b102 = tileByCode('B102')
    expect(textContent(findChildByClass(b102, 'room-kind')).trim()).toBe('制造')

    state.mobile = true
    await nextTick()
    expect(avatarNamesIn(tileByCode('中枢'))).toEqual(centralOps)
    expect(avatarNamesIn(tileByCode('宿舍1'))).toEqual(dorm1Ops)
    expect(avatarNamesIn(tileByCode('B101'))).toEqual(b101Ops)
  })

  it('shows lock-screen server clock, standby state when idle, and larger countdown when active', async () => {
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'))
    const { state, findByClass } = mountConsole({
      running: false,
      logIdle: true,
      logLines: [],
      taskList: []
    })

    expect(findByClass('cruise-lockscreen--idle')).toBeTruthy()
    expect(textContent(findByClass('cruise-server-hm'))).toBe('18:00')
    expect(textContent(findByClass('cruise-standby-pill')).trim()).toBe('Mower 未开启')
    expect(findByClass('cruise-hud')).toBeUndefined()
    expect(findByClass('cruise-pill--primary')).toBeUndefined()

    state.logIdle = false
    state.running = true
    state.taskList = [
      {
        time: '2026-12-10T18:14:00+08:00',
        type: 'run_order',
        display_name: '跑单',
        plan: { room_1_1: ['能天使'] }
      }
    ]
    await nextTick()

    expect(findByClass('cruise-standby-pill')).toBeUndefined()
    expect(textContent(findByClass('cruise-ring-text')).trim()).toBe('14:00')
  })

  it('docks server clock bottom-left once started, shows 工作中 when working, and prefixes cross-day tasks with 1d', async () => {
    vi.setSystemTime(new Date(2026, 11, 10, 22, 0, 0))
    const { state, findByClass, nodes } = mountConsole({
      running: true,
      workerStatus: 'working',
      logIdle: false,
      logLines: [],
      taskList: [
        {
          time: '2026-12-11T01:30:00',
          type: 'run_order',
          display_name: '跑单',
          plan: { room_1_1: ['能天使'] }
        }
      ]
    })

    expect(findByClass('cruise-lockscreen--idle')).toBeUndefined()
    expect(findByClass('cruise-bottom-stack')).toBeTruthy()
    expect(findByClass('cruise-lockscreen--docked')).toBeTruthy()
    expect(textContent(findByClass('cruise-ring-text')).trim()).toBe('工作中')
    expect(textContent(findByClass('cruise-task-clock')).replace(/\s+/g, ' ').trim()).toBe(
      '1d 01:30:00'
    )

    state.expanded = true
    await nextTick()
    expect(
      nodes().some(
        (n) =>
          String(n.props.class ?? '').includes('future-clock') &&
          textContent(n).replace(/\s+/g, ' ').trim() === '1d 01:30'
      )
    ).toBe(true)
  })

  it('toggles cruise-layer--quiet class cleanly with cruiseQuiet prop', async () => {
    const { state, findByClass } = mountConsole({ cruiseQuiet: false })
    expect(findByClass('cruise-layer--quiet')).toBeUndefined()

    state.cruiseQuiet = true
    await nextTick()
    expect(findByClass('cruise-layer--quiet')).toBeTruthy()
  })

  it('enables text selection on log content despite the root userSelect none wrapper', () => {
    const style = parse(readFileSync(new URL('./LogConsoleView.vue', import.meta.url), 'utf8'))
      .descriptor.styles[0].content
    expect(style).toMatch(/\.timeline-scroll\s*\{[^}]*user-select:\s*text/u)
  })

  it('avoids infinite GPU animations and double-blur filters on expanded console surfaces', () => {
    const consoleStyle = parse(
      readFileSync(new URL('./LogConsoleView.vue', import.meta.url), 'utf8')
    ).descriptor.styles[0].content
    const baseMapStyle = parse(readFileSync(new URL('./LogBaseMap.vue', import.meta.url), 'utf8'))
      .descriptor.styles[0].content

    expect(consoleStyle).not.toContain('nowPulse')
    expect(consoleStyle).not.toMatch(/\.now-dot--live\s*\{[^}]*animation:/u)
    expect(consoleStyle).not.toMatch(/\.timeline-scroll\s*\{[^}]*will-change:/u)
    expect(consoleStyle).not.toMatch(/\.console-card\s*\{[^}]*backdrop-filter:/u)
    expect(consoleStyle).not.toMatch(/\.console-right::before\s*\{[^}]*backdrop-filter:/u)
    expect(consoleStyle).not.toMatch(/\.console-back-btn\s*\{[^}]*backdrop-filter:/u)
    expect(baseMapStyle).not.toMatch(/\.base-map\s*\{[^}]*backdrop-filter:/u)
  })

  it('ticks every second in cruise mode and slows to 15s when console is expanded', async () => {
    vi.setSystemTime(new Date(2026, 11, 10, 10, 0, 0))
    const { state, findByClass } = mountConsole({ expanded: false })

    expect(textContent(findByClass('cruise-server-seconds'))).toBe(':00')
    await vi.advanceTimersByTimeAsync(1000)
    await nextTick()
    expect(textContent(findByClass('cruise-server-seconds'))).toBe(':01')

    const spy = vi.spyOn(globalThis, 'setInterval')
    state.expanded = true
    await nextTick()
    expect(spy).toHaveBeenLastCalledWith(expect.any(Function), 15000)

    await vi.advanceTimersByTimeAsync(3000)
    await nextTick()
    state.expanded = false
    await nextTick()
    expect(spy).toHaveBeenLastCalledWith(expect.any(Function), 1000)
    expect(textContent(findByClass('cruise-server-seconds'))).toBe(':04')

    await vi.advanceTimersByTimeAsync(1000)
    await nextTick()
    expect(textContent(findByClass('cruise-server-seconds'))).toBe(':05')
    spy.mockRestore()
  })

  it('uses content-visibility on timeline nodes and caps initial history with a load-more button', async () => {
    const style = parse(readFileSync(new URL('./LogConsoleView.vue', import.meta.url), 'utf8'))
      .descriptor.styles[0].content
    expect(style).toMatch(/\.timeline-node\s*\{[^}]*content-visibility:\s*auto/u)
    expect(style).toMatch(/\.timeline-group-divider\s*\{[^}]*content-visibility:\s*auto/u)

    const logLines = Array.from({ length: 180 }, (_, idx) => ({
      id: idx + 1,
      t: `2026-12-10 10:${String(Math.floor(idx / 60)).padStart(2, '0')}:${String(idx % 60).padStart(2, '0')},000`,
      level: 'INFO',
      msg: `测试日志 ${idx + 1}`
    }))
    const { findByClass, nodes } = mountConsole({ expanded: true, logLines })
    await nextTick()

    const loadMore = findByClass('timeline-load-more')
    expect(loadMore).toBeTruthy()
    expect(textContent(loadMore)).toContain('30')
    expect(
      nodes().filter((n) => String(n.props.class ?? '').includes('timeline-node--past')).length
    ).toBe(150)

    loadMore.props.onClick()
    await nextTick()
    expect(findByClass('timeline-load-more')).toBeUndefined()
    expect(
      nodes().filter((n) => String(n.props.class ?? '').includes('timeline-node--past')).length
    ).toBe(180)
  })

  it('coalesces rapid log bursts and keeps baseRooms stable across ordinary INFO updates', async () => {
    const baseLine = (id, level, msg, room = 'room_1_1') => {
      const t = `2026-12-10 10:00:${String(id % 60).padStart(2, '0')},000`
      return {
        id,
        t,
        level,
        msg,
        text: `${t} ${level} ${msg}`,
        room
      }
    }
    const { state, findByClass, baseMapRoomsHistory } = mountConsole({
      expanded: true,
      logLines: [baseLine(1, 'INFO', '初始日志')]
    })
    await nextTick()

    const roomsRefBefore = baseMapRoomsHistory.at(-1)
    expect(roomsRefBefore).toBeTruthy()
    expect(roomsRefBefore.room_1_1.warningCount).toBe(0)

    state.logLines = [baseLine(1, 'INFO', '初始日志'), baseLine(2, 'INFO', '第2条')]
    await nextTick()
    // 突发内的后续更新应先节流等待 120ms 再同步到时间轴。
    state.logLines = [
      baseLine(1, 'INFO', '初始日志'),
      baseLine(2, 'INFO', '第2条'),
      baseLine(3, 'INFO', '第3条')
    ]
    await nextTick()
    expect(findByClass('timeline-scroll')).toBeTruthy()
    expect(textContent(findByClass('timeline-scroll'))).not.toContain('第3条')

    await vi.advanceTimersByTimeAsync(120)
    await nextTick()
    expect(textContent(findByClass('timeline-scroll'))).toContain('第3条')
    expect(baseMapRoomsHistory.at(-1)).toBe(roomsRefBefore)

    // 出现新的告警时，baseRooms 必须更新以反映房间告警状态。
    await vi.advanceTimersByTimeAsync(120)
    state.logLines = [...state.logLines, baseLine(4, 'WARNING', '房间异常告警', 'room_1_1')]
    await nextTick()
    const roomsRefAfter = baseMapRoomsHistory.at(-1)
    expect(roomsRefAfter).not.toBe(roomsRefBefore)
    expect(roomsRefAfter.room_1_1.warningCount).toBe(1)
  })
})
