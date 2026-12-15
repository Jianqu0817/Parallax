import type { Activity, ComposeGuidance, Guidance, Help, LearningInput } from "../contracts/v0.ts";
import { dialectica } from "./dialectica.ts";
import { teachingCards, type Difficulty } from "./cards.ts";
export { routePrompt, suggestRoute } from "./route.ts";

type Move = Guidance["firstMove"];
type Input = Readonly<LearningInput>;

const evidence = "教学先信任自述，允许跳过；正式掌握须有可定位的学生作答证据。";
const depth = [
  "只倾听，需要回应时简短确认，不抢答。",
  "只澄清目标或核对表述，不给方案。",
  "最多追问一个关键条件，留出回答空间，不给提示或结论。",
  "最多给一条足以继续的线索就停，不给完整答案。",
  "可共同推演，不代做整项任务。",
  "只代为完成明确委托的部分，不扩大操作权限。",
] as const;

const activities = {
  auto: "依当前对话选教学方式，不预设误解。",
  lesson: "只补当前目标缺的先备知识，能迁移就回原任务。学生要跳过就继续，急需补课只建议最短分支，改主线须先同意。",
  read: "仅回应本次请求，随后恢复静读。",
  discuss: "平等交流，不附测验或推进课程。",
  diagnose: "先另标复述，再聚焦首个可疑前提及其适用范围。误解暂记待核，用可区分的条件检验，不将一次表述定性为能力缺失。",
  socratic: "一次只问一个关键关系，等学生回答。",
  teach_back: "听学生反讲，仅在缺环处追问，不替讲。",
  debate: "按主张的最强版本审查，依据原文与反例辨析。",
  experiment: "围绕预测与对照，区分实验条件、观察和解释，不虚构运行结果。",
  practice: "未作答时只给任务，作答后依实际表现和提示约定反馈。",
  research: "区分猜想、前人证据与待验问题。仅切换科研模式不启动检索；受托查证时按任务和实际权限使用可用工具，缺少来源就说明缺口。",
  custom: "理解用户层的教学偏好，按用户要求调整详略和停止位置，不改变帮助上限、委托范围或权限。",
} satisfies Record<Activity, string>;

function limit(input: Input, opening: boolean): Help {
  const { action, intent, activity, helpCeiling = 5 } = input;
  let max: Help = action === "delegate" ? 5 : 4;
  if (opening) max = 2;
  else if (action === "ask" && intent === "explore") {
    if (activity === "practice") max = 3;
    if (activity === "socratic" || activity === "teach_back") max = 2;
  }
  return helpCeiling < max ? helpCeiling : max;
}

function first(input: Input, ceiling: Help, opening: boolean, review: boolean): Move {
  if (ceiling === 0) return "listen";
  if (ceiling === 1) return "clarify";
  if (ceiling === 5) return "deliver";
  if (review) return input.ownReasoning === "shared" ? "challenge" : "clarify";
  if (ceiling === 2) return opening ? "listen" : "clarify";
  if (ceiling === 3) return "collaborate"; // v0 无 hint，实际只给一条线索
  if (input.action === "delegate") return "collaborate";
  if (input.intent === "direct") return "answer";
  if (input.intent === "explore") return "collaborate";
  return "clarify";
}

// 活动提供建议，不覆盖本轮明确请求，也不给低上限追加更深的任务。
function focus(input: Input, ceiling: Help): string {
  const { activity, action, intent } = input;
  if (activity === "read") return activities.read;
  if (activity === "custom") return activities.custom;
  if (ceiling < 2) return "";
  const explicit = action !== "ask" || intent === "direct" || intent === "review";
  if (activity === "socratic" || activity === "teach_back") {
    return explicit ? "" : activities[activity];
  }
  if (ceiling === 2) return "";
  if (activity === "practice" && explicit) return "";
  if (action !== "delegate" && intent === "direct") return "";
  if (ceiling === 3 && activity !== "practice") return "";
  return activities[activity];
}

export const composeGuidance: ComposeGuidance = (input) => {
  const { action, intent, ownReasoning } = input;
  if (action === "observe") {
    return { respond: false, ceiling: 0, firstMove: "silent", instruction: "" };
  }

  const shared = ownReasoning === "shared";
  const opening = intent === "explore" && !shared;
  const review = intent === "review" || (action === "compare" && shared && intent !== "direct");
  const ceiling = limit(input, opening);
  const firstMove = first(input, ceiling, opening, review);
  const parts: string[] = [depth[ceiling]];

  if (ceiling > 0) {
    parts.push("若用户限定篇幅或形式，严格按所要求的句数、格式和停止位置作答，给足即停。");
    if (intent === "explore" && ceiling === 1) {
      parts.push("先听学生说完，只核对自己是否听懂，暂不评价；等学生允许再评。");
    } else if (opening) {
      parts.push("先听学生自己的猜想，不预设动机。");
    } else if (review) {
      parts.push("若学生还没提出可辨析的观点，且不清楚要核对什么，才请他说明，不代拟立场。可辨析的命题也可以是问句，不代表学生赞同它。", dialectica(ceiling));
    } else if (action === "compare" && ceiling >= 4) {
      parts.push("直接比较材料，按原文核对条件、口径与不可比处，不虚构学生立场。");
    } else if (firstMove === "answer") {
      parts.push("直接回答当前问题，不反问、不附测验。");
    } else if (intent === "unspecified" && action === "ask") {
      parts.push("按当前对话判断意图，仅在确有歧义时澄清。");
      if (ceiling >= 4) {
        parts.push("查概念或出处就直答。探索新想法时，未表达思路先听、最多追问一个条件（L2）；已有思路就沿用，要求审查时再对照证据。");
      }
    }

    if (shared && (review || intent === "explore")) parts.push("沿用已表达的思路，不要求重讲。");
    parts.push(focus(input, ceiling));
  }
  parts.push(evidence);
  return { respond: true, ceiling, firstMove, instruction: parts.join("") };
};

// The goal, task and preferences remain user data; the host must not append
// them to the system instruction or carry them into independent assessment.
export function composeLesson(input: Input, context: {
  goal: string; task: string; returnTo?: string;
  intervention?: "quiet" | "on_demand" | "guide";
  difficulties?: readonly Difficulty[];
}) {
  const guidance = composeGuidance(input);
  const quiet = context.intervention === "quiet";
  const cards = quiet || context.intervention === "on_demand" ? [] :
    teachingCards(input, guidance, context.difficulties ?? []);
  const instruction = [
    guidance.instruction,
    quiet && guidance.respond && input.activity !== "read" ? "只处理本次请求，随后恢复静默。" : "",
    ...cards.map(card => card.instruction),
  ].join("");
  const { goal, task, returnTo } = context;
  return {
    ...guidance, instruction, cards,
    context: guidance.respond ? { goal, task, returnTo, preference: input.customInstruction } : undefined,
  };
}
