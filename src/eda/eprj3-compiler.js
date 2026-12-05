import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { findLcedaCli } from "./lceda-bridge.js";

const OFFICIAL_SKILL_DIR =
  process.env.EASYEDA_EPRJ3_SKILL_DIR ||
  "E:\\AAAA课程学习\\软件设计\\AAAA网站主体\\work\\lceda-refs\\easyeda-eprj3-skill";

function runNode(scriptRel, args, timeoutMs = 120000) {
  const scriptPath = path.join(OFFICIAL_SKILL_DIR, scriptRel);
  const r = spawnSync("node", [scriptPath, ...args], {
    encoding: "utf-8",
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 25 * 1024 * 1024,
    env: {
      ...process.env,
      LCEDA_PRO_CLI: findLcedaCli() || process.env.LCEDA_PRO_CLI || ""
    }
  });
  const stdout = (r.stdout || "").trim();
  const stderr = (r.stderr || "").trim();
  let parsed = null;
  try {
    // Some scripts emit JSON on the last JSON block
    const firstBrace = stdout.indexOf("{");
    if (firstBrace >= 0) parsed = JSON.parse(stdout.slice(firstBrace));
  } catch {
    parsed = null;
  }
  return {
    ok: r.status === 0 && (!parsed || parsed.ok !== false),
    status: r.status,
    parsed,
    stdout,
    stderr
  };
}

/**
 * Build Pass-1 design.json (circuit + schematic block placement + PCB mechanical placement).
 * Uses real official LCSC devices for J1 (Type-C), U1 (TTP223), Q1 (AO3400A) and
 * standard 0603/LED0603 primitives with exact LCSC C-IDs for passives/LEDs.
 */
