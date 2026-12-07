import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { findLcedaCli } from "./lceda-bridge.js";

const OFFICIAL_SKILL_DIR =
  process.env.EASYEDA_EPRJ3_SKILL_DIR ||
  "E:\\AAAA课程学习\\软件设计\\AAAA网站主体\\work\\lceda-refs\\easyeda-eprj3-skill";

const MM_TO_MIL = 39.37007874;
const LOCKED_REFS = new Set(["J1", "TP1", "H1", "H2", "H3", "H4"]);

function runNode(scriptRel, args, timeoutMs = 120000) {
  const scriptPath = path.join(OFFICIAL_SKILL_DIR, scriptRel);
  const r = spawnSync("node", [scriptPath, ...args], {
    encoding: "utf-8",
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 40 * 1024 * 1024,
    env: {
      ...process.env,
      LCEDA_PRO_CLI: findLcedaCli() || process.env.LCEDA_PRO_CLI || ""
    }
  });
  const stdout = (r.stdout || "").trim();
  const stderr = (r.stderr || "").trim();
  let parsed = null;
  try {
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
 * Build Pass-1 design.json (circuit + schematic block placement + PCB mechanical placement
 * including real M2 mounting holes aligned 1:1 with the Bambu enclosure standoffs).
 */
function buildBaseDesign(solved) {
  const parts = [];
  const schPlace = {};
  const pcbPlace = {};

  const powerY = 900;
  const ctrlY = 550;
  const ledY = 250;

  let powerIdx = 0;
  let ctrlIdx = 0;
  let ledIdx = 0;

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
      parts.push({ id: c.ref, ic: c.name, lcsc: c.lcsc, value: c.value, pins });
    } else if (c.ref.startsWith("R")) {
      parts.push({ id: c.ref, symbol: "RES", footprint: "R0603", value: c.value, lcsc: c.lcsc, pins });
    } else if (c.ref.startsWith("C")) {
      parts.push({ id: c.ref, symbol: "CAP", footprint: "C0603", value: c.value, lcsc: c.lcsc, pins });
    } else if (c.ref.startsWith("D")) {
      parts.push({ id: c.ref, symbol: "LED", footprint: "LED0603", value: c.value, lcsc: c.lcsc, polarity: { "1": "+", "2": "-" }, pins });
    }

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

    pcbPlace[c.ref] = [Math.round(c.pcb.xMil), Math.round(c.pcb.yMil), c.pcb.angle];
  }

  // Dedicated capacitive touch pad centered in LED ring
  parts.push({
    id: "TP1",
    symbol: { name: "TOUCH_PAD_1P", designator: "TP", pitch: 20, pins: ["1:TOUCH"] },
    footprint: { name: "TOUCH_PAD_10MM", designator: "TP", pads: [[1, 0, 0, 260, 260]], outline: [-150, -150, 150, 150] },
    value: "TOUCH_PAD",
    pins: { "1": "TOUCH_PAD" }
  });
  schPlace.TP1 = [220 + ctrlIdx * 240, ctrlY, 0];
  pcbPlace.TP1 = [Math.round(solved.board.widthMil / 2), Math.round(solved.board.ringCenter.yMm * MM_TO_MIL), 0];

  // Real M2 mechanical mounting holes (PTH grounded to GND, aligned 1:1 with Bambu STL standoffs)
  const holeRefs = [];
  for (let i = 0; i < (solved.board.mountingHoles || []).length; i++) {
    const mh = solved.board.mountingHoles[i];
    const drillMil = Math.round(mh.diameterMm * MM_TO_MIL); // 2.2mm -> ~87 mil
    const padMil = drillMil + 50; // generous 25 mil annular ring
    const halfBox = Math.round(padMil / 2 + 10);
    parts.push({
      id: mh.id,
      symbol: { name: "MOUNT_HOLE_M2", designator: "H", pitch: 20, pins: ["1:GND"] },
      footprint: {
        name: `MH_M2_${drillMil}MIL`,
        designator: "H",
        pads: [[1, 0, 0, padMil, padMil, drillMil]],
        outline: [-halfBox, -halfBox, halfBox, halfBox]
      },
      value: `M2_${mh.diameterMm}mm`,
      pins: { "1": "GND" }
    });
    schPlace[mh.id] = [200 + i * 160, 50, 0];
    pcbPlace[mh.id] = [Math.round(mh.xMm * MM_TO_MIL), Math.round(mh.yMm * MM_TO_MIL), 0];
    holeRefs.push(mh.id);
  }

  return {
    name: solved.specId,
    notes: [
      `Generated by Jambu Hardware Slicer from ${solved.specId}`,
      "Deterministic modular schematic + mechanical-locked PCB + M2 mounting holes + LCEDA CLI auto-route/pour"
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
      { title: "LED RING ARRAY", parts: solved.components.filter((c) => c.block === "lighting").map((c) => c.ref) },
      ...(holeRefs.length ? [{ title: "MECHANICAL MOUNTING HOLES (M2)", parts: holeRefs }] : [])
    ],
    parts,
    sch: { place: schPlace, wires: [], flags: [] },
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
        nets: { VBUS_5V: 20, GND: 20, LED_K: 16 }
      }
    }
  };
}

