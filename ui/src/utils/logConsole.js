import { formatFacilityLabel } from './base_facilities'
import { createLogRowPresenter } from './logPresentation'
import { normalizeLogSource } from './logSource'

export const ROOM_ZONES = {
  left: [
    ['room_1_1', 'room_1_2', 'room_1_3'],
    ['room_2_1', 'room_2_2', 'room_2_3'],
    ['room_3_1', 'room_3_2', 'room_3_3']
  ],
  middle: ['central', 'dormitory_1', 'dormitory_2', 'dormitory_3', 'dormitory_4'],
  right: ['meeting', 'contact', 'train']
}

export const ALL_ROOM_IDS = [...ROOM_ZONES.left.flat(), ...ROOM_ZONES.middle, ...ROOM_ZONES.right]

const ALL_ROOM_SET = new Set(ALL_ROOM_IDS)

const PLACEHOLDER_AGENTS = new Set(['', '_', 'Current', 'Free', 'Empty'])

const FACILITY_TONE_BY_NAME = {
  贸易站: 'info',
  制造站: 'warning',
  发电站: 'success'
}

const SHORT_FIXED_CODES = {
  central: '中枢',
  meeting: '会客',
  contact: '办公',
  train: '训练',
  factory: '加工',
  recycle: '回收'
}

const KNOWN_TEXT_ROOM_ALIASES = [
  ['控制中枢', 'central'],
  ['会客室', 'meeting'],
  ['办公室', 'contact'],
  ['训练室', 'train'],
  ['加工站', 'factory'],
  ['回收站', 'recycle']
]

const FAST_CALC_PATTERN =
  /^(?:(?<scope>[^：:\r\n]+)[：:])?\s*心情推算完成(?:[，,]\s*耗时\s*(?<sec>\d+(?:\.\d+)?)\s*秒)?/u

const MICROSECOND_TAIL = /(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\.\d+/gu

export function facilityTone(roomId, plan = {}) {
  if (typeof roomId !== 'string' || !roomId) return 'neutral'
  const match = /^room_([1-3])_([1-3])$/.exec(roomId)
  if (match) {
    const name = plan?.[roomId]?.name
    return FACILITY_TONE_BY_NAME[name] ?? 'neutral'
  }
  return 'neutral'
}

export function roomShortCode(roomId) {
  if (typeof roomId !== 'string') return ''
  const prod = /^room_([1-3])_([1-3])$/.exec(roomId)
  if (prod) return `B${prod[1]}0${prod[2]}`
  const dorm = /^dormitory_([1-4])(?:_low)?$/.exec(roomId)
  if (dorm) return `宿舍${dorm[1]}`
  return SHORT_FIXED_CODES[roomId] ?? roomId
}

export function normalizeCanonicalRoomId(roomId) {
  if (typeof roomId !== 'string' || !roomId) return null
  const dorm = /^dormitory_([1-4])(?:_low)?$/.exec(roomId)
  if (dorm) return `dormitory_${dorm[1]}`
  return ALL_ROOM_SET.has(roomId) ? roomId : null
}

function addRoomId(target, candidate) {
  const canonical = normalizeCanonicalRoomId(candidate)
  if (canonical) target.add(canonical)
}

export function extractRoomIdsFromText(text) {
  if (typeof text !== 'string' || !text) return []
  const ids = new Set()
  for (const match of text.matchAll(/\broom_([1-3])_([1-3])\b/gu)) {
    addRoomId(ids, `room_${match[1]}_${match[2]}`)
  }
  for (const match of text.matchAll(/\bB([1-3])0([1-3])\b/gu)) {
    addRoomId(ids, `room_${match[1]}_${match[2]}`)
  }
  for (const match of text.matchAll(/dormitory_([1-4])(?:_low)?\b/gu)) {
    addRoomId(ids, `dormitory_${match[1]}`)
  }
  for (const match of text.matchAll(/宿舍([1-4])/gu)) {
    addRoomId(ids, `dormitory_${match[1]}`)
  }
  for (const match of text.matchAll(/([1-4])层宿舍/gu)) {
    addRoomId(ids, `dormitory_${match[1]}`)
  }
  for (const [label, id] of KNOWN_TEXT_ROOM_ALIASES) {
    if (text.includes(label)) addRoomId(ids, id)
  }
  return [...ids]
}

export function extractRoomIdsFromLog(line) {
  const ids = new Set()
  addRoomId(ids, line?.room)
  addRoomId(ids, line?.event?.room)
  const rooms = line?.task?.presentation?.rooms ?? line?.event?.rooms ?? []
  for (const entry of rooms) {
    addRoomId(ids, typeof entry === 'string' ? entry : entry?.id)
  }
  const plan = line?.task?.plan
  if (plan && typeof plan === 'object') {
    for (const roomId of Object.keys(plan)) addRoomId(ids, roomId)
  }
  for (const id of extractRoomIdsFromText(line?.msg ?? line?.text ?? '')) {
    addRoomId(ids, id)
  }
  return [...ids]
}

export function extractRoomIdsFromTaskRow(row) {
  const ids = new Set()
  for (const [roomId] of row?.roomEntries ?? []) addRoomId(ids, roomId)
  for (const target of row?.refreshTargets ?? []) addRoomId(ids, target?.id)
  addRoomId(ids, row?.mastery?.room)
  const meta = typeof row?.task?.meta_data === 'string' ? row.task.meta_data : ''
  for (const id of extractRoomIdsFromText(meta)) addRoomId(ids, id)
  for (const token of row?.heading ?? []) {
    if (token?.text) {
      for (const id of extractRoomIdsFromText(token.text)) addRoomId(ids, id)
    }
  }
  return [...ids]
}

export function parseFastMoodCalculation(line) {
  const level = String(line?.level ?? 'INFO').toUpperCase()
  if (['WARNING', 'WARN', 'ERROR', 'CRITICAL'].includes(level)) return null
  const msg = String(line?.msg ?? line?.text ?? '').trim()
  const match = FAST_CALC_PATTERN.exec(msg)
  if (!match) return null
  const sec = match.groups?.sec !== undefined ? Number(match.groups.sec) : null
  if (sec !== null && (!Number.isFinite(sec) || sec >= 1)) return null
  return {
    scope: match.groups?.scope?.trim() || '基建调度',
    durationSec: sec ?? 0
  }
}

export function isWarningLevel(level) {
  return ['WARNING', 'WARN', 'ERROR', 'CRITICAL'].includes(String(level ?? '').toUpperCase())
}

export function parseTaskTimeMs(timeStr) {
  if (typeof timeStr !== 'string' || !timeStr) return null
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})?$/u.exec(
      timeStr.trim()
    )
  if (!match) return null
  const [, year, month, day, hour, minute, second, offset] = match
  if (offset) {
    const parsed = Date.parse(timeStr)
    return Number.isFinite(parsed) ? parsed : null
  }
  const local = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second)
  ).getTime()
  return Number.isFinite(local) ? local : null
}

