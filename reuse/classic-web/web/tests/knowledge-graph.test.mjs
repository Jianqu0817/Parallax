import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layoutKnowledgeGraph } from '../src/dashboard/graphLayout.ts'

test('knowledge graph separates ranks, retains each valid premise and handles an empty graph', () => {
  const graph = {
    propositions: ['proof', 'given-b', 'given-a', 'isolated'].map(prop_id => ({
      prop_id, statement: `Statement for ${prop_id}`, domain_tag: 'Logic',
    })),
    chains: [
      { chain_id: 'inference', premise_prop_ids: ['given-b', 'missing', 'given-a', 'given-a'],
        conclusion_prop_id: 'proof', justification: 'Both assumptions are needed.' },
      { chain_id: 'unavailable', premise_prop_ids: ['given-a'],
        conclusion_prop_id: 'unknown', justification: '' },
    ],
  }

  const layout = layoutKnowledgeGraph(graph)
  const nodes = new Map(layout.nodes.map(node => [node.id, node]))
  assert.equal(nodes.size, 4)
  assert.equal(nodes.get('given-a').x, nodes.get('given-b').x)
  assert.notEqual(nodes.get('given-a').y, nodes.get('given-b').y)
  assert.ok(nodes.get('given-a').x < nodes.get('proof').x)
  assert.deepEqual(layout.edges.map(edge => [edge.sourceId, edge.targetId, edge.justification]), [
    ['given-a', 'proof', 'Both assumptions are needed.'],
    ['given-b', 'proof', 'Both assumptions are needed.'],
  ])
  assert.ok(layout.edges.every(edge => edge.path.startsWith('M ') && !edge.path.includes('NaN')))

  const reordered = {
    propositions: [...graph.propositions].reverse(),
    chains: [...graph.chains].reverse().map(chain => ({ ...chain, premise_prop_ids: [...chain.premise_prop_ids].reverse() })),
  }
  assert.deepEqual(layoutKnowledgeGraph(reordered), layout)

  const vertical = layoutKnowledgeGraph(graph, 'vertical')
  const verticalNodes = new Map(vertical.nodes.map(node => [node.id, node]))
  assert.ok(verticalNodes.get('given-a').y < verticalNodes.get('proof').y)
  assert.deepEqual(layoutKnowledgeGraph({ propositions: [], chains: graph.chains }), {
    nodes: [], edges: [], width: 0, height: 0,
  })
})


test('duplicate proposition IDs retain the last record and cannot exhaust the rank queue', () => {
  const duplicate = { prop_id: 'a', statement: 'Updated premise', domain_tag: 'Logic' }
  const graph = {
    propositions: [
      { ...duplicate, statement: 'Old premise' },
      { prop_id: 'b', statement: 'Conclusion', domain_tag: 'Logic' },
      duplicate,
    ],
    chains: [
      { chain_id: 'forward', premise_prop_ids: ['a'], conclusion_prop_id: 'b', justification: '' },
      { chain_id: 'return', premise_prop_ids: ['b'], conclusion_prop_id: 'a', justification: '' },
    ],
  }
  const { nodes, edges } = layoutKnowledgeGraph(graph)
  assert.deepEqual(nodes.map(({ proposition }) => proposition), [duplicate, graph.propositions[1]])
  assert.equal(edges.length, 2)
  assert.ok(nodes.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)))
})
