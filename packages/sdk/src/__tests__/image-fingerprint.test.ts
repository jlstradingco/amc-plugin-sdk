import { describe, it, expect } from 'vitest'
import {
  IMAGE_FINGERPRINT_MATCH_MAX_BITS,
  IMAGE_RESIZE_PROOF_PREFIX,
  imageFingerprintDistance,
  imageFingerprintsMatch
} from '../validators/image-fingerprint'

const HEX_LENGTH = 64
const ZERO_PROOF = `${IMAGE_RESIZE_PROOF_PREFIX}${'0'.repeat(HEX_LENGTH)}`

function flipped(bits: number): string {
  const digits = Array.from({ length: HEX_LENGTH }, () => '0')
  let left = bits
  let at = 0
  while (left > 0) {
    const take = Math.min(left, 4)
    digits[at] = (0xf >> (4 - take)).toString(16)
    left -= take
    at += 1
  }
  return `${IMAGE_RESIZE_PROOF_PREFIX}${digits.join('')}`
}

describe('imageFingerprintDistance', () => {
  it('is zero for one fingerprint compared with itself', () => {
    expect(imageFingerprintDistance(ZERO_PROOF, ZERO_PROOF)).toBe(0)
  })

  it('counts the differing bits, not the differing characters', () => {
    expect(imageFingerprintDistance(ZERO_PROOF, flipped(1))).toBe(1)
    expect(imageFingerprintDistance(ZERO_PROOF, flipped(4))).toBe(4)
    expect(imageFingerprintDistance(ZERO_PROOF, flipped(9))).toBe(9)
  })

  it('answers null when either value came from another algorithm', () => {
    const foreign = `p17:${'0'.repeat(HEX_LENGTH)}`
    expect(imageFingerprintDistance(ZERO_PROOF, foreign)).toBeNull()
    expect(imageFingerprintDistance(foreign, ZERO_PROOF)).toBeNull()
  })

  it('answers null when the two values are not the same length', () => {
    expect(imageFingerprintDistance(ZERO_PROOF, `${IMAGE_RESIZE_PROOF_PREFIX}00`)).toBeNull()
  })

  it('answers null for a value that is not hex', () => {
    expect(imageFingerprintDistance(ZERO_PROOF, `${IMAGE_RESIZE_PROOF_PREFIX}${'z'.repeat(HEX_LENGTH)}`)).toBeNull()
  })
})

describe('imageFingerprintsMatch', () => {
  it('matches two pictures inside the threshold and not two outside it', () => {
    expect(imageFingerprintsMatch(ZERO_PROOF, flipped(IMAGE_FINGERPRINT_MATCH_MAX_BITS))).toBe(true)
    expect(imageFingerprintsMatch(ZERO_PROOF, flipped(IMAGE_FINGERPRINT_MATCH_MAX_BITS + 1))).toBe(false)
  })

  it('never matches an incomparable pair', () => {
    expect(imageFingerprintsMatch(ZERO_PROOF, 'sha256:abc')).toBe(false)
  })
})