export function formatCountdownClock(diffMs) {
  if (!Number.isFinite(diffMs)) return '--:--'
  if (diffMs <= 0) return '00:00'
  const totalSec = Math.ceil(diffMs / 1000)
  const hours = Math.floor(totalSec / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

export function formatRelativeCountdown(diffMs) {
  if (!Number.isFinite(diffMs)) return ''
  if (diffMs <= 0) return '即将执行'
  const totalSec = Math.ceil(diffMs / 1000)
  if (totalSec < 60) return '<1m'
  const totalMin = Math.floor(totalSec / 60)
  if (totalMin < 60) return `+${totalMin}m`
  const hours = Math.floor(totalMin / 60)
  const remMin = totalMin % 60
  return remMin ? `+${hours}h${remMin}m` : `+${hours}h`
}

function cleanNoiseTokenText(text) {
  return text.replace(MICROSECOND_TAIL, '$1')
}

function decorateTokens(tokens, roomIds, facilityPlan, { noiseReduction = false } = {}) {
  const result = []
  const resolvedRooms = new Set(roomIds)
  let previousWasTime = false
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.type === 'time') {
      previousWasTime = true
      result.push(
        noiseReduction ? { ...token, text: token.text.replace(/[,.]\d{1,6}$/u, '') } : token
      )
      continue
    }
    if (token.type === 'operator') {
      previousWasTime = false
      if (noiseReduction && token.name === 'Current') {
        // 清理噪声关闭时保留 Current 占位符；开启降噪时折叠重复的 Current 占位文字。
        continue
      }
      result.push({
        ...token,
        placeholder: PLACEHOLDER_AGENTS.has(token.name ?? token.text)
      })
      continue
    }
    if (token.type === 'room') {
      previousWasTime = false
      const candidateId =
        normalizeCanonicalRoomId(token.roomId) ??
        extractRoomIdsFromText(token.text)[0] ??
        (resolvedRooms.size === 1 ? [...resolvedRooms][0] : null)
      const label =
        token.roomLabel ??
        (candidateId ? formatFacilityLabel(candidateId, facilityPlan) : token.text)
      result.push({
        ...token,
        roomId: candidateId,
        label,
        tone: facilityTone(candidateId, facilityPlan)
      })
      continue
    }
    if (token.type === 'text') {
      let cleaned = noiseReduction ? cleanNoiseTokenText(token.text) : token.text
      if (noiseReduction && previousWasTime) cleaned = cleaned.replace(/^[,.]\d{1,6}/u, '')
      previousWasTime = false
      if (noiseReduction && cleaned.trim() === 'Current') continue
      if (cleaned) result.push({ ...token, text: cleaned })
      continue
    }
    previousWasTime = false
    result.push(token)
  }
  return result
}

