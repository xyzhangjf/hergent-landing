/* 收款表单金额唯一计算口径：字符串 -> 整数分；不在计算链中使用浮点累计。 */
export function parseMoneyCents(value, label = '金额') {
  if (value === null || value === undefined || String(value).trim() === '') {
    throw new Error(`${label}不能为空，无金额时请明确填 0`)
  }
  const text = String(value).trim().normalize('NFKC')
    .replace(/。/g, '.').replace(/[、，,\s]/g, '')
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(text)) {
    throw new Error(`${label}须为非负数，且最多两位小数`)
  }
  const [wholeRaw, fraction = ''] = text.split('.')
  const whole = wholeRaw || '0'
  const cents = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2) || '0')
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`${label}超出可处理范围`)
  return Number(cents)
}

export function centsToYuan(cents) {
  const n = Number(cents)
  if (!Number.isSafeInteger(n)) throw new Error('金额合计超出可处理范围')
  return (n / 100).toFixed(2)
}

export function formatCents(cents) {
  const n = Number(cents || 0)
  return '¥' + (n / 100).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}
