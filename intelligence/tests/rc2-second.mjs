// Optional offline replay using nine sealed public papers and the original student turns.
// node intelligence/tests/rc2-second.mjs (run at repo root)
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { extractText } from "unpdf";
import { retrieve } from "../index.ts";
import { PageIndex } from "../../services/search/index.ts";

const base = "artifacts/release-qa/rc1-20261214/";
const json = name => JSON.parse(readFileSync(base + "evidence/" + name + ".json"));
const questions = json("qa-ground-truth-20").questions;
const cases = questions.filter(q => ["Q02","Q05","Q06","Q07","Q08","Q09"].includes(q.id));
const docs = json("real-papers-30-extracted").selected100.filter(doc =>
  cases.some(q => q.requiredArxivIds.includes(doc.arxivId)));
const dir = mkdtempSync(join(tmpdir(),"parallax-qa-"));
const index = new PageIndex(dir);
const refs = [], pages = [];
const refsFor = ids => refs.filter(ref => ids.includes(ref.resourceId));

async function search(id, query, sources, allowed = sources.length ? sources : refs) {
  const blocks = await index.candidates("qa",allowed,query);
  const {evidence,gaps} = retrieve({query,blocks,sources});
  for (const {anchor} of evidence) {
    assert.ok(allowed.some(ref => ref.resourceId === anchor.resourceId && ref.revision === anchor.revision));
    assert.ok(pages.find(page => page.resourceId === anchor.resourceId && page.page === anchor.page)
      .text.includes(anchor.quote));
  }
  console.log(id, "candidates",blocks.length,"gaps",gaps.length,
    evidence.map(e => e.anchor.resourceId+":"+e.anchor.page).join(" "));
  return evidence.map(e => e.anchor);
}

function checkFacts(id, anchors) {
  const page = anchors.filter(a => a.page === 3);
  if (id === "Q02") {
    assert.ok(page.some(a => /Dmse ≤\s*√3π\s*2 · 1\s*4b[^]*At b = 3, Dmse ≈ 0\.03[^]*K at int8[^]*V at TurboQuant MSE 3-bit/.test(a.quote)));
  } else {
    assert.ok(page.some(a => /Table 1\.[^]*mAP[^]*AS-20K[^]*AudioMAE[^]*B 37\.8[^]*kr A I V[^]*\n0\.6 35\.5 /.test(a.quote)));
    assert.ok(page.some(a => /Table 2\.[^]*Mel-spectrogram[^]*Dataset N[^]*ESC-50 256 /.test(a.quote)));
  }
}

try {
  for (const {arxivId:resourceId,filename:title} of docs) {
    const ref = {resourceId,revision:"QA"};
    refs.push(ref);
    const pdf = await extractText({data:new Uint8Array(readFileSync(base+"papers/"+title)),verbosity:0});
    const blocks = pdf.text.map((text,i) => ({...ref,text,title,page:i+1}));
    pages.push(...blocks);
    await index.put("qa",ref,blocks);
  }
  console.log(docs.length,"PDFs",pages.length,"pages");
  for (const {id,query,requiredArxivIds:ids} of cases) {
    const sources = refsFor(ids);
    const selected = await search(id+"-selected",query,sources);
    if (ids.length === 1) {
      checkFacts(id, selected);
      checkFacts(id, await search(id+"-library",query,[]));
    } else {
      for (const doc of ids) assert.ok(new Set(selected.filter(a => a.resourceId === doc && a.page>1).map(a=>a.page)).size >= 3);
    }
  }
  // Simulate the pre-fix caption in an existing index; do not reimport.
  const db = new DatabaseSync(join(dir,"page-index.sqlite"));
  const cut = db.prepare("UPDATE passages SET quote=substr(quote,1,instr(quote,?)-1) WHERE quote LIKE 'Table 1.%' AND instr(quote,?)>0");
  const row = "\n0.6 35.5 ";
  assert.equal(cut.run(row,row).changes,1);
  db.close();
  checkFacts("Q05",await search("Q05-legacy-caption", cases.find(q=>q.id==="Q05").query,[]));
  const {turns} = JSON.parse(readFileSync("artifacts/release-qa/rc2-20261215-0946/plan2-teaching/raw-collection.json"));
  const current = turns.find(t => t.turnId.startsWith("S4-t2-")).userText;
  const poly = refsFor(["2604.24971"]);
  assert.equal((await search("S4-unexpanded",current,poly)).length,0);
  // Simulate the teacher's separate verification request, not an automatic
  // concatenation of the prior claim with every new question.
  const verification = "PolyKV int8 TurboQuant 3-bit";
  const anchors = await search("S4-follow-up",verification,poly);
  assert.ok(anchors.slice(0,4).some(a => /single compressed cache \(K at int8, V at TurboQuant MSE 3-bit\)/.test(a.quote.replace(/\s+/g," "))));
  assert.equal((await search("revoked",verification,poly,refs.filter(r=>r!==poly[0]))).length,0);
  assert.equal((await search("empty",verification,[],[])).length,0);
  assert.equal((await search("unrelated",questions.find(q=>q.id==="Q17").query,[])).length,0);
  console.log("PASS: exact quotes, formula text, table rows, dual body coverage, follow-up and controls");
} finally {
  index.close();
  rmSync(dir,{recursive:true});
}
