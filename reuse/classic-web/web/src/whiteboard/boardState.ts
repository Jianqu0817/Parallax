export type BoardKind =
  | "markdown_math"
  | "markdown_doc"
  | "comparison_table"
  | "mermaid_diagram"
  | "svg_figure"
  | "chart_spec"
  | "concept_graph"
  | "code_block"
  | "code_sandbox"
  | "pdf_figure";

export type BoardBlock = {
  element_id: string;
  kind: BoardKind;
  title: string;
  data: Record<string, unknown>;
};

export type BoardPage = {
  id: string;
  title: string;
  blocks: BoardBlock[];
};

export type BoardState = {
  pages: BoardPage[];
  activePageId: string;
  teachingPageId: string;
};

export type GraphNode = { id: string; label: string; note?: string; highlighted?: boolean };
export type GraphEdge = { id: string; from: string; to: string; label?: string };

const conceptGraphKeys = new WeakMap<BoardBlock, number>();
const conceptGraphOrigins = new WeakMap<object, number>();
let nextConceptGraphKey = 0;

export function conceptGraphKey(block: BoardBlock): number {
  const existing = conceptGraphKeys.get(block);
  if (existing !== undefined) return existing;
  const key = ++nextConceptGraphKey;
  conceptGraphKeys.set(block, key);
  return key;
}

const kinds = new Set<BoardKind>([
  "markdown_math", "markdown_doc", "comparison_table", "mermaid_diagram", "svg_figure",
  "chart_spec", "concept_graph", "code_block", "code_sandbox", "pdf_figure",
]);

export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

export function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function createBoardState(): BoardState {
  const page = { id: "page_1", title: "第 1 页", blocks: [] };
  return { pages: [page], activePageId: page.id, teachingPageId: page.id };
}

export function graphNodes(value: unknown, existing: GraphNode[] = []): GraphNode[] {
  const byId = new Map(existing.map(node => [node.id, node]));
  for (const item of asList(value)) {
    const raw = asRecord(item);
    const id = asText(raw.id ?? raw.element_id);
    if (!id) continue;
    const node = byId.get(id);
    byId.set(id, {
      id,
      label: asText(raw.label ?? raw.text ?? node?.label ?? id),
      note: asText(raw.note ?? node?.note),
      highlighted: raw.highlighted === undefined ? node?.highlighted : raw.highlighted === true,
    });
  }
  return [...byId.values()];
}

export function graphEdges(value: unknown, existing: GraphEdge[] = []): GraphEdge[] {
  const byId = new Map(existing.map(edge => [edge.id, edge]));
  for (const item of asList(value)) {
    const raw = asRecord(item);
    const from = asText(raw.from ?? raw.source);
    const to = asText(raw.to ?? raw.target);
    if (!from || !to) continue;
    const id = asText(raw.id ?? raw.element_id) || `${from}:${to}`;
    byId.set(id, { id, from, to, label: asText(raw.label ?? byId.get(id)?.label) });
  }
  return [...byId.values()];
}

