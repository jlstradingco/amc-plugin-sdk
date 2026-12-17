export const MARKETPLACE_LIMITS = {
  maxPackageBytes: 20 * 1024 * 1024,
  maxFileBytes: 5 * 1024 * 1024,
  maxPackageEntries: 10_000,
  maxReadmeBytes: 64 * 1024
} as const

export type MarketplaceLimits = typeof MARKETPLACE_LIMITS
