import assert from "node:assert/strict";
import { test } from "node:test";
import { applyBoardPatch, conceptGraphKey, createBoardState, graphEdges, graphNodes } from "../src/whiteboard/boardState.ts";
import { addConceptLink, emptyConceptEdits, keepConceptNodes, removeConceptLink, serializeConceptMap } from "../src/whiteboard/conceptBuilder.ts";

test("concept links add and remove learner changes without writing over teacher edges, and submit readable snapshots", () => {
  const graph = {
    action: "upsert_block", element_id: "concepts", kind: "concept_graph", title: "形成性反馈",
    data: {
      nodes: [
        { id: "a", label: "复述" }, { id: "b", label: "证据" }, { id: "c", label: "校准" },
      ],
      edges: [{ id: "teacher", from: "a", to: "b", label: "提供" }],
    },
  };
  const initial = applyBoardPatch(createBoardState(), graph);
  const [block] = initial.pages[0].blocks;
  const nodes = graphNodes(block.data.nodes);
  const teacherEdges = graphEdges(block.data.edges);
  const added = addConceptLink(emptyConceptEdits, nodes[0], nodes[1], "  导致  ");
  const removed = removeConceptLink(added, added.edges[0].id);
  const final = addConceptLink(removed, nodes[2], nodes[1], "依赖");
  assert.equal(added.edges[0].label, "导致");
  assert.deepEqual(removed.edges, []);
  assert.deepEqual(final.edges.map(({ from, to, label }) => [from, to, label]), [["c", "b", "依赖"]]);
  assert.deepEqual(graph.data.edges, teacherEdges);

  const patched = applyBoardPatch(initial, { action: "append_graph", element_id: "concepts", nodes: [{ id: "b", label: "表现证据" }] });
  const updated = patched.pages[0].blocks[0];
  assert.equal(conceptGraphKey(updated), conceptGraphKey(block));
  const reset = applyBoardPatch(createBoardState(), graph);
  assert.notEqual(conceptGraphKey(reset.pages[0].blocks[0]), conceptGraphKey(updated));
  const secondPage = applyBoardPatch(
    applyBoardPatch(patched, { action: "new_page", page_id: "page_2" }),
    graph,
  );
  assert.notEqual(conceptGraphKey(secondPage.pages[1].blocks[0]), conceptGraphKey(updated));

  const { summaryText, graphSnapshot } = serializeConceptMap(patched.pages[0].id, updated, graphNodes(updated.data.nodes), teacherEdges, final);
  assert.match(summaryText, /添加 复述 → 证据（导致）；删除 复述 → 证据（导致）/);
  assert.match(summaryText, /老师的连线：复述 → 表现证据（提供）/);
  assert.match(summaryText, /我保留的连线：校准 → 表现证据（依赖）/);
  assert.equal(graphSnapshot.pageId, "page_1");
  assert.equal(graphSnapshot.elementId, "concepts");
  assert.equal(graphSnapshot.teacherEdges[0].toLabel, "表现证据");
  assert.equal(graphSnapshot.learnerEdges[0].fromLabel, "校准");
  assert.deepEqual(graphSnapshot.changes.map(change => change.action), ["add", "remove", "add"]);
  assert.deepEqual(keepConceptNodes(final, nodes.slice(0, 2)).edges, []);
});


test("a replayed concept graph shares its draft identity across both boards", () => {
  const patch = {
    action: "upsert_block", element_id: "concepts", kind: "concept_graph",
    data: { nodes: [{ id: "a", label: "复述" }] },
  };
  const event = { seq: 1, payload: patch };
  const studio = applyBoardPatch(createBoardState(), patch, event);
  const stage = applyBoardPatch(createBoardState(), patch, event);
  const key = initial => conceptGraphKey(initial.pages[0].blocks[0]);
  assert.equal(key(stage), key(studio));
  const changed = applyBoardPatch(studio, { action: "append_graph", element_id: "concepts", nodes: [{ id: "b", label: "证据" }] });
  assert.equal(key(changed), key(stage));
  const cleared = applyBoardPatch(studio, { action: "clear_page" });
  assert.notEqual(key(applyBoardPatch(cleared, patch, { seq: 2, payload: patch })), key(studio));
});

