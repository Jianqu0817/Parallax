import type { Access, Anchor, AssessmentRequest, Scope, SourceInfo, Turn, TurnEvent, WorkbenchHost } from '../../../contracts/v0.ts';
import type { DocumentInfo, PageView, PaperCard, Region, SearchInput, SearchResult, SourceRef } from '../../../contracts/v02.ts';
import type { ModelSettings, Space, SpaceEdit, WorkspaceState } from '../../../contracts/rc2.ts';
import type {
  Ability,
  AbilityRecord,
  Coaching,
  RouteAction,
  RouteNode,
  RouteSnapshot,
} from '../../../contracts/v03.ts';
import type {
  Question,
  ResearchAction,
  ResearchRequest,
  ResearchSnapshot,
  ResearchTask,
} from '../../../contracts/v04.ts';
import type {
  MemoryAction,
  MemoryItem,
  MemoryRange,
  MemorySnapshot,
} from '../../../contracts/v05.ts';
import { comparison as v02Comparison, restricted as v02Restricted } from '../../../contracts/v02.examples.ts';
import { events as exampleEvents, pageText as examplePage3Text, turn as exampleTurn } from '../../../contracts/examples.ts';

export interface DemoConversationSummary {
  conversationId: string;
  title: string;
  scope: Scope;
  updatedAt: string;
  preview: string;
  sourceTitle?: string;
}

export interface DemoResourceMeta {
  resourceId: string;
  revision: string;
  title: string;
  pages: number;
  summary: string;
}

export type DemoFaultMode = 'none' | 'approval' | 'tool_failure' | 'source_unavailable' | 'deny_elevation';

export interface DemoHostController {
  getRunCount(): number;
  getAssessCount(): number;
  setFaultMode(mode: DemoFaultMode): void;
  getFaultMode(): DemoFaultMode;
  setPickMode(mode: 'demo-paper' | 'queue-notes' | 'broken-paper' | 'cancel'): void;
  getPickMode(): 'demo-paper' | 'queue-notes' | 'broken-paper' | 'cancel';
  setWorkspaceSaveFail(fail: boolean): void;
  triggerBeforeClose(): Promise<void>;
  getSavedWorkspace(conversationId: string): WorkspaceState;
  listConversations(): DemoConversationSummary[];
  listResources(): DemoResourceMeta[];
}

export const DEMO_RESOURCES: DemoResourceMeta[] = [
  {
    resourceId: 'demo-paper',
    revision: 'r1',
    title: '多路视频推理调度与服务时延口径（合成论文样例）',
    pages: 5,
    summary: '含第 3 页表 3 服务时间口径定义、排队延迟分解公式与输出长度排序实验。',
  },
  {
    resourceId: 'queue-notes',
    revision: 'r1',
    title: '排队论与准入控制短记（合成笔记）',
    pages: 2,
    summary: 'M/G/1 等待时间直觉、抢占与非抢占式调度对照。',
  },
];

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const ALPHA_P3_IMAGE = svgDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="840" height="420" viewBox="0 0 840 420">
  <rect width="840" height="420" rx="16" fill="#fcfbf9"/>
  <text x="36" y="42" font-family="sans-serif" font-size="19" font-weight="700" fill="#1e293b">Alpha (GPU A) · Figure 2: Timing Scope Boundary</text>
  <rect x="44" y="88" width="210" height="84" rx="10" fill="#eef2f8" stroke="#94a3b8" stroke-width="1.5"/>
  <text x="149" y="126" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="600" fill="#475569">Queue Waiting (Excluded)</text>
  <text x="149" y="150" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#64748b">t_arrive → t_dequeue</text>
  <path d="M254 130 L328 130" stroke="#3268da" stroke-width="2.5" stroke-dasharray="5 4"/>
  <rect x="334" y="80" width="446" height="100" rx="12" fill="#ebf2ff" stroke="#3268da" stroke-width="2"/>
  <text x="557" y="118" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#2352b8">Measured Service Time S (GPU A)</text>
  <text x="557" y="146" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#1e293b">On GPU A, service time excludes queueing.</text>
  <rect x="44" y="220" width="736" height="152" rx="12" fill="#f4f2ec" stroke="#cbd5e1"/>
  <text x="64" y="254" font-family="sans-serif" font-size="14" font-weight="700" fill="#1e293b">Table 1 (Alpha r1, GPU A, batch=8)</text>
  <text x="64" y="286" font-family="monospace" font-size="13" fill="#334155">Metric: Compute-only service time (excludes queue wait)</text>
  <text x="64" y="314" font-family="monospace" font-size="13" fill="#334155">P50 Service Time = 42 ms | P95 Service Time = 78 ms</text>
  <text x="64" y="344" font-family="sans-serif" font-size="12.5" fill="#964b0c">Warning: Cannot be compared directly to end-to-end SLO latency.</text>
</svg>`);

const BETA_P5_IMAGE = svgDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="840" height="420" viewBox="0 0 840 420">
  <rect width="840" height="420" rx="16" fill="#fcfbf9"/>
  <text x="36" y="42" font-family="sans-serif" font-size="19" font-weight="700" fill="#1e293b">Beta (GPU B) · Figure 4: End-to-End Request Latency</text>
  <rect x="44" y="80" width="736" height="104" rx="12" fill="#e9f7f4" stroke="#0e847a" stroke-width="2"/>
  <text x="412" y="116" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#0a6a62">Measured End-to-End Latency = W_q + S (GPU B)</text>
  <text x="412" y="148" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#1e293b">On GPU B, end-to-end latency includes queueing.</text>
  <rect x="44" y="216" width="736" height="156" rx="12" fill="#f4f2ec" stroke="#cbd5e1"/>
  <text x="64" y="252" font-family="sans-serif" font-size="14" font-weight="700" fill="#1e293b">Table 4 (Beta r1, GPU B, arrival=24 req/s)</text>
  <text x="64" y="284" font-family="monospace" font-size="13" fill="#334155">Metric: End-to-end latency (includes queue wait + compute)</text>
  <text x="64" y="312" font-family="monospace" font-size="13" fill="#334155">Baseline FCFS P95 = 310 ms | Length-Aware P95 = 218 ms</text>
  <text x="64" y="342" font-family="sans-serif" font-size="12.5" fill="#0a6a62">Note: Hardware (GPU B) and timing boundary differ from Alpha.</text>
</svg>`);

const SCAN_IMAGE = svgDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="840" height="380" viewBox="0 0 840 380">
  <rect width="840" height="380" rx="14" fill="#f4f2ec"/>
  <text x="42" y="54" font-family="serif" font-size="20" font-weight="700" fill="#1e293b">Scanned Appendix A (No Embedded Text Layer)</text>
  <rect x="42" y="88" width="756" height="236" rx="10" fill="#ffffff" stroke="#cbd5e1"/>
  <text x="72" y="142" font-family="monospace" font-size="14" fill="#334155">[Raster Figure 1] Queue Arrival Burstiness Plot</text>
  <path d="M90 280 L210 250 L340 265 L490 175 L640 130 L740 120" fill="none" stroke="#c03f72" stroke-width="3"/>
  <text x="72" y="305" font-family="sans-serif" font-size="12" fill="#64748b">Drag a box over this raster figure to attach a region anchor (quote remains empty).</text>
</svg>`);

const INITIAL_LIBRARY_DOCS: DocumentInfo[] = [
  {
    resourceId: 'demo-paper',
    revision: 'r1',
    title: '多路视频推理调度与服务时延口径（合成论文样例）',
    pages: 5,
    stage: 'initial',
    current: true,
    status: '已完成初读摘要，等待按页深析',
    indexedPages: 5,
    format: 'text',
  },
  {
    resourceId: 'a',
    revision: 'r1',
    title: 'Alpha: Predictable Serving Latency under Queueing (GPU A)',
    pages: 5,
    stage: 'verified',
    current: true,
    status: '已完成文本与图表区域索引',
    indexedPages: 5,
    format: 'pdf',
  },
  {
    resourceId: 'a',
    revision: 'r0',
    title: 'Alpha: Early Workshop Draft (GPU A)',
    pages: 4,
    stage: 'indexed',
    current: false,
    status: '历史版本快照，供旧会话引用回跳',
    indexedPages: 4,
    format: 'pdf',
  },
  {
    resourceId: 'b',
    revision: 'r1',
    title: 'Beta: End-to-End Request Latency on Multi-Stream VLM (GPU B)',
    pages: 6,
    stage: 'deep',
    current: true,
    status: '已完成深析，含表 4 口径标注',
    indexedPages: 6,
    format: 'pdf',
  },
  {
    resourceId: 'queue-notes',
    revision: 'r1',
    title: '排队论与准入控制短记（合成笔记）',
    pages: 2,
    stage: 'indexed',
    current: true,
    status: '可检索文本笔记',
    indexedPages: 2,
    format: 'text',
  },
  {
    resourceId: 'scan-err',
    revision: 'r1',
    title: '扫描版附录（缺少文字层示例）',
    pages: 3,
    stage: 'failed',
    current: true,
    status: '缺少可检索文字层，仅支持图像框选',
    indexedPages: 0,
    format: 'pdf',
  },
];

const DEMO_PAGES: Record<string, Record<number, string>> = {
  'demo-paper@r1': {
    1: `## 1. 引言与多路视频推理场景

在多路并发视频理解（Streaming VLM）服务中，系统需要同时接收来自多路摄像头的帧流，并在有界窗口内给出语义响应。随着并发路数上升，单靠离线吞吐（tokens/s）无法反映真实用户体验，必须区分请求**等待进入计算队列的时间**与**实际占用计算资源的时间**。

为此，本文建立了一个可复现的调度测量框架，用以检验输出长度预测精度对按时交付率（SLO attainment）的实际影响。`,
    2: `## 2. 实验负载与测量协议

系统将每条推理请求拆分为两个连续阶段：
1. **排队阶段（Queueing Stage）**：请求抵达网关后等待空闲推理槽位的时间，记为 $W_q$；
2. **服务阶段（Service Stage）**：请求从进入计算批次（compute batch）到最后一个 token 输出完成的时间，记为 $S$。

端到端延迟满足：

$$T_{\\text{e2e}} = W_q + S$$

其中 $W_q$ 受并发到达率 $\\lambda$、调度队列策略（FCFS / SJF / EDF）及批处理上限影响；而 $S$ 主要取决于输出序列长度与显存带宽。`,
    3: `## 3. 调度延迟分解与表 3 口径说明

${examplePage3Text}

### 表 3：各调度策略下的单请求耗时分项（合成基准，单位 ms）

