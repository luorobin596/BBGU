import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export type RegisterLaunchGrant = { localId: string; nonce: string; input: string };

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export class RegisterLaunchRecords {
  constructor(private readonly db: DatabaseSync) {}

  begin(localId: string, input: string, expiresAt: number) {
    const nonce = randomBytes(32).toString("hex");
    // While awaiting consent, retain a fingerprint rather than the application.
    const { changes } = this.db.prepare(`
      INSERT INTO register_launches (localId, fingerprint, grantDigest, expiresAt)
      VALUES (?, ?, ?, ?) ON CONFLICT(localId) DO NOTHING
    `).run(localId, digest(input), digest(nonce), expiresAt);
    return changes === 1 ? { localId, nonce, input } : undefined;
  }

  accept(grant: RegisterLaunchGrant, now = new Date()) {
    const { changes } = this.db.prepare(`
      UPDATE register_launches SET acceptedAt=?, input=?
      WHERE localId=? AND fingerprint=? AND grantDigest=? AND expiresAt>? AND acceptedAt IS NULL
    `).run(now.toISOString(), grant.input, grant.localId, digest(grant.input), digest(grant.nonce), +now);
    return changes === 1;
  }

  revoke(localId: string) {
    this.db.prepare("UPDATE register_launches SET expiresAt=0 WHERE localId=? AND acceptedAt IS NULL").run(localId);
  }

  receipt(localId: string, input?: string) {
    const result = this.db.prepare("SELECT acceptedAt, fingerprint FROM register_launches WHERE localId=?").get(localId);
    if (!result) return { status: "not_found" as const };
    if (input !== undefined && result.fingerprint !== digest(input)) return { status: "request_mismatch" as const };
    return typeof result.acceptedAt === "string"
      ? { status: "accepted" as const, localId }
      : { status: "no_committed_result" as const, localId };
  }

  link(launchId: string, groupIndex: number, caseId: string) {
    this.db.prepare(`
      INSERT INTO register_launch_cases (launchId, groupIndex, caseId)
      VALUES ((SELECT localId FROM register_launches WHERE localId=? AND acceptedAt IS NOT NULL), ?, ?)
    `).run(launchId, groupIndex, caseId);
  }

  recordWorkflowStop(localId: string, stage?: string) {
    const step = stage === "核對預覽確認提示" ? "preview_confirmation" :
      stage === "確認已到達人工預覽" ? "preview_arrival" :
      stage?.startsWith("篩選被支援機構") ? "institution_filter" :
      /^(開啟機構搜尋選單|輸入機構名稱或代碼|核對並選取唯一機構候選)/.test(stage ?? "") ? "institution_search" :
      stage?.includes("新增被支援機構") ? "institution_add" :
      /時間輸入|輸入支援|儲存機構時段/.test(stage ?? "") ? "time_input" : "registration";
    this.recordStop(localId, step, "workflow_stopped");
  }

  recordStop(localId: string, step: "chrome_launch" | "registration" | "preview_confirmation" | "preview_arrival" |
    "institution_filter" | "institution_search" | "institution_add" | "time_input",
    code: "session_in_use" | "browser_unavailable" | "workflow_stopped") {
    this.db.prepare(`
      INSERT INTO register_launch_stops (localId, step, code)
      VALUES (?, ?, ?) ON CONFLICT(localId) DO NOTHING
    `).run(localId, step, code);
  }
}
