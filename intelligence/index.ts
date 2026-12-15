import type { Evidence, PageBlock, PaperCard, Retrieve, SearchResult, SourceRef } from "../contracts/v02.ts";
import { aliasesIn, contains, features, lexicalScores, normalize } from "./text.ts";
import { excerpt, key, limitations, segments } from "./evidence.ts";
export { buildCard, catalogue, proposition, verifyCard } from "./evidence.ts";
export { paragraphs } from "./text.ts";

// A selected pair defines the objects, not a claim. Supply primary excerpts
// even when the question and the paper share no vocabulary. Keep ordinary
// searches strict: a representative table need not answer a particular query.
export function comparisonContext(search: SearchResult, cards: PaperCard[]): SearchResult {
  const evidence: Evidence[] = [];
  const add = (item: Evidence) => {
    const anchor = item.anchor;
    if (evidence.some(({anchor: other}) => key(other) === key(anchor) &&
      other.page === anchor.page && other.quote === anchor.quote)) return;
    evidence.push(item);
  };
  for (const card of cards) {
    const items = card.evidence;
    const overview = items.find(item => item.reason === "结论原文摘录")
      ?? items.find(item => item.kind === "body") ?? items.find(item => item.kind === "abstract");
    const table = items.find(item => item.kind === "table");
    const experiment = items.find(item => item.reason === "实验原文摘录");
    for (const item of [overview, table, experiment]) if (item) add(item);
  }
  for (const item of search.evidence) add(item);
  const gaps = search.gaps.filter(gap => !evidence.some(item =>
    key(item.anchor) === key(gap) && (item.kind === "table" || item.kind === "body")));
  const warnings = evidenceWarnings(evidence, gaps);
  if (search.gaps.length > gaps.length) warnings.push("检索词未充分命中，已附各篇代表性原文。对照问题检查指标、表头和条件，不足时按篇补查。");
  return { evidence, gaps, limitations: warnings };
}

function namedSources(query: string, blocks: PageBlock[]) {
  const named = new Map<string, SourceRef>();
  const titles = new Map<string, Set<string>>();
  const scanned = new Set<string>();
  for (const block of blocks) {
    const id = key(block);
    if (scanned.has(id)) continue;
    scanned.add(id);
    const name = block.title.replace(/\.(pdf|md|txt)$/iu, "");
    const identifier = name.match(/^\d{4}\.\d{4,5}/)?.[0];
    const clean = name.slice(identifier?.length ?? 0).replaceAll("_", " ").trim();
    const candidates = [clean, clean.split(/[:：|]/u)[0], identifier ?? ""];
    // Only a leading, distinctive method name, not every acronym in a title
    // ("LLM" in a library query must not select every title containing LLM).
    const prefix = clean.match(/^[A-Z][a-zA-Z0-9-]{2,}\b/)?.[0];
    if (prefix && /[a-z]/.test(prefix) && /[A-Z0-9-]/.test(prefix.slice(1))) candidates.push(prefix);
    for (const candidate of candidates) {
      const title = normalize(candidate);
      if (title.length < 2 || !contains(query, title)) continue;
      const ids = titles.get(title) ?? new Set<string>();
      ids.add(id);
      titles.set(title, ids);
      named.set(id, { resourceId: block.resourceId, revision: block.revision });
    }
  }
  let topic = query;
  for (const title of [...titles.keys()].sort((a,b) => b.length-a.length || a.localeCompare(b))) {
    topic = topic.replaceAll(title, " ");
  }
  return { named, topic:topic.trim(), names:[...titles.keys()], collision:[...titles.values()].some(ids => ids.size > 1) };
}

