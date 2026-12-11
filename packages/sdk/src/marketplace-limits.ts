/** @building-block group=shared reuse=MARKETPLACE_LIMITS when="enforcing or reporting the marketplace's upload caps, so the CLI and the server carry one set of numbers" */
export const MARKETPLACE_LIMITS = {
  maxPackageBytes: 25 * 1024 * 1024,
  maxFileBytes: 5 * 1024 * 1024,
  maxReadmeBytes: 64 * 1024
} as const

export type MarketplaceLimits = typeof MARKETPLACE_LIMITS
