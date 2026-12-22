const PREDEFINED: Record<string, string> = {
  '@yearly': '0 0 0 1 1 *',
  '@annually': '0 0 0 1 1 *',
  '@monthly': '0 0 0 1 * *',
  '@weekly': '0 0 0 * * 0',
  '@daily': '0 0 0 * * *',
  '@hourly': '0 0 * * * *',
  '@minutely': '0 * * * * *',
  '@secondly': '* * * * * *',
  '@weekdays': '0 0 0 * * 1-5',
  '@weekends': '0 0 0 * * 0,6'
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

interface ParsedField {
  unknown: boolean
  values: Set<number>
}

function replaceNames(field: string, names: string[], first: number): string {
  let out = field
  names.forEach((name, index) => {
    out = out.replace(new RegExp(`\\b${name}\\b`, 'gi'), String(index + first))
  })
  return out
}

function parseField(
  raw: string,
  min: number,
  max: number,
  names?: string[],
  nameFirst = 0
): ParsedField | null {
  let field = names ? replaceNames(raw, names, nameFirst) : raw
  if (/[HL#]/i.test(field)) return { unknown: true, values: new Set() }
  field = field.replace(/\?/g, '*')
  const values = new Set<number>()
  for (const item of field.split(',')) {
    const match = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(item)
    if (!match) return null
    const start = match[1] === '*' ? min : Number(match[1])
    const stepped = match[3] !== undefined
    const end = match[1] === '*' ? max : match[2] !== undefined ? Number(match[2]) : stepped ? max : start
    const step = stepped ? Number(match[3]) : 1
    if (step < 1 || start < min || start > max || end < min || end > max || start > end) return null
    for (let value = start; value <= end; value += step) values.add(value)
  }
  return { unknown: false, values }
}

function isScheduleValid(expression: string): boolean | 'fast' {
  const tokens = expression.trim().split(/\s+/)
  if (tokens.length === 0 || tokens[0] === '') return false
  let fields = tokens
  if (tokens[0]!.startsWith('@')) {
    if (tokens.length !== 1) return false
    const expanded = PREDEFINED[tokens[0]!.toLowerCase()]
    if (!expanded) return false
    fields = expanded.split(' ')
  } else if (tokens.some((token) => token.startsWith('@'))) {
    return false
  } else if (tokens.length === 5) {
    fields = ['0', ...tokens]
  } else if (tokens.length !== 6) {
    return false
  }
  const [second, minute, hour, dayOfMonth, month, dayOfWeek] = fields
  const parsed = [
    parseField(second!, 0, 59),
    parseField(minute!, 0, 59),
    parseField(hour!, 0, 23),
    parseField(dayOfMonth!, 1, 31),
    parseField(month!, 1, 12, MONTHS, 1),
    parseField(dayOfWeek!, 0, 7, DAYS, 0)
  ]
  if (parsed.some((field) => field === null)) return false
  const seconds = parsed[0]!
  return !seconds.unknown && seconds.values.size > 1 ? 'fast' : true
}

export function assertPluginCronRegistration(id: string, expression: string): void {
  if (!id) throw new Error('cron.register requires a non-empty id')
  const valid = typeof expression === 'string' ? isScheduleValid(expression) : false
  if (valid === false) {
    throw new Error(`cron.register received an invalid cron expression: ${expression}`)
  }
  if (valid === 'fast') {
    throw new Error(`A plugin cron cannot fire more than once a minute: ${expression}`)
  }
}