test("new_page replays its block once and retains unrelated blocks on an existing page", () => {
  const block = {
    element_id: "figure", kind: "svg_figure", title: "结构",
    data: { svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect id="inner-target" width="10" height="10" /></svg>' },
  };
  const patch = { action: "new_page", page_id: "page_2", page_title: "结构图", block };
  const initial = createBoardState();
  const created = applyBoardPatch(initial, patch);
  assert.equal(created.activePageId, "page_2");
  assert.equal(created.teachingPageId, "page_2");
  assert.equal(created.pages[1].title, "结构图");
  assert.deepEqual(created.pages[1].blocks, [block]);
  assert.deepEqual(applyBoardPatch(created, patch), created);
  assert.equal(initial.pages.length, 1);

  const note = { element_id: "note", kind: "markdown_math", title: "说明", data: { markdown: "保留" } };
  const withNote = applyBoardPatch(created, { action: "upsert_block", block: note });
  const updatedBlock = { ...block, data: { svg: '<svg xmlns="http://www.w3.org/2000/svg"><circle id="replacement" r="5" /></svg>' } };
  const replacement = { ...patch, page_title: "更新结构", block: updatedBlock };
  const updated = applyBoardPatch({ ...withNote, activePageId: "page_1" }, replacement);
  assert.equal(updated.pages.length, 2);
  assert.deepEqual(updated.pages[1].blocks, [updatedBlock, note]);
  assert.equal(updated.activePageId, "page_2");
  assert.equal(updated.teachingPageId, "page_2");
  assert.deepEqual(applyBoardPatch(updated, replacement), updated);
  assert.deepEqual(applyBoardPatch(updated, { action: "new_page", page_id: "page_2" }), updated);
});

test("compound new_page concept graphs share replay identity and replace rather than append", () => {
  const block = {
    element_id: "concepts", kind: "concept_graph", title: "图",
    data: { nodes: [{ id: "a", label: "A" }], edges: [] },
  };
  const patch = { action: "new_page", page: { id: "page_2", title: "图解" }, block };
  const event = { seq: 1, payload: patch };
  const studio = applyBoardPatch(createBoardState(), patch, event);
  const stage = applyBoardPatch(createBoardState(), patch, event);
  const key = state => conceptGraphKey(state.pages[1].blocks[0]);
  assert.equal(key(studio), key(stage));
  assert.equal(key(applyBoardPatch(studio, patch, event)), key(studio));
  const appended = applyBoardPatch(studio, { action: "append_graph", element_id: "concepts", nodes: [{ id: "b" }] });
  const replayed = applyBoardPatch(appended, patch, event);
  assert.deepEqual(replayed.pages[1].blocks, [block]);
  assert.equal(key(replayed), key(studio));
});

test("missing action and legacy non-graph append blocks upsert all typed content", () => {
  const kinds = [
    "markdown_math", "markdown_doc", "comparison_table", "mermaid_diagram", "svg_figure",
    "chart_spec", "code_block", "code_sandbox", "pdf_figure",
  ];
  for (const kind of kinds) {
    const block = { element_id: "content", kind, title: kind, data: { content: "preserved" } };
    for (const action of [undefined, "append_graph"]) {
      for (const shape of [{ block }, block]) {
        const patch = { ...shape, ...(action ? { action } : {}), operation: "add_node" };
        const state = applyBoardPatch(createBoardState(), patch);
        assert.deepEqual(state.pages[0].blocks, [block], `${kind}: ${action ?? "missing action"}`);
        assert.deepEqual(applyBoardPatch(state, patch), state);
        const replacement = { ...block, data: { content: "replacement" } };
        assert.deepEqual(applyBoardPatch(state, { action, block: replacement }).pages[0].blocks, [replacement]);
      }
    }
  }
});

test("implicit writes follow the teaching page while explicit page_1 writes do not move either page", () => {
  let state = applyBoardPatch(createBoardState(), { action: "new_page", page_id: "page_2" });
  state = { ...state, activePageId: "page_1" };
  const patches = [
    { action: "upsert_block", block: { element_id: "explicit-upsert", kind: "markdown_math", data: {} } },
    { block: { element_id: "implicit-upsert", kind: "code_block", data: {} } },
    { action: "append_graph", block: { element_id: "legacy-upsert", kind: "svg_figure", data: {} } },
    { operation: "add_node", nodes: [{ id: "a" }] },
  ];
  for (const patch of patches) state = applyBoardPatch(state, patch);
  assert.deepEqual(state.pages[0].blocks, []);
  assert.deepEqual(state.pages[1].blocks.map(block => block.element_id), ["explicit-upsert", "implicit-upsert", "legacy-upsert", "lesson-graph"]);
  assert.equal(state.activePageId, "page_1");
  assert.equal(state.teachingPageId, "page_2");

  state = applyBoardPatch(state, { page_id: "page_1", block: { element_id: "on-page-1", kind: "markdown_math", data: {} } });
  state = applyBoardPatch(state, { block: { element_id: "still-page-2", kind: "markdown_math", data: {} } });
  assert.deepEqual(state.pages[0].blocks.map(block => block.element_id), ["on-page-1"]);
  assert.equal(state.pages[1].blocks.at(-1).element_id, "still-page-2");
  assert.equal(state.activePageId, "page_1");
  assert.equal(state.teachingPageId, "page_2");
});

test("legacy graph append merges typed data and preserves incremental operations", () => {
  const opening = { operation: "add_node", nodes: [{ element_id: "a", text: "A" }] };
  const initial = applyBoardPatch(createBoardState(), opening);
  const patch = {
    action: "append_graph",
    block: {
      element_id: "lesson-graph", kind: "concept_graph", title: "增量图",
      data: { nodes: [{ id: "b", label: "B" }], edges: [{ source: "a", target: "b", label: "连接" }] },
    },
  };
  const appended = applyBoardPatch(initial, patch);
  const graph = state => state.pages[0].blocks[0];
  assert.deepEqual(graph(appended).data.nodes.map(node => node.id), ["a", "b"]);
  assert.deepEqual(graph(appended).data.edges, [{ id: "a:b", from: "a", to: "b", label: "连接" }]);
  assert.deepEqual(applyBoardPatch(appended, patch), appended);
  assert.deepEqual(graph(applyBoardPatch(createBoardState(), patch)).data.nodes.map(node => node.id), ["b"]);

  const updated = applyBoardPatch(appended, { operation: "update_node", data: { nodes: [{ id: "a", label: "新 A" }] } });
  const highlighted = applyBoardPatch(updated, { operation: "highlight_node", node_id: "b" });
  assert.deepEqual(graph(highlighted).data.nodes.map(node => [node.label, node.highlighted]), [["新 A", false], ["B", true]]);
  const removed = applyBoardPatch(highlighted, { operation: "remove_node", nodes: ["a"] });
  assert.deepEqual(graph(removed).data.nodes.map(node => node.id), ["b"]);
  assert.deepEqual(graph(removed).data.edges, []);
  assert.equal(conceptGraphKey(graph(removed)), conceptGraphKey(graph(initial)));
  for (const operation of ["add_node", "remove_node", "highlight_node"]) {
    const empty = createBoardState();
    assert.equal(applyBoardPatch(empty, { operation }), empty);
  }
});

test("explicit or inferred concept graph upsert is full replacement, not graph append", () => {
  const initial = applyBoardPatch(createBoardState(), {
    operation: "add_node", nodes: [{ id: "old" }], edges: [{ from: "old", to: "other" }],
  });
  const block = { element_id: "lesson-graph", kind: "concept_graph", title: "替换", data: { nodes: [{ id: "new" }] } };
  for (const action of [undefined, "upsert_block"]) {
    const updated = applyBoardPatch(initial, { action, operation: "add_node", block });
    assert.deepEqual(updated.pages[0].blocks, [block]);
    assert.equal(conceptGraphKey(updated.pages[0].blocks[0]), conceptGraphKey(initial.pages[0].blocks[0]));
  }
});

test("focus and clear do not insert optional blocks or change unrelated pages", () => {
  const block = { element_id: "note", kind: "markdown_math", title: "说明", data: {} };
  const first = applyBoardPatch(createBoardState(), { block });
  const second = applyBoardPatch(first, { action: "new_page", page_id: "page_2", block });
  const focused = applyBoardPatch(second, {
    action: "focus_page", page_id: "page_1", page_title: "不要改名", block: { ...block, element_id: "ignored" },
  });
  assert.equal(focused.activePageId, "page_1");
  assert.equal(focused.teachingPageId, "page_1");
  assert.deepEqual(focused.pages, second.pages);
  assert.deepEqual(applyBoardPatch(focused, { action: "focus_page" }), focused);

  const cleared = applyBoardPatch({ ...second, activePageId: "page_1" }, { action: "clear_page", block });
  assert.deepEqual(cleared.pages[0].blocks, [block]);
  assert.deepEqual(cleared.pages[1].blocks, []);
  assert.equal(cleared.activePageId, "page_1");
  assert.equal(cleared.teachingPageId, "page_2");
  assert.deepEqual(applyBoardPatch(cleared, { action: "clear_page", block }), cleared);
  const explicitClear = applyBoardPatch(second, { action: "clear_page", page_id: "page_1", block });
  assert.deepEqual(explicitClear.pages[0].blocks, []);
  assert.deepEqual(explicitClear.pages[1].blocks, [block]);
  assert.equal(explicitClear.activePageId, "page_2");
  assert.equal(explicitClear.teachingPageId, "page_2");
});

test("unknown pages and invalid blocks are ignored without inventing pages or targets", () => {
  const state = createBoardState();
  const block = { element_id: "note", kind: "markdown_math", title: "说明", data: {} };
  for (const action of [undefined, "upsert_block", "append_graph", "focus_page", "clear_page"]) {
    assert.equal(applyBoardPatch(state, { action, page_id: "unknown", block }), state);
  }
  assert.equal(applyBoardPatch(state, { page_id: "unknown", operation: "add_node", nodes: [{ id: "a" }] }), state);
  assert.equal(applyBoardPatch(state, { action: "new_page", block }), state);
  assert.equal(applyBoardPatch(state, { action: "unknown", block }), state);
  for (const invalid of [{ ...block, kind: "unknown" }, { ...block, element_id: "" }]) {
    assert.equal(applyBoardPatch(state, { action: "upsert_block", block: invalid }), state);
    const created = applyBoardPatch(state, { action: "new_page", page_id: "page_2", block: invalid });
    assert.equal(created.teachingPageId, "page_2");
    assert.deepEqual(created.pages[1].blocks, []);
  }
});
