import type { BuildCard, Evidence, PageBlock, PaperCard, SourceRef } from "../contracts/v02.ts";
import { aliasesIn, normalize, paragraphs, tableCaption, terms } from "./text.ts";

export function key(source: SourceRef) {
  return JSON.stringify([source.resourceId, source.revision]);
}

export function catalogue(block: PageBlock) {
  const names = block.title.replace(/\.(pdf|txt|md)$/iu, "").split(/[:：|]/u);
  const aliases = aliasesIn(block.title + "\n" + block.text);
  const keywords = new Map<string, number>();
  for (const term of terms(block.text)) keywords.set(term, (keywords.get(term) ?? 0) + 1);
  return {
    resourceId: block.resourceId, revision: block.revision, page: block.page, title: block.title,
    names: names.map(normalize).filter(Boolean), aliases,
    keywords: [...keywords].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([term]) => term),
    languages: [/\p{Script=Han}/u.test(block.text) && "zh", /[a-z]/i.test(block.text) && "en"].filter(Boolean),
    excerpt: block.text.trim().slice(0, 100),
  };
}

const heading = /^(?:#+\s*)?(?:\d+(?:\.\d+)*[.)]?\s+)?(abstract|摘要|introduction|引言|methods?|方法|approach|assumptions?|假设|experiments?|results?|evaluation|实验|结果|discussion|limitations?|局限|conclusions?|结论|references|参考文献)(?=\s|[:：.—-]|$)/iu;
export function segments(block: PageBlock) {
  let section = "";
  const title = normalize(block.title.replace(/\.(pdf|md|txt)$/iu, ""));
  const pieces = paragraphs(block.text);
  // PDF captions often follow the data. Keep contiguous rows or diagram
  // labels with the caption without altering the source whitespace.
  for (let i = 1; i < pieces.length; i++) {
    const caption = pieces[i];
    const table = tableCaption.test(caption.quote);
    const figure = /^(?:fig(?:ure)?\.?|图)\s*\d+[.:：]/iu.test(caption.quote);
    if (!table && !figure) continue;
    let first = i;
    if (figure && /(?:^|\n)(?:[^\n.。]{1,38}\r?\n){2}[^\n.。]{1,38}$/u.test(pieces[i-1].quote)) first--;
    while (table && first > 0 && caption.end - pieces[first-1].start < 2800 &&
        !tableCaption.test(pieces[first-1].quote) && (pieces[first-1].quote.match(/\d+\.\d+/g)?.length ?? 0) >= 8) first--;
    if (first === i) continue;
    const start = pieces[first].start;
    pieces.splice(first, i-first+1, {start, end:caption.end, quote:block.text.slice(start,caption.end)});
    i = first;
  }
  return pieces.map(({ quote, start }) => {
    const label = quote.match(heading)?.[1];
    if (label) section = label.toLowerCase();
    let kind: Evidence["kind"] = "body";
    if (normalize(quote) === title) kind = "other";
    else if (/^(?:table|表)\s*[A-Z]?\d|^\|.+\|/imu.test(quote)) kind = "table";
    else if (/^(?:fig(?:ure)?\.?|图)\s*[A-Z]?\d/imu.test(quote)) kind = "figure";
    else if (/^(abstract|摘要)$/u.test(section)) kind = "abstract";
    else if (/^(references|参考文献)$/u.test(section) || /^(?:arXiv:|copyright\b|©)/iu.test(quote) ||
      (quote.match(/\b[A-Z]\.;/g)?.length ?? 0) >= 4 ||
      ((quote.match(/\b(?:19|20)\d\d[a-z]?\b/g)?.length ?? 0) >= 5 && /(?:arxiv|proceedings|doi:)/iu.test(quote)) ||
      /^(?:related work(?:\s|:)|references?\s*:|(?:参见|转引自|参考文献)[：:])/iu.test(quote)) kind = "other";
    return { block, quote, start, kind, section };
  });
}

type Segment = ReturnType<typeof segments>[number];

export function excerpt(segment: Segment, score: number, reason: string): Evidence {
  const { block: { resourceId, revision, page }, quote, kind } = segment;
  const metrics = quote.match(/\b(?:(?:end[- ]to[- ]end|e2e|tail|p\d+|mean)\s+)?(?:latency|response time|service time|throughput|accuracy|recall|mae|rmse|f1|ppl|perplexity|bertscore|speedups?|fps)\b|(?:端到端|尾部)?(?:时延|延迟)|服务时间|吞吐量|准确率|召回率/giu);
  const conditions = quote.match(/\b(?:(?:\d+\s*[x×]\s*)?(?:GPU\s+[A-Z](?:\d+\w*)?|[AHVL]\d{2,3}\w*)|(?:batch(?: size)?|bs|b)\s*[:=]?\s*\d+|\d+(?:\.\d+)?\s*(?:fps|bits?)|(?:load|workload|baseline|model|dataset)\s*[:=]\s*[\w.-]+|(?:exclud\w*|includ\w*|with(?:out)?)\s+(?:the\s+)?(?:queu\w*|waiting)(?:\s+time)?)\b|(?:不含|包含|含|不计|计入)排队(?:时间)?/giu);
  return {
    anchor: { resourceId, revision, page, quote }, score, reason, kind,
    ...(metrics && { metric: [...new Set(metrics)].join(" / ") }),
    ...(conditions && { conditions: [...new Set(conditions)] }),
  };
}

export function limitations(evidence: Evidence[]) {
  const warnings: string[] = [];
  const sources = new Set(evidence.map(item => key(item.anchor)));
  if (evidence.some(item => item.kind === "abstract")) warnings.push("摘要仅代表作者概述，需回正文核查。");
  if (evidence.some(item => ["table", "figure", "caption"].includes(item.kind))) {
    warnings.push("图表仅定位到文字层，数值需核对原图、行列及脚注。");
  }
  if (sources.size > 1) {
    const metrics = new Set(evidence.map(item => normalize(item.metric ?? "")).filter(Boolean));
    const conditions = evidence.flatMap(item => item.conditions ?? []);
    const hardware = new Set(conditions.filter(value => /GPU|[AHVL]\d{2,3}/iu.test(value)).map(normalize));
    if (metrics.size > 1) warnings.push("计时口径或指标名称不同，不能直接比较数值。");
    if (hardware.size > 1) warnings.push("出现不同硬件，需同硬件对照。");
    if (new Set(conditions.map(normalize)).size > 1) warnings.push("条件标注有差异，需逐项对齐实验设置。");
    warnings.push("未确认指标定义、模型、硬件、负载及基线对齐前，不能直接判断优劣。");
    if (new Set(evidence.map(item => item.anchor.resourceId)).size < sources.size) {
      warnings.push("含同一资料的多个版本，各版证据分列，不合并为一个结论。");
    }
  }
  return warnings;
}

// Extractive L1. Preserve the full conjunction, not a generated fact inferred
// from the first number. L2 is the exact page anchor.
export function proposition(item: Evidence) {
  return {
    statement: item.anchor.quote, attribution: "source" as const, evidence: item,
    conditions: item.conditions ?? [], metric: item.metric,
    open: [!item.metric && "指标定义", !item.conditions?.length && "实验条件", "适用范围与反例"].filter(Boolean),
  };
}

const labels = new Map([["abstract", "摘要"], ["table", "表格"], ["figure", "图注"]]);

function role(segment: Segment) {
  if (segment.kind !== "body") return segment.kind;
  if (/limit|局限|discussion/.test(segment.section)) return "限制";
  if (/method|approach|assum|方法|假设/.test(segment.section)) return "机制与假设";
  if (/result|eval|experiment|实验|结果/.test(segment.section)) return "实验";
  if (/conclusion|结论/.test(segment.section)) return "结论";
  if (/introduction|引言/.test(segment.section)) return "问题";
  return "正文";
}

export const buildCard: BuildCard = ({ source, blocks, depth }) => {
  const pages = blocks.filter(block => key(block) === key(source) && block.text.trim()).sort((a,b) => a.page - b.page);
  const candidates = pages.flatMap(segments).filter(part => part.kind !== "other" && part.quote.replace(heading, "").trim());
  const groups = new Map<string, Evidence[]>();
  for (const part of candidates) {
    const label = role(part);
    const name = labels.get(label) ?? label;
    const item = excerpt(part, 0, name + "原文摘录");
    const score = Number(Boolean(item.metric)) + Number(Boolean(item.conditions)) +
      Number(/\d+(?:[.]\d+)?\s*(?:ms|s\b|%|秒)/iu.test(part.quote)) + Math.min(part.quote.length / 300, 1);
    item.score = score;
    const list = groups.get(label) ?? [];
    if (!list.some(previous => previous.anchor.quote === part.quote)) list.push(item);
    groups.set(label, list);
  }
  for (const list of groups.values()) list.sort((a,b) => b.score - a.score);
  const priority = depth === "initial"
    ? ["abstract", "问题", "结论", "正文", "实验", "机制与假设", "限制", "table", "figure"]
    : ["问题", "机制与假设", "实验", "table", "figure", "限制", "结论", "正文", "abstract"];
  const evidence: Evidence[] = [];
  const limit = depth === "initial" ? 3 : 9;
  for (let round = 0; round < limit && evidence.length < limit; round++) {
    for (const label of priority) {
      const item = groups.get(label)?.[round];
      if (item && evidence.length < limit) evidence.push(item);
    }
  }
  const warnings = limitations(evidence);
  const coverage = new Set(pages.map(page => page.page)).size;
  if (coverage < source.pages) warnings.push("可读文字覆盖 " + coverage + "/" + source.pages + " 页。");
  if (!evidence.length) warnings.push("无可用原文，不能形成判断。");
  else warnings.push("原文摘录，尚未核实因果解释、对照和反例。");
  const bodyPages = new Set(candidates.filter(part => part.kind === "body").map(part => part.block.page));
  const citedPages = new Set(evidence.map(part => part.anchor.page));
  const coverageLine = "可读文字 " + coverage + "/" + source.pages + " 页；识别正文 " +
    bodyPages.size + " 页；本卡引用 " + citedPages.size + " 页。";
  if (!bodyPages.size) warnings.push("未定位到正文段落。");
  const lines = evidence.map(item => {
    const text = proposition(item).statement;
    const facets = depth === "deep" ? [item.metric, ...item.conditions ?? []].filter(Boolean).slice(0,4) : [];
    const context = facets.length ? "（" + facets.join("；") + "）" : "";
    return "p." + item.anchor.page + " " + item.reason + context + "：" + text.slice(0, 200) + (text.length > 200 ? "…" : "");
  });
  const summary = [coverageLine, ...lines].join("\n");
  return { resourceId: source.resourceId, revision: source.revision, title: source.title, summary, limitations: warnings, evidence };
};

// The host verifies authorization and persists the stage. A positive result
// attests only the cited text, not unseen pages or the user's correction.
export function verifyCard(card: PaperCard, blocks: readonly PageBlock[]) {
  const pages = new Map(blocks.filter(block => key(block) === key(card)).map(block => [block.page,block]));
  const gaps = new Set<string>();
  let substantive = false;
  for (const { anchor, kind } of card.evidence) {
    const page = pages.get(anchor.page);
    if (key(anchor) !== key(card) || !page || !anchor.quote.trim() || !page.text.includes(anchor.quote)) {
      gaps.add("第 " + anchor.page + " 页引文、来源或版本不符。");
      continue;
    }
    const part = segments(page).find(part => part.quote.includes(anchor.quote) && part.kind === kind);
    if (!part || !anchor.quote.replace(heading, "").trim()) {
      gaps.add("第 " + anchor.page + " 页证据类型或正文位置待核。");
      continue;
    }
    if (kind === "body" || (kind === "table" && /\d+(?:\.\d+|%|\s*(?:ms|秒|GB))|\|.+\|/iu.test(anchor.quote))) {
      substantive = true;
    }
  }
  if (!substantive) gaps.add("缺少正文或可核对的数据行，仅凭摘要、图注或目录不能完成核验。");
  const scope = gaps.size ? "未完成引文核验。" : "已逐条核对所引版本、页码和文字，不代表整篇结论已证实。";
  const notes = new Set([...gaps, ...card.limitations, scope]);
  if (card.correction) notes.add("用户纠正单独保留，未经原文核实。");
  return { verified: gaps.size === 0, limitations: [...notes] };
}
