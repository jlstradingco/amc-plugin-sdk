import { describe, it, expect } from 'vitest'
import { buildBackendSource, buildBackendTestSource } from '../commands/create.js'

describe('full template backend', () => {
  it('registers the heartbeat through ctx.cron, not a manifest cron block', () => {
    const source = buildBackendSource({ displayName: 'My Plugin', template: 'full' })
    expect(source).toContain("const HEARTBEAT_JOB_ID = 'heartbeat'")
    expect(source).toContain("const HEARTBEAT_SCHEDULE = '*/30 * * * *'")
    expect(source).toContain('ctx.cron.register(HEARTBEAT_JOB_ID, HEARTBEAT_SCHEDULE')
    expect(source).toContain('ctx.cron.unregister(HEARTBEAT_JOB_ID)')
    expect(source).toContain('async onEnable()')
    expect(source).toContain('async onDisable()')
  })

  it('ships a scaffold test that awaits the enable and fires the heartbeat', () => {
    const testSource = buildBackendTestSource({
      displayName: 'My Plugin',
      id: 'my-plugin',
      template: 'full',
    })
    expect(testSource).toContain('await backend.onEnable?.()')
    expect(testSource).toContain("await h.runCron('heartbeat')")
    expect(testSource).toContain("pluginId: 'my-plugin'")
  })

  it('leaves the with-backend lifecycle without any cron registration', () => {
    const source = buildBackendSource({ displayName: 'My Plugin', template: 'with-backend' })
    expect(source).not.toContain('ctx.cron')
    expect(source).toContain('onEnable()')
  })
})