/**
 * Deterministic stub + NetFlag schematic auto-wirer using exact sheetAt pin coordinates
 * from build.js --geometry. Uses strictly outward staggered stubs so adjacent pins never cross.
 */
function autoWireFromGeometry(design, geom) {
  const wires = [];
  const flags = [];

  const partsList = geom?.parts || geom?.value?.parts || [];
  for (const p of partsList) {
    const pins = (p.pins || []).filter((pin) => pin.net && pin.net !== "NC" && pin.net !== "DNC" && Array.isArray(pin.sheetAt));
    const sideCounts = { left: 0, right: 0, top: 0, bottom: 0 };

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

      let side;
      if (Math.abs(px - cx) >= 15) {
        side = px >= cx ? "right" : "left";
      } else {
        side = py >= cy ? "top" : "bottom";
      }

      const idx = sideCounts[side]++;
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
 * Deterministic DRC Auto-Healer for D013 (footprint overlap) and D001 (pad clearance).
 * Nudges the movable component away from the conflicting neighbor within board bounds.
 */
function tryAutoHealPlacement(design, buildReportPath) {
  if (!fs.existsSync(buildReportPath)) return null;
  let report;
  try {
    report = JSON.parse(fs.readFileSync(buildReportPath, "utf-8"));
  } catch {
    return null;
  }
  const findings = report?.drc?.findings || [];
  const overlaps = findings.filter((f) => f.level === "error" && (f.code === "D013" || f.code === "D001"));
  if (overlaps.length === 0) return null;

  const actions = [];
  const bw = design.board.width;
  const bh = design.board.height;

  for (const f of overlaps) {
    const refs = f.refs || [];
    if (refs.length < 2) continue;
    const [a, b] = refs;
    const target = !LOCKED_REFS.has(b) ? b : !LOCKED_REFS.has(a) ? a : null;
    const anchor = target === b ? a : b;
    if (!target || !design.pcb.place[target] || !design.pcb.place[anchor]) continue;

    const [tx, ty, tang] = design.pcb.place[target];
    const [ax, ay] = design.pcb.place[anchor];
    let vx = tx - ax;
    let vy = ty - ay;
    const dist = Math.hypot(vx, vy) || 1;
    if (dist < 1) { vx = 0; vy = -1; } else { vx /= dist; vy /= dist; }

    const step = 120; // 120 mil (~3mm) nudge
    const nx = Math.max(180, Math.min(bw - 180, Math.round(tx + vx * step)));
    const ny = Math.max(180, Math.min(bh - 180, Math.round(ty + vy * step)));
    design.pcb.place[target] = [nx, ny, tang];
    actions.push(`Moved ${target} from [${tx},${ty}] -> [${nx},${ny}] mil to clear ${anchor} (${f.code})`);
  }

  return actions.length > 0 ? actions : null;
}

/**
 * Full real LCEDA Pro 4.1.126 build pipeline with Auto-Heal Loop + Real Manufacture Pack Export:
 *   1. --geometry -> deterministic stub/flag schematic wiring
 *   2. build.js (with up to 3 DRC placement auto-heal iterations)
 *   3. eda.js route -> headless client auto-routing (zero Computer Use!)
 *   4. eda.js pour (with inset auto-heal loop 40->80->150->250 mil)
 *   5. eda.js screenshot -> Schematic PNG
 *   6. eda.js run -> Client PCB DRC + PCB Canvas PNG + Real Gerber.zip / BOM.xlsx / CPL.xlsx / iBOM.html written to disk!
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
  const healLog = [];

  // Pass 1: write base design & query real geometry
  const baseDesign = buildBaseDesign(solved);
  fs.writeFileSync(designPath, JSON.stringify(baseDesign, null, 2), "utf-8");

  const geomRes = runNode("scripts/build.js", ["--design", designPath, "--dir", workDir, "--geometry"]);
  stepsLog.push({ step: "geometry", ok: geomRes.ok, detail: geomRes.ok ? "Resolved real pin/pad geometry" : geomRes.stderr || geomRes.stdout.slice(0, 300) });
  if (!geomRes.ok || !geomRes.parsed) {
    return { ok: false, summary: "geometry 解析失败", projectDir: workDir, stepsLog, healLog, screenshots: [], manufactureFiles: [] };
  }

  // Pass 2: deterministic schematic wiring
  const wiredDesign = autoWireFromGeometry(baseDesign, geomRes.parsed);
  fs.writeFileSync(designPath, JSON.stringify(wiredDesign, null, 2), "utf-8");

  // Build real .eprj3 project with Auto-Heal Loop (up to 3 attempts)
  let buildRes = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    buildRes = runNode("scripts/build.js", ["--design", designPath, "--dir", workDir, "--report", buildReportPath, "--force"], 180000);
    if (buildRes.ok) {
      stepsLog.push({ step: `build(attempt ${attempt})`, ok: true, detail: "Built .eprj3 + imported official LCSC footprints & M2 holes to PCB" });
      break;
    }
    const healActions = tryAutoHealPlacement(wiredDesign, buildReportPath);
    if (healActions && attempt < 3) {
      healLog.push({ stage: "placement-drc", attempt, actions: healActions });
      fs.writeFileSync(designPath, JSON.stringify(wiredDesign, null, 2), "utf-8");
      stepsLog.push({ step: `auto-heal(attempt ${attempt})`, ok: true, detail: healActions.join("; ") });
    } else {
      stepsLog.push({ step: `build(attempt ${attempt})`, ok: false, detail: (buildRes.stderr || buildRes.stdout).slice(0, 400) });
      break;
    }
  }

  if (!buildRes?.ok) {
    return {
      ok: false,
      summary: `eprj3 构建失败: ${(buildRes?.stderr || buildRes?.stdout || "").slice(0, 180)}`,
      projectDir: workDir,
      stepsLog,
      healLog,
      screenshots: [],
      manufactureFiles: []
    };
  }

  // Auto-route PCB via LCEDA Pro native router (zero Computer Use!)
  const routeRes = runNode("scripts/eda.js", ["route", "--dir", workDir], 180000);
  stepsLog.push({
    step: "auto-route",
    ok: routeRes.ok,
    detail: routeRes.ok ? "Client autoRouting completed & saved" : (routeRes.stderr || routeRes.stdout).slice(0, 300)
  });

  // GND Copper Pour with Auto-Heal inset ladder (40 -> 80 -> 150 -> 250 mil)
  const bw = Math.round(solved.board.widthMil);
  const bh = Math.round(solved.board.heightMil);
  let pourRes = null;
  for (const inset of [40, 80, 150, 250]) {
    const outlineArg = `${inset},${inset},${bw - inset},${bh - inset}`;
    pourRes = runNode("scripts/eda.js", ["pour", "--dir", workDir, "--net", "GND", "--outline", outlineArg, "--layers", "1,2"], 120000);
    const val = pourRes.parsed?.value;
    const allFilled = pourRes.ok && (!Array.isArray(val) || val.every((x) => x.filled !== false));
    if (allFilled) {
      stepsLog.push({ step: "copper-pour", ok: true, detail: `GND pour rebuilt on layers 1,2 (inset ${inset} mil)` });
      break;
    }
    healLog.push({ stage: "copper-pour", inset, detail: "Pour incomplete, stepping inset wider" });
  }
  if (!pourRes?.ok) {
    stepsLog.push({ step: "copper-pour", ok: false, detail: (pourRes?.stderr || pourRes?.stdout || "").slice(0, 300) });
  }

  // Capture Schematic PNG
  const shotRes = runNode("scripts/eda.js", ["screenshot", "--dir", workDir, "--out", screenshotsDir], 120000);
  stepsLog.push({ step: "sch-screenshot", ok: shotRes.ok, detail: shotRes.ok ? "Captured schematic PNG" : (shotRes.stderr || "").slice(0, 200) });

  // Run client PCB DRC + capture PCB PNG + export REAL Gerber / BOM / CPL / iBOM binary payloads
  const exportScriptPath = path.join(outDir, "_jambu_export.js");
  fs.writeFileSync(
    exportScriptPath,
    `
    async function blobToBase64(file) {
      if (!file) return null;
      const buf = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      const chunk = 0x8000;
      for (let i = 0; i < buf.length; i += chunk) {
        bin += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
      }
      return { name: file.name || "", size: buf.length, type: file.type || "", b64: btoa(bin) };
    }

    const drcRes = await eda.pcb_Drc.check(true, false, true);

    // Zoom to board outline and capture real routed PCB canvas PNG
    let pcbPng = null;
    try {
      await eda.pcb_Document.zoomToBoardOutline();
      await new Promise(r => setTimeout(r, 800));
      const img = await eda.dmt_EditorControl.getCurrentRenderedAreaImage();
      pcbPng = await blobToBase64(img);
    } catch (e) {}

    let gerber = null, bom = null, cpl = null, ibom = null;
    try { gerber = await blobToBase64(await eda.pcb_ManufactureData.getGerberFile("Jambu_Gerber")); } catch (e) {}
    try { bom = await blobToBase64(await eda.pcb_ManufactureData.getBomFile("Jambu_BOM", "xlsx")); } catch (e) {}
    try { cpl = await blobToBase64(await eda.pcb_ManufactureData.getPickAndPlaceFile("Jambu_CPL", "xlsx", "mm")); } catch (e) {}
    try { ibom = await blobToBase64(await eda.pcb_ManufactureData.getInteractiveBomFile("Jambu_iBOM")); } catch (e) {}

    return { drc: drcRes, pcbPng, files: { gerber, bom, cpl, ibom } };
    `,
    "utf-8"
  );

  const exportRes = runNode("scripts/eda.js", ["run", "--dir", workDir, "--file", exportScriptPath, "--pcb"], 180000);
  const manufactureFiles = [];
  let clientDrc = null;

  if (exportRes.ok && exportRes.parsed?.value) {
    const val = exportRes.parsed.value;
    clientDrc = val.drc;

    if (val.pcbPng?.b64) {
      const pcbPngPath = path.join(screenshotsDir, "PCB1.png");
      fs.writeFileSync(pcbPngPath, Buffer.from(val.pcbPng.b64, "base64"));
    }

    const writeMfg = (obj, defaultFileName, label) => {
      if (!obj?.b64) return;
      const outFile = path.join(mfgDir, defaultFileName);
      const buf = Buffer.from(obj.b64, "base64");
      fs.writeFileSync(outFile, buf);
      manufactureFiles.push({ label, name: defaultFileName, path: outFile, bytes: buf.length });
    };

    writeMfg(val.files?.gerber, "Jambu_Gerber.zip", "Gerber 制版文件");
    writeMfg(val.files?.bom, "Jambu_BOM.xlsx", "立创 SMT BOM 表");
    writeMfg(val.files?.cpl, "Jambu_CPL.xlsx", "立创 SMT 坐标文件");
    writeMfg(val.files?.ibom, "Jambu_iBOM.html", "交互式装配 BOM");

    stepsLog.push({
      step: "drc-and-export",
      ok: true,
      detail: `Client PCB DRC violations: ${Array.isArray(clientDrc) ? clientDrc.length : "checked"}, exported ${manufactureFiles.length} manufacture file(s), PCB PNG: ${Boolean(val.pcbPng?.b64)}`
    });
  } else {
    stepsLog.push({
      step: "drc-and-export",
      ok: false,
      detail: (exportRes.stderr || exportRes.stdout).slice(0, 300)
    });
  }

  const screenshots = fs.existsSync(screenshotsDir)
    ? fs.readdirSync(screenshotsDir).filter((f) => f.endsWith(".png")).map((f) => path.join(screenshotsDir, f))
    : [];

  return {
    ok: buildRes.ok && routeRes.ok,
    summary: `真实 .eprj3 构建${buildRes.ok ? "成功" : "失败"} · 自动布线${routeRes.ok ? "完成" : "失败"} · GND铺铜${pourRes?.ok ? "完成" : "跳过"} · 制造包 ${manufactureFiles.length} 份 · 实拍截图 ${screenshots.length} 张`,
    projectDir: workDir,
    designPath,
    buildReportPath,
    screenshots,
    manufactureFiles,
    drcResult: { drc: clientDrc, violationCount: Array.isArray(clientDrc) ? clientDrc.length : null },
    healLog,
    stepsLog
  };
}
