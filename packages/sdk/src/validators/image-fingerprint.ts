export const IMAGE_FINGERPRINT_MATCH_MAX_BITS = 40
export const IMAGE_RESIZE_PROOF_PREFIX = 'p16:'

const HEX_ONLY = /^[0-9a-f]+$/i
const HEX_RADIX = 16
const NO_BITS = 0
const FIRST_BIT = 1

function popcount(value: number): number {
  let remaining = value
  let bits = NO_BITS
  while (remaining > NO_BITS) {
    bits += remaining & FIRST_BIT
    remaining >>= FIRST_BIT
  }
  return bits
}

function proofHex(value: string): string | null {
  if (typeof value !== 'string') return null
  if (!value.startsWith(IMAGE_RESIZE_PROOF_PREFIX)) return null
  const hex = value.slice(IMAGE_RESIZE_PROOF_PREFIX.length)
  return HEX_ONLY.test(hex) ? hex.toLowerCase() : null
}

function nibbleAt(hex: string, index: number): number {
  const digit = Number.parseInt(hex.charAt(index), HEX_RADIX)
  return Number.isNaN(digit) ? NO_BITS : digit
}

export function imageFingerprintDistance(a: string, b: string): number | null {
  const left = proofHex(a)
  const right = proofHex(b)
  if (left === null || right === null || left.length !== right.length) return null
  let distance = NO_BITS
  for (let index = 0; index < left.length; index++) {
    distance += popcount(nibbleAt(left, index) ^ nibbleAt(right, index))
  }
  return distance
}

export function imageFingerprintsMatch(a: string, b: string): boolean {
  const distance = imageFingerprintDistance(a, b)
  return distance !== null && distance <= IMAGE_FINGERPRINT_MATCH_MAX_BITS
}
