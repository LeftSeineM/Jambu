#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { doctor, liveVerifyBomParts } from "./eda/lceda-bridge.js";
import { buildRealEprj3Project } from "./eda/eprj3-compiler.js";
import { validateAndNormalizeSpec } from "./spec/validator.js";
import { wishToSpec } from "./wish/wish-to-spec.js";
import { compileBlockGraph } from "./solver/graph-compiler.js";
import { generateEnclosureStls } from "./enclosure/stl-generator.js";
import { generateFirmware } from "./firmware/firmware-generator.js";
import { generateSliceReportHtml } from "./report/html-report.js";
import { launchJlcOrder, launchBambuPrint } from "./launch/one-stop.js";

function parseArgs(argv) {
  const cmd = argv[2] || "help";
  const positional = [];
  const opts = {};
  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        opts[k] = true;
      } else {
        opts[k] = next;
        i++;
      }
    } else {
      positional.push(a);
    }
  }
  return { cmd, positional, opts };
}

function runSlicePipeline(rawSpec, outDir, opts = {}) {
  const v = validateAndNormalizeSpec(rawSpec);
  if (!v.ok) {
    console.error("[Jambu] Spec 校验失败:\n - " + v.errors.join("\n - "));
    process.exit(1);
  }
  const spec = v.spec;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "jambu.spec.json"), JSON.stringify(spec, null, 2), "utf-8");

  console.log(`[Jambu] 1/6 通用积木图谱编译与约束求解: ${spec.name} ...`);
  const solved = compileBlockGraph(spec);
  fs.writeFileSync(path.join(outDir, "solved-design.json"), JSON.stringify(solved, null, 2), "utf-8");

  console.log(`[Jambu] 2/6 通过嘉立创EDA CLI 实时核验立创基础库 BOM (${solved.bom.length} 种料) ...`);
  const liveBom = liveVerifyBomParts(solved);
  fs.writeFileSync(path.join(outDir, "bom-audit.json"), JSON.stringify(liveBom, null, 2), "utf-8");

  console.log(`[Jambu] 3/6 生成同源拓竹 3D 打印外壳 STL ...`);
  const enclosure = generateEnclosureStls(solved, spec.enclosure || {}, path.join(outDir, "enclosure"));

  console.log(`[Jambu] 4/6 生成同源固件 (${solved.nativeUsbHid ? "ESP32-S3 Native USB HID 宏键盘" : solved.hasMcu ? "ESP32-C3 Arduino" : "纯硬件免固件"}) ...`);
  const firmware = generateFirmware(solved, path.join(outDir, "firmware"));

  let edaBuild;
  if (opts["skip-eda"]) {
    edaBuild = {
      ok: liveBom.verified,
      summary: "已跳过 .eprj3 构建 (--skip-eda)",
      projectDir: path.join(outDir, "eprj3"),
      screenshots: [],
      manufactureFiles: [],
      healLog: [],
      stepsLog: []
    };
  } else {
    console.log(`[Jambu] 5/6 驱动嘉立创EDA CLI 构建真实 .eprj3 + M2孔 + 自动布线 + 铺铜 + 自愈DRC + 制造包导出 ...`);
    edaBuild = buildRealEprj3Project(solved, outDir);
    fs.writeFileSync(path.join(outDir, "eda-build.json"), JSON.stringify(edaBuild, null, 2), "utf-8");
  }

  console.log(`[Jambu] 6/6 生成单文件交互式硬件切片报告 ...`);
  const reportPath = generateSliceReportHtml(
    solved,
    liveBom,
    enclosure,
    edaBuild,
    path.join(outDir, "jambu-slice-report.html")
  );

  return {
    ok: true,
    specId: solved.specId,
    blocksUsed: solved.blocksUsed,
    autoInjected: solved.autoInjected,
    constraintsPassed: solved.allConstraintsPassed,
    bomStats: solved.bomStats,
    liveBomVerified: liveBom.verified,
    firmwareMode: firmware.mode,
    firmwareFiles: firmware.files,
    edaBuildOk: edaBuild.ok,
    edaSummary: edaBuild.summary,
    drcViolations: edaBuild.drcResult?.violationCount ?? null,
    healCount: (edaBuild.healLog || []).length,
    manufactureFiles: (edaBuild.manufactureFiles || []).map((f) => `${f.name} (${f.bytes}B)`),
    screenshots: edaBuild.screenshots || [],
    enclosureFiles: enclosure.files.map((f) => f.path),
    reportPath
  };
}

async function main() {
  const { cmd, positional, opts } = parseArgs(process.argv);

  if (cmd === "doctor") {
    const res = doctor();
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 1);
  }

  if (cmd === "wish") {
    const wishText = opts.text || positional.join(" ").trim();
    if (!wishText) {
      console.error('Usage: jambu wish "我想做一个 60x60mm 带 8 颗白光 LED 的桌面触摸夜灯" [--out dist/my-wish] [--offline] [--skip-eda]');
      process.exit(1);
    }
    console.log(`[Jambu] 0/5 解析自然语言许愿 -> jambu.spec.json ...`);
    const wishRes = await wishToSpec(wishText, {
      offline: Boolean(opts.offline),
      model: opts.model,
      baseUrl: opts["base-url"],
      apiKey: opts["api-key"]
    });
    if (!wishRes.ok) {
      console.error("[Jambu] Wish -> Spec 校验失败:", wishRes.errors);
      process.exit(1);
    }
    const outDir = opts.out || path.join("cases", wishRes.spec.id, "dist");
    console.log(`[Jambu] Spec 已生成 (${wishRes.provider} / ${wishRes.model}) -> ${outDir}`);
    const summary = runSlicePipeline(wishRes.spec, outDir, opts);
    console.log(JSON.stringify({ wishProvider: wishRes.provider, wishModel: wishRes.model, ...summary }, null, 2));
    return;
  }

  if (cmd === "slice") {
    const specPath = opts.spec;
    const outDir = opts.out || "dist";
    if (!specPath || !fs.existsSync(specPath)) {
      console.error("Usage: jambu slice --spec <jambu.spec.json> --out <dir> [--skip-eda]");
      process.exit(1);
    }
    const rawSpec = JSON.parse(fs.readFileSync(specPath, "utf-8"));
    const summary = runSlicePipeline(rawSpec, outDir, opts);
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (cmd === "order") {
    const caseDir = opts.dir || path.join("cases", opts.case || "case3-macropad-4key", "dist");
    const res = launchJlcOrder(path.resolve(caseDir), opts);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === "print") {
    const caseDir = opts.dir || path.join("cases", opts.case || "case3-macropad-4key", "dist");
    const res = launchBambuPrint(path.resolve(caseDir), opts);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  console.log(
    "Jambu Hardware Slicer CLI\n" +
      "  jambu doctor\n" +
      '  jambu wish "<自然语言愿望>" [--out <dir>] [--offline] [--skip-eda]\n' +
      "  jambu slice --spec <jambu.spec.json> --out <dir> [--skip-eda]\n" +
      "  jambu order --case <case3-macropad-4key> [--color 嘉立创紫色] [--mode assistant|eda]\n" +
      "  jambu print --case <case3-macropad-4key>"
  );
}

main().catch((err) => {
  console.error("[Jambu] Fatal:", err.message || err);
  process.exit(1);
});
