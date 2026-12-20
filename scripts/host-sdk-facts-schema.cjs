const HOST_SDK_FACTS_SCHEMA = 'omniscio.host-sdk-facts/1'
const PACKAGED_FACTS_PATH = 'resources/app.asar!out/main/package.json'
const PACKAGED_FACTS_PATH_PATTERN = /^resources\/app\.asar!/
const HOST_SDK_FACTS_SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const HOST_SEMVER_PARSE_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
const HOST_SDK_FACTS_PATTERN = /\bAMC_PLUGIN_SDK_VERSION\b\s*(?:=|:)\s*["']([^"']+)["']/
const SOURCE_SHA_PATTERN = /^[0-9a-f]{40}$/

function hostChannelForVersion(hostVersion) {
  return String(hostVersion).includes('-') ? 'experimental' : 'stable'
}

module.exports = {
  HOST_SDK_FACTS_SCHEMA,
  PACKAGED_FACTS_PATH,
  PACKAGED_FACTS_PATH_PATTERN,
  HOST_SDK_FACTS_SEMVER_PATTERN,
  HOST_SEMVER_PARSE_PATTERN,
  HOST_SDK_FACTS_PATTERN,
  SOURCE_SHA_PATTERN,
  hostChannelForVersion
}