function buildBaseDesign(solved) {
  const parts = [];
  const schPlace = {};
  const pcbPlace = {};

  // Clean modular schematic placement (Y-up, 10-mil units, generous spacing to prevent overlap)
  const powerY = 900;
  const ctrlY = 550;
  const ledY = 250;

  let powerIdx = 0;
  let ctrlIdx = 0;
  let ledIdx = 0;

  // Map component refs to pin nets
  const ledCount = solved.electrical.ledCount;
  const partPins = {
    J1: {
      A1B12: "GND",
      B1A12: "GND",
      A4B9: "VBUS_5V",
      B4A9: "VBUS_5V",
      A5: "CC1",
      B5: "CC2",
      "1": "GND",
      "2": "GND",
      "3": "GND",
      "4": "GND",
      A6: "NC",
      A7: "NC",
      B6: "NC",
      B7: "NC",
      A8: "NC",
      B8: "NC"
    },
    R1: { "1": "CC1", "2": "GND" },
    R2: { "1": "CC2", "2": "GND" },
    C1: { "1": "VBUS_5V", "2": "GND" },
    C2: { "1": "VBUS_5V", "2": "GND" },
    R3: { "1": "VBUS_5V", "2": "PWR_LED_A" },
    D_PWR: { "1": "PWR_LED_A", "2": "GND" },
    U1: {
      "1": "TOUCH_OUT",
      "2": "GND",
      "3": "TOUCH_PAD",
      "4": "GND",
      "5": "VBUS_5V",
      "6": "VBUS_5V"
    },
    C3: { "1": "VBUS_5V", "2": "GND" },
    R4: { "1": "TOUCH_OUT", "2": "MOS_GATE" },
    R5: { "1": "MOS_GATE", "2": "GND" },
    Q1: { "1": "MOS_GATE", "2": "GND", "3": "LED_K" }
  };

  for (let i = 1; i <= ledCount; i++) {
    partPins[`R_LED${i}`] = { "1": "VBUS_5V", "2": `LED${i}_A` };
    partPins[`D${i}`] = { "1": `LED${i}_A`, "2": "LED_K" };
  }

  for (const c of solved.components) {
    const pins = partPins[c.ref];
    if (!pins) continue;

    if (c.ref === "J1" || c.ref === "U1" || c.ref === "Q1") {
      parts.push({
        id: c.ref,
        ic: c.name,
        lcsc: c.lcsc,
        value: c.value,
        pins
      });
    } else if (c.ref.startsWith("R")) {
      parts.push({
        id: c.ref,
        symbol: "RES",
        footprint: "R0603",
        value: c.value,
        lcsc: c.lcsc,
        pins
      });
    } else if (c.ref.startsWith("C")) {
      parts.push({
        id: c.ref,
        symbol: "CAP",
        footprint: "C0603",
        value: c.value,
        lcsc: c.lcsc,
        pins
      });
    } else if (c.ref.startsWith("D")) {
      parts.push({
        id: c.ref,
        symbol: "LED",
        footprint: "LED0603",
        value: c.value,
        lcsc: c.lcsc,
        polarity: { "1": "+", "2": "-" },
        pins
      });
    }

    // Schematic modular grid placement
    if (c.block === "power") {
      schPlace[c.ref] = [200 + powerIdx * 220, powerY, 0];
      powerIdx++;
    } else if (c.block === "control" || c.block === "driver") {
      schPlace[c.ref] = [220 + ctrlIdx * 240, ctrlY, 0];
      ctrlIdx++;
    } else {
      const pairIdx = Math.floor(ledIdx / 2);
      const isLed = c.ref.startsWith("D");
      schPlace[c.ref] = [180 + pairIdx * 220, isLed ? ledY - 120 : ledY, 0];
      ledIdx++;
    }

    // Exact mechanical PCB placement (mil)
    pcbPlace[c.ref] = [Math.round(c.pcb.xMil), Math.round(c.pcb.yMil), c.pcb.angle];
  }

  // Add a dedicated capacitive touch pad (1-pin SMD pad) for U1.I (TOUCH_PAD)
  parts.push({
    id: "TP1",
    symbol: { name: "TOUCH_PAD_1P", designator: "TP", pitch: 20, pins: ["1:TOUCH"] },
    footprint: { name: "TOUCH_PAD_10MM", designator: "TP", pads: [[1, 0, 0, 260, 260]], outline: [-150, -150, 150, 150] },
    value: "TOUCH_PAD",
    pins: { "1": "TOUCH_PAD" }
  });
  schPlace.TP1 = [220 + ctrlIdx * 240, ctrlY, 0];
  pcbPlace.TP1 = [Math.round(solved.board.widthMil / 2), Math.round(solved.board.ringCenter.yMm * 39.37007874), 0];

  return {
    name: solved.specId,
    notes: [
      `Generated by Jambu Hardware Slicer from ${solved.specId}`,
      "Deterministic modular schematic + mechanical-locked PCB + LCEDA CLI auto-route/pour"
    ],
    board: {
      width: Math.round(solved.board.widthMil),
      height: Math.round(solved.board.heightMil),
      layers: solved.board.layers || 2
    },
    powers: {
      VBUS_5V: "up",
      GND: "down"
    },
    blocks: [
      { title: "USB-C 5V POWER", parts: solved.components.filter((c) => c.block === "power").map((c) => c.ref) },
      { title: "TTP223 TOUCH & AO3400A DRIVER", parts: [...solved.components.filter((c) => c.block === "control" || c.block === "driver").map((c) => c.ref), "TP1"] },
      { title: "LED RING ARRAY", parts: solved.components.filter((c) => c.block === "lighting").map((c) => c.ref) }
    ],
    parts,
    sch: {
      place: schPlace,
      wires: [],
      flags: []
    },
    pcb: {
      mode: "placed-only",
      place: pcbPlace,
      tracks: [],
      vias: [],
      rules: {
        clearance: 8,
        trackWidth: 10,
        edgeClearance: 12,
        minDrill: 12,
        minRing: 5,
        minAngle: 45,
        nets: {
          VBUS_5V: 20,
          GND: 20,
          LED_K: 16
        }
      }
    }
  };
}

/**
 * Deterministic stub + NetFlag schematic auto-wirer using exact sheetAt pin coordinates
 * from build.js --geometry. Uses strictly collinear/staggered stubs so adjacent pins on
 * dense connectors (like 16-pin USB-C) never cross or short each other.
 */
