import { formatFacilityLabel } from './base_facilities'
import { createLogRowPresenter } from './logPresentation'
import { formatWaitDuration, matchScene, scanSceneWaits } from './logScenes'
import { normalizeLogSource } from './logSource'
import { trainingPositions } from './logStructured'
import { analyzeLogTimeline, buildLogTimeline } from './logTimeline'

export const RIGHT_DEFAULT_ORDER = ['contact', 'train', 'recycle']

export const ROOM_ZONES = {
  left: [
    ['room_1_1', 'room_1_2', 'room_1_3'],
    ['room_2_1', 'room_2_2', 'room_2_3'],
    ['room_3_1', 'room_3_2', 'room_3_3']
  ],
  middle: ['central', 'dormitory_1', 'dormitory_2', 'dormitory_3', 'dormitory_4'],
  right: ['meeting', 'factory', 'contact', 'train', 'recycle']
}

export function orderedRightRooms(rightSideRoomOrder) {
  const valid = new Set(RIGHT_DEFAULT_ORDER)
  const ordered = []
  if (Array.isArray(rightSideRoomOrder)) {
    for (const id of rightSideRoomOrder) {
      if (valid.has(id) && !ordered.includes(id)) ordered.push(id)
    }
  }
  for (const id of RIGHT_DEFAULT_ORDER) {
    if (!ordered.includes(id)) ordered.push(id)
  }
  return ['meeting', 'factory', ...ordered]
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

const SERVER_CLOCK_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
})

const SERVER_DATE_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short'
})

export function formatGameServerClock(nowMs = Date.now()) {
  const date = new Date(Number.isFinite(nowMs) ? nowMs : Date.now())
  const parts = SERVER_CLOCK_FORMATTER.formatToParts(date)
  const rawHour = parts.find((part) => part.type === 'hour')?.value ?? '00'
  const hour = rawHour === '24' ? '00' : rawHour
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00'
  const seconds = parts.find((part) => part.type === 'second')?.value ?? '00'
  const dateParts = SERVER_DATE_FORMATTER.formatToParts(date)
  const month = dateParts.find((part) => part.type === 'month')?.value ?? ''
  const day = dateParts.find((part) => part.type === 'day')?.value ?? ''
  const weekday = dateParts.find((part) => part.type === 'weekday')?.value ?? ''
  const dateLabel =
    month && day
      ? `${month}月${day}日${weekday ? ` ${weekday}` : ''}`
      : SERVER_DATE_FORMATTER.format(date)
  return {
    time: `${hour}:${minute}`,
    seconds,
    fullTime: `${hour}:${minute}:${seconds}`,
    dateLabel,
    zoneLabel: '游戏服务器时间 · UTC+8'
  }
}

export function scanConsoleWarnings(logLines = []) {
  const byRoom = new Map()
  let count = 0
  let latest = null
  if (!Array.isArray(logLines) || !logLines.length) {
    return { count, latest, byRoom }
  }
  for (const rawLine of logLines) {
    const line = normalizeLogSource(rawLine)
    const level = String(line.level ?? 'INFO').toUpperCase()
    if (!isWarningLevel(level)) continue
    count += 1
    const rawText = String(line.msg || line.text || '').trim()
    const roomIds = extractRoomIdsFromLog(line)
    for (const roomId of roomIds) {
      const current = byRoom.get(roomId) ?? { count: 0, latest: null }
      current.count += 1
      current.latest = rawText
      byRoom.set(roomId, current)
    }
    latest = {
      rawText,
      primaryRoomId: roomIds[0] ?? null,
      clock: line.stamp?.time ?? '',
      level
    }
  }
  return { count, latest, byRoom }
}