// A quoted/parenthesised technical name is stronger than disconnected words
// shared with other fields. Accept its acronym or an explicitly defined alias.
function subjectTerms(query: string) {
  const phrases = query.matchAll(/[（(“「"]\s*([a-z][a-z0-9-]*(?: +[a-z][a-z0-9-]*){1,5})\s*[）)”」"]/gi);
  const subjects = [...phrases].map(match => normalize(match[1]));
  // A known bilingual term can also match in the other language.
  if (/^[A-Za-z]+ [A-Za-z]+$/.test(query.trim()) &&
      !features(query).some(group => group.includes(normalize(query)))) subjects.push(normalize(query));
  return subjects;
}

type Hit = { item: Evidence; matches: string[]; value: number };

function rank(topic: string, blocks: PageBlock[], names: string[], subjects: string[], focused: boolean, decimals: string[]) {
  const wantsFormula = /公式|上界|下界|方程|\b(?:formula|equation|bound)\b/iu.test(topic);
  const definitions = new Map<string, string[]>();
  for (const block of blocks) {
    for (const pair of aliasesIn(block.title + "\n" + block.text)) definitions.set(pair.join(" "),pair);
  }
  const groups = [...definitions.values()].sort((a,b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const subjectAliases = subjects.map(subject => [subject, ...groups.filter(group => group.includes(subject)).flat()]);
  const subjectDocs = new Set<string>();
  if (subjects.length) {
    for (const block of blocks) {
      const text = normalize(block.text);
      if (subjectAliases.some(group => group.some(alias => contains(text, alias)))) subjectDocs.add(key(block));
    }
  }
  const parts = blocks.flatMap(segments).filter(part => part.kind !== "other");
  const titles = [...new Set(blocks.map(block => block.title))];
  const titleScores = lexicalScores(topic,titles,groups);
  const topicality = new Map(titles.map((title,i) => [title,titleScores[i].matched.length]));
  const compounds = [...topic.matchAll(/\b[a-z]{3,}(?: [a-z]{2,}){2,}\b/g)].map(match => match[0].split(" ").slice(0,2).join(" "));
  const lexical = lexicalScores(topic, parts.map(part => part.quote), groups);
  const pageOnly = new Set<string>();
  const matchedPages = new Set(parts.filter((_,i) => lexical[i].score).map(part => part.block));
  const candidates: Hit[] = [];
  parts.forEach((part,i) => {
    const { block, kind, quote } = part;
    const { score, matched } = lexical[i];
    const semantic = Math.max(0, block.semanticScore ?? 0);
    const indexed = Math.max(0, block.lexicalScore ?? 0);
    if (subjects.length && !subjectDocs.has(key(block)) && (matched.length || semantic < 0.5)) return;
    if (!score) {
      if ((!indexed && semantic < 0.5) || matchedPages.has(block)) return;
      const nameMatch = names.some(name => contains(normalize(quote),name));
      if (block.text.trim() !== quote || nameMatch) {
        pageOnly.add(block.title + " p." + block.page);
        return;
      }
    }
    const reasons = [];
    if (score) reasons.push("段落词法：" + matched.slice(0,5).join("、"));
    if (indexed) reasons.push("页级全文索引");
    if (semantic) reasons.push("页级语义候选");
    const item = excerpt(part, 0, reasons.join("；"));
    // Page signals refine a local match, never multiply its vote by the
    // number of paragraphs sharing the same page.
    const local = matched.length + Math.log1p(score);
    const page = Math.min(1,semantic) + indexed/(1+indexed);
    const measurement = Number(!!item.metric) + Number(!!item.conditions) +
      Number(/\d(?:\.\d+)?\s*(?:%|×|fps|ms|gb|bit)/iu.test(quote));
    const weight = definitions.has(normalize(quote)) ? 0.3 : kind === "abstract" ? 0.6 : 1;
    const tabular = kind === "table" && (quote.match(/\d+\.\d+/g)?.length ?? 0) >= 8;
    const citations = quote.match(/\[\d+(?:,\s*\d+)*\]|et al\.\s*\(?\d{4}/gi)?.length ?? 0;
    const ownWork = /\b(?:we (?:propose|introduce|present|develop|design)|our (?:approach|method|model|contributions?))\b/iu.test(quote);
    const definitionsHere = aliasesIn(quote).filter(group => topic.includes(group[1]) ||
      matched.some(term => group[0].includes(term)));
    const topical = compounds.some(term => contains(normalize(block.title + " " + quote),term));
    const matchingRow = tabular && decimals.some(number => quote.split(/\s+/u).includes(number));
    const utility = focused ? 1 + 0.13 * measurement + (tabular ? 0.55 : 0)
      : (1 + 0.20 * (topicality.get(block.title) ?? 0)) * (tabular && !matchingRow ? 0.65 : 1) *
        (compounds.length && !topical ? 0.5 : 1) * (ownWork ? 1.35 : 1) * (definitionsHere.length ? 1.2 : 1);
    // Direct equations and measurements can sit beside literature citations.
    const formula = wantsFormula && /[≤≥≈√∑∫]/u.test(quote);
    const attribution = !ownWork && !matchingRow && !formula && citations >= 3 ? 0.4 : 1;
    const value = (local + page) * weight * utility * attribution * (formula || matchingRow ? 1.5 : 1);
    item.score = value;
    candidates.push({ item, matches:matched, value });
  });
  candidates.sort((a,b) => b.value - a.value || key(a.item.anchor).localeCompare(key(b.item.anchor)) ||
    a.item.anchor.page - b.item.anchor.page || a.item.anchor.quote.localeCompare(b.item.anchor.quote));
  return { candidates, pageOnly };
}

// Choose the next passage by new topic coverage within its own paper. Repeated
// pages and already represented sources have diminishing returns; weak material
// is never needed to fill a quota.
function select(candidates: Hit[], named: boolean) {
  const evidence: Evidence[] = [];
  const documents = new Map<string, { best:number; topics:Set<string>; pages:Set<number>; count:number }>();
  const seen = new Set<string>();
  let remaining = named ? 10500 : 6000;
  const pool = candidates.filter(({item,value}) => {
    const id = key(item.anchor);
    if (!documents.has(id)) documents.set(id,{best:value,topics:new Set(),pages:new Set(),count:0});
    const best = named ? documents.get(id)!.best : candidates[0].value;
    const fingerprint = id + "\n" + item.anchor.quote.replace(/\s+/gu, " ");
    if (seen.has(fingerprint) || value < best * (named ? 0.35 : 0.55)) return false;
    seen.add(fingerprint);
    return true;
  });
  const cap = named ? Math.max(documents.size, 10) : 8;
  while (pool.length && evidence.length < cap) {
    let chosen = -1;
    let highest = 0;
    for (const [i, hit] of pool.entries()) {
      const { page, quote } = hit.item.anchor;
      const doc = documents.get(key(hit.item.anchor))!;
      if ((!named || doc.count) && quote.length > remaining) continue;
      const novel = hit.matches.filter(term => !doc.topics.has(term)).length;
      const pageWeight = doc.pages.has(page) ? 0.6 : 1;
      const coverage = named && !doc.count ? 100 : 1 + novel / Math.max(1,hit.matches.length);
      const utility = (named ? hit.value / doc.best : hit.value) * pageWeight * coverage / (1 + doc.count);
      if (utility > highest) {
        chosen = i;
        highest = utility;
      }
    }
    if (chosen < 0) break;
    const [hit] = pool.splice(chosen,1);
    const doc = documents.get(key(hit.item.anchor))!;
    doc.count++;
    doc.pages.add(hit.item.anchor.page);
    for (const term of hit.matches) doc.topics.add(term);
    remaining -= hit.item.anchor.quote.length;
    evidence.push(hit.item);
  }
  return evidence;
}

function evidenceWarnings(evidence: Evidence[], gaps: SearchResult["gaps"]) {
  const warnings = limitations(evidence);
  if (evidence.some(({anchor}) => /[≤≥≈√∑∫]\s*\n|\n√/u.test(anchor.quote))) {
    warnings.push("公式文字层可能丢失分式、上下标和根号范围。区分原文给出的数值与按公式推算的值。");
  }
  if (!evidence.length) warnings.push("当前范围未找到能支持问题的相关原文。");
  else if (gaps.length) warnings.push("缺少直接证据，不据此给出完整比较结论。");
  return warnings;
}

export const retrieve: Retrieve = ({ query, sources, blocks }) => {
  const explicit = new Map(sources.map(({resourceId,revision}) => [key({resourceId,revision}), {resourceId,revision}]));
  const allowed = blocks.filter(block => (!explicit.size || explicit.has(key(block))) && block.text.trim());
  const { named, topic, names, collision } = namedSources(normalize(query), allowed);
  const requested = explicit.size ? explicit : named;
  const scoped = allowed.filter(block => !requested.size || requested.has(key(block)));
  const { candidates, pageOnly } = rank(topic, topic ? scoped : [], names, subjectTerms(query), requested.size > 0,
    query.match(/\b\d+\.\d+\b/g) ?? []);
  const evidence = select(candidates, requested.size > 0);
  const gaps: SearchResult["gaps"] = [];
  for (const [id, source] of requested) {
    const related = evidence.filter(item => key(item.anchor) === id);
    if (!related.length) {
      gaps.push({ ...source, reason: scoped.some(block => key(block) === id)
        ? "未定位到相关段落，需核对原页或补充检索词" : "当前范围无可用原文" });
    } else if (related.every(item => item.kind === "abstract")) {
      gaps.push({ ...source, reason:"仅命中摘要，缺正文证据" });
    }
  }
  const warnings = evidenceWarnings(evidence, gaps);
  if (!explicit.size && collision) warnings.push("名称匹配多个来源或版本，请按资料 ID 和版本区分。");
  if (pageOnly.size) warnings.push("只有页级候选，尚未定位相关段落：" + [...pageOnly].sort().slice(0,4).join("、"));
  return { evidence, gaps, limitations:warnings };
};
