import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { PageBlock, SourceRef } from "../../contracts/v02.ts";
import { extendTable, tableCaption, features, paragraphs, terms } from "../../intelligence/text.ts";

// One line per local context. Keep original page text separate for exact quotes.
function contexts(text: string): string {
  return text.split(/[。！？.!?;；\r\n]+/u)
    .map(sentence => terms(sentence).join(" ")).filter(Boolean).join("\n");
}

type Vector = Map<number, number>;

// Sparse explicit semantic analysis: each sentence is a concept dimension.
// A term projects onto its contexts, so two different words can share a
// dimension. Refit only on the authorised slice, never on the whole cache.
function semanticScores(query: string[], pages: string[]): (number | undefined)[] {
  const postings = new Map<string, number[]>();
  let dimension = 0;
  for (const page of pages) {
    for (const line of page.split("\n")) {
      const words = new Set(line.split(" "));
      if (words.size < 2) continue;
      for (const word of words) {
        const ids = postings.get(word) ?? [];
        ids.push(dimension);
        postings.set(word, ids);
      }
      dimension++;
    }
  }
  if (dimension < 2) return [];

  function project(words: Iterable<string>): Vector {
    const vector: Vector = new Map();
    for (const word of new Set(words)) {
      const ids = postings.get(word);
      if (!ids) continue;
      // Bound the cost of frequent terms and discount diffuse contexts.
      if (ids.length > 256) continue;
      const weight = Math.log((dimension + 1) / ids.length) / ids.length;
      for (const id of ids) vector.set(id, (vector.get(id) ?? 0) + weight);
    }
    let squared = 0;
    for (const value of vector.values()) squared += value * value;
    const norm = Math.sqrt(squared);
    for (const [id, value] of vector) vector.set(id, value / norm);
    return vector;
  }

  const question = project(query);
  if (!question.size) return [];
  return pages.map(page => {
    const vector = project(page.split(/\s+/u));
    if (!vector.size) return undefined;
    let cosine = 0;
    for (const [id, weight] of question) cosine += weight * (vector.get(id) ?? 0);
    return Math.min(1, cosine);
  });
}

