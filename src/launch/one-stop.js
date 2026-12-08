import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { findLcedaCli } from "../eda/lceda-bridge.js";

const JLC_ASSISTANT_CANDIDATES = [
  process.env.JLC_ASSISTANT_EXE,
  "D:\\Software\\JLC\\jlc-assistant\\jlc-assistant.exe",
  "D:\\Software\\JLC\\jlc-assistant.exe"
].filter(Boolean);

const BAMBU_STUDIO_CANDIDATES = [
  process.env.BAMBU_STUDIO_EXE,
  "D:\\Software\\Bambu Studio\\bambu-studio.exe"
].filter(Boolean);

function findFirst(list) {
  return list.find((p) => p && fs.existsSync(p)) || null;
}

/**
 * Generates a standardized, error-proof JLCPCB PCB + SMT order preset & checklist
 * so users never accidentally trigger panelization or wrong quantities.
 */
export function writeOrderPreset(caseDistDir, overrides = {}) {
  const solvedPath = path.join(caseDistDir, "solved-design.json");
  const mfgDir = path.join(caseDistDir, "manufacture");
  fs.mkdirSync(mfgDir, { recursive: true });

  const solved = fs.existsSync(solvedPath) ? JSON.parse(fs.readFileSync(solvedPath, "utf-8")) : null;
  const widthCm = solved ? Number((solved.board.widthMm / 10).toFixed(2)) : 7.6;
  const heightCm = solved ? Number((solved.board.heightMm / 10).toFixed(2)) : 5.2;

  const preset = {
    project: solved?.name || path.basename(path.dirname(caseDistDir)),
    files: {
      gerber: path.join(mfgDir, "Jambu_Gerber.zip"),
      bom: path.join(mfgDir, "Jambu_BOM.xlsx"),
      cpl: path.join(mfgDir, "Jambu_CPL.xlsx")
    },
    pcb: {
      substrate: "FR-4",
      layers: solved?.board?.layers || 2,
      sizeCm: `${widthCm} x ${heightCm}`,
      quantity: overrides.pcbQty || 5,
      deliveryMode: "单片（严禁AI拼板）",
      thicknessMm: solved?.board?.thicknessMm || 1.6,
      copperOz: 1,
      solderMaskColor: overrides.color || "嘉立创紫色",
      silkscreenColor: "白色",
      surfaceFinish: overrides.finish || "无铅OSP（免费）",
      viaCovering: "过孔盖油",
      minHoleMm: "0.3mm(免费)",
      confirmProductionFile: "不需要",
      qualityCompensation: "按标准合同常规处理（免费）",
      boardMarking: "加嘉立创客编或时间周期+序列号（免费）"
    },
    smt: {
      enabled: true,
      type: "经济型SMT",
      side: "顶层单面",
      quantity: overrides.smtQty || 2,
      stencil: "不需要"
    },
    shipping: {
      confirmOrderMode: "手动确认订单",
      courier: "顺丰电商标快（包邮）",
      note: "收货地址、联系方式与最终付款由用户本人确认"
    }
  };

  const jsonPath = path.join(mfgDir, "ORDER-PRESET.json");
  const txtPath = path.join(mfgDir, "ORDER-CHECKLIST.txt");
  fs.writeFileSync(jsonPath, JSON.stringify(preset, null, 2), "utf-8");

  const lines = [
    `=== Jambu 嘉立创一键下单核对单 (${preset.project}) ===`,
    "",
    "[1. 待上传制造文件]",
    `  - Gerber : ${preset.files.gerber}`,
    `  - BOM    : ${preset.files.bom}`,
    `  - CPL    : ${preset.files.cpl}`,
    "",
    "[2. PCB 参数推荐配置（防踩坑）]",
    `  - 板材/层数 : ${preset.pcb.substrate} / ${preset.pcb.layers} 层 / ${preset.pcb.thicknessMm}mm / ${preset.pcb.copperOz}盎司`,
    `  - 尺寸/数量 : ${preset.pcb.sizeCm} cm / ${preset.pcb.quantity} 片 / ${preset.pcb.deliveryMode}`,
    `  - 颜色/喷镀 : ${preset.pcb.solderMaskColor}（白字） / ${preset.pcb.surfaceFinish}`,
    `  - 过孔/赔付 : ${preset.pcb.viaCovering} / ${preset.pcb.qualityCompensation}`,
    `  - 确认生产稿 : ${preset.pcb.confirmProductionFile}`,
    "",
    "[3. SMT 贴片配置]",
    `  - 模式/数量 : ${preset.smt.type} / ${preset.smt.side} / 贴 ${preset.smt.quantity} 片 / 钢网: ${preset.smt.stencil}`,
    "",
    "[4. 快递与付款]",
    `  - 快递/确认 : ${preset.shipping.courier} / ${preset.shipping.confirmOrderMode}`,
    `  - 提醒      : ${preset.shipping.note}`
  ];
  fs.writeFileSync(txtPath, lines.join("\n"), "utf-8");
  return { preset, jsonPath, txtPath, mfgDir };
}

