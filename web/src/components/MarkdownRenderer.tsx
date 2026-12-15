import Markdown, {type Components, type Options} from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import 'katex/dist/katex.min.css'
import type {MarkdownTextProps} from './MarkdownText'
import {normalizeMathDelimiters} from './markdownMath'

const remarkPlugins = [remarkGfm, remarkMath]
const mathOptions = {strict: false, throwOnError: false} as const
const boardMath: Options['rehypePlugins'] = [[rehypeKatex, {...mathOptions, trust: false, maxExpand: 300, maxSize: 20}]]
const messageMath: Options['rehypePlugins'] = [[rehypeKatex, mathOptions]]
const board: Components = {a: ({children}) => <span>{children}</span>}
const desktop: Components = {a: ({href, children}) =>
  <span title={href}>{children}{href && <small>（{href}）</small>}</span>}
const web: Components = {a: ({href, children}) =>
  <a href={href} target="_blank" rel="noreferrer">{children}</a>}
const inlineBoard: Components = {...board, p: ({children}) => <>{children}</>}
const inlineDesktop: Components = {...desktop, p: ({children}) => <>{children}</>}
const inlineWeb: Components = {...web, p: ({children}) => <>{children}</>}

export default function MarkdownRenderer({source, inline, links}: MarkdownTextProps) {
  const components =
    links === 'web'
      ? (inline ? inlineWeb : web)
      : links === 'desktop'
        ? (inline ? inlineDesktop : desktop)
        : (inline ? inlineBoard : board)
  return <Markdown remarkPlugins={remarkPlugins} rehypePlugins={links ? messageMath : boardMath}
    components={components} disallowedElements={links ? undefined : ['img']} skipHtml>{normalizeMathDelimiters(source)}</Markdown>
}
