import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { searchEndpoint, studyPresets, supportsStudyProfile, type ModelSettings } from "../contracts/rc2.ts";
import type { TeacherHint } from "../contracts/v03.ts";
import { join } from "node:path";
import type { AssessmentRequest, Turn } from "../contracts/v0.ts";
import { createStudyContext, type StudyInput } from "./studyContext.ts";
import { studyProfile } from "./contextBudget.ts";
import { assessmentPrompt } from "../pedagogy/assessment.ts";
import {
  createAgentSession, DefaultResourceLoader, generateBranchSummary, ModelRuntime, SessionManager, SettingsManager,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";

export class UserError extends Error {}

interface ModelConfig {
  baseUrl: string;
  api?: "openai-completions" | "anthropic-messages";
  model: string;
  vision?:boolean;
  contextProfile?: ModelSettings["contextProfile"];
  contextWindow?: number;
  maxTokens?: number;
  searchMode?: ModelSettings["searchMode"];
  encryptedKey?:string;
  useEnvironment?:boolean;
}

function fileConfig(dataDir:string):ModelConfig|undefined {
  const path = join(dataDir, "model.json");
  if (!existsSync(path)) return;
  try {return JSON.parse(readFileSync(path,"utf8").replace(/^\uFEFF/,""));}
  catch {throw new UserError("请检查 model.json 的格式。");}
}

function vault(){
  if (process.versions.electron) {
    const {safeStorage}=createRequire(import.meta.url)("electron") as typeof import("electron");
    if(safeStorage.isEncryptionAvailable()) return safeStorage;
  }
  throw new UserError("本机加密存储不可用，没有读写密钥。");
}

export function modelSettings(dataDir:string){
  const config=fileConfig(dataDir);
  return {vision:config?.vision ?? supportsStudyProfile(config?.model ?? ""),model:config?.model??"",baseUrl:config?.baseUrl??"",api:config?.api??"openai-completions",
    contextWindow:config?.contextWindow ?? 65536,maxTokens:config?.maxTokens ?? 4096,
    searchMode:config?.searchMode ?? "free",contextProfile:config?.contextProfile, thinking:"server" as const,
    hasKey:!!config?.encryptedKey || (config?.useEnvironment!==false && !!process.env.PARALLAX_API_KEY)};
}

function validateConfig(config: ModelConfig) {
  let url: URL;
  try {
    url = new URL(config.baseUrl);
    if (!config.model.trim() || url.username || url.password || url.search || url.hash) throw new Error();
    if (config.api && !["anthropic-messages","openai-completions"].includes(config.api)) throw new Error();
    for (const count of [config.contextWindow,config.maxTokens]) {
      if (count!==undefined && (!Number.isSafeInteger(count) || count<=0)) throw new Error();
    }
  } catch {
    throw new UserError("请检查 model.json 的格式、模型名和接口地址。");
  }
  if(config.searchMode && !["free","zai","off"].includes(config.searchMode)) throw new UserError("请选择可用的搜索服务。");
  if(config.searchMode==="zai" && !searchEndpoint(config.baseUrl))
    throw new UserError("要复用模型密钥，请使用智谱或 Z.AI 官方接口。");
  if (config.contextProfile) {
    const preset = studyPresets[config.contextProfile];
    if (!Object.hasOwn(studyPresets, config.contextProfile) || !supportsStudyProfile(config.model) ||
        config.contextWindow !== preset.contextWindow || config.maxTokens !== preset.maxTokens) {
      throw new UserError("学习与研究档仅适用于 GLM-5.3-Flash，请在模型设置中重新选择 500K 或 1M。");
    }
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new UserError("非本机模型请使用 HTTPS 地址。");
  }
  return local;
}

export function saveModelSettings(dataDir:string, input:ModelSettings & {apiKey?:string}){
  const current=fileConfig(dataDir);
  const {model,baseUrl,api,contextProfile}=input;
  const {contextWindow,maxTokens}=contextProfile ? studyProfile(contextProfile) : input;
  const unchanged=current?.baseUrl===baseUrl.trim();
  const config:ModelConfig={model:model.trim(),baseUrl:baseUrl.trim(),api,contextProfile,contextWindow,maxTokens,
    vision: input.vision ?? (unchanged && current?.model === model.trim() ? current?.vision : undefined),
    searchMode: input.searchMode ?? (unchanged ? current?.searchMode : undefined),
    encryptedKey: unchanged ? current?.encryptedKey : undefined,
    useEnvironment:!current || (unchanged && current.useEnvironment!==false)};
  const local=validateConfig(config);
  if(input.apiKey?.trim()) config.encryptedKey=vault().encryptString(input.apiKey.trim()).toString("base64");
  const hasKey=!!config.encryptedKey || !!(config.useEnvironment && process.env.PARALLAX_API_KEY);
  if(!local && !hasKey) throw new UserError("请为此接口单独配置密钥。");
  const path=join(dataDir,"model.json");
  writeFileSync(path+".new",JSON.stringify(config,null,2),{flush:true});
  renameSync(path+".new",path);
  return {hasKey};
}

function readConfig(dataDir:string){
  const config=fileConfig(dataDir);
  if(!config) throw new UserError("尚未配置主模型。请在模型设置或 model.json 中填写接口与模型名。");
  const local=validateConfig(config);
  const key=config.encryptedKey ? vault().decryptString(Buffer.from(config.encryptedKey,"base64"))
    : config.useEnvironment!==false ? process.env.PARALLAX_API_KEY : undefined;
  if (!local && !key) throw new UserError("未配置主模型密钥，请设置 PARALLAX_API_KEY 后重新启动。");
  return { config, key: key || "local-no-auth" };
}

// Only the configured official provider receives its own key. Search never
// borrows a credential from a proxy or an unrelated chat endpoint.
export function searchAccount(dataDir:string) {
  const {config,key}=readConfig(dataDir);
  const endpoint=searchEndpoint(config.baseUrl);
  if(config.searchMode!=="zai" || !endpoint) throw new UserError("当前未启用智谱联网检索。");
  return {endpoint,apiKey:key};
}

export function modelFailure(message="") {
  if(/^(?:Error: )?(?:HTTP\s*)?(401|403)\b/i.test(message)) return "主模型拒绝授权，请检查密钥和模型访问权限。";
  if(/^(?:Error: )?(?:HTTP\s*)?429\b/i.test(message)) return "模型服务限流（429），请稍后重试。";
  if(/timed? ?out|ETIMEDOUT|ECONNRESET|ENOTFOUND|ECONNREFUSED|network|connection error|fetch failed/i.test(message))
    return "与模型服务的网络连接中断或超时，请检查网络后重试。";
  return "模型服务未完成本轮请求。";
}

export function modelInfo(dataDir: string) {
  try {
    const { config } = readConfig(dataDir);
    return { currentModelId: config.model, displayName: config.model };
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    return { currentModelId: null, displayName: "主模型未配置" };
  }
}

// Pi owns the transcript and tool loop. A turn gets a fresh resource loadout,
// while SessionManager continues the same native transcript on disk.
// With an empty library, register the tools for a possible same-turn download
// but wait until there is material to advertise them to the model.
const libraryOnly = new Set(["read_card","search_sources","read_page","view_pdf_page","list_sources","open_document",
  "refresh_library","update_paper_card","parallel_review"]);

export async function openPi(dataDir: string, conversationId: string | null, systemPrompt: string, tools: ToolDefinition[],
  recall?: (budget:number)=>Promise<string>,sourceContext="",input?:StudyInput) {
  const { config, key } = readConfig(dataDir);
  // Only isolated structured reports opt out of extended thinking. For
  // dialogue and tool continuations leave the endpoint's own policy intact.
  const study = config.contextProfile ?? false;
  const budget = study ? studyProfile(study) : undefined;
  const explicitThinkingOff = conversationId === null && !study && config.api === "anthropic-messages";
  const contextWindow = config.contextWindow ?? 65536;
  const memory = recall ? await recall(Math.min(3600,Math.floor(contextWindow/10))) : "";
  const cwd = join(dataDir, "pi");
  const agentDir = join(cwd, "agent");
  const sessionDir = join(cwd, "sessions");
  mkdirSync(sessionDir, { recursive: true });
  const modelRuntime = await ModelRuntime.create({
    authPath: join(agentDir, "auth.json"), modelsPath: null, modelsStorePath: join(agentDir, "models"),
    allowModelNetwork: false, refreshOnCreate: false,
  });
  const provider = "parallax";
  modelRuntime.registerProvider(provider, {
    baseUrl: config.baseUrl,
    api: config.api ?? "openai-completions",
    models: [{
      id: config.model, name: config.model,
      input: (config.vision ?? supportsStudyProfile(config.model)) ? ["text","image"] : ["text"],
      reasoning: explicitThinkingOff,
      contextWindow, maxTokens: config.maxTokens ?? 4096,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      compat: config.api === "anthropic-messages" ? { supportsEagerToolInputStreaming: false }
        : { supportsDeveloperRole: false, maxTokensField: "max_tokens", supportsStore: false },
    }],
  });
  await modelRuntime.setRuntimeApiKey(provider, key);
  const model = modelRuntime.getModel(provider, config.model);
  if (!model) throw new UserError("无法加载指定的主模型，请检查 model.json。");

  const sessionManager = conversationId === null
    ? SessionManager.inMemory(cwd)
    : SessionManager.open(join(sessionDir, conversationId + ".jsonl"), sessionDir, cwd);
  const settingsManager = SettingsManager.inMemory({
    compaction: conversationId === null ? {enabled:false} : budget ? {
      // Let Pi reach session_before_compact even when a single long draft
      // fills its retained tail. The hook chooses the real whole-turn cut
      // from the authorized history with the profile's retention budget.
      enabled:true, reserveTokens:budget.reserveTokens, keepRecentTokens:input ? 1 : budget.keepRecentTokens,
    } : undefined,
    cacheWarming: "off", retry: { enabled: false, provider: { maxRetries: 0 } },
  });
  const projection = createStudyContext(sessionManager, input, study,
    async (instructions,prompt,signal) => {
      // Pi's branch summarizer allows replacing the coding instructions entirely.
      // Supply only the authorized public projection, not the original Pi branch.
      const now = Date.now();
      const result = await generateBranchSummary([{
        type:"message", id:"handover", parentId:null, timestamp:new Date(now).toISOString(),
        message:{role:"user",content:prompt,timestamp:now},
      }], {
        model, apiKey:key, signal, replaceInstructions:true, customInstructions:instructions,
        retry:{enabled:false,maxRetries:0,baseDelayMs:0}, reserveTokens:0,
      });
      signal.throwIfAborted();
      if (result.error || !result.summary) throw new UserError(modelFailure(result.error));
      return result.summary;
    },
    budget?.keepRecentTokens ?? settingsManager.getCompactionKeepRecentTokens(model),
    [memory || (recall && "本轮未找到可引用的历史记忆。"),sourceContext].filter(Boolean).join("\n"));
  if (conversationId !== null && tools.some(tool => tool.name === "view_pdf_page")) {
    const append = sessionManager.appendMessage.bind(sessionManager);
    sessionManager.appendMessage = message => {
      if (message.role !== "toolResult" || message.toolName !== "view_pdf_page") return append(message);
      // Pi rebuilds live messages from the stored branch. Persist page coordinates
      // only, while keeping this turn's image under the entry ID until disposal.
      const id = append({ ...message, content: message.content.filter(block => block.type !== "image") });
      projection.retainImage(id, message);
      return id;
    };
  }
  const resourceLoader = new DefaultResourceLoader({
    cwd, agentDir, settingsManager, noExtensions: true, noContextFiles: true,
    noPromptTemplates: true, noSkills: true, noThemes: true, appendSystemPrompt: [],
    systemPrompt: "Parallax",
    // Replace Pi's coding prompt and its machine-local cwd section.
    // Only host-assembled extensions run here. Project Skills are text, never auto-loaded JS.
    extensionFactories: [pi => {
      for (const tool of tools) pi.registerTool(tool);
      pi.on("before_agent_start", () => ({ systemPrompt }));
      if (conversationId !== null) {
        pi.on("session_before_compact", event=>projection.nativeCompact(event.reason,event.signal));
        pi.on("before_provider_request", ({payload})=>{
          const body = payload as {max_tokens?:number;max_completion_tokens?:number;
            tools?:{name?:string;function?:{name:string}}[]};
          projection.updateStats({maxOutput:body.max_tokens ?? body.max_completion_tokens});
          if (input?.hasLibrary && !input.hasLibrary() && Array.isArray(body.tools)) {
            return { ...body, tools:body.tools.filter(t=>!libraryOnly.has(t.function?.name ?? t.name ?? "")) };
          }
        });
      }
    }],
  });
  await resourceLoader.reload();
  const { session } = await createAgentSession({
    cwd, agentDir, settingsManager, modelRuntime, model, resourceLoader, sessionManager,
    thinkingLevel: "off",
    tools: tools.map(tool => tool.name), noTools: "builtin",
  });
  if (conversationId !== null) {
    // Pi catches errors in extension "context" handlers and can resume with
    // unfiltered messages. Guard the final transform itself: fail closed.
    const transform = session.agent.transformContext;
    session.agent.transformContext = async (messages,signal) => {
      const actual = transform ? await transform(messages,signal) : messages;
      return projection.project(actual,signal);
    };
    session.subscribe(event=>{
      if(event.type !== "message_end" || event.message.role !== "assistant") return;
      const {usage,stopReason} = event.message;
      const total = usage.input + usage.cacheRead + usage.cacheWrite;
      projection.updateStats({stopReason, inputTokens:total || undefined,outputTokens:usage.output || undefined});
    });
  }
  return session;
}

// Deliberately allowlist the public evidence. Never forward the classroom turn or its messages.
export async function assessAnswer(dataDir: string, request: AssessmentRequest, answer: Turn, signal: AbortSignal,teacherHints:TeacherHint[]=[]) {
  const { goal, task, hints } = request;
  if (!goal.trim()) throw new UserError("请指定要评估的能力和目标。");
  const evidence = { goal, task, hints, teacherHints, ability:request.ability ?? "explain", answer: answer.text, turnId: answer.turnId };
  const report = await isolatedReview(dataDir, assessmentPrompt, JSON.stringify(evidence), signal);
  return { conversationId: answer.conversationId, turnId: answer.turnId, report };
}

export async function isolatedReview(dataDir:string, system:string, prompt:string, signal:AbortSignal) {
  const session = await openPi(dataDir, null, system, []);
  let last:{stopReason:string;errorMessage?:string}|undefined;
  session.subscribe(event=>{
    if(event.type==="message_end" && event.message.role==="assistant") last=event.message;
  });
  const abort = () => { void session.abort(); };
  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", abort, { once: true });
    await session.prompt(prompt, { expandPromptTemplates: false });
    const report = session.getLastAssistantText();
    if (last?.stopReason === "length") {
      throw new UserError("独立核查达到模型输出上限，未获得完整结果。");
    }
    if (last?.stopReason !== "stop" || !report?.trim()) {
      throw new UserError(modelFailure(last?.errorMessage));
    }
    return report;
  } finally {
    signal.removeEventListener("abort", abort);
    session.dispose();
  }
}