| 调度策略 | P50 服务时间 $S$ | P95 服务时间 $S$ | 说明口径 |
| --- | --- | --- | --- |
| FCFS（先来先服务） | 142 | 268 | 从进入计算队列起算 |
| Pred-SJF（预测短作业优先） | 139 | 261 | 仅计计算阶段耗时 |
| Oracle-SJF（真值短作业优先） | 138 | 259 | 不含队列驻留等待 |

由表 3 可见，三种策略在服务时间 $S$ 上差异很小；决定按时交付率差异的主要来源，是请求在等待队列中的排队延迟 $W_q$ 与执行顺序重排效应。`,
    4: `## 4. 预测精度与按时交付率（SLO）的关系

很多直觉认为「只要输出长度预测更准，按时交付的请求就一定更多」。但在调度器仅使用**预测长度相对排序**（ranking-only）的情况下，若两个预测器对同一批次请求给出了相同的偏序排列，在相同到达序列与确定性回放中，执行顺序可以完全不变。

换言之，预测误差（如 MAE）下降并不自动等价于按时交付率严格上升；只有当误差缩小改变了调度器的排序、准入或抢占决策时，才可能带来实际收益。`,
    5: `## 5. 结论与待检验假设

本文通过合成工作负载表明：
1. 比较不同调度方案时，必须对齐 $W_q$ 与 $S$ 的测量口径；
2. 评估长度预测器改进时，需单独记录「决策实际发生改变的批次比例」，避免把策略改动或随机抖动误归因给预测器本身。

\`\`\`python
# 最小口径核对伪代码
def e2e_latency(t_arrive: float, t_enter_compute: float, t_finish: float) -> tuple[float, float, float]:
    w_queue = t_enter_compute - t_arrive
    s_service = t_finish - t_enter_compute
    return w_queue, s_service, w_queue + s_service
\`\`\``,
  },
  'queue-notes@r1': {
    1: `## 排队论直觉速览

当系统到达率 $\\lambda$ 接近服务率 $\\mu$（即利用率 $\\rho = \\lambda / \\mu \\to 1$）时，平均排队等待时间 $W_q$ 会呈现非线性急剧上升，而单次服务时间 $S = 1/\\mu$ 本身并未变化。`,
    2: `## 排序反转与护航效应

在非抢占式调度中，一个长任务一旦进入计算槽位，后续短任务必须等待其释放资源（head-of-line blocking）。因此，「知道谁短」只有在队列中有多个候选请求且调度器允许重排或抢占时才会改变结果。`,
  },
  'a@r1': {
    1: `## Alpha · 1. Introduction (GPU A)\n\nAlpha investigates token-level compute scheduling on GPU A with batch size 8.`,
    2: `## Alpha · 2. Setup\n\nAll timing probes in Section 3 are instrumented inside the kernel execution loop.`,
    3: `## Alpha · 3. Service Time Measurement on GPU A\n\nOn GPU A, service time excludes queueing.\n\n| Metric | Value (GPU A) | Scope |\n| --- | --- | --- |\n| P50 Service Time | 42 ms | Kernel compute only |\n| P95 Service Time | 78 ms | Excludes gateway & queue wait |`,
    4: `## Alpha · 4. Limitations\n\nBecause queueing delay $W_q$ is omitted, raw service time reduction does not directly imply lower end-to-end SLO violations.`,
    5: `## Alpha · 5. Conclusion\n\nFuture work will align end-to-end clocks across ingress and compute workers.`,
  },
  'a@r0': {
    1: `## Alpha (r0 Archive) · 1. Early Draft\n\nArchived early draft of Alpha before the GPU A kernel timing clarification.`,
    2: `## Alpha (r0 Archive) · 2. Preliminary Notes\n\nPreliminary latency measurements without batch alignment.`,
    3: `## Alpha (r0 Archive) · 3. Early Table\n\nEarly GPU A measurement (r0): service time excludes queueing, unverified batch bounds.`,
    4: `## Alpha (r0 Archive) · 4. Next Steps\n\nReplaced by revision r1.`,
  },
  'b@r1': {
    1: `## Beta · 1. Overview (GPU B)\n\nBeta evaluates multi-stream video VLM scheduling under bursty arrival rates on GPU B.`,
    2: `## Beta · 2. Admission Control\n\nRequests enter a priority queue before batch assembly.`,
    3: `## Beta · 3. Workload\n\n24 req/s Poisson arrival with variable output lengths.`,
    4: `## Beta · 4. Length-Aware Reordering\n\nPredicted short requests are promoted ahead of long generations when queue depth > 2.`,
    5: `## Beta · 5. End-to-End Latency on GPU B\n\nOn GPU B, end-to-end latency includes queueing.\n\n| Policy | P95 E2E Latency (GPU B) | Timing Boundary |\n| --- | --- | --- |\n| Baseline FCFS | 310 ms | Ingress to last token ($W_q + S$) |\n| Length-Aware | 218 ms | Ingress to last token ($W_q + S$) |`,
    6: `## Beta · 6. Threats to Validity\n\nEvaluated solely on GPU B; direct comparison with GPU A compute-only benchmarks is invalid.`,
  },
  'c@r1': {
    1: `## Gamma · Admission Control for Video Streams\n\nGamma studies token-budget admission under GPU memory pressure.`,
    2: `## Gamma · 2. Results\n\nBounding admitted concurrency keeps tail queueing delay stable.`,
  },
};

const DEMO_PAGE_VIEWS: Record<string, Partial<PageView>> = {
  'a@r1#3': {
    image: ALPHA_P3_IMAGE,
    status: 'text',
    spans: [
      {
        text: 'On GPU A, service time excludes queueing.',
        region: { x: 0.39, y: 0.19, width: 0.53, height: 0.24 },
      },
      {
        text: 'P50 Service Time = 42 ms | P95 Service Time = 78 ms',
        region: { x: 0.05, y: 0.52, width: 0.87, height: 0.35 },
      },
    ],
  },
  'b@r1#5': {
    image: BETA_P5_IMAGE,
    status: 'text',
    spans: [
      {
        text: 'On GPU B, end-to-end latency includes queueing.',
        region: { x: 0.05, y: 0.19, width: 0.87, height: 0.25 },
      },
      {
        text: 'Baseline FCFS P95 = 310 ms | Length-Aware P95 = 218 ms',
        region: { x: 0.05, y: 0.51, width: 0.87, height: 0.37 },
      },
    ],
  },
  'scan-err@r1#1': {
    text: '',
    image: SCAN_IMAGE,
    status: 'image_only',
    detail: '该页为扫描栅格图，缺少可检索文字层；可框选区域保留图像定位（引文为空）。',
    spans: [],
  },
};

export const DEMO_CONVERSATIONS: DemoConversationSummary[] = [
  {
    conversationId: 'demo-01',
    title: '多路调度论文 · 表 3 口径与预测精度辨析',
    scope: { kind: 'free' },
    updatedAt: '今天 20:30',
    preview: '表 3 的服务时间包含排队吗？',
    sourceTitle: '多路视频推理调度与服务时延口径',
  },
  {
    conversationId: 'proj-sched-01',
    title: '多路调度方案比较 · 准入与排序实验',
    scope: { kind: 'project', id: '多路调度' },
    updatedAt: '昨天',
    preview: '固定到达序列，对比排名不变时的交付率',
    sourceTitle: '多路视频推理调度与服务时延口径',
  },
  {
    conversationId: 'dom-vlm-01',
    title: '流式多模态推理 · 延迟分解笔记',
    scope: { kind: 'domain', id: '流式推理' },
    updatedAt: '3 天前',
    preview: '区分计算服务时间与队列等待延迟',
  },
  {
    conversationId: 'course-queue-01',
    title: '排队论先修短课 · M/G/1 直觉',
    scope: { kind: 'course', id: '排队论先修' },
    updatedAt: '上周',
    preview: '为什么利用率接近 1 时等待时间陡增',
    sourceTitle: '排队论与准入控制短记',
  },
];

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

