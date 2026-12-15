import type { BoardBlock, GraphEdge, GraphNode } from "./boardState";

type NamedLink = { id: number; from: string; to: string; label: string; fromLabel: string; toLabel: string };
type ConceptChange = { action: "add" | "remove"; edge: NamedLink };
export type ConceptEdits = { edges: NamedLink[]; changes: ConceptChange[] };

export const emptyConceptEdits: ConceptEdits = { edges: [], changes: [] };
export type ConceptDraft = {
  edits: ConceptEdits;
  editing: boolean;
  selection: { from: string; to?: string } | null;
  preset: string;
  custom: string;
};
export const emptyConceptDraft: ConceptDraft = {
  edits: emptyConceptEdits, editing: false, selection: null, preset: "", custom: "",
};
export type SubmitConceptMap = (summaryText: string, graphSnapshot: unknown) => void;

export function addConceptLink(edits: ConceptEdits, from: GraphNode, to: GraphNode, relation: string): ConceptEdits {
  const label = relation.trim();
  if (!label || from.id === to.id || edits.edges.some(edge => edge.from === from.id && edge.to === to.id)) return edits;
  const edge = { id: edits.changes.length + 1, from: from.id, to: to.id, label, fromLabel: from.label, toLabel: to.label };
  return { edges: [...edits.edges, edge], changes: [...edits.changes, { action: "add", edge }] };
}

export function removeConceptLink(edits: ConceptEdits, id: number): ConceptEdits {
  const edge = edits.edges.find(link => link.id === id);
  if (!edge) return edits;
  return {
    edges: edits.edges.filter(link => link.id !== id),
    changes: [...edits.changes, { action: "remove", edge }],
  };
}

export function keepConceptNodes(edits: ConceptEdits, nodes: GraphNode[]): ConceptEdits {
  const ids = new Set(nodes.map(node => node.id));
  const edges = edits.edges.filter(edge => ids.has(edge.from) && ids.has(edge.to));
  return edges.length === edits.edges.length ? edits : { ...edits, edges };
}

export function serializeConceptMap(pageId: string, block: BoardBlock, nodes: GraphNode[], teacherEdges: GraphEdge[], edits: ConceptEdits) {
  const labels = new Map(nodes.map(node => [node.id, node.label]));
  const namedEdge = <T extends { from: string; to: string }>(edge: T) => ({
    ...edge, fromLabel: labels.get(edge.from) ?? edge.from, toLabel: labels.get(edge.to) ?? edge.to,
  });
  const learnerEdges = keepConceptNodes(edits, nodes).edges.map(namedEdge);
  const labeledTeacherEdges = teacherEdges.map(namedEdge);
  const graphSnapshot = {
    pageId, elementId: block.element_id, title: block.title || "概念图",
    nodes: nodes.map(node => ({ ...node })),
    teacherEdges: labeledTeacherEdges,
    learnerEdges,
    changes: edits.changes.map(change => ({ action: change.action, edge: { ...change.edge } })),
  };
  const describeLink = (edge: { fromLabel: string; toLabel: string; label?: string }) =>
    `${edge.fromLabel} → ${edge.toLabel}${edge.label ? `（${edge.label}）` : ""}`;
  const summaryText = [
    `请点评我在「${graphSnapshot.title}」里做的连线。`,
    `我的操作：${edits.changes.map(({ action, edge }) => `${action === "add" ? "添加" : "删除"} ${describeLink(edge)}`).join("；") || "无"}`,
    `当前概念：${nodes.map(node => node.label).join("、") || "无"}`,
    `老师的连线：${labeledTeacherEdges.map(describeLink).join("；") || "无"}`,
    `我保留的连线：${learnerEdges.map(describeLink).join("；") || "无"}`,
  ].join("\n");
  return { summaryText, graphSnapshot };
}
