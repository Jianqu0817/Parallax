// Optional local replay against the sealed public QA corpus. No host, DB, network or model.
// Usage: node intelligence/tests/rc2-papers.mjs [--all] [--quotes]
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { extractText } from "unpdf";
import { retrieve } from "../index.ts";

const root = new URL("../../artifacts/release-qa/rc1-20261214/", import.meta.url);
const read = async name => JSON.parse(await readFile(new URL("evidence/" + name, root), "utf8"));
const { questions } = await read("qa-ground-truth-20.json");
const { selected100 } = await read("real-papers-30-extracted.json");
const ids = ["Q06", "Q07", "Q08", "Q09", "Q15"];
if (process.argv.includes("--all")) ids.push("Q10", "Q17");
const cases = questions.filter(row => ids.includes(row.id));
const pages = new Map();
const ref = resourceId => ({ resourceId, revision:"public-qa" });
// Passage-level checks, not answer scores. Keep topic labels and facts in
// the QA harness only; the ranking function receives no labels or gold IDs.
const anchors = {
  Q06: [[/int8/i,/3-bit/i,/BERTScore/i,/\bPPL\b/], [/LongBench/i,/Llama[23]/i,/CSR-4/i]],
  Q07: [[/LLaVA/i,/50\.30/,/36\.40/], [/Qwen/i,/1 fps/i,/43\.6/]],
  Q08: [[/\bDRE\b/,/A100/,/ReSV/], [/FHE/,/MOAI/i,/THOR/i,/48\.83/,/67\.16/]],
  Q09: [[/GEC/,/0\.62/,/128/], [/DSpark/,/n-gram/i,/edit distance/i,/128/]],
  Q10: [[/ReSV/,/DRE/], [/\bSCM\b/,/\bRVM\b/]],
  Q15: [[/hostname/i,/validation/i,/abort/i,/26\.3/]],
};
const misses = [];
for (const {id,query,namedSources} of cases) {
  const sources = namedSources.map(ref);
  const pool = selected100.filter(doc => !sources.length || namedSources.includes(doc.arxivId));
  for (const {arxivId, filename} of pool) {
    if (pages.has(arxivId)) continue;
    const bytes = await readFile(new URL("papers/" + encodeURIComponent(basename(filename)), root));
    const pdf = await extractText({ data:new Uint8Array(bytes), verbosity:0 });
    pages.set(arxivId, pdf.text.map((text,i) => ({...ref(arxivId),title:filename,page:i+1,text})));
  }
  const blocks = pool.flatMap(doc => pages.get(doc.arxivId));
  const start = performance.now();
  const result = retrieve({query,sources,blocks});
  const rankMs = Math.round(performance.now()-start);
  if (sources.length) assert.deepEqual(retrieve({query,sources,blocks:blocks.toReversed()}),result);
  const hits = result.evidence.map(({anchor,kind}) => {
    const {resourceId,page,quote} = anchor;
    assert.ok(pages.get(resourceId)[page-1].text.includes(quote));
    return resourceId + ":" + page + "/" + kind;
  });
  console.log(id, blocks.length, rankMs, hits.join(" "), "gaps", result.gaps.length);
  const required = questions.find(row => row.id===id).requiredArxivIds;
  for (const [index,resource] of required.entries()) {
    const passages = result.evidence.filter(item => item.anchor.resourceId === resource);
    const text = passages.map(item => item.anchor.quote).join("\n");
    const absent = anchors[id][index].filter(pattern => !pattern.test(text));
    if (absent.length) misses.push([id,resource,...absent.map(String)]);
    if (sources.length > 1) {
      const bodyPages = new Set(passages.filter(item => item.kind !== "abstract" && item.anchor.page > 1)
        .map(item => item.anchor.page));
      if (bodyPages.size < 3) misses.push([id,resource,"<3 non-cover evidence pages"]);
    }
  }
  if (id === "Q17") {
    assert.equal(result.evidence.length,0);
    assert.ok(result.limitations.length);
  }
  if (process.argv.includes("--quotes")) {
    result.evidence.forEach(({anchor}, i) => console.log(hits[i], anchor.quote.replace(/\s+/g," ")));
  }
}
assert.deepEqual(misses,[]);
