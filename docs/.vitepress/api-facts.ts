import apiReference from '../../packages/sdk/src/generated/api-reference.json'

export interface ApiMethodFacts {
  surfaces: string
  permission: string
  requires?: string[]
  firstParty?: boolean
  ownerPlugin?: string
  availabilityDetail: string
  permissionDetail: string
}

export interface ApiNamespaceFacts {
  availability: string
  availabilityDetail: string
  permissionSummary: string
  permissionDetail: string
  methods: Record<string, ApiMethodFacts>
}

export interface InlineSegment {
  text: string
  code: boolean
}

const namespaces: Record<string, ApiNamespaceFacts> = apiReference.namespaces

export function namespaceFacts(namespace: string): ApiNamespaceFacts | undefined {
  return namespaces[namespace]
}

export function methodFacts(namespace: string, method: string): ApiMethodFacts | undefined {
  return namespaceFacts(namespace)?.methods[method]
}

export function inlineSegments(text: string): InlineSegment[] {
  const segments: InlineSegment[] = []
  const parts = text.split('`')
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? ''
    if (part === '') continue
    segments.push({ text: part, code: index % 2 === 1 })
  }
  return segments
}