function autoWireFromGeometry(design, geom) {
  const wires = [];
  const flags = [];

  const partsList = geom?.parts || geom?.value?.parts || [];
  for (const p of partsList) {
    const pins = (p.pins || []).filter((pin) => pin.net && pin.net !== "NC" && pin.net !== "DNC" && Array.isArray(pin.sheetAt));

    // Group pins by side so dense connectors get clean staggered stub lengths
    const sideCounts = { left: 0, right: 0, top: 0, bottom: 0 };

    // Compute part center from design.sch.place or pin centroid
    const allPins = (p.pins || []).filter((pin) => Array.isArray(pin.sheetAt));
    const partKey = p.id || p.ref || p.refdes || p.designator;
    let cx, cy;
    if (partKey && design.sch.place[partKey]) {
      [cx, cy] = design.sch.place[partKey];
    } else if (allPins.length > 0) {
      cx = allPins.reduce((s, x) => s + x.sheetAt[0], 0) / allPins.length;
      cy = allPins.reduce((s, x) => s + x.sheetAt[1], 0) / allPins.length;
    } else {
      cx = 0; cy = 0;
    }

    for (const pin of pins) {
      const net = pin.net;
      const [px, py] = pin.sheetAt;

      // Always route strictly OUTWARD: left/right pins on tall ICs/connectors stay horizontal
      let side;
      if (Math.abs(px - cx) >= 15) {
        side = px >= cx ? "right" : "left";
      } else {
        side = py >= cy ? "top" : "bottom";
      }

      const idx = sideCounts[side]++;
      // Stagger stub lengths (20, 45, 70, ...) only when a side has multiple pins
      const stubLen = pins.length > 3 ? 20 + (idx % 4) * 25 : 20;

      let dx = 0, dy = 0;
      if (side === "left") dx = -stubLen;
      else if (side === "right") dx = stubLen;
      else if (side === "top") dy = stubLen;
      else if (side === "bottom") dy = -stubLen;

      const sx = Math.round(px + dx);
      const sy = Math.round(py + dy);

      if (net === "VBUS_5V") {
        wires.push({ net, points: [[px, py], [sx, sy]], label: false });
        flags.push({ net, at: [sx, sy], kind: "up" });
      } else if (net === "GND") {
        wires.push({ net, points: [[px, py], [sx, sy]], label: false });
        flags.push({ net, at: [sx, sy], kind: "down" });
      } else {
        wires.push({ net, points: [[px, py], [sx, sy]] });
      }
    }
  }

  design.sch.wires = wires;
  design.sch.flags = flags;
  return design;
}

/**
 * Full real LCEDA Pro 4.1.126 build pipeline:
 *   1. --geometry -> deterministic stub/flag schematic wiring
 *   2. build.js -> real .eprj3 + official LCSC symbols + importChanges to PCB + mechanical placement
 *   3. eda.js route -> headless client auto-routing (zero Computer Use!)
 *   4. eda.js pour -> GND copper pour on Top & Bottom layers
 *   5. eda.js screenshot -> real schematic & PCB PNGs
 *   6. eda.js run -> real client PCB DRC + Gerber/BOM/Pick&Place manufacturing export
 */
