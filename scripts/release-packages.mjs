export const PACKAGE_DIRS = Object.freeze(['packages/sdk', 'packages/dev-shell', 'packages/cli'])

export const SDK_PACKAGE_NAMES = Object.freeze([
  '@omniscio/plugin-sdk',
  '@omniscio/plugin-dev-shell',
  '@omniscio/plugin-cli'
])

export const VERSION_PACKAGE_FILES = Object.freeze({
  '@omniscio/plugin-sdk': 'plugin-sdk/packages/sdk/package.json',
  '@omniscio/plugin-dev-shell': 'plugin-sdk/packages/dev-shell/package.json',
  '@omniscio/plugin-cli': 'plugin-sdk/packages/cli/package.json'
})
