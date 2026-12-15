import { randomUUID } from "node:crypto";
import type { ReturnPoint, RouteAction, RouteNode, RouteSnapshot } from "../../contracts/v03.ts";

export type Graph = Pick<RouteSnapshot, "nodes" | "links" | "current" | "proposal"> & {
  branches: { id: string; point: ReturnPoint }[];
};

type Edit = Exclude<RouteAction, { type: "correct" }>;

export function apply(graph: Graph, action: Edit): { title: string; restored?: ReturnPoint } {
  function find(id: string) {
    const node = graph.nodes.find(item => item.id === id);
    if (!node) throw new Error("当前路线中找不到这个任务。");
    return node;
  }

  function add(title: string, requires: string[] = []) {
    if (!title.trim()) throw new Error("请填写任务名称。");
    const node: RouteNode = {
      id: randomUUID(), title: title.trim(), requires: [...new Set(requires)], status: "ready",
    };
    // Edges can only point to earlier nodes. A return address is not a prerequisite.
    node.requires.forEach(find);
    graph.nodes.push(node);
    return node;
  }

  function visit(node?: RouteNode) {
    if (graph.current) {
      const old = find(graph.current);
      if (old.status === "visiting") old.status = "paused";
    }
    graph.current = node?.id;
    if (node) node.status = "visiting";
  }

  switch (action.type) {
    case "add":
      return { title: add(action.title, action.requires).title };
    case "visit":
    case "resume":
    case "pause":
    case "skip":
    case "complete": {
      const target = find(action.nodeId);
      if (action.type === "visit" || action.type === "resume") visit(target);
      else {
        target.status = { pause: "paused", skip: "skipped", complete: "done" }[action.type] as RouteNode["status"];
        if (graph.current === target.id) delete graph.current;
      }
      return { title: target.title };
    }
    case "branch": {
      const branch = add(action.title);
      branch.branchFrom = graph.current;
      graph.branches.push({ id: branch.id, point: action.point });
      visit(branch);
      return { title: branch.title };
    }
    case "return":
    case "merge": {
      const frame = graph.branches.pop();
      if (!frame) throw new Error("当前没有待返回的短课。");
      const branch = find(frame.id);
      if (action.type === "merge") branch.status = "done";
      const parent = branch.branchFrom ? find(branch.branchFrom) : undefined;
      visit(parent);
      return { title: branch.title, restored: frame.point };
    }
    case "propose":
      if (!action.proposal.reason.trim() || !action.proposal.steps.length) throw new Error("请说明调整理由和步骤。");
      graph.proposal = action.proposal;
      return { title: action.proposal.title };
    case "accept":
    case "reject": {
      const proposal = graph.proposal;
      if (!proposal) throw new Error("没有待确认的路线调整。");
      if (action.type === "accept") {
        let first: RouteNode | undefined;
        for (const title of proposal.steps) {
          if (title.startsWith("返回：")) continue;
          const node = graph.nodes.find(item => item.title === title) ?? add(title);
          first ??= node;
        }
        if (first) visit(first);
      }
      delete graph.proposal;
      return { title: proposal.title };
    }
    case "link":
    case "unlink": {
      const { kind, id } = action.target;
      if (!id.trim()) throw new Error("请指定关联对象。");
      const index = graph.links.findIndex(link => link.kind === kind && link.id === id);
      if (index === -1 && action.type === "link") graph.links.push({ kind, id });
      if (index !== -1 && action.type === "unlink") graph.links.splice(index, 1);
      return { title: id };
    }
    case "undo":
      throw new Error("撤回需要读取此前保存的路线。");
  }
}
