import { extname } from "node:path";
import type { TurnFiles } from "./index.ts";
import { recognizeImage } from "../ocr/index.ts";

export interface ReadOptions {
  offset?: number;
  limit?: number;
  page?: number;
  endPage?: number;
  ocr?: boolean;
  language?: string;
}

// Ad hoc access never imports a private folder or grants access to future turns.
export async function readDocument(files:TurnFiles,path:string,options:ReadOptions,signal:AbortSignal) {
  const ext=extname(path).toLowerCase();
  if (!/^[.](pdf|png|jpe?g|gif|webp|bmp)$/.test(ext)) {
    const result=await files.readText(path,options);
    return {...result,format:"text" as const};
  }
  const input=await files.readBinary(path,128*1024*1024);
  if (ext!==".pdf") {
    const result=await recognizeImage(input.bytes,signal,options.language);
    return {path:input.path,format:"image" as const,ocr:true,...result,warning:"识别文字可能有误，需对照原图。"};
  }
  const {getDocumentProxy,extractText,renderPageAsImage}=await import("unpdf");
  const pdf=await getDocumentProxy({data:new Uint8Array(input.bytes),verbosity:0}).catch(()=>{
    throw new Error("无法打开该 PDF，请检查文件是否完整或已加密。");
  });
  try {
    const start=options.page??1;
    const end=options.endPage??(options.page || options.ocr ? start : pdf.numPages);
    if (start<1 || end<start || end>pdf.numPages) throw new Error("页码超出范围，共 "+pdf.numPages+" 页。");
    const content:{page:number;text:string;ocr?:boolean;language?:string;note?:string}[]=[];
    const budget=100_000;
    let used=0;
    for(let page=start;page<=end;page++) {
      signal.throwIfAborted();
      let text="";
      if (!options.ocr) text=(await extractText(pdf,{pages:[page],mergePages:true})).text;
      if (text.trim()) {
        content.push({page,text});
      } else if (options.ocr || start===end || page===start) {
        const view=(await pdf.getPage(page)).getViewport({scale:1});
        const bytes=await renderPageAsImage(pdf,page,{
          canvasImport:()=>import("@napi-rs/canvas"),scale:Math.min(2.5,2600/Math.max(view.width,view.height)),
        });
        try {
          const result=await recognizeImage(new Uint8Array(bytes),signal,options.language);
          text=result.text;
          content.push({page,text,ocr:true,language:result.language});
        } catch(error) {
          signal.throwIfAborted();
          content.push({page,text:"",note:error instanceof Error ? error.message : "本页无法识别。"});
        }
      } else {
        content.push({page,text:"",note:"无文字层。可指定本页识别。"});
      }
      used+=text.length;
      if (used>=budget || content.length>=100 || (options.ocr && content.length>=5)) break;
    }
    const last=content.at(-1)!.page;
    return {path:input.path,format:"pdf" as const,pages:pdf.numPages,content,
      nextPage:last<end ? last+1 : undefined,
      warning:content.some(item=>item.ocr) ? "OCR 识别文字可能有误，请核对原页。" : undefined};
  } finally { await pdf.loadingTask.destroy(); }
}
