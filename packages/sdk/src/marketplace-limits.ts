export const MARKETPLACE_LIMITS = {
  maxPackageBytes: 25 * 1024 * 1024,
  maxFileBytes: 5 * 1024 * 1024,
  maxReadmeBytes: 64 * 1024
} as const

export type MarketplaceLimits = typeof MARKETPLACE_LIMITS