function patchGraph(blocks: BoardBlock[], patch: Record<string, unknown>, event?: object): BoardBlock[] {
  const data = asRecord(patch.data);
  const graph = asRecord(patch.block);
  const graphData = asRecord(graph.data);
  const elementId = asText(patch.element_id ?? graph.element_id) || "lesson-graph";
  const current = blocks.find(item => item.element_id === elementId);
  let nodes = graphNodes(current?.data.nodes);
  let edges = graphEdges(current?.data.edges);
  const incomingNodes = asList(patch.nodes ?? data.nodes ?? graphData.nodes);
  const incomingEdges = asList(patch.edges ?? data.edges ?? graphData.edges);
  const targetIds = new Set(incomingNodes.flatMap(node => {
    const id = asText(typeof node === "string" ? node : asRecord(node).id ?? asRecord(node).element_id);
    return id ? [id] : [];
  }));
  const targetId = asText(patch.node_id ?? patch.target_id);
  if (targetId) targetIds.add(targetId);

  switch (asText(patch.operation)) {
    case "remove_node":
      nodes = nodes.filter(node => !targetIds.has(node.id));
      edges = edges.filter(edge => !targetIds.has(edge.from) && !targetIds.has(edge.to));
      break;
    case "highlight_node":
      nodes = nodes.map(node => ({ ...node, highlighted: targetIds.has(node.id) }));
      break;
    default:
      nodes = graphNodes(incomingNodes, nodes);
      edges = graphEdges(incomingEdges, edges);
  }
  if (!current && !nodes.length && !edges.length) return blocks;
  const updated: BoardBlock = {
    element_id: elementId,
    kind: "concept_graph",
    title: asText(patch.title ?? graph.title) || current?.title || "概念图",
    data: { nodes, edges, note: asText(patch.note ?? data.note ?? graphData.note ?? current?.data.note) },
  };
  return upsert(blocks, updated, event);
}

function upsert(blocks: BoardBlock[], block: BoardBlock, event?: object): BoardBlock[] {
  const index = blocks.findIndex(item => item.element_id === block.element_id);
  const previous = blocks[index];
  if (block.kind === "concept_graph") {
    if (previous?.kind === "concept_graph") {
      conceptGraphKeys.set(block, conceptGraphKey(previous));
    } else if (event) {
      // Stage playback and the live workbench apply the same opening event separately.
      const key = conceptGraphOrigins.get(event) ?? conceptGraphKey(block);
      conceptGraphOrigins.set(event, key);
      conceptGraphKeys.set(block, key);
    }
  }
  return previous ? blocks.map((item, position) => position === index ? block : item) : [...blocks, block];
}

export function applyBoardPatch(state: BoardState, patch: Record<string, unknown>, event?: object): BoardState {
  const raw = patch.block ? asRecord(patch.block) : patch;
  const id = asText(raw.element_id);
  const kind = asText(raw.kind) as BoardKind;
  const block: BoardBlock | undefined = id && kinds.has(kind)
    ? { element_id: id, kind, title: asText(raw.title), data: asRecord(raw.data) } : undefined;
  let action = asText(patch.action) || (block ? "upsert_block" : patch.operation ? "append_graph" : "");
  // Historical events may carry a typed block under the old append_graph default.
  if (action === "append_graph" && block && block.kind !== "concept_graph") action = "upsert_block";
  const pageData = asRecord(patch.page);
  const requestedPageId = asText(patch.page_id ?? pageData.id);
  const pageId = requestedPageId || state.teachingPageId;
  const pageTitle = asText(patch.page_title ?? pageData.title);
  const current = state.pages.find(page => page.id === pageId);
  if (action === "new_page") {
    if (!requestedPageId) return state;
    const title = pageTitle || asText(patch.title) || current?.title || `第 ${state.pages.length + 1} 页`;
    const blocks = current?.blocks ?? [];
    const updated = { id: pageId, title, blocks: block ? upsert(blocks, block, event) : blocks };
    return {
      pages: current
        ? state.pages.map(page => page === current ? updated : page)
        : [...state.pages, updated],
      activePageId: pageId,
      teachingPageId: pageId,
    };
  }
  if (action === "focus_page") {
    return current ? { ...state, activePageId: pageId, teachingPageId: pageId } : state;
  }
  if (!current) return state;
  let blocks = current.blocks;
  if (action === "clear_page") {
    blocks = [];
  } else if (action === "append_graph") {
    blocks = patchGraph(blocks, patch, event);
  } else if (action === "upsert_block") {
    if (!block) return state;
    blocks = upsert(blocks, block, event);
  } else {
    return state;
  }
  if (blocks === current.blocks && !pageTitle) return state;
  return { ...state, pages: state.pages.map(page => page === current ? {
    ...page, title: pageTitle || page.title, blocks,
  } : page) };
}
