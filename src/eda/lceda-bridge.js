import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DEFAULT_CLI_CANDIDATES = [
  process.env.LCEDA_PRO_CLI,
  "D:\\Software\\LCEDA-Pro\\lceda-pro.exe",
  "lceda-pro"
].filter(Boolean);

export function findLcedaCli() {
  for (const c of DEFAULT_CLI_CANDIDATES) {
    if (c === "lceda-pro" || fs.existsSync(c)) return c;
  }
  return null;
}

export function runLcedaCli(args, timeoutMs = 60000) {
  const bin = findLcedaCli();
  if (!bin) {
    return { ok: false, error: { code: "CLI_NOT_FOUND", message: "未找到 lceda-pro.exe，请安装嘉立创EDA专业版或设置 LCEDA_PRO_CLI" } };
  }
  const r = spawnSync(bin, args, {
    encoding: "utf-8",
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 20 * 1024 * 1024
  });
  if (r.error) {
    return { ok: false, error: { code: "SPAWN_ERROR", message: r.error.message } };
  }
  const raw = (r.stdout || "").trim();
  if (!raw) {
    return { ok: false, error: { code: "EMPTY_STDOUT", message: (r.stderr || "").trim() || `Exit code ${r.status}` } };
  }
  try {
    return JSON.parse(raw);
  } catch {
    return { ok: true, raw };
  }
}

export function doctor() {
  const bin = findLcedaCli();
  const doc = runLcedaCli(["doctor"]);
  const sessions = doc.ok && doc.value?.connected ? runLcedaCli(["session", "list"]) : { ok: false, value: [] };
  return {
    bin,
    ...doc,
    sessions: sessions.ok ? sessions.value : []
  };
}

export function getActiveSessionId() {
  const res = runLcedaCli(["session", "list"]);
  if (!res.ok || !Array.isArray(res.value) || res.value.length === 0) return null;
  const alive = res.value.find((s) => s.status === "alive");
  return alive ? alive.sessionId : null;
}

export function invokeInSession(sessionId, code, argsObj = undefined, timeoutMs = 60000) {
  const cliArgs = ["invoke", "--session", String(sessionId), "--code", code, "--timeout", String(timeoutMs)];
  if (argsObj !== undefined) {
    cliArgs.push("--args", JSON.stringify(argsObj));
  }
  return runLcedaCli(cliArgs, timeoutMs + 5000);
}

/**
 * Live-verify every LCSC C-ID in the solved BOM against the running LCEDA Pro client.
 * Returns real JLCPCB Basic/Extended classification, symbol/footprint/3D UUIDs, and datasheet URLs.
 */
export function liveVerifyBomParts(solved) {
  const sessionId = getActiveSessionId();
  if (!sessionId) {
    return { verified: false, reason: "未检测到运行中的嘉立创EDA专业版会话，已使用本地校验目录" };
  }
  const lcscIds = solved.bom.map((b) => b.lcsc);
  const code = `
    const ids = __CLI__.args.ids;
    const devices = await eda.lib_Device.getByLcscIds(ids);
    return (devices || []).map(d => {
      const op = d.otherProperty || {};
      return {
        lcsc: op["Supplier Part"] || "",
        name: d.name || "",
        jlcpcbClass: op["JLCPCB Part Class"] || "Unknown",
        footprint: op["Supplier Footprint"] || "",
        manufacturer: op["Manufacturer"] || "",
        datasheet: op["Datasheet"] || "",
        deviceUuid: d.uuid || "",
        libraryUuid: d.libraryUuid || "",
        symbolUuid: d.symbolUuid || "",
        footprintUuid: d.footprintUuid || "",
        model3DUuid: d.model3DUuid || "",
        imageUrl: d.imageUuid || ""
      };
    });
  `;
  const res = invokeInSession(sessionId, code, { ids: lcscIds }, 30000);
  if (!res.ok || !Array.isArray(res.value)) {
    return { verified: false, reason: res.error?.message || "CLI 查询失败" };
  }
  const byId = new Map(res.value.map((d) => [d.lcsc, d]));
  const enrichedBom = solved.bom.map((row) => {
    const live = byId.get(row.lcsc);
    return live ? { ...row, ...live, liveVerified: true } : { ...row, liveVerified: false };
  });
  const basicUnique = enrichedBom.filter((b) => b.jlcpcbClass === "Basic Part").length;
  return {
    verified: true,
    sessionId,
    durationMs: res.durationMs,
    matchedCount: res.value.length,
    totalUnique: lcscIds.length,
    basicUnique,
    extendedUnique: enrichedBom.length - basicUnique,
    enrichedBom
  };
}
