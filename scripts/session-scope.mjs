import { createHash } from "node:crypto";
import { readFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";

// Called after payloadHash has checked ownership, file types and permissions.
export function inventory(root) {
  const files = {};
  const dependencies = createHash("sha256");
  for (const name of readdirSync(root, { recursive: true }).sort()) {
    if (name === "shared-session-activation.json") continue;
    const path = join(root, name);
    const stat = lstatSync(path);
    const digest = createHash("sha256").update(JSON.stringify([stat.mode, stat.isFile()]));
    if (stat.isFile()) digest.update(readFileSync(path));
    const value = digest.digest("hex");
    if (name === "node_modules" || name.startsWith("node_modules/"))
      dependencies.update(JSON.stringify([name, value]));
    else Object.defineProperty(files, name, { value, enumerable: true });
  }
  return { ...files, "node_modules": dependencies.digest("hex") };
}

export function compareScope(base, current, approvedText = {}) {
  const changes = {};
  for (const path of new Set([...Object.keys(base), ...Object.keys(current)])) {
    if (base[path] === current[path]) continue;
    const group = /^skills\/(register|change|cancel|case-query)\/SKILL\.md$|^skills\/(register\/)?references(?:\/[\w-]+\.md)?$/.test(path)
      && current[path] && Array.isArray(approvedText[path]) && approvedText[path].includes(current[path]) ? "沿用指引" :
      path.startsWith("skills/") ? "指引差異待核對" :
      path.startsWith("dist/shared/") ? "共用通訊與操作" :
      path.startsWith("dist/browser/") ? "瀏覽器隔離" :
      /^dist\/(cli|mcp|records|workflows)\//.test(path) ? "業務與授權影響待核對" :
      path === "shared-session-build.json" ? "建置綁定" : "封裝或未知差異";
    (changes[group] ??= []).push(path);
  }
  return changes;
}