export function findLatestNotableLog(logLines = []) {
  if (!Array.isArray(logLines) || !logLines.length) return null
  let fallback = null
  for (let index = logLines.length - 1; index >= 0; index -= 1) {
    const line = normalizeLogSource(logLines[index])
    const rawText = String(line.event?.summary ?? line.msg ?? line.text ?? '').trim()
    if (!rawText) continue
    const candidate = {
      kind: 'log',
      clock: line.stamp?.time ?? '',
      rawText
    }
    if (!fallback) fallback = candidate
    const level = String(line.level ?? 'INFO').toUpperCase()
    const isWarning = isWarningLevel(level)
    const isFastCalc = Boolean(parseFastMoodCalculation(line))
    const isScene = Boolean(matchScene(line.msg || line.text))
    if (isWarning || (!isFastCalc && !isScene)) return candidate
  }
  return fallback
}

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

export function extractRoomIdsFromLog(line, item = null) {
  const ids = new Set()
  addRoomId(ids, line?.room)
  addRoomId(ids, line?.event?.room)
  addRoomId(ids, item?.arrangement?.room)
  addRoomId(ids, item?.observation?.room)
  addRoomId(ids, item?.production?.room)
  for (const room of item?.orderRead?.rooms ?? []) addRoomId(ids, room?.room)
  for (const room of item?.rescue?.rooms ?? []) addRoomId(ids, room?.room)
  const rooms = line?.task?.presentation?.rooms ?? line?.event?.rooms ?? []
  for (const entry of rooms) {
    addRoomId(ids, typeof entry === 'string' ? entry : (entry?.room ?? entry?.id))
  }
  const forecast = line?.row?.forecast ?? item?.row?.forecast
  for (const entry of forecast?.rooms ?? []) addRoomId(ids, entry?.id)
  for (const entry of forecast?.targets ?? []) addRoomId(ids, entry?.id)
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

function parseMoodCalculationText(text, level = 'INFO') {
  if (isWarningLevel(level)) return null
  const msg = String(text ?? '').trim()
  const match = FAST_CALC_PATTERN.exec(msg)
  if (!match) return null
  const sec = match.groups?.sec !== undefined ? Number(match.groups.sec) : null
  if (sec !== null && !Number.isFinite(sec)) return null
  return {
    scope: match.groups?.scope?.trim() || '基建调度',
    durationSec: sec ?? 0
  }
}

export function parseFastMoodCalculation(line) {
  const level = String(line?.level ?? 'INFO').toUpperCase()
  const parsed = parseMoodCalculationText(
    line?.event?.summary ?? line?.msg ?? line?.text ?? '',
    level
  )
  if (!parsed || parsed.durationSec >= 1) return null
  return parsed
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

export function calendarDayOffset(timeMs, nowMs = Date.now()) {
  if (!Number.isFinite(timeMs) || !Number.isFinite(nowMs)) return 0
  const target = new Date(timeMs)
  const base = new Date(nowMs)
  const targetMidnight = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate())
  const baseMidnight = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate())
  return Math.max(0, Math.round((targetMidnight - baseMidnight) / 86400000))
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
  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    const remHours = hours % 24
    return `${days}d ${String(remHours).padStart(2, '0')}:${mm}:${ss}`
  }
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