function normalizeLogRecords(lines) {
  return lines.map((line, index) => ({
    raw: line,
    index,
    normalized: normalizeLogSource(line)
  }))
}

function rowMatchesFilters(entry, { filterMode, selectedRoom, searchQuery }) {
  if (filterMode === 'warn' && !entry.warning) return false
  if (selectedRoom && !entry.roomIds.includes(selectedRoom)) return false
  if (searchQuery) {
    const query = searchQuery.trim().toLowerCase()
    if (query) {
      const haystack = `${entry.searchable} ${entry.clock}`.toLowerCase()
      if (!haystack.includes(query)) return false
    }
  }
  return true
}

export function buildConsoleLogEntries(
  lines = [],
  {
    operatorNames = [],
    facilityPlan = {},
    noiseReduction = true,
    filterMode = 'all',
    selectedRoom = null,
    searchQuery = ''
  } = {}
) {
  if (!Array.isArray(lines) || !lines.length) return []
  const records = normalizeLogRecords(lines)
  const presenter = createLogRowPresenter(operatorNames, facilityPlan)
  const presented = presenter.presentLines(records.map((entry) => entry.normalized))

  const baseEntries = presented.map(({ index, line, row, key }) => {
    const level = String(row.level ?? line.level ?? 'INFO').toUpperCase()
    const warning = isWarningLevel(level)
    const roomIds = extractRoomIdsFromLog(line)
    const fastCalc = parseFastMoodCalculation(line)
    const tokens = decorateTokens(row.message ?? [], roomIds, facilityPlan, { noiseReduction })
    const roomLabels = roomIds.map((id) => formatFacilityLabel(id, facilityPlan)).join(' ')
    const clock = row.stamp?.time ?? line.stamp?.time ?? ''
    const opsSummary = tokens
      .map((token) => (token.type === 'room' ? token.label : (token.name ?? token.text ?? '')))
      .join('')
    return {
      kind: 'log',
      key,
      index,
      at: line.at ?? null,
      clock,
      date: row.stamp?.date ?? null,
      level,
      warning,
      roomIds,
      primaryRoomId: roomIds[0] ?? null,
      primaryRoomTone: facilityTone(roomIds[0], facilityPlan),
      fastCalc,
      tokens,
      forecast: row.forecast ?? null,
      rawText: line.msg || line.text || '',
      searchable: `${line.text ?? ''} ${roomLabels} ${opsSummary}`
    }
  })

  const filtered = baseEntries.filter((entry) =>
    rowMatchesFilters(entry, { filterMode, selectedRoom, searchQuery })
  )

  if (!noiseReduction) return filtered

  const folded = []
  let buffer = []
  const flushBuffer = () => {
    if (!buffer.length) return
    if (buffer.length === 1) {
      folded.push(buffer[0])
    } else {
      const totalSec = buffer.reduce((sum, item) => sum + (item.fastCalc?.durationSec ?? 0), 0)
      const first = buffer[0]
      const last = buffer.at(-1)
      folded.push({
        kind: 'folded-calc',
        key: `folded:${first.key}`,
        count: buffer.length,
        firstClock: first.clock,
        lastClock: last.clock,
        totalSec: Number(totalSec.toFixed(3)),
        items: buffer
      })
    }
    buffer = []
  }

  for (const entry of filtered) {
    if (entry.fastCalc) {
      buffer.push(entry)
    } else {
      flushBuffer()
      folded.push(entry)
    }
  }
  flushBuffer()
  return folded
}

export function buildConsoleFutureTasks(
  taskRows = [],
  { facilityPlan = {}, selectedRoom = null, searchQuery = '', nowMs = Date.now() } = {}
) {
  if (!Array.isArray(taskRows) || !taskRows.length) return []
  const query = searchQuery.trim().toLowerCase()
  const items = []
  for (const row of taskRows) {
    const roomIds = extractRoomIdsFromTaskRow(row)
    if (selectedRoom && !roomIds.includes(selectedRoom)) continue
    const primaryRoomId = roomIds[0] ?? null
    const roomLabels = roomIds.map((id) => formatFacilityLabel(id, facilityPlan)).join(' ')
    const headingText = (row.heading ?? []).map((token) => token.name ?? token.text ?? '').join(' ')
    const agentsText = (row.roomEntries ?? [])
      .flatMap(([, agents]) => (Array.isArray(agents) ? agents : []))
      .join(' ')
    if (query) {
      const haystack = `${row.clock ?? ''} ${headingText} ${roomLabels} ${agentsText}`.toLowerCase()
      if (!haystack.includes(query)) continue
    }
    const timeMs = parseTaskTimeMs(row.task?.time)
    const countdownMs = timeMs === null ? null : Math.max(0, timeMs - nowMs)
    items.push({
      row,
      key: row.key,
      clock: row.clock ?? '',
      day: row.day ?? null,
      timeMs,
      countdownMs,
      relativeLabel: formatRelativeCountdown(countdownMs),
      roomIds,
      primaryRoomId,
      primaryRoomTone: facilityTone(primaryRoomId, facilityPlan)
    })
  }
  return items
}

