#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { wishToSpec } from "../src/wish/wish-to-spec.js";
import { compileBlockGraph } from "../src/solver/graph-compiler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prompts = JSON.parse(fs.readFileSync(path.join(__dirname, "prompts.json"), "utf-8"));

function parseArgs(argv) {
  const opts = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) opts[k] = true;
      else { opts[k] = next; i++; }
    }
  }
  return opts;
}

async function evalModel(modelCfg) {
  const rows = [];
  for (const item of prompts) {
    const t0 = Date.now();
    try {
      const w = await wishToSpec(item.wish, modelCfg);
      const elapsed = Date.now() - t0;
      if (!w.ok || !w.spec) {
        rows.push({ id: item.id, validJson: true, schemaOk: false, solveOk: false, blockRecall: 0, basicRatio: 0, ms: elapsed, error: (w.errors || []).join("; ") });
        continue;
      }
      const solved = compileBlockGraph(w.spec);
      const used = new Set(solved.blocksUsed);
      const hit = item.expectBlocks.filter((b) => used.has(b)).length;
      const recall = Number(((hit / item.expectBlocks.length) * 100).toFixed(1));
      rows.push({
        id: item.id,
        validJson: true,
        schemaOk: true,
        solveOk: solved.allConstraintsPassed,
        blockRecall: recall,
        basicRatio: solved.bomStats.basicQtyRatioPct,
        autoInjected: solved.autoInjected.length,
        ms: elapsed,
        tokens: w.usage?.total_tokens || 0
      });
    } catch (err) {
      rows.push({ id: item.id, validJson: false, schemaOk: false, solveOk: false, blockRecall: 0, basicRatio: 0, ms: Date.now() - t0, error: err.message });
    }
  }

  const n = rows.length || 1;
  const pct = (fn) => Number(((rows.filter(fn).length / n) * 100).toFixed(1));
  const avg = (fn) => Number((rows.reduce((s, r) => s + fn(r), 0) / n).toFixed(1));

  return {
    label: modelCfg.label,
    model: modelCfg.model || "local-rules",
    cases: n,
    schemaPassPct: pct((r) => r.schemaOk),
    solvePassPct: pct((r) => r.solveOk),
    avgBlockRecallPct: avg((r) => r.blockRecall),
    avgBasicPartPct: avg((r) => r.basicRatio),
    avgLatencyMs: avg((r) => r.ms),
    avgTokens: avg((r) => r.tokens || 0),
    details: rows
  };
}

function toMarkdown(results) {
  const lines = [
    "# Jambu Bench — 多模型硬件许愿能力天梯评测",
    "",
    `> 测试集：\`bench/prompts.json\`（共 ${prompts.length} 道自由组合许愿题，覆盖纯硬件触摸灯、ESP32-C3 + OLED + 按键、自动 3.3V LDO 注入、Strapping 启动脚保护与基础库选型）`,
    "",
    "| 模型 / 引擎 | 用例数 | Spec 合法率 | 图谱求解通过率 | 积木召回率 | 平均立创基础库占比 | 平均耗时 (ms) | 平均 Tokens |",
    "|---|---:|---:|---:|---:|---:|---:|---:|"
  ];
  for (const r of results) {
    lines.push(
      `| **${r.label}** (\`${r.model}\`) | ${r.cases} | ${r.schemaPassPct}% | ${r.solvePassPct}% | ${r.avgBlockRecallPct}% | ${r.avgBasicPartPct}% | ${r.avgLatencyMs} | ${r.avgTokens || "-"} |`
    );
  }
  lines.push("", "_可通过 `node bench/run-bench.js --config bench/models.json` 接入任意 DeepSeek / Qwen / Gemini / Claude OpenAI-Compatible 模型一键复现评测。_");
  return lines.join("\n");
}

async function main() {
  const opts = parseArgs(process.argv);
  let targets = [{ label: "Jambu Deterministic Baseline", offline: true, model: "local-rules" }];

  if (opts.config && fs.existsSync(opts.config)) {
    const custom = JSON.parse(fs.readFileSync(opts.config, "utf-8"));
    targets = [...targets, ...custom];
  } else if (process.env.JAMBU_API_KEY || process.env.OPENAI_API_KEY) {
    targets.push({
      label: process.env.JAMBU_MODEL || "Configured LLM",
      model: process.env.JAMBU_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini",
      baseUrl: process.env.JAMBU_BASE_URL || process.env.OPENAI_BASE_URL,
      apiKey: process.env.JAMBU_API_KEY || process.env.OPENAI_API_KEY
    });
  }

  const results = [];
  for (const t of targets) {
    console.log(`[Jambu Bench] Evaluating ${t.label} (${t.model}) ...`);
    results.push(await evalModel(t));
  }

  fs.writeFileSync(path.join(__dirname, "results.json"), JSON.stringify(results, null, 2), "utf-8");
  const md = toMarkdown(results);
  fs.writeFileSync(path.join(__dirname, "LEADERBOARD.md"), md, "utf-8");
  console.log("\n" + md);
}

main().catch((err) => {
  console.error("[Jambu Bench] Error:", err);
  process.exit(1);
});
