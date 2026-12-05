#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { doctor, liveVerifyBomParts } from "./eda/lceda-bridge.js";
import { buildRealEprj3Project } from "./eda/eprj3-compiler.js";
import { solveTouchNightlight } from "./solver/nightlight-solver.js";
import { generateEnclosureStls } from "./enclosure/stl-generator.js";
import { generateSliceReportHtml } from "./report/html-report.js";

function parseArgs(argv) {
  const cmd = argv[2] || "help";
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
    }
  }
  return { cmd, opts };
}

function main() {
  const { cmd, opts } = parseArgs(process.argv);

  if (cmd === "doctor") {
    const res = doctor();
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 1);
  }

  if (cmd === "slice") {
    const specPath = opts.spec;
    const outDir = opts.out || "dist";
    if (!specPath || !fs.existsSync(specPath)) {
      console.error("Usage: jambu slice --spec <jambu.spec.json> --out <dir>");
      process.exit(1);
    }

    const spec = JSON.parse(fs.readFileSync(specPath, "utf-8"));
    fs.mkdirSync(outDir, { recursive: true });

    console.log(`[Jambu] 1/4 电气与机械约束求解: ${spec.name} ...`);
    const solved = solveTouchNightlight(spec);
    fs.writeFileSync(path.join(outDir, "solved-design.json"), JSON.stringify(solved, null, 2), "utf-8");

    console.log(`[Jambu] 2/4 通过嘉立创EDA CLI 实时核验立创基础库 BOM (${solved.bom.length} 种料) ...`);
    const liveBom = liveVerifyBomParts(solved);
    fs.writeFileSync(path.join(outDir, "bom-audit.json"), JSON.stringify(liveBom, null, 2), "utf-8");

    console.log(`[Jambu] 3/5 生成同源拓竹 3D 打印外壳 STL ...`);
    const enclosure = generateEnclosureStls(solved, spec.enclosure || {}, path.join(outDir, "enclosure"));

    let edaBuild;
    if (opts["skip-eda"]) {
      edaBuild = {
        ok: liveBom.verified,
        summary: "已跳过 .eprj3 构建 (--skip-eda)",
        projectDir: path.join(outDir, "eprj3"),
        screenshots: [],
        stepsLog: []
      };
    } else {
      console.log(`[Jambu] 4/5 驱动嘉立创EDA 4.1.126 CLI 构建真实 .eprj3 + 自动布线 + 铺铜 + DRC + 截图 ...`);
      edaBuild = buildRealEprj3Project(solved, outDir);
      fs.writeFileSync(path.join(outDir, "eda-build.json"), JSON.stringify(edaBuild, null, 2), "utf-8");
    }

    console.log(`[Jambu] 5/5 生成单文件交互式硬件切片报告 ...`);
    const reportPath = generateSliceReportHtml(
      solved,
      liveBom,
      enclosure,
      edaBuild,
      path.join(outDir, "jambu-slice-report.html")
    );

    console.log(
      JSON.stringify(
        {
          ok: true,
          specId: solved.specId,
          constraintsPassed: solved.allConstraintsPassed,
          bomStats: solved.bomStats,
          liveBomVerified: liveBom.verified,
          edaBuildOk: edaBuild.ok,
          edaSummary: edaBuild.summary,
          screenshots: edaBuild.screenshots || [],
          enclosureFiles: enclosure.files.map((f) => f.path),
          reportPath
        },
        null,
        2
      )
    );
    return;
  }

  console.log("Jambu Hardware Slicer CLI\n  jambu doctor\n  jambu slice --spec <spec.json> --out <dir>");
}

main();