export class PageIndex {
  private readonly db: DatabaseSync;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(join(dataDir, "page-index.sqlite"));
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS pages (
        id INTEGER PRIMARY KEY, conversation TEXT NOT NULL,
        resourceId TEXT NOT NULL, revision TEXT NOT NULL, page INTEGER NOT NULL,
        title TEXT NOT NULL, text TEXT NOT NULL,
        UNIQUE(conversation, resourceId, revision, page)
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS contexts USING fts5(body, tokenize='unicode61 remove_diacritics 0');
      CREATE VIRTUAL TABLE IF NOT EXISTS tokens USING fts5vocab(contexts, instance);
      CREATE TABLE IF NOT EXISTS passages (
        id INTEGER PRIMARY KEY, parent INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE, quote TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS by_parent ON passages(parent);
      CREATE VIRTUAL TABLE IF NOT EXISTS passage_fts USING fts5(body);
      CREATE VIRTUAL TABLE IF NOT EXISTS posting USING fts5vocab(passage_fts, instance);
      CREATE TRIGGER IF NOT EXISTS remove_passage AFTER DELETE ON passages BEGIN
        DELETE FROM passage_fts WHERE rowid=old.id;
      END;
      CREATE TRIGGER IF NOT EXISTS drop_contexts AFTER DELETE ON pages BEGIN
        DELETE FROM contexts WHERE rowid = old.id;
      END;
    `);
  }

  private addPassages(parent:number|bigint,text:string) {
    const insert = this.db.prepare("INSERT INTO passages(parent,quote) VALUES (?,?)");
    const index = this.db.prepare("INSERT INTO passage_fts(rowid,body) VALUES (?,?)");
    for(const {quote} of paragraphs(text)){
      const {lastInsertRowid}=insert.run(parent,quote);
      index.run(lastInsertRowid,contexts(quote));
    }
  }

  async put(conversationId: string, ref: SourceRef, blocks: PageBlock[]): Promise<void> {
    const page = this.db.prepare(`
      INSERT INTO pages(conversation,resourceId,revision,page,title,text) VALUES(?,?,?,?,?,?)
    `);
    const index = this.db.prepare("INSERT INTO contexts(rowid,body) VALUES(?,?)");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("DELETE FROM pages WHERE conversation=? AND resourceId=? AND revision=?")
        .run(conversationId, ref.resourceId, ref.revision);
      for (const block of blocks) {
        if (block.resourceId !== ref.resourceId || block.revision !== ref.revision) {
          throw new Error("索引页块与资料版本不符。");
        }
        const { lastInsertRowid } = page.run(conversationId, ref.resourceId, ref.revision,
          block.page, block.title, block.text);
        index.run(lastInsertRowid, contexts(block.text));
        this.addPassages(lastInsertRowid,block.text);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async candidates(conversationId: string | string[], sources: SourceRef[], query: string): Promise<PageBlock[]> {
    if (!sources.length) return [];
    const owners=JSON.stringify([conversationId].flat());
    const allowed=JSON.stringify(sources.map(({resourceId,revision})=>[resourceId,revision]));
    const scope=`conversation IN (SELECT value FROM json_each(?)) AND (resourceId,revision) IN (
      SELECT value->>0,value->>1 FROM json_each(?))`;
    const pages=this.db.prepare(`SELECT id FROM pages WHERE ${scope}`).all(owners,allowed);
    if (pages.length>60) return this.shortlist(pages.map(p=>Number(p.id)),query);
    const words = [...new Set(terms(query))];
    // Use scoped FTS postings, not global BM25 statistics affected by other
    // conversations. Keep zero-hit pages for bilingual and acronym retrieval.
    const rows = this.db.prepare(`
      WITH allowed AS (
        SELECT * FROM pages WHERE ${scope}
      ), hits AS (
        SELECT doc, COUNT(DISTINCT term) AS matched FROM tokens
        WHERE term IN (SELECT value FROM json_each(?)) AND doc IN (SELECT id FROM allowed)
        GROUP BY doc
      )
      SELECT resourceId, revision, page, title, text, body, coalesce(matched,0) AS matched
      FROM allowed JOIN contexts ON contexts.rowid=allowed.id LEFT JOIN hits ON doc=allowed.id
      ORDER BY resourceId, revision, page
    `).all(owners, allowed, JSON.stringify(words));
    const scores = words.length ? semanticScores(words, rows.map(row => String(row.body))) : [];
    return rows.map((row, i) => ({
      resourceId: String(row.resourceId), revision: String(row.revision),
      page: Number(row.page), title: String(row.title), text: String(row.text),
      lexicalScore: words.length ? Number(row.matched) / words.length : 0,
      ...(scores[i] === undefined ? {} : { semanticScore: scores[i] }),
    }));
  }

  private shortlist(ids:number[],query:string):PageBlock[] {
    // Older indexes have page postings but no passage postings. Backfill only
    // the authorised pages; normal imports already built these in put().
    const scope=JSON.stringify(ids);
    const missing=this.db.prepare(`SELECT id,text FROM pages WHERE id IN (SELECT value FROM json_each(?))
      AND NOT EXISTS(SELECT 1 FROM passages WHERE parent=pages.id)`).all(scope);
    if(missing.length){
      this.db.exec("BEGIN IMMEDIATE");
      try{
        for(const page of missing) this.addPassages(Number(page.id),String(page.text));
        this.db.exec("COMMIT");
      }catch(error){ this.db.exec("ROLLBACK"); throw error; }
    }
    const words=[...new Set(features(query).flat().flatMap(terms))];
    if(!words.length) return [];
    // Use postings for the terms in this question, not a scan or a cache of
    // previous answers. Document frequencies are local to this grant set.
    const hits=this.db.prepare(`SELECT term,doc,COUNT(*) AS tf FROM posting
      WHERE term=? AND doc IN (SELECT id FROM passages WHERE parent IN (SELECT value FROM json_each(?)))
      GROUP BY doc`);
    const scores=new Map<number,number>();
    for(const word of words){
      const matches=hits.all(word,scope);
      const weight=Math.log1p(ids.length/(1+matches.length));
      for(const row of matches){
        const id=Number(row.doc);
        scores.set(id,(scores.get(id)??0)+weight*(1+Math.log(Number(row.tf))));
      }
    }
    if(!scores.size) return [];
    const ranked=[...scores.entries()].sort((a,b)=>b[1]-a[1]);
    const rows=this.db.prepare(`
      WITH matches AS (
        SELECT s.id,p.resourceId,p.revision,p.page,p.title,j.key AS pos,
        row_number() OVER(PARTITION BY p.resourceId,p.revision,(p.page=1) ORDER BY j.key) AS r
        FROM json_each(?) j JOIN passages s ON s.id=j.value JOIN pages p ON s.parent=p.id
      )
      SELECT m.*,s.quote,f.body,s.parent FROM matches m JOIN passages s ON m.id=s.id JOIN passage_fts f ON f.rowid=m.id
      WHERE pos<80 OR (page>1 AND r<=2) OR (page=1 AND r=1)
      ORDER BY pos`).all(JSON.stringify(ranked.map(([id])=>id)));
    const semantic=semanticScores(words,rows.map(row=>String(row.body)));
    // Existing indexes may have split off numeric rows. Rehydrate only
    // matching captions from their own authorised page, without reimport.
    const page = this.db.prepare("SELECT text FROM pages WHERE id=?");
    for (const row of rows) {
      const quote = String(row.quote);
      if (!tableCaption.test(quote)) continue;
      const text = String(page.get(Number(row.parent))!.text);
      const start = text.indexOf(quote);
      if (start >= 0) row.quote = extendTable(quote,text.slice(start + quote.length));
    }
    return rows.map((row,i)=>({
      resourceId:String(row.resourceId),revision:String(row.revision),page:Number(row.page),
      title:String(row.title),text:String(row.quote),
      lexicalScore:scores.get(Number(row.id))!/ranked[0][1],semanticScore:semantic[i],
    }));
  }

  close(): void {
    this.db.close();
  }
}
