import {
  EMAIL_TAG_CONFUSABLES,
  RESERVED_EMAIL_TAG_BRAND_WORDS,
  RESERVED_EMAIL_TAG_HANDLES,
  RESERVED_EMAIL_TAG_HIGH_RISK_ROLE_WORDS,
  RESERVED_EMAIL_TAG_OWN_BRAND_WORDS,
} from '../generated/sdk-facts.js'

const HANDLE_SEPARATORS = /[-_.+%]/g
const HANDLE_WORD_SPLIT = /[-_.+%]+/

export function emailTagSkeleton(handle: string): string {
  const folded = Array.from(handle.toLowerCase().replace(HANDLE_SEPARATORS, ''))
    .map((ch) => EMAIL_TAG_CONFUSABLES[ch] ?? ch)
    .join('')
  return folded.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/(.)\1+/g, '$1')
}

const ROLE_SKELETONS: ReadonlySet<string> = new Set(
  Array.from(RESERVED_EMAIL_TAG_HANDLES, emailTagSkeleton)
)
const BRAND_SKELETON_WORDS: readonly string[] = RESERVED_EMAIL_TAG_BRAND_WORDS.map(emailTagSkeleton)
const BRAND_SKELETONS: ReadonlySet<string> = new Set(BRAND_SKELETON_WORDS)
const COMPOUND_RISK_BRAND_SKELETONS: readonly string[] = RESERVED_EMAIL_TAG_BRAND_WORDS.filter(
  (word) => word.length >= 6
).map(emailTagSkeleton)
const OWN_BRAND_SKELETONS: readonly string[] = RESERVED_EMAIL_TAG_OWN_BRAND_WORDS.map(emailTagSkeleton)
const HIGH_RISK_ROLE_SKELETONS: readonly string[] = RESERVED_EMAIL_TAG_HIGH_RISK_ROLE_WORDS.map(
  emailTagSkeleton
)

export function isReservedEmailTag(handle: string): boolean {
  const lower = handle.toLowerCase()
  const whole = emailTagSkeleton(lower)
  if (ROLE_SKELETONS.has(whole) || BRAND_SKELETONS.has(whole)) return true
  if (OWN_BRAND_SKELETONS.some((own) => whole.includes(own))) return true
  if (COMPOUND_RISK_BRAND_SKELETONS.some((brand) => whole.includes(brand))) return true
  if (HIGH_RISK_ROLE_SKELETONS.some((role) => whole.includes(role))) return true
  return lower
    .split(HANDLE_WORD_SPLIT)
    .some((word) => word !== '' && BRAND_SKELETONS.has(emailTagSkeleton(word)))
}