/**
 * One-stop order launcher:
 *   - Writes verified purple-PCB + SMT order preset & checklist
 *   - Opens JLC Assistant (D:\Software\JLC\jlc-assistant.exe) & manufacture folder
 *   - Optional mode="eda": invokes official LCEDA Pro `eda.pcb_ManufactureData.placePcbOrder(true)`
 */
export function launchJlcOrder(caseDistDir, opts = {}) {
  const { preset, jsonPath, txtPath, mfgDir } = writeOrderPreset(caseDistDir, {
    color: opts.color || "嘉立创紫色",
    finish: opts.finish || "无铅OSP（免费）",
    pcbQty: opts["pcb-qty"] ? Number(opts["pcb-qty"]) : 5,
    smtQty: opts["smt-qty"] ? Number(opts["smt-qty"]) : 2
  });

  const actions = [];

  if (opts.mode === "eda") {
    const cli = findLcedaCli();
    const eprjDir = path.join(caseDistDir, "eprj3");
    const eprjFile = fs.existsSync(eprjDir)
      ? fs.readdirSync(eprjDir).find((f) => f.endsWith(".eprj3"))
      : null;
    if (cli && eprjFile) {
      const fullEprj = path.join(eprjDir, eprjFile).replace(/\\/g, "/");
      const openRes = spawnSync(cli, ["open", "--path", fullEprj], { encoding: "utf-8", windowsHide: true });
      let sessId = null;
      try { sessId = JSON.parse(openRes.stdout).value?.sessionId; } catch {}
      if (sessId) {
        const fn = opts.target === "smt" ? "placeSmtComponentsOrder" : "placePcbOrder";
        spawnSync(cli, ["invoke", "--session", String(sessId), "--code", `return await eda.pcb_ManufactureData.${fn}(true);`], {
          encoding: "utf-8",
          windowsHide: true,
          timeout: 30000
        });
        actions.push(`Triggered LCEDA Pro official API: eda.pcb_ManufactureData.${fn}(true)`);
      }
    }
  } else {
    const jlcExe = findFirst(JLC_ASSISTANT_CANDIDATES);
    if (jlcExe && !opts["dry-run"]) {
      const child = spawn(jlcExe, [], { detached: true, stdio: "ignore" });
      child.unref();
      actions.push(`Launched JLC Assistant: ${jlcExe}`);
    } else if (!jlcExe) {
      actions.push("JLC Assistant not found at D:\\Software\\JLC\\jlc-assistant.exe");
    }
    if (!opts["dry-run"]) {
      const exp = spawn("explorer.exe", [mfgDir], { detached: true, stdio: "ignore" });
      exp.unref();
      actions.push(`Opened manufacture folder in Explorer: ${mfgDir}`);
    }
  }

  return { ok: true, preset, jsonPath, txtPath, actions };
}

/**
 * One-stop Bambu Studio launcher: loads ALL generated enclosure & keycap STLs onto the build plate!
 */
export function launchBambuPrint(caseDistDir, opts = {}) {
  const encDir = path.join(caseDistDir, "enclosure");
  if (!fs.existsSync(encDir)) {
    return { ok: false, error: `Enclosure directory not found: ${encDir}` };
  }
  const stls = fs
    .readdirSync(encDir)
    .filter((f) => f.endsWith(".stl"))
    .map((f) => path.join(encDir, f));

  if (stls.length === 0) {
    return { ok: false, error: `No .stl files found in ${encDir}` };
  }

  const bambuExe = findFirst(BAMBU_STUDIO_CANDIDATES);
  if (!bambuExe) {
    return { ok: false, error: "未在 D:\\Software\\Bambu Studio 找到 bambu-studio.exe", stls };
  }

  if (!opts["dry-run"]) {
    const child = spawn(bambuExe, stls, { detached: true, stdio: "ignore" });
    child.unref();
  }

  return {
    ok: true,
    bambuExe,
    loadedStls: stls,
    tip: "顶盖请翻转 180°（正面朝下）平放，底壳与 4 颗键帽直接平放，0.20mm Standard 免支撑切片打印！"
  };
}
