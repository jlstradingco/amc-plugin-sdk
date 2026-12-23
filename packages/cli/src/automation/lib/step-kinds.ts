export const STEP_KINDS = [
  'prompt',
  'approval',
  'sub-recipe',
  'escalation',
  'pipeline-expansion',
  'script',
  'trigger_automation'
] as const

export type StepKind = (typeof STEP_KINDS)[number]

export const PROMPT_XOR_EXEMPT_KINDS: ReadonlySet<string> = new Set<StepKind>([
  'approval',
  'escalation',
  'sub-recipe',
  'pipeline-expansion',
  'script',
  'trigger_automation'
])

export const PORTABLE_STEP_KINDS: ReadonlySet<string> = new Set<StepKind>([
  'prompt',
  'approval',
  'escalation',
  'pipeline-expansion'
])

export function inferStepKind(step: Record<string, unknown>): string {
  if (step.kind !== undefined) return String(step.kind)
  if (step.subRecipe) return 'sub-recipe'
  if (step.approvalGate) return 'approval'
  if (step.triggerAutomation) return 'trigger_automation'
  return 'prompt'
}
