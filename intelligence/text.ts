export const tableCaption = /^(?:table|表)\s*[A-Z]?\d+[.:：]/iu;

// Include only complete, contiguous data rows. A split continuation often
// has no search terms of its own and loses its column labels when isolated.
export function extendTable(quote: string, tail: string) {
  const row = /\r?\n(?:\S+[ \t]+)?(?:\d+\.\d+[ \t]+){3}[^\n]*/yu;
  let end = 0;
  while (row.test(tail) && quote.length + row.lastIndex <= 2800) end = row.lastIndex;
  return quote + tail.slice(0,end);
}

// UTF-16 offsets into the original page. Normalisation is for scoring only.
export function paragraphs(text: string, maxChars = 900) {
  const parts: { start: number; end: number; quote: string }[] = [];
  const separator = /(?:\r?\n[ \t]*){2,}|\r?\n(?=[ \t]*(?:#{1,6} |(?:Fig(?:ure)?\.?|Table|图|表)\s*\d|(?:abstract|摘要|references|参考文献)(?=\s|[:：.—-]|$)|(?:\d+(?:\.\d+)*[.)]?\s*)?(?:Introduction|引言|Methods?|Experiments?|Results?|Conclusions?|Limitations?)\s*\r?\n))/giu;
  let cursor = 0;
  function take(until: number) {
    while (cursor < until) {
      const start = cursor + (text.slice(cursor, until).match(/^\s+/u)?.[0].length ?? 0);
      if (start >= until) break;
      let end = Math.min(until, start + Math.max(2, maxChars));
      if (end < until) {
        const sample = text.slice(start, end);
        const cuts = [...sample.matchAll(/(?:[。！？]|[.!?]\s|\n)/gu)];
        const last = cuts.at(-1);
        const boundary = last ? last.index + last[0].length : sample.lastIndexOf(" ");
        if (boundary > sample.length / 2) end = start + boundary;
        if (/[\uD800-\uDBFF]/u.test(text[end - 1])) end--;
      }
      let quote = text.slice(start, end).trimEnd();
      if (end < until && tableCaption.test(quote)) {
        quote = extendTable(quote, text.slice(start + quote.length, until));
        end = start + quote.length;
      }
      parts.push({ start, end: start + quote.length, quote });
      cursor = end;
    }
  }
  for (const match of text.matchAll(separator)) {
    take(match.index);
    cursor = match.index + match[0].length;
  }
  take(text.length);
  return parts;
}

// Local expansion, not translation or a vector model. Related durations share a
// retrieval feature, never an equivalence relation for comparing measurements.
const glossary = [
  ["延迟", "时延", "耗时", "用时", "时长", "更快", "latency", "duration", "response time", "service time", "delay", "faster"],
  ["端到端", "end to end", "e2e"],
  ["服务时间", "服务时长", "service time"],
  ["排队", "等待时间", "queueing", "queuing", "waiting time", "queue time"],
  ["吞吐", "throughput"], ["截止时间", "截止期", "deadline", "deadlines"],
  ["调度", "scheduler", "scheduling"], ["预测", "prediction", "predictor"],
  ["精度", "准确率", "accuracy"], ["误差", "error"],
  ["召回率", "recall"], ["消融", "ablation"],
  ["检索", "找回", "retrieval", "retrieve", "retrieved", "retrieves", "retrieving"],
  ["历史画面", "过去帧", "历史帧", "past frames", "earlier frames", "historical frames"],
  ["视频", "video"], ["缓存", "cache"], ["内存", "显存", "memory"],
  ["注意力", "attention"], ["压缩", "compression"],
  // Experiment facets: allow a query about a category to find its reported
  // units and measures. These are retrieval alternatives, not identical metrics.
  ["位宽", "比特", "bit", "bits", "precision", "quantization", "int8", "int4"],
  ["评测指标", "评估指标", "metrics", "perplexity", "ppl", "f1", "accuracy", "score", "scores"],
  ["模型", "model", "models", "backbone"], ["评估", "评测", "evaluation", "benchmark", "benchmarks"],
  ["得分", "总分", "score", "scores", "average", "avg"],
  ["硬件", "hardware", "gpu", "cpu", "accelerator"],
  ["加速", "加速比", "speedup", "speedups", "acceleration", "faster"],
  ["基线", "baseline", "baselines", "compared to", "compared with"],
  ["投机解码", "推测解码", "speculative decoding"], ["草稿", "draft", "drafting", "drafter", "drafters"],
  ["工作负载", "workload", "workloads", "dataset", "datasets", "tasks"],
  ["记忆", "memory"], ["上下文", "context"], ["无训练", "training free"],
  ["阈值", "threshold"], ["解码", "decoding"], ["流式", "streaming"],
  ["工具", "tool", "tools"], ["部分执行", "partial execution", "partially execute", "incremental execution"],
  ["执行", "execute", "execution"], ["校验", "验证", "validation", "validate", "verification", "check", "checking"],
  ["依赖", "dependency", "dependencies", "depends on", "required arguments"],
  ["无法", "不能", "cannot", "not possible", "unable to", "impossible"],
  ["提前", "early", "before", "in advance"], ["收益", "benefit", "improvement", "reduction"],
];
const stop = new Set("of in on a an as or by to for the from and are is was be at this that how which what with does compare vs".split(" "));

export function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function contains(text: string, term: string) {
  if (!term) return false;
  if (/^\p{Script=Han}+$/u.test(term)) return text.includes(term);
  // English acronyms can touch surrounding Chinese characters.
  let start = text.indexOf(term);
  while (start >= 0) {
    if (!/[a-z0-9]/.test(text[start - 1] ?? "") && !/[a-z0-9]/.test(text[start + term.length] ?? "")) return true;
    start = text.indexOf(term, start + 1);
  }
  return false;
}

export function terms(value: string) {
  const words: string[] = [];
  for (const [part] of normalize(value).matchAll(/\p{Script=Han}+|[^\p{Script=Han} ]+/gu)) {
    if (/\p{Script=Han}/u.test(part)) {
      for (let i = 1; i < part.length; i++) words.push(part.slice(i - 1, i + 1));
    } else if (!stop.has(part) && part.length > 1) words.push(part);
  }
  return words;
}

export function aliasesIn(value: string) {
  const groups: string[][] = [];
  // Only pair explicitly adjacent labels. Never infer translations from
  // two terms merely occurring on the same page.
  for (const match of value.matchAll(/(?:^|[\s:：、，；。])(\p{Script=Han}{2,12})\s*[（(]([a-zA-Z][a-zA-Z0-9 -]{1,60})[）)]/gu)) {
    groups.push([match[1], normalize(match[2])]);
  }
  for (const match of value.matchAll(/(?:^|[\n:：;；。])\s*([a-zA-Z][a-zA-Z0-9 -]{1,60})\s*[（(](\p{Script=Han}{2,12})[）)]/gu)) {
    groups.push([match[2], normalize(match[1])]);
  }
  for (const match of value.matchAll(/[（(]([A-Z][A-Za-z0-9-]{1,14})[)）]/gu)) {
    const short = match[1];
    const prefix = value.slice(Math.max(0, match.index - 100), match.index);
    const phrase = prefix.trim().split(/[^A-Za-z0-9]+/).slice(-short.length);
    if (phrase.map(word => word[0]).join("").toLowerCase() === short.toLowerCase()) {
      groups.push([normalize(phrase.join(" ")), normalize(short)]);
    }
  }
  return groups;
}

export function features(query: string, extra: readonly string[][] = []) {
  const text = normalize(query);
  const groups = glossary.filter(group => group.some(term => contains(text, term)));
  const expansions = new Map<string, Set<string>>();
  for (const group of extra) {
    const trigger = group.find(term => contains(text, term));
    if (!trigger) continue;
    const aliases = expansions.get(trigger) ?? new Set([trigger]);
    for (const alias of group) aliases.add(alias);
    expansions.set(trigger, aliases);
  }
  for (const aliases of expansions.values()) groups.push([...aliases]);
  const numbered = /(表|图|\btable|\bfig(?:ure)?)\s*(\d+)(?!\d)/gu;
  for (const match of text.matchAll(numbered)) {
    const labels = ["表", "table"].includes(match[1]) ? ["表", "table"] : ["图", "fig", "figure"];
    groups.push(labels.flatMap(label => [label + " " + match[2], label + match[2]]));
  }
  const plain = [...new Set(terms(text.replace(numbered, " ")))].filter(term =>
    !groups.some(group => group.some(alias => contains(alias, term))) &&
    !/^(?:哪些|什么|是否|那个|哪个|论文|比较|这篇|两篇|哪篇|如何|怎么|为什么|到底|可以|方法|给出|结论|真正)$/u.test(term));
  return [...groups, ...plain.map(term => [term])];
}

// BM25 over aligned query features. A bilingual alias counts once per concept.
export function lexicalScores(query: string, passages: string[], extra: string[][] = []) {
  const groups = features(query, extra);
  const counts = groups.map(() => 0);
  const rows = passages.map(passage => {
    const text = normalize(passage.replace(/([a-z])-\r?\n(?=[a-z])/g, "$1"));
    const tokens = terms(text);
    const frequencies = new Map<string, number>();
    for (const word of tokens) frequencies.set(word, (frequencies.get(word) ?? 0) + 1);
    const matches = groups.map((group, index) => {
      const frequency = Math.max(...group.map(term => frequencies.get(term) ?? Number(contains(text, term))));
      if (frequency) counts[index]++;
      return frequency;
    });
    return { length: tokens.length, matches };
  });
  const average = rows.reduce((sum, row) => sum + row.length, 0) / rows.length || 1;
  return rows.map(row => {
    let score = 0;
    const matched: string[] = [];
    row.matches.forEach((tf, index) => {
      if (!tf) return;
      const idf = Math.log(1 + (rows.length - counts[index] + 0.5) / (counts[index] + 0.5));
      score += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * row.length / average));
      matched.push(groups[index][0]);
    });
    return { score, matched };
  });
}
