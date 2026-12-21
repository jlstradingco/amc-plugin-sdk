import { Command } from 'commander'
import { getTokenPath, signedOutMessage, signOutStoredSession } from '../lib/auth.js'
import { ok, info, actionableError } from '../lib/output.js'

export const logoutCommand = new Command('logout')
  .description('Clear stored marketplace authentication token')
  .action(async () => {
    const outcome = await signOutStoredSession()
    if (!outcome.found) {
      info('Not signed in')
      return
    }
    if (!outcome.removed) {
      actionableError(
        `Could not remove the stored credential for ${outcome.github ?? 'this account'}`,
        `Delete it by hand: ${getTokenPath()}`
      )
      process.exitCode = 1
    } else {
      ok(signedOutMessage(outcome.github))
    }
    if (!outcome.revoked) {
      info('The marketplace session could not be revoked — sign in and sign out again once you are online.')
    }
  })