export function formatRelativeCountdown(diffMs) {
  if (!Number.isFinite(diffMs)) return ''
  if (diffMs <= 0) return '即将执行'
  const totalSec = Math.ceil(diffMs / 1000)
  if (totalSec < 60) return '<1m'
  const totalMin = Math.floor(totalSec / 60)
  if (totalMin < 60) return `+${totalMin}m`
  if (totalMin >= 1440) {
    const days = Math.floor(totalMin / 1440)
    const remHours = Math.floor((totalMin % 1440) / 60)
    const remMin = totalMin % 60
    return `+${days}d${remHours ? `${remHours}h` : ''}${remMin ? `${remMin}m` : ''}`
  }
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

function buildArrangementTokens(arrangement, idleNames, rawArrangementTokens) {
  if (Array.isArray(rawArrangementTokens) && rawArrangementTokens.length) {
    return rawArrangementTokens.map((token) =>
      token.type === 'room' ? { ...token, roomId: token.roomId ?? arrangement.room } : token
    )
  }
  const tokens = []
  const agents = Array.isArray(arrangement.agents) ? arrangement.agents : []
  let prefix = '尚未确认'
  if (arrangement.phase === 'completed') prefix = agents.length ? '已安排' : '已确认'
  else if (arrangement.inProgress) prefix = agents.length ? '正在安排' : '正在调整'
  tokens.push({ type: 'text', text: prefix })

  const positions = trainingPositions(arrangement)
  if (positions) {
    positions.forEach((position, idx) => {
      if (idx) tokens.push({ type: 'text', text: '、' })
      tokens.push({ type: 'operator', name: position.agent, text: position.agent })
      tokens.push({ type: 'text', text: '进驻' })
      tokens.push({ type: 'room', text: arrangement.label, roomId: arrangement.room })
      tokens.push({ type: 'text', text: position.index === 0 ? '协助位' : '训练位' })
    })
  } else {
    agents.forEach((name, idx) => {
      if (idx) tokens.push({ type: 'text', text: '、' })
      tokens.push({ type: 'operator', name, text: name })
    })
    if (agents.length) tokens.push({ type: 'text', text: '进驻' })
    tokens.push({ type: 'room', text: arrangement.label, roomId: arrangement.room })
    if (!agents.length) tokens.push({ type: 'text', text: '驻员安排' })
  }

  if (Array.isArray(idleNames) && idleNames.length) {
    tokens.push({ type: 'text', text: '，' })
    idleNames.forEach((name, idx) => {
      if (idx) tokens.push({ type: 'text', text: '、' })
      tokens.push({ type: 'operator', name, text: name })
    })
    tokens.push({ type: 'text', text: '转为空闲' })
  }
  return tokens
}

function buildDecoratedForecast(rawForecast, roomIds, facilityPlan, noiseReduction) {
  if (!rawForecast) return null
  return {
    ...rawForecast,
    tokens: decorateTokens(rawForecast.tokens ?? [], roomIds, facilityPlan, { noiseReduction }),
    actionPrefix: rawForecast.actionPrefix
      ? decorateTokens(rawForecast.actionPrefix, roomIds, facilityPlan, { noiseReduction })
      : null,
    actionSuffix: rawForecast.actionSuffix
      ? decorateTokens(rawForecast.actionSuffix, roomIds, facilityPlan, { noiseReduction })
      : null,
    rooms: (rawForecast.rooms ?? []).map((room) => ({
      ...room,
      tone: facilityTone(room.id, facilityPlan)
    }))
  }
}

function resolveItemTokensAndCalc(item, line, level, running) {
  if (item.rescue) {
    const ev = item.rescue
    let header = ev.inProgress && running ? '正在执行救急换班任务' : '救急换班任务尚未完成'
    if (ev.phase === 'queued') header = '已生成救急换班任务，等待执行'
    else if (ev.phase === 'completed') header = '救急换班任务已完成'
    else if (ev.phase === 'failed' && ev.detail) header = `救急换班任务未完成，${ev.detail}`
    return { rawTokens: [{ type: 'text', text: header }], category: 'arrange' }
  }
  if (item.recruitSlot) {
    const slot = item.recruitSlot
    const tokens = [{ type: 'text', text: `${slot.slot}号公招位：` }]
    if (slot.operator) {
      tokens.push({ type: 'text', text: '招募获得 ' })
      tokens.push({ type: 'operator', name: slot.operator, text: slot.operator })
    } else {
      tokens.push({ type: 'text', text: slot.decision || item.recruitStatus || '检查中' })
    }
    return { rawTokens: tokens }
  }
  if (item.production) {
    const mapped = (item.productionTokens ?? []).map((token) =>
      token.type === 'production-room'
        ? { type: 'room', text: token.text, roomId: item.production.room }
        : token
    )
    return { rawTokens: mapped }
  }
  if (item.orderRead) {
    const mapped = (item.orderTokens ?? []).map((token) => {
      if (token.type !== 'order-room') return token
      const matched = item.orderRead.rooms.find((r) => r.label === token.text)
      return { type: 'room', text: token.text, roomId: matched?.room ?? null }
    })
    return { rawTokens: mapped }
  }
  if (item.observation) {
    return { rawTokens: item.observationTokens ?? [] }
  }
  if (item.calculation) {
    const ev = item.calculation
    const summaryText =
      !['started', 'updated'].includes(ev.phase) || (ev.inProgress && running)
        ? ev.summary
        : `${ev.label}：心情推算尚未完成`
    const calcInfo = ev.phase !== 'failed' ? parseMoodCalculationText(summaryText, level) : null
    if (calcInfo && calcInfo.durationSec < 1) {
      return {
        rawTokens: [{ type: 'text', text: summaryText }],
        fastCalc: calcInfo,
        summaryText
      }
    }
    if (calcInfo && calcInfo.durationSec >= 1) {
      return {
        rawTokens: [{ type: 'text', text: `${calcInfo.scope}：心情推算完成` }],
        slowCalc: calcInfo,
        summaryText
      }
    }
    return { rawTokens: [{ type: 'text', text: summaryText }], summaryText }
  }
  if (item.depot) {
    const ev = item.depot
    const summaryText =
      !['started', 'updated'].includes(ev.phase) || (ev.inProgress && running)
        ? ev.summary
        : '仓库扫描尚未完成'
    return { rawTokens: [{ type: 'text', text: summaryText }], summaryText }
  }
  if (item.arrangement) {
    return {
      rawTokens: buildArrangementTokens(item.arrangement, item.idleNames, item.arrangementTokens),
      category: 'arrange'
    }
  }
  if (item.resetRows) {
    const tokens = [{ type: 'text', text: '重设 ' }]
    item.resetRows.forEach((record, idx) => {
      if (idx) tokens.push({ type: 'text', text: '、' })
      tokens.push({ type: 'operator', name: record.resetName, text: record.resetName })
    })
    tokens.push({ type: 'text', text: ' 至空闲' })
    return { rawTokens: tokens }
  }

  const rawTokens = item.displayTokens ?? item.row?.message ?? []
  const msgText = line?.msg ?? line?.text ?? ''
  const calcInfo = parseMoodCalculationText(msgText, level)
  if (calcInfo && calcInfo.durationSec < 1) {
    return { rawTokens, fastCalc: calcInfo }
  }
  if (calcInfo && calcInfo.durationSec >= 1) {
    return {
      rawTokens: [{ type: 'text', text: `${calcInfo.scope}：心情推算完成` }],
      slowCalc: calcInfo
    }
  }
  const isArrangeText =
    !isWarningLevel(level) && /^(?:已安排|正在安排|已确认)/u.test(String(msgText).trim())
  return {
    rawTokens,
    category: item.row?.forecast ? 'forecast' : isArrangeText ? 'arrange' : 'normal'
  }
}

function canMergeDuplicateLine(prev, next) {
  if (!prev || !next || prev.kind !== 'log' || next.kind !== 'log') return false
  if (prev.warning || next.warning) return false
  if (prev.scene || next.scene || prev.fastCalc || next.fastCalc || prev.slowCalc || next.slowCalc)
    return false
  if (prev.forecast || next.forecast || prev.inventory || next.inventory) return false
  if (prev.expandable || next.expandable || prev.nestedDetail || next.nestedDetail) return false
  const left = prev.rawText.trim()
  return Boolean(left && left === next.rawText.trim())
}

function foldConsoleEntries(entries) {
  const grouped = []
  let calcBuffer = []
  let sceneBuffer = []

  const flushCalc = () => {
    if (!calcBuffer.length) return
    if (calcBuffer.length === 1) {
      grouped.push(calcBuffer[0])
    } else {
      const totalSec = calcBuffer.reduce((sum, item) => sum + (item.fastCalc?.durationSec ?? 0), 0)
      const first = calcBuffer[0]
      const last = calcBuffer.at(-1)
      grouped.push({
        kind: 'folded-calc',
        key: `folded:${first.key}`,
        count: calcBuffer.length,
        firstClock: first.clock,
        lastClock: last.clock,
        totalSec: Number(totalSec.toFixed(3)),
        items: calcBuffer
      })
    }
    calcBuffer = []
  }

  const flushScene = () => {
    if (!sceneBuffer.length) return
    if (sceneBuffer.length === 1) {
      grouped.push(sceneBuffer[0])
    } else {
      const first = sceneBuffer[0]
      const last = sceneBuffer.at(-1)
      const totalWaitMs = sceneBuffer.reduce((sum, item) => sum + (item.waitMs ?? 0), 0)
      grouped.push({
        kind: 'folded-scene',
        key: `folded-scene:${first.key}`,
        count: sceneBuffer.length,
        firstClock: first.clock,
        lastClock: last.clock,
        firstComment: first.scene?.comment || `Scene ${first.scene?.scene ?? ''}`,
        lastComment: last.scene?.comment || `Scene ${last.scene?.scene ?? ''}`,
        totalWaitMs,
        totalWaitLabel: totalWaitMs >= 1200 ? formatWaitDuration(totalWaitMs) : null,
        items: sceneBuffer
      })
    }
    sceneBuffer = []
  }

  for (const entry of entries) {
    if (entry.kind === 'group') {
      flushCalc()
      flushScene()
      grouped.push(entry)
      continue
    }
    if (entry.fastCalc && !entry.nestedDetail) {
      flushScene()
      calcBuffer.push(entry)
      continue
    }
    if (
      entry.scene &&
      !entry.warning &&
      !entry.nestedDetail &&
      !entry.forecast &&
      !entry.inventory
    ) {
      flushCalc()
      sceneBuffer.push(entry)
      continue
    }
    flushCalc()
    flushScene()
    grouped.push(entry)
  }
  flushCalc()
  flushScene()

  const deduped = []
  for (const entry of grouped) {
    const prev = deduped.at(-1)
    if (canMergeDuplicateLine(prev, entry)) {
      deduped[deduped.length - 1] = {
        ...prev,
        repeatCount: (prev.repeatCount ?? 1) + 1,
        lastClock: entry.clock || prev.lastClock
      }
    } else {
      deduped.push(entry)
    }
  }
  return deduped
}

export function buildConsoleLogEntries(
  lines = [],
  {
    operatorNames = [],
    facilityPlan = {},
    noiseReduction = true,
    concise = false,
    running = false,
    expandedDetailKeys = null,
    filterMode = 'all',
    selectedRoom = null,
    searchQuery = ''
  } = {}
) {
  if (!Array.isArray(lines) || !lines.length) return []
  const records = normalizeLogRecords(lines)
  const normalized = records.map((entry) => entry.normalized)
  const presenter = createLogRowPresenter(operatorNames, facilityPlan)
  const presented = presenter.presentLines(normalized)
  const analysis = analyzeLogTimeline(normalized)
  const sceneWaits = scanSceneWaits(normalized)
  const { items } = buildLogTimeline(analysis, {
    rows: presented,
    present: presenter.present,
    facilityPlan,
    compact: false,
    concise,
    running,
    detailsVisible: (key) => Boolean(expandedDetailKeys?.has(key)),
    waitDurations: sceneWaits.durations,
    waitingIndex: undefined,
    interruptedLifecycleKeys: new Set(),
    interruptedRecruitmentIds: new Set(),
    animatedLineKeys: new Set()
  })

  const baseEntries = []
  for (const item of items) {
    if (item.sourceOnly || item.date) continue
    if (item.groupBar) {
      baseEntries.push({
        kind: 'group',
        key: item.key,
        group: item.groupBar,
        label: item.meta?.label ?? item.groupBar
      })
      continue
    }
    if (item.facilityHeading && !item.row && !item.recruitSlot) continue

    const sourceIdx =
      item.sourceIndex ?? item.recruitSlot?.index ?? item.resetRows?.[0]?.sourceIndex
    const line = sourceIdx !== undefined ? normalized[sourceIdx] : null
    const row = item.row ?? (sourceIdx !== undefined ? presented[sourceIdx]?.row : null)
    const level = String(row?.level ?? line?.level ?? 'INFO').toUpperCase()
    const warning = isWarningLevel(level)

    if ((noiseReduction || concise) && row?.detail && !warning) continue

    const roomIds = extractRoomIdsFromLog(line ?? {}, item)
    const {
      rawTokens,
      fastCalc = null,
      slowCalc = null,
      category = 'normal',
      summaryText = null
    } = resolveItemTokensAndCalc(item, line, level, running)
    const tokens = decorateTokens(rawTokens, roomIds, facilityPlan, { noiseReduction })
    const forecast = buildDecoratedForecast(row?.forecast, roomIds, facilityPlan, noiseReduction)
    const roomLabels = roomIds.map((id) => formatFacilityLabel(id, facilityPlan)).join(' ')
    const clock = item.headingStamp?.time ?? row?.stamp?.time ?? line?.stamp?.time ?? ''
    const opsSummary = tokens
      .map((token) => (token.type === 'room' ? token.label : (token.name ?? token.text ?? '')))
      .join('')
    const rawText = summaryText || line?.msg || line?.text || opsSummary
    const waitMs = sourceIdx !== undefined ? (sceneWaits.durations.get(sourceIdx) ?? null) : null
    const waitLabel = waitMs ? formatWaitDuration(waitMs) : null
    const scene = matchScene(line?.msg ?? line?.text)

    baseEntries.push({
      kind: 'log',
      key: item.key,
      index: sourceIdx ?? baseEntries.length,
      at: line?.at ?? null,
      clock,
      lastClock: clock,
      date: item.headingStamp?.date ?? row?.stamp?.date ?? null,
      level,
      warning,
      category,
      expandable: Boolean(item.expandable && item.detailKey),
      detailKey: item.detailKey ?? null,
      nestedDetail: Boolean(item.detailOwner),
      scene,
      waitMs,
      waitLabel,
      repeatCount: 1,
      roomIds,
      primaryRoomId: roomIds[0] ?? null,
      primaryRoomTone: facilityTone(roomIds[0], facilityPlan),
      fastCalc,
      slowCalc,
      tokens,
      inventory: item.inventory ?? null,
      forecast,
      rawText,
      searchable: `${line?.text ?? ''} ${roomLabels} ${opsSummary}`
    })
  }

  const filteredRaw = baseEntries.filter(
    (entry) =>
      entry.kind === 'group' || rowMatchesFilters(entry, { filterMode, selectedRoom, searchQuery })
  )
  const filtered = []
  for (let i = 0; i < filteredRaw.length; i += 1) {
    const current = filteredRaw[i]
    if (current.kind === 'group') {
      let hasEntry = false
      for (let j = i + 1; j < filteredRaw.length; j += 1) {
        if (filteredRaw[j].kind === 'group') break
        hasEntry = true
        break
      }
      if (hasEntry) filtered.push(current)
    } else {
      filtered.push(current)
    }
  }

  if (!noiseReduction) return filtered
  return foldConsoleEntries(filtered)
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
      dayOffset: calendarDayOffset(timeMs, nowMs),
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
  roomOperators = {},
  logLines = [],
  warningsByRoom = null,
  taskRows = [],
  nowMs = Date.now()
} = {}) {
  const resolvedWarningsByRoom =
    warningsByRoom instanceof Map ? warningsByRoom : scanConsoleWarnings(logLines).byRoom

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
    const warnInfo = resolvedWarningsByRoom.get(id)
    const nextTask = nextTaskByRoom.get(id) ?? null
    const rawLive = Array.isArray(roomOperators?.[id])
      ? roomOperators[id].filter(
          (name) => typeof name === 'string' && name.trim() && !PLACEHOLDER_AGENTS.has(name)
        )
      : []
    const hasLive = rawLive.length > 0
    const agents = hasLive ? [...new Set(rawLive)] : plannedRoomAgents(facility)
    const configuredName =
      typeof facility?.name === 'string' && facility.name.trim() ? facility.name.trim() : ''
    rooms[id] = {
      id,
      code: roomShortCode(id),
      label: formatFacilityLabel(id, plan),
      facilityName: configuredName || formatFacilityLabel(id, plan),
      tone: facilityTone(id, plan),
      agents,
      agentsSource: hasLive ? 'live' : 'plan',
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
