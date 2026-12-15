import type { LearnerMemory } from './memory'

type PropositionGraph = LearnerMemory['proposition_graph']
type Proposition = PropositionGraph['propositions'][number]
type Direction = 'horizontal' | 'vertical'

export const GRAPH_NODE_WIDTH = 204
export const GRAPH_NODE_HEIGHT = 54

export type GraphNode = { id: string; x: number; y: number; proposition: Proposition }
export type GraphEdge = {
  id: string
  chainId: string
  sourceId: string
  targetId: string
  justification: string
  path: string
  anchor: { x: number; y: number }
}
type Link = Omit<GraphEdge, 'path' | 'anchor'>
type GraphLayout = { nodes: GraphNode[]; edges: GraphEdge[]; width: number; height: number }

function byId(first: { id: string }, second: { id: string }) {
  return first.id < second.id ? -1 : first.id > second.id ? 1 : 0
}

export function layoutKnowledgeGraph(graph: PropositionGraph, direction: Direction = 'horizontal'): GraphLayout {
  const nodeById = new Map<string, GraphNode>()
  for (const proposition of graph.propositions) {
    const id = proposition.prop_id
    nodeById.set(id, { id, proposition, x: 0, y: 0 })
  }
  const nodes = [...nodeById.values()].sort(byId)
  if (!nodes.length) return { nodes: [], edges: [], width: 0, height: 0 }
  const links: Link[] = []
  for (const chain of graph.chains) {
    const targetId = chain.conclusion_prop_id
    if (!nodeById.has(targetId)) continue
    for (const sourceId of new Set(chain.premise_prop_ids)) {
      if (!nodeById.has(sourceId)) continue
      links.push({
        id: JSON.stringify([chain.chain_id, sourceId, targetId]),
        chainId: chain.chain_id,
        sourceId,
        targetId,
        justification: chain.justification,
      })
    }
  }
  links.sort(byId)

  const incomingCount = new Map(nodes.map(node => [node.id, 0]))
  const outgoing = new Map<string, Link[]>()
  for (const link of links) {
    const successors = outgoing.get(link.sourceId)
    if (successors) successors.push(link)
    else outgoing.set(link.sourceId, [link])
    incomingCount.set(link.targetId, incomingCount.get(link.targetId)! + 1)
  }

  const rank = new Map(nodes.map(node => [node.id, 0]))
  const ready = nodes.filter(node => incomingCount.get(node.id) === 0).map(node => node.id)
  const placed = new Set<string>()
  let nextReady = 0
  let nextUnplaced = 0
  while (placed.size < nodes.length) {
    if (nextReady === ready.length) {
      // Open a cycle at its first unplaced node; its returning arrows still appear in the graph.
      while (placed.has(nodes[nextUnplaced].id)) nextUnplaced++
      ready.push(nodes[nextUnplaced].id)
    }
    const sourceId = ready[nextReady++]
    placed.add(sourceId)
    for (const { targetId } of outgoing.get(sourceId) ?? []) {
      if (placed.has(targetId)) continue
      rank.set(targetId, Math.max(rank.get(targetId)!, rank.get(sourceId)! + 1))
      const remaining = incomingCount.get(targetId)! - 1
      incomingCount.set(targetId, remaining)
      if (remaining === 0) ready.push(targetId)
    }
  }

  const levels = new Map<number, GraphNode[]>()
  for (const node of nodes) {
    const level = rank.get(node.id)!
    const members = levels.get(level)
    if (members) members.push(node)
    else levels.set(level, [node])
  }

  const horizontal = direction === 'horizontal'
  const rankSize = horizontal ? GRAPH_NODE_WIDTH : GRAPH_NODE_HEIGHT
  const slotSize = horizontal ? GRAPH_NODE_HEIGHT : GRAPH_NODE_WIDTH
  const rankSpacing = rankSize + (horizontal ? 92 : 76)
  const slotSpacing = slotSize + (horizontal ? 34 : 28)
  const rankMargin = 52
  const slotMargin = 24
  const lastRank = Math.max(...levels.keys())
  const widestRank = Math.max(...Array.from(levels.values(), members => members.length))
  const primarySize = 2 * rankMargin + rankSize + rankSpacing * lastRank
  const crossSize = 2 * slotMargin + slotSize + slotSpacing * (widestRank - 1)
  for (const [level, members] of levels) {
    const primary = rankMargin + rankSize / 2 + level * rankSpacing
    members.forEach((node, index) => {
      const cross = crossSize / 2 + (index - (members.length - 1) / 2) * slotSpacing
      node.x = horizontal ? primary : cross
      node.y = horizontal ? cross : primary
    })
  }

  const pairs = new Map<string, Link[]>()
  for (const link of links) {
    const pair = JSON.stringify([link.sourceId, link.targetId])
    const neighbors = pairs.get(pair)
    if (neighbors) neighbors.push(link)
    else pairs.set(pair, [link])
  }
  const point = (primary: number, cross: number) => horizontal ? `${primary} ${cross}` : `${cross} ${primary}`
  const edges: GraphEdge[] = []
  for (const parallel of pairs.values()) {
    parallel.forEach((link, index) => {
      const source = nodeById.get(link.sourceId)!
      const target = nodeById.get(link.targetId)!
      const from = horizontal ? source.x : source.y
      const to = horizontal ? target.x : target.y
      const lane = (index - (parallel.length - 1) / 2) * Math.min(8, 32 / parallel.length)
      const isLoop = source === target
      const fromCross = (horizontal ? source.y : source.x) + lane - (isLoop ? 11 : 0)
      const toCross = (horizontal ? target.y : target.x) + lane + (isLoop ? 11 : 0)
      const sign = to >= from ? 1 : -1
      const start = from + sign * (rankSize / 2 + 3)
      const end = to + (to === from ? 1 : -sign) * (rankSize / 2 + 5)
      const control = to === from ? start + 39 : (start + end) / 2
      let path = `M ${point(start, fromCross)} C ${point(control, fromCross)} ${point(control, toCross)} ${point(end, toCross)}`
      let anchorPrimary = (start + 6 * control + end) / 8
      let anchorCross = (fromCross + toCross) / 2
      if (to < from || to - from > rankSpacing) {
        // Keep returning arrows and links across levels clear of nodes between their endpoints.
        const crossEdge = (fromCross + toCross < crossSize ? slotMargin / 2 : crossSize - slotMargin / 2) + lane * 0.35
        const gap = (rankSpacing - rankSize) * 0.32
        const exit = start + sign * gap
        const entry = end - sign * gap
        path = `M ${point(start, fromCross)} Q ${point(exit, fromCross)} ${point(exit, crossEdge)}
          L ${point(entry, crossEdge)} Q ${point(entry, toCross)} ${point(end, toCross)}`
        anchorPrimary = (exit + entry) / 2
        anchorCross = crossEdge
      }
      const anchor = horizontal ? { x: anchorPrimary, y: anchorCross } : { x: anchorCross, y: anchorPrimary }
      edges.push({ ...link, path, anchor })
    })
  }
  return {
    nodes,
    edges,
    width: horizontal ? primarySize : crossSize,
    height: horizontal ? crossSize : primarySize,
  }
}