function plannedRoomAgents(facility) {
  const slots = Array.isArray(facility?.plans) ? facility.plans : []
  const names = []
  for (const slot of slots) {
    const name = typeof slot?.agent === 'string' ? slot.agent.trim() : ''
    if (name && !PLACEHOLDER_AGENTS.has(name) && !names.includes(name)) names.push(name)
  }
  return names
}

export function buildBaseMapRooms({
  plan = {},
  logLines = [],
  taskRows = [],
  nowMs = Date.now()
} = {}) {
  const warningsByRoom = new Map()
  for (const rawLine of logLines) {
    const line = normalizeLogSource(rawLine)
    if (!isWarningLevel(line.level)) continue
    for (const roomId of extractRoomIdsFromLog(line)) {
      const current = warningsByRoom.get(roomId) ?? { count: 0, latest: null }
      current.count += 1
      current.latest = line.msg || line.text
      warningsByRoom.set(roomId, current)
    }
  }

  const nextTaskByRoom = new Map()
  for (const row of taskRows) {
    const timeMs = parseTaskTimeMs(row.task?.time)
    const countdownMs = timeMs === null ? null : Math.max(0, timeMs - nowMs)
    const heading = (row.heading ?? [])
      .map((token) => token.name ?? token.text ?? '')
      .join('')
      .trim()
    for (const roomId of extractRoomIdsFromTaskRow(row)) {
      const existing = nextTaskByRoom.get(roomId)
      if (
        !existing ||
        (timeMs !== null && (existing.timeMs === null || timeMs < existing.timeMs))
      ) {
        nextTaskByRoom.set(roomId, {
          key: row.key,
          clock: row.clock ?? '',
          heading,
          timeMs,
          countdownMs,
          relativeLabel: formatRelativeCountdown(countdownMs)
        })
      }
    }
  }

  const rooms = {}
  for (const id of ALL_ROOM_IDS) {
    const facility = plan?.[id]
    const warnInfo = warningsByRoom.get(id)
    const nextTask = nextTaskByRoom.get(id) ?? null
    const agents = plannedRoomAgents(facility)
    const configuredName =
      typeof facility?.name === 'string' && facility.name.trim() ? facility.name.trim() : ''
    rooms[id] = {
      id,
      code: roomShortCode(id),
      label: formatFacilityLabel(id, plan),
      facilityName: configuredName || formatFacilityLabel(id, plan),
      tone: facilityTone(id, plan),
      agents,
      warningCount: warnInfo?.count ?? 0,
      latestWarning: warnInfo?.latest ?? null,
      nextTask
    }
  }
  return rooms
}

export function nextScheduledSummary(taskRows = [], facilityPlan = {}, nowMs = Date.now()) {
  const future = buildConsoleFutureTasks(taskRows, { facilityPlan, nowMs })
  if (!future.length) return null
  const first = future[0]
  const countdownMs = first.countdownMs ?? 0
  // 进度环按 60 分钟窗口映射剩余比例，临近执行时进度条接近满圈。
  const windowMs = 60 * 60 * 1000
  const progress = Math.max(0.06, Math.min(1, 1 - Math.min(countdownMs, windowMs) / windowMs))
  const operators = []
  for (const [, agents] of first.row.roomEntries ?? []) {
    for (const agent of agents ?? []) {
      if (agent && !PLACEHOLDER_AGENTS.has(agent) && !operators.includes(agent)) {
        operators.push(agent)
      }
    }
  }
  for (const action of first.row.actions ?? []) {
    if (
      action.kind === 'operator' &&
      action.subject &&
      !PLACEHOLDER_AGENTS.has(action.subject) &&
      !operators.includes(action.subject)
    ) {
      operators.push(action.subject)
    }
  }
  return {
    ...first,
    clockText: formatCountdownClock(countdownMs),
    progress,
    roomLabel: first.primaryRoomId ? formatFacilityLabel(first.primaryRoomId, facilityPlan) : null,
    operators: operators.slice(0, 5)
  }
}