export function buildRealEprj3Project(solved, outDir) {
  const workDir = path.join(outDir, "eprj3");
  const designPath = path.join(outDir, "design.json");
  const buildReportPath = path.join(outDir, "build-report.json");
  const screenshotsDir = path.join(outDir, "screenshots");
  const mfgDir = path.join(outDir, "manufacture");

  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(screenshotsDir, { recursive: true });
  fs.mkdirSync(mfgDir, { recursive: true });

  const stepsLog = [];

  // Pass 1: write base design & query real geometry
  const baseDesign = buildBaseDesign(solved);
  fs.writeFileSync(designPath, JSON.stringify(baseDesign, null, 2), "utf-8");

  const geomRes = runNode("scripts/build.js", ["--design", designPath, "--dir", workDir, "--geometry"]);
  stepsLog.push({ step: "geometry", ok: geomRes.ok, detail: geomRes.ok ? "Resolved real pin/pad geometry" : geomRes.stderr || geomRes.stdout.slice(0, 300) });
  if (!geomRes.ok || !geomRes.parsed) {
    return { ok: false, summary: "geometry 解析失败", projectDir: workDir, stepsLog };
  }

  // Pass 2: deterministic schematic wiring
  const wiredDesign = autoWireFromGeometry(baseDesign, geomRes.parsed);
  fs.writeFileSync(designPath, JSON.stringify(wiredDesign, null, 2), "utf-8");

  // Build real .eprj3 project via LCEDA Pro CLI
  const buildRes = runNode("scripts/build.js", ["--design", designPath, "--dir", workDir, "--report", buildReportPath, "--force"], 180000);
  stepsLog.push({
    step: "build",
    ok: buildRes.ok,
    detail: buildRes.ok ? "Built .eprj3 + imported official LCSC footprints to PCB" : (buildRes.stderr || buildRes.stdout).slice(0, 400)
  });
  if (!buildRes.ok) {
    return { ok: false, summary: `eprj3 构建失败: ${(buildRes.stderr || buildRes.stdout).slice(0, 180)}`, projectDir: workDir, stepsLog };
  }

  // Auto-route PCB via LCEDA Pro native router (zero Computer Use!)
  const routeRes = runNode("scripts/eda.js", ["route", "--dir", workDir], 180000);
  stepsLog.push({
    step: "auto-route",
    ok: routeRes.ok,
    detail: routeRes.ok ? "Client autoRouting completed & saved" : (routeRes.stderr || routeRes.stdout).slice(0, 300)
  });

  // GND Copper Pour on Top & Bottom layers (inset 40 mil from board edge)
  const bw = Math.round(solved.board.widthMil);
  const bh = Math.round(solved.board.heightMil);
  const inset = 40;
  const outlineArg = `${inset},${inset},${bw - inset},${bh - inset}`;
  const pourRes = runNode("scripts/eda.js", ["pour", "--dir", workDir, "--net", "GND", "--outline", outlineArg, "--layers", "1,2"], 120000);
  stepsLog.push({
    step: "copper-pour",
    ok: pourRes.ok,
    detail: pourRes.ok ? `GND pour rebuilt on layers 1,2 (${outlineArg})` : (pourRes.stderr || pourRes.stdout).slice(0, 300)
  });

  // Capture real Schematic & PCB PNG screenshots
  const shotRes = runNode("scripts/eda.js", ["screenshot", "--dir", workDir, "--out", screenshotsDir], 120000);
  const screenshots = fs.existsSync(screenshotsDir)
    ? fs.readdirSync(screenshotsDir).filter((f) => f.endsWith(".png")).map((f) => path.join(screenshotsDir, f))
    : [];
  stepsLog.push({
    step: "screenshot",
    ok: shotRes.ok,
    detail: `Captured ${screenshots.length} PNG(s)`
  });

  // Run client PCB DRC + export Gerber/BOM/Pick&Place via eda.js run
  const exportScriptPath = path.join(outDir, "_jambu_export.js");
  fs.writeFileSync(
    exportScriptPath,
    `
    const drcRes = await eda.pcb_Drc.check(true, false, true);
    let gerberOk = false, bomOk = false, cplOk = false;
    try {
      const g = await eda.pcb_ManufactureData.getGerberFile("jambu-gerber.zip");
      gerberOk = Boolean(g);
    } catch (e) {}
    try {
      const b = await eda.pcb_ManufactureData.getBomFile("jambu-bom.csv");
      bomOk = Boolean(b);
    } catch (e) {}
    try {
      const c = await eda.pcb_ManufactureData.getPickAndPlaceFile("jambu-cpl.csv");
      cplOk = Boolean(c);
    } catch (e) {}
    return { drc: drcRes, exports: { gerberOk, bomOk, cplOk } };
    `,
    "utf-8"
  );
  const drcRunRes = runNode("scripts/eda.js", ["run", "--dir", workDir, "--file", exportScriptPath, "--pcb"], 120000);
  stepsLog.push({
    step: "drc-and-export",
    ok: drcRunRes.ok,
    detail: drcRunRes.ok ? JSON.stringify(drcRunRes.parsed?.value || {}).slice(0, 240) : (drcRunRes.stderr || drcRunRes.stdout).slice(0, 300)
  });

  // Also run local routed DRC verification
  const localDrcRes = runNode("scripts/drc.js", ["--dir", workDir], 60000);
  stepsLog.push({
    step: "local-drc",
    ok: localDrcRes.ok,
    detail: localDrcRes.ok ? "Local routed DRC passed" : (localDrcRes.stdout || localDrcRes.stderr).slice(0, 260)
  });

  return {
    ok: buildRes.ok && routeRes.ok,
    summary: `真实 .eprj3 构建${buildRes.ok ? "成功" : "失败"} · 自动布线${routeRes.ok ? "完成" : "失败"} · GND铺铜${pourRes.ok ? "完成" : "跳过"} · 实拍截图 ${screenshots.length} 张`,
    projectDir: workDir,
    designPath,
    buildReportPath,
    screenshots,
    drcResult: drcRunRes.parsed?.value || null,
    stepsLog
  };
}
