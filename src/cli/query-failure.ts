import { queryEvidence, type Evidence } from "../workflows/query-evidence.js";
import { z } from "zod";

export const queryFailure = z.strictObject({
  status: z.literal("failed"), evidence: queryEvidence.extend({ outcome: z.literal("incomplete"), listComplete: z.literal(false) }).optional(),
  stage: z.enum(["查詢授權", "啟動查詢", "接收查詢結果", "啟動專用視窗", "登入及導覽", "等待查詢表單", "申請類別", "申請進度", "查詢欄位", "支援日期",
    "送出查詢", "讀取結果", "瀏覽明細", "本機同步"]),
  reason: z.enum(["未取得核准", "查詢程序未啟動", "查詢程序中斷", "回覆格式不符", "專用視窗仍在使用", "等待逾時", "符合多個控制項", "頁面已有查詢結果", "日期核對失敗", "登入失效", "機構資料與本機紀錄不符", "操作未完成"]),
});

export function describeQueryFailure(step: string, error: unknown, evidence?: Evidence): z.infer<typeof queryFailure> {
  const stage = step === "等待案件查詢表單" ? "等待查詢表單" :
    step.includes("申請類別") ? "申請類別" :
    /^(選取「未送審|選取「其他狀態|設定進度)/.test(step) ? "申請進度" :
    step.startsWith("設定查詢欄位") ? "查詢欄位" :
    /^(支援起日|支援迄日|核對支援起訖)/.test(step) ? "支援日期" :
    step.startsWith("按下查詢") ? "送出查詢" :
    /^(等待平台查詢|辨識查詢結果|讀取結果|核對查無)/.test(step) ? "讀取結果" :
    step.startsWith("瀏覽案件") ? "瀏覽明細" :
    step.startsWith("同步本機") ? "本機同步" : "登入及導覽";
  const message = error instanceof Error ? error.message : "";
  const reason = error instanceof Error && error.name === "TimeoutError" ? "等待逾時" :
    message.includes("strict mode violation") ? "符合多個控制項" :
    message === "institution_conflict" ? "機構資料與本機紀錄不符" :
    message === "fresh_query_form_required" ? "頁面已有查詢結果" :
    message === "date_selection_mismatch" ? "日期核對失敗" :
    message === "portal_login_required" ? "登入失效" : "操作未完成";
  return { status: "failed", stage, reason, ...(evidence && { evidence: { ...evidence, outcome: "incomplete" as const, listComplete: false as const } }) };
}
