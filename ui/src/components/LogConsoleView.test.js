import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compile, createRenderer, h, nextTick, reactive } from 'vue'
import LogBaseMap from './LogBaseMap.vue'
import LogConsoleView from './LogConsoleView.vue'

vi.mock('vue', async (original) => ({
  ...(await original()),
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
).descriptor.template.content

function createNode(tag = 'root') {
  return {
    tag,
    props: {},
    children: [],
    text: '',
    parent: null,
    style: {},
    value: '',
    addEventListener: () => {},
    removeEventListener: () => {}
  }
}

const renderer = createRenderer({
  createElement: (tag) => createNode(tag),
  createText: (text) => createNode('#text'),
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
      dailyItems: [{ key: 'report', label: '读取基报', done: true }],
      dailyGameDay: '2026-12-10',
      showDailyTasks: true,
      logDate: '2026-12-10',
      scPreview: true,
      scBlob: 'blob:sc',
      running: true,
      mobile: false,
      expanded: false,
      activeTab: 'timeline',
      selectedRoom: null,
      noiseReduction: true,
      ...initialProps
    })

    app = renderer.createApp({
      setup: () => () =>
        h(
          {
            ...LogConsoleView,
            ssrRender: undefined,
            render: compile(consoleTemplate, { hoistStatic: false }),
            setup: (props, ctx) => ({ ...LogConsoleView.setup(props, ctx) })
          },
          {
            ...state,
            'onUpdate:expanded': (v) => (state.expanded = v),
            'onUpdate:activeTab': (v) => (state.activeTab = v),
            'onUpdate:selectedRoom': (v) => (state.selectedRoom = v),
            'onUpdate:noiseReduction': (v) => (state.noiseReduction = v)
          }
        )
    })

    app.component('LogBaseMap', {
      ...LogBaseMap,
      ssrRender: undefined,
      render: compile(baseMapTemplate, { hoistStatic: false }),
      setup: (props, ctx) => ({ ...LogBaseMap.setup(props, ctx) })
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
      props: ['name', 'count'],
      setup: () => () => h('span')
    })
    app.component('LogStage', {
      props: ['code', 'name'],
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
    return { root, state, nodes, findByClass }
  }

  it('shows Cruise HUD by default and opens Console filtered to a warning room when warning pill is clicked', async () => {
    const { state, nodes, findByClass } = mountConsole()
    expect(findByClass('cruise-hud')).toBeTruthy()
    expect(findByClass('console-panel')).toBeUndefined()
    expect(textContent(findByClass('cruise-ring-text'))).toBe('14:00')

    const warnBtn = findByClass('cruise-pill--warn')
    warnBtn.props.onClick()
    await nextTick()

    expect(state.expanded).toBe(true)
    expect(state.selectedRoom).toBe('room_1_1')
    expect(findByClass('console-panel')).toBeTruthy()
    expect(nodes().filter((n) => String(n.props.class ?? '').includes('room-tile'))).toHaveLength(
      17
    )
  })

  it('folds fast calculations and lets folded pills expand or unfilter by room', async () => {
    const { state, nodes, findByClass } = mountConsole({ expanded: true })
    const foldBtn = findByClass('folded-calc-pill')
    expect(textContent(foldBtn)).toContain('已折叠 2 条快速心情推算')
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
})