export function createDemoHost(options?: { chunkDelayMs?: number }): WorkbenchHost & { demo: DemoHostController } {
  const chunkDelayMs = options?.chunkDelayMs ?? 110;
  let runCount = 0;
  let assessCount = 0;
  let faultMode: DemoFaultMode = 'none';
  let pickMode: 'demo-paper' | 'queue-notes' | 'broken-paper' | 'cancel' = 'demo-paper';

  const accessByConv = new Map<string, Access>([
    ['demo-01', 'autonomous'],
    ['proj-sched-01', 'autonomous'],
    ['dom-vlm-01', 'read'],
    ['course-queue-01', 'autonomous'],
  ]);
  const scopeByConv = new Map<string, Scope>([
    ['demo-01', { kind: 'free' }],
    ['proj-sched-01', { kind: 'project', id: '多路调度' }],
    ['dom-vlm-01', { kind: 'domain', id: '流式推理' }],
    ['course-queue-01', { kind: 'course', id: '排队论先修' }],
  ]);

  const trashedConversations = new Set<string>();
  let spaceCounter = 0;
  const spaces: Space[] = [
    { kind: 'project', id: '多路调度', name: '多路调度', domainIds:['流式推理'], archived: false },
    { kind: 'domain', id: '流式推理', name: '流式推理', archived: false },
    { kind: 'course', id: '排队论先修', name: '排队论先修', domainIds:['流式推理'], archived: false },
  ];

  const workspaceByConv = new Map<string, WorkspaceState>();
  const beforeCloseHandlers = new Set<() => Promise<void>>();
  let workspaceSaveFail = false;

  let modelSettings: ModelSettings = {
    api: 'openai-completions',
    baseUrl: 'https://demo.parallax.local/v1',
    model: 'demo-memory-model',
    contextWindow: 128000,
    maxTokens: 4096,
  };
  let storedApiKey: string | null = 'demo-local-key';

  const historyByConv = new Map<string, { turn: Turn; events: TurnEvent[] }[]>([
    ['demo-01', []],
    [
      'proj-sched-01',
      [
        {
          turn: exampleTurn,
          events: exampleEvents,
        },
      ],
    ],
    ['dom-vlm-01', []],
    ['course-queue-01', []],
  ]);

  const activeRuns = new Map<
    string,
    {
      controller: AbortController;
      pendingApprovalId?: string;
    }
  >();

  const pendingApprovals = new Map<string, { resolve: (allow: boolean) => void }>();

  const sourcesByConv = new Map<string, SourceInfo[]>();
  const libraryByConv = new Map<string, DocumentInfo[]>();
  const projectSharedDocs = new Map<string, DocumentInfo[]>();
  const cardsByKey = new Map<string, PaperCard>([
    [
      'a@r1',
      {
        resourceId: 'a',
        revision: 'r1',
        title: 'Alpha: Predictable Serving Latency under Queueing (GPU A)',
        summary: '在 GPU A（batch=8）上仅测量计算核服务时间 $S$（P50 42ms / P95 78ms），未纳入排队等待延迟 $W_q$。',
        limitations: ['硬件为 GPU A，且统计口径排除排队等待，不能与包含 $W_q$ 的端到端延迟直接比较。'],
        evidence: [v02Comparison.blocks[0]].map((blk) => ({
          anchor: { resourceId: blk.resourceId, revision: blk.revision, page: blk.page, quote: blk.text },
          reason: '第 3 页明确声明仅测 service time（不含 queueing）',
          score: 1,
          kind: 'body',
          metric: 'Service Time S',
          conditions: ['GPU A', 'batch=8'],
        })),
      },
    ],
    [
      'b@r1',
      {
        resourceId: 'b',
        revision: 'r1',
        title: 'Beta: End-to-End Request Latency on Multi-Stream VLM (GPU B)',
        summary: '在 GPU B（24 req/s）下报告包含排队与计算在内的端到端 P95 延迟，长度感知重排由 310ms 降至 218ms。',
        limitations: ['实验硬件为 GPU B，且包含准入与队列重排开销，与 GPU A 纯服务时间实验条件不可直接对齐。'],
        evidence: [v02Comparison.blocks[1]].map((blk) => ({
          anchor: { resourceId: blk.resourceId, revision: blk.revision, page: blk.page, quote: blk.text },
          reason: '第 5 页包含端到端完整计时口径',
          score: 1,
          kind: 'table',
          metric: 'End-to-End Latency',
          conditions: ['GPU B', '24 req/s'],
        })),
      },
    ],
  ]);

  const getLibraryDocs = (convId: string): DocumentInfo[] => {
    if (!libraryByConv.has(convId)) {
      libraryByConv.set(convId, INITIAL_LIBRARY_DOCS.map((d) => ({ ...d })));
    }
    const base = libraryByConv.get(convId)!;
    const sc = scopeByConv.get(convId);
    if (sc && sc.kind !== 'free') {
      const space = spaces.find(item => item.id === sc.id);
      const domains = (space?.domainIds ?? []).filter(id => spaces.some(d => d.id === id && !d.deleted && !d.archived));
      const shared = [sc.id,...domains].flatMap(id => projectSharedDocs.get(id) ?? []);
      const merged = [...base];
      for (const sDoc of shared) {
        if (!merged.some((d) => d.resourceId === sDoc.resourceId && d.revision === sDoc.revision)) {
          merged.unshift({ ...sDoc });
        }
      }
      return merged;
    }
    return base;
  };

  const routeByConv = new Map<string, RouteSnapshot>();
  const routeUndoByConv = new Map<string, RouteSnapshot[]>();

  const getRouteSnapshot = (convId: string): RouteSnapshot => {
    if (!routeByConv.has(convId)) {
      routeByConv.set(convId, {
        nodes: [
          { id: 'n-sched', title: '理解多路并发调度基本问题', requires: [], status: 'done' },
          { id: 'n-queue', title: '先备：排队论 Wq 与服务时间 S', requires: ['n-sched'], status: 'ready' },
          { id: 'n-latency', title: '核查表 3 时延口径与不可比条件', requires: ['n-queue'], status: 'visiting' },
          { id: 'n-slo', title: '检验输出长度预测精度与 SLO 关系', requires: ['n-latency'], status: 'ready' },
        ],
        current: 'n-latency',
        links: [
          { kind: 'domain', id: '流式推理' },
          { kind: 'project', id: '多路调度' },
          { kind: 'source', id: 'demo-paper' },
        ],
        proposal: {
          title: '先用单 GPU 小例补足排队论 M/G/1 直觉，再回看表 3',
          reason: '检测到正在核对 Wq 与 S 口径，补充排队等待时间直觉可避免后续混淆排序与时延。',
          steps: ['1. 明确到达率 λ 与服务率 μ', '2. 观察单任务护航效应反转例', '3. 返回第 3 页原选段继续核查'],
        },
        evidence: [
          {
            id: 'ev-init-1',
            turnId: 'seed-01',
            conversationId: convId,
            ability: 'explain',
            goal: '区分计算服务时间 S 与队列等待延迟 Wq',
            quote: '表 3 的服务时间不含排队等待。',
            reason: '能指出表 3 口径不包含排队等待，具备继续比较两篇论文边界的前提。',
            status: 'supported',
            due: new Date(Date.now() - 3600_000).toISOString(),
          },
          {
            id: 'ev-init-2',
            turnId: 'seed-02',
            conversationId: convId,
            ability: 'derive',
            goal: '推导排名不变时的按时交付率恒等式',
            quote: '我怀疑提高输出长度预测精度未必能减少超时',
            hints: '尚未完成确定性回放反例推导',
            reason: '已有初步直觉猜想，但尚缺基于排序不变条件的完整推导证据。',
            status: 'insufficient',
            due: new Date(Date.now() + 86400_000).toISOString(),
          },
        ],
        history: [
          { at: new Date().toISOString(), action: 'init', title: '初始化多路调度研究路线' },
        ],
      });
    }
    return structuredClone(routeByConv.get(convId)!);
  };

  // ==================== v0.4 Research In-Memory State ====================
  const globalQuestions: Question[] = [
    {
      id: 'q-1',
      original: '只要输出长度预测更准，按时交付的请求就一定更多。',
      conversationIds: ['demo-01', 'proj-sched-01'],
      created: '2026-12-10T10:00:00.000Z',
    },
  ];
  const tasksByConv = new Map<string, ResearchTask[]>([
    [
      'demo-01',
      [
        {
          id: 'task-seed-1',
          conversationId: 'demo-01',
          questionId: 'q-1',
          scope: '仅比较排序（ranking-only），不改变准入策略',
          sources: [{ resourceId: 'a', revision: 'r1' }, { resourceId: 'b', revision: 'r1' }],
          experiment: 'rank-always',
          review: true,
          status: 'waiting',
          stage: '待批准运行受控合成回放实验',
          approval: '运行本地受控合成回放（rank-always），生成试验观察产物（不改写原稿）',
          checkpoints: [
            { at: '2026-12-14T12:20:00.000Z', detail: '已完成 Alpha p.3 与 Beta p.5 计时边界取证' },
            { at: '2026-12-14T12:21:00.000Z', detail: '独立审查指出全称量词「一定更多」存在反例条件' },
          ],
          evidence: v02Comparison ? {
            evidence: [
              {
                anchor: { resourceId: 'a', revision: 'r1', page: 3, quote: 'On GPU A, service time excludes queueing.' },
                reason: 'Alpha 仅计内核服务时间 S，未纳入队列等待 Wq',
                score: 0.96,
                kind: 'body',
                metric: 'Service Time S',
                conditions: ['GPU A', 'batch=8'],
              },
              {
                anchor: { resourceId: 'b', revision: 'r1', page: 5, quote: 'On GPU B, end-to-end latency includes queueing.' },
                reason: 'Beta 报告端到端完整延迟，硬件与口径均不同',
                score: 0.95,
                kind: 'table',
                metric: 'End-to-End Latency',
                conditions: ['GPU B', '24 req/s'],
              },
            ],
            gaps: [],
            limitations: ['Alpha 与 Beta 硬件及计时口径不同，不可直接比较数值。'],
          } : undefined,
          plan: '最小判别方案（rank-always）：固定到达序列与服务时间，仅替换预测器，检查排序不变时按时交付数是否不变。',
          reviewText: '独立审查意见：原命题包含「一定更多」。若调度器只依赖相对排序且两个预测器给出相同排序，确定性回放中执行顺序与按时交付数可以完全不变。',
          conflicts: ['不能将 GPU A 服务时间缩短外推为端到端 SLO 提升'],
        },
      ],
    ],
  ]);

  const getResearchSnapshot = (convId: string): ResearchSnapshot => ({
    questions: structuredClone(globalQuestions),
    tasks: structuredClone(tasksByConv.get(convId) ?? []),
  });

  // ==================== v0.5 Memory In-Memory State ====================
  const withdrawnIds = new Set<string>();
  const memoryRangeByConv = new Map<string, MemoryRange>();
  const memoryChanges: { id: string; before: string; after: string }[] = [
    {
      id: 'mem-idea-2',
      before: '如果预测误差缩小未改变调度排序与准入决策，则按时交付率不变。',
      after: '仅当预测精度提升改变了调度排序、准入或抢占决策时，按时交付率才可能提高（确定性回放中排序不变则收益为零）。',
    },
  ];
  const memoryItems: MemoryItem[] = [
    {
      id: 'mem-idea-1',
      conversationId: 'demo-01',
      at: Date.now() - 86400_000 * 3,
      author: '我',
      kind: 'idea',
      text: '只要输出长度预测更准，按时交付的请求就一定更多。',
      questionId: 'q-1',
      turnId: 'seed-02',
      status: 'superseded',
      sourceId: 'demo-01',
      quote: '只要输出长度预测更准，按时交付的请求就一定更多。',
    },
    {
      id: 'mem-idea-2',
      conversationId: 'demo-01',
      at: Date.now() - 86400_000 * 1,
      author: '我',
      kind: 'idea',
      text: '如果预测误差缩小未改变调度排序与准入决策，则按时交付率不变。',
      conditions: '确定性回放且调度器仅使用预测长度相对排序（ranking-only）时成立；若改为按预测值做准入阈值判断，旧命题在特定条件下可能部分成立。',
      supersedes: 'mem-idea-1',
      questionId: 'q-1',
      turnId: 't-dialectica-1',
      status: 'current',
      sourceId: 'demo-01',
      quote: '如果预测误差缩小未改变调度排序与准入决策，则按时交付率不变。',
    },
    {
      id: 'mem-op-1',
      conversationId: 'demo-01',
      at: Date.now() - 86400_000 * 2,
      author: '小Z',
      kind: 'opinion',
      text: '反例条件：当 rank(ŷ₁) = rank(ŷ₂) 且仅用排序调度时，MAE 下降但交付数 ΔSLO = 0。',
      counters: 'mem-idea-1',
      questionId: 'q-1',
      turnId: 't-dialectica-1',
      status: 'current',
      sourceId: 'demo-01',
      quote: '两个预测器给出相同排序时，执行顺序和按时交付数可以完全不变。',
    },
    {
      id: 'mem-claim-1',
      conversationId: 'demo-01',
      at: Date.now() - 86400_000 * 2,
      author: '文献',
      kind: 'claim',
      text: 'Alpha 第 3 页仅测 GPU A 内核服务时间（不含排队等待）；Beta 第 5 页在 GPU B 报告含排队的端到端延迟。',
      anchor: { resourceId: 'a', revision: 'r1', page: 3, quote: 'On GPU A, service time excludes queueing.' },
      status: 'current',
      sourceId: 'a',
      quote: 'On GPU A, service time excludes queueing.',
    },
    {
      id: 'mem-pref-1',
      conversationId: 'demo-01',
      at: Date.now() - 86400_000 * 5,
      author: '我',
      kind: 'preference',
      text: '以后讲公式先给直觉类比，再写严格推导与边界条件；不改变系统权限。',
      stable: true,
      status: 'current',
      sourceId: 'user-manual',
      quote: '以后讲公式先给直觉类比，再写严格推导与边界条件。',
    },
    {
      id: 'mem-proj-other',
      conversationId: 'proj-sched-01',
      at: Date.now() - 3600_000,
      author: '我',
      kind: 'observation',
      text: '项目「多路调度」对照备注：固定到达序列下，预测器 B 仅改变了 1/4 批次排序。',
      taskId: 'proj-task-9',
      questionId: 'q-1',
      status: 'current',
      sourceId: 'proj-sched-01',
      quote: '固定到达序列下，预测器 B 仅改变了 1/4 批次排序。',
    },
  ];

  const buildMemorySnapshot = (convId: string, query?: string): MemorySnapshot => {
    const range = memoryRangeByConv.get(convId) ?? { mode: 'current' as const };
    const q = query?.trim().toLowerCase() ?? '';
    const filtered = memoryItems.filter((item) => {
      if (withdrawnIds.has(item.id) || item.status === 'withdrawn') {
        return false;
      }
      if (range.mode === 'isolated' && item.conversationId !== convId) {
        return false;
      }
      if (range.mode === 'current' && item.conversationId !== convId) {
        return false;
      }
      if (range.mode === 'selected' && !range.conversationIds.includes(item.conversationId)) {
        return false;
      }
      if (q) {
        const hay = `${item.text} ${item.quote} ${item.conditions ?? ''} ${item.author}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return {
      range: structuredClone(range),
      items: structuredClone(filtered),
      changes: range.mode === 'isolated' ? [] : structuredClone(memoryChanges),
    };
  };

  const demo: DemoHostController = {
    getRunCount: () => runCount,
    getAssessCount: () => assessCount,
    setFaultMode: (mode) => {
      faultMode = mode;
    },
    getFaultMode: () => faultMode,
    setPickMode: (mode) => {
      pickMode = mode;
    },
    getPickMode: () => pickMode,
    setWorkspaceSaveFail: (fail) => {
      workspaceSaveFail = fail;
    },
    triggerBeforeClose: async () => {
      for (const handler of beforeCloseHandlers) {
        await handler();
      }
    },
    getSavedWorkspace: (convId: string) => structuredClone(workspaceByConv.get(convId) ?? {}),
    listConversations: () => DEMO_CONVERSATIONS,
    listResources: () => DEMO_RESOURCES,
  };

  return {
    demo,

    async open(scope: Scope, conversationId?: string) {
      const id = conversationId || `conv-${Date.now().toString(36)}-${++spaceCounter}`;
      scopeByConv.set(id, scope);
      if (!accessByConv.has(id)) {
        accessByConv.set(id, scope.kind === 'free' ? 'autonomous' : 'autonomous');
      }
      if (!historyByConv.has(id)) {
        historyByConv.set(id, []);
      }
      return {
        conversationId: id,
        access: accessByConv.get(id) ?? 'autonomous',
        history: historyByConv.get(id) ?? [],
      };
    },

    async setAccess(conversationId: string, requested: Access) {
      if (faultMode === 'deny_elevation' && requested === 'full') {
        const current = accessByConv.get(conversationId) ?? 'autonomous';
        return current;
      }
      accessByConv.set(conversationId, requested);
      return requested;
    },

    async *run(turn: Turn): AsyncIterable<TurnEvent> {
      runCount += 1;
      const controller = new AbortController();
      activeRuns.set(turn.turnId, { controller });
      let seq = 1;
      const nextSeq = () => seq++;
      const produced: TurnEvent[] = [];
      const emit = (event: TurnEvent) => {
        produced.push(event);
        return event;
      };

      const isCancelled = () => controller.signal.aborted;

      try {
        // 1. Simulated tool failure scenario
        if (faultMode === 'tool_failure' || turn.text.includes('模拟失败')) {
          const d1: TurnEvent = emit({
            turnId: turn.turnId,
            seq: nextSeq(),
            type: 'delta',
            text: '正在调用受控验算工具核对排队延迟边界条件……\n\n',
          });
          yield d1;
          await sleep(chunkDelayMs, controller.signal);
          yield emit({
            turnId: turn.turnId,
            seq: nextSeq(),
            type: 'end',
            status: 'failed',
            reason: '工具执行失败：受控验算子进程超时（演示异常），已保留已生成的分析内容。',
          });
          return;
        }

        // 2. Approval workflow (delegate or explicit approval trigger)
        if (
          faultMode === 'approval' ||
          turn.action === 'delegate' ||
          turn.text.includes('写入') ||
          turn.text.includes('实验脚本')
        ) {
          yield emit({
            turnId: turn.turnId,
            seq: nextSeq(),
            type: 'delta',
            text: '我已整理好实验对照参数，需要写入手稿工作区中的试验记录文件，请先确认是否授权本次操作。\n\n',
          });
          await sleep(chunkDelayMs, controller.signal);

          const requestId = `req-${turn.turnId}`;
          const runEntry = activeRuns.get(turn.turnId);
          if (runEntry) runEntry.pendingApprovalId = requestId;

          yield emit({
            turnId: turn.turnId,
            seq: nextSeq(),
            type: 'approval',
            requestId,
            operation: '写入工作区实验记录（仅追加，不改原稿）',
            target: '视差手稿/实验/slo_ranking_check.md',
          });

          const allow = await new Promise<boolean>((resolve, reject) => {
            pendingApprovals.set(requestId, { resolve });
            controller.signal.addEventListener(
              'abort',
              () => {
                pendingApprovals.delete(requestId);
                reject(new DOMException('Aborted', 'AbortError'));
              },
              { once: true },
            );
          });
          pendingApprovals.delete(requestId);

          if (isCancelled()) {
            yield emit({
              turnId: turn.turnId,
              seq: nextSeq(),
              type: 'end',
              status: 'cancelled',
              reason: '用户已中断本次生成',
            });
            return;
          }

          if (!allow) {
            yield emit({
              turnId: turn.turnId,
              seq: nextSeq(),
              type: 'delta',
              text: '**未执行写入**：宿主授权被拒绝。实验方案已保留在当前对话中，未改动任何工作区文件。',
            });
            yield emit({
              turnId: turn.turnId,
              seq: nextSeq(),
              type: 'end',
              status: 'completed',
              reason: '授权被拒绝，已安全停止写入',
            });
            return;
          }

          yield emit({
            turnId: turn.turnId,
            seq: nextSeq(),
            type: 'delta',
            text: '已获得授权并完成写入：记录了固定到达序列下的排序对照实验方案。\n\n```python\n# 对照条件：到达序列与服务时间不变，仅比较排序是否变化\ndecision_changed = (rank_pred_a != rank_pred_b)\n```',
          });
          yield emit({
            turnId: turn.turnId,
            seq: nextSeq(),
            type: 'board',
            blockId: 'experiment-plan',
            markdown: '### 对照实验记录\n- 自变量：预测器 A vs 预测器 B\n- 固定量：到达序列 $\\lambda$、截止时间、服务机制\n- 关键观测量：排序变更比例与 SLO 按时交付数',
          });
          yield emit({
            turnId: turn.turnId,
            seq: nextSeq(),
            type: 'end',
            status: 'completed',
          });
          return;
        }

        // 3. Dialectica comparison (action === 'compare')
        if (turn.action === 'compare') {
          const chunks = [
            '### 独立判断\n仅提高输出长度预测精度，**并不必然**让按时交付的请求严格增多。',
            '如果调度器只依据预测长度做相对排序，而两个预测器在同一批请求上给出了完全相同的排序，那么在相同到达序列与确定性回放中，执行顺序和按时交付数可以完全不变。\n\n',
            '### 双方共识\n- 预测精度提升的最终价值，需要落到按时交付率（SLO）而不是单看离线误差。\n- 分析延迟时必须区分队列等待时间 $W_q$ 与计算服务时间 $S$。\n\n',
            '### 存在分歧的前提\n- 你的原命题隐含了「误差更小 ⇒ 调度排序或准入决策必定改变」；\n- 我补充的边界是「当决策仅依赖排序且排序未变时，收益为零」。\n\n',
            '### 支持与反对证据\n- **支持你直觉的条件**：当高误差导致长请求排到短请求前面（护航效应），新预测器修正了该逆序对时，按时交付会增加。\n- **反对绝对化的反例**：第 3 页表 3 显示服务时间 $S$ 本身几乎不受策略影响，第 4 页明确指出仅用排序的确定性回放可能出现零收益。\n\n',
            '### 可进一步验证的问题\n1. 在同一批历史到达序列下，新旧预测器究竟改变了多少比例批次的执行顺序？\n2. 调度器除排序外，是否还根据预测绝对值做准入或抢占决策？',
          ];
          for (const chunk of chunks) {
            await sleep(chunkDelayMs, controller.signal);
            yield emit({ turnId: turn.turnId, seq: nextSeq(), type: 'delta', text: chunk });
          }
          await sleep(chunkDelayMs, controller.signal);
          yield emit({
            turnId: turn.turnId,
            seq: nextSeq(),
            type: 'source',
            anchor: turn.selection ?? {
              resourceId: 'demo-paper',
              revision: 'r1',
              page: 3,
              quote: examplePage3Text,
            },
          });
          yield emit({
            turnId: turn.turnId,
            seq: nextSeq(),
            type: 'board',
            blockId: 'dialectica-check',
            markdown: '### Dialectica 检验框架\n- 原命题：「更准 $\\Rightarrow$ 交付**一定**更多」\n- 反例条件：$\\text{rank}(\\hat{y}_1) = \\text{rank}(\\hat{y}_2) \\Rightarrow \\Delta \\text{SLO} = 0$\n- 待验证：是否改变调度决策（排序 / 准入 / 抢占）',
          });
          yield emit({ turnId: turn.turnId, seq: nextSeq(), type: 'end', status: 'completed' });
          return;
        }

        // 4. Canonical first-path Table 3 question from contracts/examples.ts
        if (
          turn.text.includes('表 3') ||
          turn.text.includes('表3') ||
          turn.text.includes('排队') ||
          turn.text.includes('服务时间')
        ) {
          for (const item of exampleEvents) {
            await sleep(chunkDelayMs, controller.signal);
            if (isCancelled()) {
              yield emit({
                turnId: turn.turnId,
                seq: nextSeq(),
                type: 'end',
                status: 'cancelled',
                reason: '用户已中断本次生成',
              });
              return;
            }
            const rewritten: TurnEvent = { ...item, turnId: turn.turnId, seq: nextSeq() } as TurnEvent;
            if (rewritten.type === 'source' && turn.selection) {
              rewritten.anchor = turn.selection;
            }
            yield emit(rewritten);
          }
          return;
        }

        // 5. General streaming answer (with math & code example support)
        const quotePrefix = turn.selection
          ? `针对第 ${turn.selection.page} 页选段「${turn.selection.quote.slice(0, 36)}${turn.selection.quote.length > 36 ? '…' : ''}」：\n\n`
          : '';
        const genericChunks = [
          quotePrefix,
          '我们可以把端到端延迟拆成两段来核对：总耗时等于队列等待时间与实际服务时间之和，即 $T_{\\text{e2e}} = W_q + S$。\n\n',
          '当你想检查一段调度逻辑是否真正改变了请求顺序时，可以先固定到达时间戳和服务时长，观察排序反转比例：\n\n',
          '```ts\nconst changed = orderNew.some((id, idx) => id !== orderOld[idx]);\n```',
        ];
        for (const text of genericChunks) {
          await sleep(chunkDelayMs, controller.signal);
          yield emit({ turnId: turn.turnId, seq: nextSeq(), type: 'delta', text });
        }
        if (turn.selection) {
          yield emit({ turnId: turn.turnId, seq: nextSeq(), type: 'source', anchor: turn.selection });
        }
        yield emit({
          turnId: turn.turnId,
          seq: nextSeq(),
          type: 'board',
          blockId: 'latency',
          markdown: '本例：总耗时 $T_{\\text{e2e}} = W_q(\\text{排队}) + S(\\text{服务})$',
        });
        yield emit({ turnId: turn.turnId, seq: nextSeq(), type: 'end', status: 'completed' });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          yield emit({
            turnId: turn.turnId,
            seq: nextSeq(),
            type: 'end',
            status: 'cancelled',
            reason: '用户已中断本次生成',
          });
          return;
        }
        yield emit({
          turnId: turn.turnId,
          seq: nextSeq(),
          type: 'end',
          status: 'failed',
          reason: error instanceof Error ? error.message : '未知运行错误',
        });
      } finally {
        activeRuns.delete(turn.turnId);
        const existing = historyByConv.get(turn.conversationId) ?? [];
        historyByConv.set(turn.conversationId, [...existing, { turn, events: produced }]);
      }
    },

    async cancel(turnId: string) {
      const entry = activeRuns.get(turnId);
      if (!entry) return;
      entry.controller.abort();
      if (entry.pendingApprovalId) {
        const approval = pendingApprovals.get(entry.pendingApprovalId);
        if (approval) {
          approval.resolve(false);
        }
      }
    },

    async decide(requestId: string, allow: boolean) {
      const pending = pendingApprovals.get(requestId);
      if (!pending) {
        throw new Error(`未找到待决授权请求：${requestId}`);
      }
      pending.resolve(allow);
    },

    async pickSource(conversationId: string) {
      if (pickMode === 'cancel') return null;
      const picked: SourceInfo =
        pickMode === 'broken-paper'
          ? {
              resourceId: 'broken-paper',
              revision: 'r1',
              title: '损坏或不可访问的资料示例',
              pages: 3,
            }
          : (() => {
              const selected = pickMode === 'queue-notes' ? DEMO_RESOURCES[1] : DEMO_RESOURCES[0];
              return {
                resourceId: selected.resourceId,
                revision: selected.revision,
                title: selected.title,
                pages: selected.pages,
              };
            })();

      const existing = sourcesByConv.get(conversationId) ?? DEMO_RESOURCES.map(({ resourceId, revision, title, pages }) => ({ resourceId, revision, title, pages }));
      if (!existing.some((item) => item.resourceId === picked.resourceId && item.revision === picked.revision)) {
        sourcesByConv.set(conversationId, [...existing, picked]);
      } else if (!sourcesByConv.has(conversationId)) {
        sourcesByConv.set(conversationId, existing);
      }
      return picked;
    },

    async listSources(conversationId: string) {
      return (
        sourcesByConv.get(conversationId) ??
        DEMO_RESOURCES.map(({ resourceId, revision, title, pages }) => ({
          resourceId,
          revision,
          title,
          pages,
        }))
      );
    },

    async getModelInfo() {
      return {
        currentModelId: modelSettings.model,
        displayName:
          modelSettings.model === 'demo-memory-model'
            ? '演示宿主 · 合成主模型'
            : modelSettings.model,
      };
    },

    // ==================== RC2Host ====================
    async listSpaces(): Promise<Space[]> {
      return structuredClone(spaces);
    },

    async listConversations() {
      return [...scopeByConv].reverse().map(([conversationId,scope]) => {
        const workspace=workspaceByConv.get(conversationId);
        const last=historyByConv.get(conversationId)?.at(-1)?.turn.text;
        const sample=DEMO_CONVERSATIONS.find(item=>item.conversationId===conversationId);
        const preview=last || workspace?.draftText || sample?.preview || '新对话';
        return {conversationId,scope,preview,deleted:trashedConversations.has(conversationId),
          notes:workspace?.localNotes ?? [], documents:getLibraryDocs(conversationId).filter(doc=>doc.current)};
      });
    },

    async changeConversation(edit) {
      if (edit.type==='move') scopeByConv.set(edit.conversationId,edit.scope);
      else if (edit.type==='trash') trashedConversations.add(edit.conversationId);
      else trashedConversations.delete(edit.conversationId);
    },

    async changeSpace(edit: SpaceEdit): Promise<Space> {
      if (edit.type === 'create') {
        spaceCounter += 1;
        const created: Space = {
          kind: edit.kind,
          id: `sp-${edit.kind}-${spaceCounter}`,
          name: edit.name.trim() || '未命名空间',
          archived: false,
          ...(edit.domainIds ? {domainIds:edit.domainIds} : {}),
          ...(edit.parentId ? { parentId: edit.parentId } : {}),
        };
        spaces.push(created);
        return structuredClone(created);
      }
      const target = spaces.find((s) => s.id === edit.id);
      if (!target) {
        throw new Error(`未找到空间：${edit.id}`);
      }
      if (edit.type === 'rename') {
        target.name = edit.name.trim() || target.name;
      } else if (edit.type === 'domains') {
        target.domainIds = edit.domainIds;
      } else if (edit.type === 'trash' || edit.type === 'recover') {
        target.deleted = edit.type === 'trash';
      } else if (edit.type === 'archive') {
        target.archived = true;
      } else if (edit.type === 'restore') {
        target.archived = false;
      }
      return structuredClone(target);
    },

    async loadWorkspace(id: string): Promise<WorkspaceState> {
      return structuredClone(workspaceByConv.get(id) ?? {});
    },

    async saveWorkspace(id: string, patch: WorkspaceState): Promise<{ savedAt: string }> {
      if (workspaceSaveFail) {
        throw new Error('模拟写入工作区失败：磁盘暂不可用');
      }
      const prev = workspaceByConv.get(id) ?? {};
      workspaceByConv.set(id, { ...prev, ...structuredClone(patch) });
      return { savedAt: new Date().toISOString() };
    },

    onBeforeClose(flush: () => Promise<void>): () => void {
      beforeCloseHandlers.add(flush);
      return () => {
        beforeCloseHandlers.delete(flush);
      };
    },

    async getModelSettings(): Promise<ModelSettings & { hasKey: boolean }> {
      return {
        ...structuredClone(modelSettings),
        hasKey: Boolean(storedApiKey),
      };
    },

    async saveModelSettings(settings: ModelSettings & { apiKey?: string }): Promise<{ hasKey: boolean }> {
      const nextUrl = settings.baseUrl.trim();
      const prevUrl = modelSettings.baseUrl.trim();
      if (settings.apiKey?.trim()) {
        storedApiKey = settings.apiKey.trim();
      } else if (nextUrl !== prevUrl) {
        storedApiKey = null;
      }
      modelSettings = {
        api: settings.api,
        baseUrl: nextUrl,
        model: settings.model.trim(),
        vision: settings.vision,
        contextProfile: settings.contextProfile,
        ...(settings.contextWindow ? { contextWindow: settings.contextWindow } : {}),
        ...(settings.maxTokens ? { maxTokens: settings.maxTokens } : {}),
      };
      return { hasKey: Boolean(storedApiKey) };
    },

    async findInSource(_id: string, source: SourceRef, query: string): Promise<{ hits: Anchor[]; unavailablePages: number[] }> {
      const q = query.trim().toLowerCase();
      if (!q) return { hits: [], unavailablePages: [] };
      if (faultMode === 'source_unavailable' || source.resourceId === 'broken-paper') {
        return { hits: [], unavailablePages: [1, 2, 3] };
      }
      const book = DEMO_PAGES[`${source.resourceId}@${source.revision}`];
      const unavailablePages: number[] = [];
      const hits: Anchor[] = [];
      if (!book) {
        if (DEMO_PAGE_VIEWS[`${source.resourceId}@${source.revision}#1`]?.status === 'image_only') {
          unavailablePages.push(1);
        }
        return { hits, unavailablePages };
      }
      const pageNums = Object.keys(book).map(Number).sort((a, b) => a - b);
      for (const page of pageNums) {
        const text = book[page] ?? '';
        const idx = text.toLowerCase().indexOf(q);
        if (idx !== -1) {
          const lineStart = text.lastIndexOf('\n', idx) + 1;
          const lineEnd = text.indexOf('\n', idx + q.length);
          const snippet = text
            .slice(lineStart, lineEnd === -1 ? Math.min(text.length, idx + q.length + 40) : lineEnd)
            .trim()
            .slice(0, 180);
          hits.push({
            resourceId: source.resourceId,
            revision: source.revision,
            page,
            quote: snippet || text.slice(idx, idx + q.length),
          });
        }
      }
      return { hits, unavailablePages };
    },

    async revokeSource(conversationId: string, resourceId: string): Promise<void> {
      const docs = getLibraryDocs(conversationId).filter((d) => d.resourceId !== resourceId);
      libraryByConv.set(conversationId, docs);
      const existingSources =
        sourcesByConv.get(conversationId) ??
        DEMO_RESOURCES.map(({ resourceId: rid, revision, title, pages }) => ({
          resourceId: rid,
          revision,
          title,
          pages,
        }));
      sourcesByConv.set(
        conversationId,
        existingSources.filter((s) => s.resourceId !== resourceId),
      );
      const sc = scopeByConv.get(conversationId);
      if (sc && sc.kind !== 'free') {
        const shared = projectSharedDocs.get(sc.id);
        if (shared) {
          projectSharedDocs.set(
            sc.id,
            shared.filter((d) => d.resourceId !== resourceId),
          );
        }
      }
    },

    async assess(request: AssessmentRequest) {
      assessCount += 1;
      if (!request.goal.trim()) {
        throw new Error('请指定要评估的能力和目标。');
      }
      const turns = historyByConv.get(request.conversationId) ?? [];
      const matched = turns.find((item) => item.turn.turnId === request.turnId);
      if (!matched) {
        throw new Error(`未找到可评估的用户作答（回合 ${request.turnId}）。`);
      }
      await sleep(chunkDelayMs * 3);
      if (faultMode === 'tool_failure') {
        throw new Error('独立评估未完成：模型接口调用失败（演示异常）。');
      }
      const quote = matched.turn.text.trim();
      const selectionLine = matched.turn.selection
        ? `- 引用定位：\`${matched.turn.selection.resourceId}@${matched.turn.selection.revision}\` 第 ${matched.turn.selection.page} 页「${matched.turn.selection.quote}」`
        : '- 引用定位：未附带原文选段（仅基于公开作答文本）';
      const report = [
        `### 能力判定：${matched.turn.selection ? '部分支持（隔离上下文核验）' : '证据不足（仅初始作答）'}`,
        ``,
        `- **评估能力维度**：\`${request.ability ?? 'explain'}\``,
        `- **评估目标**：${request.goal.trim()}`,
        request.task?.trim() ? `- **任务背景**：${request.task.trim()}` : null,
        request.hints?.trim() ? `- **已有提示**：${request.hints.trim()}` : null,
        `- **核验原话**（回合 \`${matched.turn.turnId}\`）：「${quote}」`,
        selectionLine,
        ``,
        `#### 依据与判据核对`,
        `1. **已展现的能力**：能够准确定位到关键变量或测量边界并提出可核验的问题（${request.hints?.trim() ? '含给定提示条件下的问题聚焦' : '无额外教师提示下的自主发问'}）。`,
        `2. **尚存在的证据缺口**：当前作答仅为提问或初始判断，尚未看到你对「${request.goal.trim()}」的完整独立推导过程与定量反例验证；依评估原则，不将提问本身或老师答案视作正式掌握。`,
        `3. **建议下一步**：在「辨析」或手稿中补充你的展开推理与边界条件检验，再按同一目标复评。`,
      ]
        .filter(Boolean)
        .join('\n');

      // Record evidence item honestly into route snapshot (without marking unsupported mastery)
      const isSimulatedVerifyFail = request.goal.includes('[核对失败]');
      const routeSnap = getRouteSnapshot(request.conversationId);
      const newEvidence: AbilityRecord = {
        id: `ev-${Date.now().toString(36)}`,
        turnId: matched.turn.turnId,
        conversationId: request.conversationId,
        ability: request.ability ?? 'explain',
        goal: request.goal.trim(),
        quote: isSimulatedVerifyFail ? '' : quote,
        ...(request.hints?.trim() ? { hints: request.hints.trim() } : {}),
        reason: isSimulatedVerifyFail
          ? '引文未能定位，程序核对未完成（保留原答，不代表未掌握）。'
          : request.hints?.trim()
            ? '在已有提示下精准提出待核问题，仍待补充独立推导证据。'
            : '主动提出可定位问题，尚未呈现完整独立解释/推导，暂记证据不足。',
        status: isSimulatedVerifyFail ? 'pending' : request.hints?.trim() ? 'assisted' : 'insufficient',
        ...(isSimulatedVerifyFail ? { verification: 'failed' as const } : {}),
        ...(!isSimulatedVerifyFail ? {due: new Date(Date.now() - 60_000).toISOString()} : {}),
      };
      routeSnap.evidence = [newEvidence, ...routeSnap.evidence];
      routeSnap.history = [
        { at: new Date().toISOString(), action: 'assess', title: `记录能力证据：${request.goal.trim()}` },
        ...routeSnap.history,
      ];
      routeByConv.set(request.conversationId, routeSnap);

      return {
        conversationId: request.conversationId,
        turnId: request.turnId,
        report,
      };
    },

    async readPage(resourceId: string, revision: string, page: number) {
      if (faultMode === 'source_unavailable' || resourceId === 'broken-paper') {
        throw new Error(`资料不可用：未能读取 ${resourceId} (${revision}) 第 ${page} 页，请检查文件授权或路径。`);
      }
      const key = `${resourceId}@${revision}`;
      const book = DEMO_PAGES[key];
      if (!book) {
        throw new Error(`资料不存在：${resourceId}@${revision}`);
      }
      const content = book[page];
      if (!content) {
        throw new Error(`页码超出范围：${resourceId} 第 ${page} 页不存在`);
      }
      return content;
    },

    async library(conversationId: string) {
      return getLibraryDocs(conversationId);
    },

    async importSources(
      conversationId: string,
      mode: 'files' | 'directory' | 'refresh',
      grant?: 'conversation' | 'project' | 'domain',
    ) {
      if (pickMode === 'cancel' && mode !== 'refresh') return [];
      const docs = getLibraryDocs(conversationId);
      if (mode === 'refresh') {
        const updated = docs.map((d) =>
          d.resourceId === 'demo-paper' && d.stage === 'initial'
            ? { ...d, stage: 'deep' as const, status: '刷新索引完成，已补充第 3 页表 3 定位' }
            : d,
        );
        libraryByConv.set(conversationId, updated);
        return updated;
      }
      const sc = scopeByConv.get(conversationId);
      const effectiveGrant = grant && grant === sc?.kind ? grant : 'conversation';
      const added: DocumentInfo = {
        resourceId: 'c',
        revision: 'r1',
        title: 'Gamma: Admission Control for Video Streams (新增导入)',
        pages: 2,
        stage: 'indexed',
        current: true,
        status:
          effectiveGrant !== 'conversation'
            ? '已共享并完成全文索引'
            : mode === 'directory'
              ? '目录增量登记并完成全文索引'
              : '已导入并完成可检索索引',
        indexedPages: 2,
        format: 'pdf',
        grant: effectiveGrant,
      };
      if (effectiveGrant !== 'conversation' && sc && sc.kind !== 'free') {
        const shared = projectSharedDocs.get(sc.id) ?? [];
        if (!shared.some((d) => d.resourceId === added.resourceId && d.revision === added.revision)) {
          projectSharedDocs.set(sc.id, [added, ...shared]);
        }
      }
      const localDocs = libraryByConv.get(conversationId) ?? INITIAL_LIBRARY_DOCS.map((d) => ({ ...d }));
      if (!localDocs.some((d) => d.resourceId === added.resourceId && d.revision === added.revision)) {
        const next = [added, ...localDocs];
        libraryByConv.set(conversationId, next);
        return [added];
      }
      return [];
    },

    async pageView(_conversationId: string, ref) {
      if (faultMode === 'source_unavailable' || ref.resourceId === 'broken-paper') {
        return {
          ...ref,
          text: '',
          status: 'failed',
          detail: `资料不可用：未能读取 ${ref.resourceId} (${ref.revision}) 第 ${ref.page} 页。`,
          spans: [],
        };
      }
      const viewOverride = DEMO_PAGE_VIEWS[`${ref.resourceId}@${ref.revision}#${ref.page}`];
      const book = DEMO_PAGES[`${ref.resourceId}@${ref.revision}`];
      const rawText = viewOverride?.text ?? book?.[ref.page] ?? '';
      if (viewOverride?.status === 'image_only') {
        return {
          ...ref,
          text: '',
          image: viewOverride.image,
          status: 'image_only',
          detail: viewOverride.detail,
          spans: viewOverride.spans ?? [],
        };
      }
      if (!rawText && !viewOverride) {
        return {
          ...ref,
          text: '',
          status: 'failed',
          detail: `页码或版本不存在：${ref.resourceId}@${ref.revision} 第 ${ref.page} 页`,
          spans: [],
        };
      }
      return {
        ...ref,
        text: rawText,
        image: viewOverride?.image,
        status: viewOverride?.status ?? (rawText.trim() ? 'text' : 'empty'),
        detail: viewOverride?.detail,
        spans: viewOverride?.spans ?? [],
      };
    },

    async selectRegion(conversationId: string, ref, region: Region): Promise<Anchor> {
      const pv = await this.pageView!(conversationId, ref);
      if (pv.status === 'image_only') {
        return { ...ref, quote: '', region };
      }
      const hit = pv.spans.find((s) => {
        const ax2 = s.region.x + s.region.width;
        const ay2 = s.region.y + s.region.height;
        const bx2 = region.x + region.width;
        const by2 = region.y + region.height;
        return s.region.x < bx2 && ax2 > region.x && s.region.y < by2 && ay2 > region.y;
      });
      const fallbackLine = pv.text.split(/\r?\n/).find((l) => l.trim().length > 10 && !l.startsWith('#')) ?? '';
      return {
        ...ref,
        quote: hit?.text ?? fallbackLine.trim().slice(0, 140),
        region,
      };
    },

    async searchSources(conversationId: string, request: SearchInput): Promise<SearchResult> {
      const q = request.query.trim().toLowerCase();
      if (!q) {
        return { evidence: [], gaps: [], limitations: ['请输入检索问题或关键词。'] };
      }
      const docs = getLibraryDocs(conversationId);
      const targetRefs: SourceRef[] =
        request.sources.length > 0
          ? request.sources
          : [
              { resourceId: 'a', revision: 'r1' },
              { resourceId: 'b', revision: 'r1' },
            ];

      const isLatencyQuery =
        q.includes('延迟') ||
        q.includes('排队') ||
        q.includes('latency') ||
        q.includes('queue') ||
        q.includes('alpha') ||
        q.includes('beta') ||
        q.includes('端到端');

      if (!isLatencyQuery) {
        return {
          evidence: [],
          gaps: targetRefs.map((ref) => ({ ...ref, reason: `未在 ${ref.resourceId}@${ref.revision} 中检出直接匹配「${request.query}」的原文依据` })),
          limitations: ['无直接匹配证据；未采用第一篇文档前几页充数。'],
        };
      }

      const evidence: SearchResult['evidence'] = [];
      const gaps: SearchResult['gaps'] = [];

      for (const ref of targetRefs) {
        const doc = docs.find((d) => d.resourceId === ref.resourceId && d.revision === ref.revision);
        if (!doc || doc.stage === 'failed' || (faultMode === 'source_unavailable' && ref.resourceId === 'b')) {
          gaps.push({
            ...ref,
            reason: doc?.stage === 'failed' ? '缺少文字层，仅支持图像框选' : '当前范围无可用原文',
          });
          continue;
        }
        if (ref.resourceId === 'a') {
          evidence.push({
            anchor: {
              resourceId: 'a',
              revision: ref.revision,
              page: 3,
              quote:
                ref.revision === 'r0'
                  ? 'Early GPU A measurement (r0): service time excludes queueing, unverified batch bounds.'
                  : 'On GPU A, service time excludes queueing.',
            },
            reason: ref.revision === 'r0' ? '历史版 r0：仅测计算阶段（未校验批次）' : '测量口径：仅计 GPU A 计算服务时间，不含排队',
            score: 0.96,
            kind: 'body',
            metric: 'Service Time S',
            conditions: ['GPU A', 'batch=8', ref.revision],
          });
        } else if (ref.resourceId === 'b') {
          evidence.push({
            anchor: {
              resourceId: 'b',
              revision: ref.revision,
              page: 5,
              quote: 'On GPU B, end-to-end latency includes queueing.',
            },
            reason: '测量口径：包含排队等待与计算的端到端延迟',
            score: 0.95,
            kind: 'table',
            metric: 'End-to-End Latency (Wq + S)',
            conditions: ['GPU B', '24 req/s'],
          });
        } else if (ref.resourceId === 'demo-paper') {
          evidence.push({
            anchor: {
              resourceId: 'demo-paper',
              revision: ref.revision,
              page: 3,
              quote: examplePage3Text,
            },
            reason: '表 3 口径说明：服务时间不含排队等待',
            score: 0.94,
            kind: 'table',
            metric: 'Service Time S',
            conditions: ['合成基准', '第 3 页'],
          });
        } else {
          gaps.push({ ...ref, reason: '该资料未报告端到端延迟对照数据' });
        }
      }

      if (gaps.length > 0 && evidence.length <= 1 && targetRefs.some((r) => r.resourceId === 'b')) {
        return {
          ...v02Restricted,
          evidence,
          gaps,
        };
      }

      const limitations: string[] = [];
      if (targetRefs.some((r) => r.resourceId === 'a') && targetRefs.some((r) => r.resourceId === 'b')) {
        limitations.push('Alpha（GPU A，仅计算服务时间）与 Beta（GPU B，含排队端到端延迟）硬件与计时口径不同，不可直接按数值比较谁更快。');
      }
      if (gaps.length > 0) {
        limitations.push('存在缺证资料，以下结论仅覆盖已定位到原文的条目。');
      }

      return { evidence, gaps, limitations };
    },

    async paperCard(
      conversationId: string,
      source: SourceRef,
      action: 'read' | 'initial' | 'deep' | 'correct' | 'verify',
      correction?: string,
    ): Promise<PaperCard | null> {
      const key = `${source.resourceId}@${source.revision}`;
      const existing = cardsByKey.get(key);
      const docs = getLibraryDocs(conversationId);
      const doc = docs.find((d) => d.resourceId === source.resourceId && d.revision === source.revision);

      if (action === 'read') {
        return existing ?? null;
      }

      if (doc?.stage === 'failed') {
        return {
          ...source,
          title: doc.title,
          summary: '当前资料缺少可用文字层，无法自动抽取论文卡命题；请先在阅读器进行图像框选或重新导入可解析版本。',
          limitations: [doc.status || '文字层缺失'],
          evidence: [],
        };
      }

      const nextCard: PaperCard = existing
        ? {
            ...existing,
            correction: action === 'correct' && correction?.trim() ? correction.trim() : existing.correction,
            limitations:
              action === 'deep' && !existing.limitations.includes('已完成逐表口径深析核对')
                ? [...existing.limitations, '已完成逐表口径深析核对']
                : action === 'verify' && !existing.limitations.includes('已完成核验标注')
                  ? [...existing.limitations, '已完成核验标注']
                  : existing.limitations,
          }
        : {
            ...source,
            title: doc?.title ?? source.resourceId,
            summary:
              source.resourceId === 'demo-paper'
                ? '区分请求等待进入队列的时间 $W_q$ 与服务时间 $S$，指出仅按预测长度排序相同则按时交付数不变。'
                : `已完成《${doc?.title ?? source.resourceId}》${action === 'deep' ? '深析' : action === 'verify' ? '核验' : '初读'}摘要卡。`,
            limitations: ['局部合成样例，未替代全文逐条实证核查。'],
            evidence:
              source.resourceId === 'demo-paper'
                ? [
                    {
                      anchor: { resourceId: 'demo-paper', revision: 'r1', page: 3, quote: examplePage3Text },
                      reason: '第 3 页表 3 明确区分服务时间与排队时间',
                      score: 0.98,
                      kind: 'table',
                    },
                  ]
                : [],
            ...(action === 'correct' && correction?.trim() ? { correction: correction.trim() } : {}),
          };

      cardsByKey.set(key, nextCard);
      if (doc) {
        const nextStage =
          action === 'deep'
            ? 'deep'
            : action === 'correct' || action === 'verify'
              ? 'verified'
              : 'initial';
        libraryByConv.set(
          conversationId,
          docs.map((d) => (d.resourceId === source.resourceId && d.revision === source.revision ? { ...d, stage: nextStage } : d)),
        );
      }
      return nextCard;
    },

    async route(conversationId: string): Promise<RouteSnapshot> {
      return getRouteSnapshot(conversationId);
    },

    async changeRoute(conversationId: string, action: RouteAction): Promise<RouteSnapshot> {
      const current = getRouteSnapshot(conversationId);
      const undoStack = routeUndoByConv.get(conversationId) ?? [];
      if (action.type !== 'undo') {
        undoStack.push(structuredClone(current));
        routeUndoByConv.set(conversationId, undoStack.slice(-15));
      }

      const now = new Date().toISOString();
      let next: RouteSnapshot = { ...current, restored: undefined };

      switch (action.type) {
        case 'add': {
          const id = `n-${Date.now().toString(36)}`;
          const node: RouteNode = {
            id,
            title: action.title.trim() || '未命名节点',
            requires: action.requires ?? [],
            status: 'ready',
          };
          next.nodes = [...next.nodes, node];
          next.history = [{ at: now, action: 'add', title: node.title }, ...next.history];
          break;
        }
        case 'visit':
        case 'skip':
        case 'pause':
        case 'resume':
        case 'complete': {
          const statusMap: Record<typeof action.type, RouteNode['status']> = {
            visit: 'visiting',
            skip: 'skipped',
            pause: 'paused',
            resume: 'visiting',
            complete: 'done',
          };
          const targetNode = next.nodes.find((n) => n.id === action.nodeId);
          // Important: visiting/skipping/completing one node NEVER alters prior nodes or writes mastery!
          next.nodes = next.nodes.map((n) =>
            n.id === action.nodeId ? { ...n, status: statusMap[action.type] } : n,
          );
          if (action.type === 'visit' || action.type === 'resume') {
            next.current = action.nodeId;
          }
          next.history = [
            { at: now, action: action.type, title: targetNode?.title ?? action.nodeId },
            ...next.history,
          ];
          break;
        }
        case 'branch': {
          const branchId = `branch-${Date.now().toString(36)}`;
          const branchNode: RouteNode = {
            id: branchId,
            title: action.title.trim() || '临时补课分支',
            requires: [],
            branchFrom: next.current,
            status: 'visiting',
          };
          next.nodes = next.nodes.map((n) =>
            n.id === next.current && n.status === 'visiting' ? { ...n, status: 'paused' } : n,
          );
          next.nodes = [...next.nodes, branchNode];
          next.current = branchId;
          next.returnPoint = structuredClone(action.point);
          next.history = [{ at: now, action: 'branch', title: branchNode.title }, ...next.history];
          break;
        }
        case 'return':
        case 'merge': {
          const activeBranch = next.nodes.find((n) => n.id === next.current && n.branchFrom);
          const parentId = activeBranch?.branchFrom ?? next.nodes.find((n) => n.status === 'paused')?.id;
          next.nodes = next.nodes.map((n) => {
            if (activeBranch && n.id === activeBranch.id) {
              return { ...n, status: action.type === 'merge' ? 'done' : 'paused' };
            }
            if (parentId && n.id === parentId) {
              return { ...n, status: 'visiting' };
            }
            return n;
          });
          if (parentId) next.current = parentId;
          next.restored = next.returnPoint ? structuredClone(next.returnPoint) : undefined;
          next.returnPoint = undefined;
          next.history = [
            { at: now, action: action.type, title: activeBranch?.title ?? '返回原主线' },
            ...next.history,
          ];
          break;
        }
        case 'propose': {
          next.proposal = action.proposal;
          next.history = [{ at: now, action: 'propose', title: action.proposal.title }, ...next.history];
          break;
        }
        case 'accept': {
          if (next.proposal) {
            const addedNodes: RouteNode[] = next.proposal.steps.map((step, i) => ({
              id: `prop-${Date.now().toString(36)}-${i}`,
              title: step,
              requires: i === 0 && next.current ? [next.current] : [],
              status: 'ready',
            }));
            next.nodes = [...next.nodes, ...addedNodes];
            next.history = [{ at: now, action: 'accept', title: next.proposal.title }, ...next.history];
            next.proposal = undefined;
          }
          break;
        }
        case 'reject': {
          if (next.proposal) {
            next.history = [{ at: now, action: 'reject', title: `拒绝调整：${next.proposal.title}` }, ...next.history];
            next.proposal = undefined;
          }
          break;
        }
        case 'undo': {
          const prevSnap = undoStack.pop();
          if (prevSnap) {
            routeUndoByConv.set(conversationId, undoStack);
            next = prevSnap;
          }
          break;
        }
        case 'link': {
          const exists = next.links.some((l) => l.kind === action.target.kind && l.id === action.target.id);
          if (!exists) {
            next.links = [...next.links, action.target];
          }
          break;
        }
        case 'unlink': {
          next.links = next.links.filter(
            (l) => !(l.kind === action.target.kind && l.id === action.target.id),
          );
          break;
        }
        case 'correct': {
          next.evidence = next.evidence.map((ev) =>
            ev.id === action.evidenceId
              ? { ...ev, status: 'withdrawn', reason: `用户纠正：${action.reason}` }
              : ev,
          );
          next.history = [{ at: now, action: 'correct', title: action.reason }, ...next.history];
          break;
        }
      }

      routeByConv.set(conversationId, next);
      return structuredClone(next);
    },

    async coaching(turn: Turn): Promise<Coaching> {
      const route = getRouteSnapshot(turn.conversationId);
      return {
        instruction:
          turn.helpCeiling !== undefined
            ? `遵循 L${turn.helpCeiling} 帮助深度限制，结合当前任务节点先确认学习者已掌握前提。`
            : '结合当前路线节点与证据缺口，优先给出最小可检验线索。',
        cards: ['CARD_EVIDENCE_GATE_P2', 'CARD_MICRO_ADAPT_P9'],
        ...(route.proposal ? { suggestion: route.proposal } : {}),
      };
    },

    async abilities(conversationId: string, filter?: { scope?: Scope; ability?: Ability; dueOnly?: boolean }): Promise<AbilityRecord[]> {
      const snap = getRouteSnapshot(conversationId);
      const nowIso = new Date().toISOString();
      return snap.evidence.filter((ev) => {
        if (filter?.ability && ev.ability !== filter.ability) return false;
        if (filter?.dueOnly && (!ev.due || ev.due > nowIso)) return false;
        return true;
      });
    },

    // ==================== v0.4 ResearchHost ====================
    async research(conversationId: string): Promise<ResearchSnapshot> {
      return getResearchSnapshot(conversationId);
    },

    async saveQuestion(conversationId: string, original: string, questionId?: string): Promise<Question> {
      if (questionId) {
        const existing = globalQuestions.find((q) => q.id === questionId);
        if (!existing) {
          throw new Error(`未找到问题 ID：${questionId}`);
        }
        if (!existing.conversationIds.includes(conversationId)) {
          existing.conversationIds = [...existing.conversationIds, conversationId];
        }
        return structuredClone(existing);
      }
      const trimmed = original.trim();
      if (!trimmed) {
        throw new Error('请输入要追踪的独立问题原话。');
      }
      const created: Question = {
        id: `q-${globalQuestions.length + 1}`,
        original: trimmed,
        conversationIds: [conversationId],
        created: new Date().toISOString(),
      };
      globalQuestions.unshift(created);
      return structuredClone(created);
    },

    async startResearch(conversationId: string, request: ResearchRequest): Promise<ResearchTask> {
      const now = new Date().toISOString();
      const id = `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const evResult = await this.searchSources!(conversationId, {
        query: '端到端延迟 queueing service time',
        sources: request.sources.length > 0 ? request.sources : [{ resourceId: 'a', revision: 'r1' }, { resourceId: 'b', revision: 'r1' }],
      });
      const baseCheckpoints = [
        { at: now, detail: `已锁定委托范围：${request.scope}` },
        { at: now, detail: `完成本地授权资料取证（命中 ${evResult.evidence.length} 条，缺口 ${evResult.gaps.length} 项）` },
      ];
      if (request.publicQuery?.trim()) {
        baseCheckpoints.push({ at: now, detail: `已按显式关键词「${request.publicQuery.trim()}」检索公开 Crossref 标题` });
      }
      if (request.review) {
        baseCheckpoints.push({ at: now, detail: '已完成独立审查上下文核对（保留原命题与量词）' });
      }

      const needsApproval = !!request.experiment;
      const task: ResearchTask = {
        ...request,
        id,
        conversationId,
        status: needsApproval ? 'waiting' : 'completed',
        stage: needsApproval ? '待批准运行受控合成回放实验' : '文献取证与对照完成',
        checkpoints: baseCheckpoints,
        evidence: evResult,
        ...(request.publicQuery?.trim()
          ? {
              papers: [
                {
                  title: `Open Benchmark Notes on ${request.publicQuery.trim()}`,
                  url: 'https://example.org/synthetic-crossref-entry',
                  abstract: 'Synthetic Crossref metadata record matching the explicit public query.',
                  year: 2025,
                },
              ],
            }
          : {}),
        plan: request.experiment
          ? `最小判别方案（${request.experiment}）：固定到达序列与服务时间，仅替换输出长度预测器；若排序不变（ranking-only），检查按时交付数是否不变。`
          : '比对已授权文献中 Wq 与 S 的计时边界，列举不可比前提与缺证。',
        ...(request.review
          ? {
              reviewText:
                '独立审查意见：原命题含有全称量词「一定更多」。仅当预测误差缩小改变了调度排序、准入或抢占决策时才可能成立；固定排序的确定性回放即为其强反例。',
              conflicts: ['文献 A 仅测 GPU A 内核服务时间，不能直接外推为端到端 SLO 提升'],
            }
          : {}),
        ...(needsApproval
          ? { approval: `运行本地受控合成回放（${request.experiment}），生成试验观察产物（不改写原稿）` }
          : { gaps: evResult.gaps.map((g) => `${g.resourceId}@${g.revision}: ${g.reason}`) }),
      };

      const list = tasksByConv.get(conversationId) ?? [];
      tasksByConv.set(conversationId, [task, ...list]);
      return structuredClone(task);
    },

    async controlResearch(conversationId: string, taskId: string, action: ResearchAction): Promise<ResearchTask> {
      const list = tasksByConv.get(conversationId) ?? [];
      const idx = list.findIndex((t) => t.id === taskId);
      if (idx < 0) {
        throw new Error(`未找到后台研究任务：${taskId}`);
      }
      const task = structuredClone(list[idx]);
      const now = new Date().toISOString();

      switch (action.type) {
        case 'pause':
          task.status = 'paused';
          task.stage = '已保存检查点并暂停';
          task.checkpoints.push({ at: now, detail: '用户手动暂停后台研究任务' });
          break;
        case 'resume':
          task.status = task.approval ? 'waiting' : 'completed';
          task.stage = task.approval ? '恢复等待实验授权' : '已恢复任务状态';
          task.checkpoints.push({ at: now, detail: '恢复任务检查点' });
          break;
        case 'cancel':
          task.status = 'cancelled';
          task.stage = '任务已由用户中止（保留已完成证据）';
          task.approval = undefined;
          task.checkpoints.push({ at: now, detail: '用户取消剩余步骤，已有证据未丢失' });
          break;
        case 'approve': {
          if (task.status !== 'waiting') break;
          task.status = 'completed';
          task.approval = undefined;
          task.stage = '受控合成回放实验已完成';
          task.artifact = `artifacts/replay-${task.experiment || 'rank'}-${task.id}.json`;
          task.observation =
            task.experiment === 'rank-always'
              ? '合成回放观察：排序完全相同的两个预测器（MAE 2→0 token）在相同到达序列下，按时交付数均为 1→1（无变化）。'
              : '合成回放观察：仅当排序发生反转的批次（1/4）出现按时交付数 +1，其余保持不变。';
          task.inference = '合成反例可推翻「一定更多」的全称断言（保留「在改变决策时可能提升」）；该结果来自受控合成回放，非真实论文测量。';
          task.gaps = ['尚未在真实长视频多卡集群验证抢占开销'];
          task.checkpoints.push({ at: now, detail: '用户批准实验，已写入回放产物与实测观察' });
          break;
        }
        case 'deny': {
          task.status = 'completed';
          task.approval = undefined;
          task.stage = '已拒绝实验授权（保留已完成文献证据）';
          task.error = '用户拒绝实验执行授权，未运行实验脚本，已保留全部已完成证据。';
          task.checkpoints.push({ at: now, detail: '拒绝实验授权；文献取证与审查结论已保留' });
          break;
        }
        case 'narrow': {
          task.scope = action.scope;
          task.sources = action.sources;
          task.publicQuery = action.publicQuery;
          task.checkpoints.push({ at: now, detail: `收窄研究范围至：${action.scope}` });
          break;
        }
      }

      list[idx] = task;
      tasksByConv.set(conversationId, list);
      return structuredClone(task);
    },

    // ==================== v0.5 MemoryHost ====================
    async memory(conversationId: string, query?: string): Promise<MemorySnapshot> {
      return buildMemorySnapshot(conversationId, query);
    },

    async updateMemory(conversationId: string, action: MemoryAction): Promise<MemorySnapshot> {
      const now = Date.now();
      switch (action.type) {
        case 'setRange':
          memoryRangeByConv.set(conversationId, action.range);
          break;
        case 'save': {
          const id = `mem-${now.toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          if (action.item.supersedes) {
            for (const item of memoryItems) {
              if (item.id === action.item.supersedes) {
                item.status = 'superseded';
              }
            }
          }
          const created: MemoryItem = {
            ...action.item,
            id,
            conversationId,
            at: now,
            author:
              action.item.kind === 'opinion'
                ? '小Z'
                : action.item.kind === 'claim'
                  ? '文献'
                  : action.item.kind === 'observation'
                    ? '实验'
                    : action.item.kind === 'task'
                      ? '任务'
                      : action.item.kind === 'ability'
                        ? '评估'
                        : '我',
            status: 'current',
            sourceId: action.item.taskId || action.item.anchor?.resourceId || action.item.turnId || 'user-manual',
            quote: action.item.anchor?.quote || action.item.text,
          };
          memoryItems.unshift(created);
          break;
        }
        case 'withdraw': {
          withdrawnIds.add(action.id);
          for (const item of memoryItems) {
            if (item.id === action.id) {
              item.status = 'withdrawn';
            }
          }
          break;
        }
        case 'revokeSource': {
          for (const item of memoryItems) {
            if (item.sourceId === action.sourceId) {
              item.status = 'unsupported';
            }
          }
          break;
        }
        case 'acceptEdit': {
          const diff = memoryChanges.find((c) => c.id === action.id);
          if (diff) {
            for (const item of memoryItems) {
              if (item.id === action.id) {
                item.text = diff.after;
                item.quote = diff.after;
              }
            }
            const i = memoryChanges.findIndex((c) => c.id === action.id);
            if (i >= 0) memoryChanges.splice(i, 1);
          }
          break;
        }
        case 'discardEdit': {
          const i = memoryChanges.findIndex((c) => c.id === action.id);
          if (i >= 0) memoryChanges.splice(i, 1);
          break;
        }
        case 'rebuild': {
          // Rebuilding index MUST NEVER resurrect withdrawn items!
          for (const item of memoryItems) {
            if (withdrawnIds.has(item.id)) {
              item.status = 'withdrawn';
            }
          }
          break;
        }
        case 'export':
        case 'import':
          break;
      }
      return buildMemorySnapshot(conversationId);
    },
  };
}
