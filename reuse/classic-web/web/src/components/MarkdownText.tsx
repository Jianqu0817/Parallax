import {lazy, memo, Suspense} from 'react'

export type MarkdownTextProps = {
  source: string
  inline?: boolean
  links?: 'web' | 'desktop'
}

const MarkdownRenderer = lazy(() => import('./MarkdownRenderer'))

// The empty classroom needs neither the Markdown parser nor the KaTeX fonts.
export const MarkdownText = memo(function MarkdownText(props: MarkdownTextProps) {
  return <Suspense fallback={<span>{props.source}</span>}><MarkdownRenderer {...props}/></Suspense>
})
