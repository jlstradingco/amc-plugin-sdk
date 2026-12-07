/** @not-a-building-block */

export type HeadTag = [string, Record<string, string>]

export interface SdkHeadPage {
  relativePath: string
  title?: string
  description?: string
}

export const SDK_SITE_TITLE: string

export const SDK_SITE_DESCRIPTION: string

export function sdkPagePath(relativePath: string): string | null

export function headTagsFromHtml(html: string): HeadTag[]

export function sdkPageDescription(relativePath: string): string

export function sdkHeadTags(page: SdkHeadPage): HeadTag[]
