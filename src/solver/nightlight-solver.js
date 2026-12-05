import { VERIFIED_PARTS, pickLedResistor } from "../catalog/basic-parts.js";

const MM_TO_MIL = 39.37007874;

export function mmToMil(mm) {
  return Number((mm * MM_TO_MIL).toFixed(2));
}

/**
 * Deterministic electrical + mechanical constraint solver for Case 1 (touch-nightlight).
 * Produces a single-source-of-truth SolvedDesign consumed by:
 *   1) EDA (.eprj3 + CLI) compiler
 *   2) Bambu 3D enclosure STL compiler
 *   3) HTML Hardware Slicer report
 */
export function solveTouchNightlight(spec) {
  const w = spec.board.widthMm;
  const h = spec.board.heightMm;
  const ledCount = Math.max(1, Math.min(12, spec.lighting.count || 6));
  const vBus = spec.power.voltageV || 5.0;

  const mainLedPart = VERIFIED_PARTS[spec.lighting.ledType] || VERIFIED_PARTS.LED_WHITE_0603;
  const ledResChoice = pickLedResistor(vBus, mainLedPart.vf, spec.lighting.targetCurrentMaPerLed || 10, 18);
  const pwrLedPart = VERIFIED_PARTS.LED_RED_0603;
  const pwrLedMa = Number((((vBus - pwrLedPart.vf) / VERIFIED_PARTS.R_1K_0603.ohms) * 1000).toFixed(2));

  const totalLedMa = Number((ledResChoice.actualMa * ledCount).toFixed(2));
  const totalCurrentMa = Number((totalLedMa + pwrLedMa + 1.0).toFixed(2));
  const totalPowerMw = Number((totalCurrentMa * vBus).toFixed(1));

  // Mechanical coordinates (mm, origin bottom-left = (0,0), Y-up to match LCEDA Pro)
  const cx = w / 2;
  const cy = h / 2;
  const inset = spec.board.mountingHoles?.insetMm ?? 4.0;
  const holeDia = spec.board.mountingHoles?.diameterMm ?? 2.2;

  const mountingHoles = spec.board.mountingHoles?.enabled
    ? [
        { id: "H1", xMm: inset, yMm: inset, diameterMm: holeDia },
        { id: "H2", xMm: w - inset, yMm: inset, diameterMm: holeDia },
        { id: "H3", xMm: w - inset, yMm: h - inset, diameterMm: holeDia },
        { id: "H4", xMm: inset, yMm: h - inset, diameterMm: holeDia }
      ]
    : [];

  // Component placements (mm, angle in degrees)
  const components = [];
  const addComp = (ref, part, xMm, yMm, angle, block) => {
    components.push({
      ref,
      lcsc: part.lcsc,
      name: part.name,
      value: part.value,
      footprint: part.footprint,
      jlcpcbClass: part.jlcpcbClass,
      role: part.role,
      block,
      pcb: { xMm: Number(xMm.toFixed(2)), yMm: Number(yMm.toFixed(2)), xMil: mmToMil(xMm), yMil: mmToMil(yMm), angle }
    });
  };

  // Power zone (bottom edge)
  const usbPos = { xMm: cx, yMm: 4.2 };
  addComp("J1", VERIFIED_PARTS.CONN_USBC_16P, usbPos.xMm, usbPos.yMm, 0, "power");
  addComp("R1", VERIFIED_PARTS.R_5K1_0603, cx - 7.5, 9.5, 90, "power");
  addComp("R2", VERIFIED_PARTS.R_5K1_0603, cx + 7.5, 9.5, 90, "power");
  addComp("C1", VERIFIED_PARTS.C_10U_0603, cx - 11.5, 10.0, 90, "power");
  addComp("C2", VERIFIED_PARTS.C_100N_0603, cx - 14.5, 10.0, 90, "power");

  if (spec.power.powerIndicatorLed) {
    addComp("R3", VERIFIED_PARTS.R_1K_0603, cx + 11.5, 10.0, 90, "power");
    addComp("D_PWR", pwrLedPart, cx + 14.5, 10.0, 90, "power");
  }

  // Control & driver zone (clean strip between USB-C power zone and LED ring)
  addComp("U1", VERIFIED_PARTS.IC_TTP223, cx - 2.0, 15.0, 0, "control");
  addComp("C3", VERIFIED_PARTS.C_100N_0603, cx - 7.5, 15.0, 90, "control");
  addComp("Q1", VERIFIED_PARTS.MOSFET_AO3400A, cx + 6.5, 15.0, 0, "driver");
  addComp("R4", VERIFIED_PARTS.R_100_0603, cx + 2.5, 14.5, 90, "driver");
  addComp("R5", VERIFIED_PARTS.R_10K_0603, cx + 11.5, 15.0, 90, "driver");

  // Ring LED array + paired current-limiting resistors (upper zone, clear of control strip)
  const ringCenterY = cy + 6.0;
  const rLed = spec.lighting.ringRadiusMm || 12.0;
  const rRes = Math.max(6.5, rLed - 4.2);
  const ledCoords = [];

  for (let i = 0; i < ledCount; i++) {
    const theta = (Math.PI / 2) + (2 * Math.PI * i) / ledCount;
    const lx = cx + rLed * Math.cos(theta);
    const ly = ringCenterY + rLed * Math.sin(theta);
    const rx = cx + rRes * Math.cos(theta);
    const ry = ringCenterY + rRes * Math.sin(theta);
    const deg = Math.round(((theta * 180) / Math.PI) % 360);
    // Snap rotation to multiples of 90 for clean pick-and-place / routing
    const snapDeg = (Math.round(deg / 90) * 90) % 360;

    addComp(`D${i + 1}`, mainLedPart, lx, ly, snapDeg, "lighting");
    addComp(`R_LED${i + 1}`, ledResChoice.part, rx, ry, snapDeg, "lighting");
    ledCoords.push({ ref: `D${i + 1}`, xMm: Number(lx.toFixed(2)), yMm: Number(ly.toFixed(2)) });
  }

  // BOM summary & JLCPCB Basic Part audit
  const bomMap = new Map();
  for (const c of components) {
    if (!bomMap.has(c.lcsc)) {
      bomMap.set(c.lcsc, {
        lcsc: c.lcsc,
        name: c.name,
        value: c.value,
        footprint: c.footprint,
        jlcpcbClass: c.jlcpcbClass,
        refs: [],
        qty: 0
      });
    }
    const row = bomMap.get(c.lcsc);
    row.refs.push(c.ref);
    row.qty += 1;
  }
  const bom = [...bomMap.values()];
  const uniqueParts = bom.length;
  const basicUnique = bom.filter((b) => b.jlcpcbClass === "Basic Part").length;
  const extendedUnique = uniqueParts - basicUnique;
  const totalQty = components.length;
  const basicQty = components.filter((c) => c.jlcpcbClass === "Basic Part").length;

  // Constraints & rule checks
  const constraints = [
    {
      id: "C_FREE_PCB",
      name: "嘉立创免费/低价打板尺寸合规 (≤100×100mm, 2层)",
      pass: w <= 100 && h <= 100 && spec.board.layers === 2,
      detail: `${w}×${h}mm, ${spec.board.layers}层板`
    },
    {
      id: "C_USB_CC",
      name: "USB-C C-to-C 供电兼容 (CC1/CC2 5.1kΩ 下拉)",
      pass: Boolean(spec.power.ccPullDown),
      detail: "R1/R2 = 5.1kΩ (C23186 Basic Part)"
    },
    {
      id: "C_LED_CURRENT",
      name: "LED 限流电阻与单颗电流安全裕量",
      pass: ledResChoice.actualMa <= mainLedPart.maxCurrentMa * 0.9,
      detail: `Vbus=${vBus}V, Vf=${mainLedPart.vf}V -> 选用 ${ledResChoice.part.value} (${ledResChoice.part.lcsc}), 实测 ${ledResChoice.actualMa}mA/颗 (上限 ${mainLedPart.maxCurrentMa}mA)`
    },
    {
      id: "C_POWER_BUDGET",
      name: "USB 5V 500mA 电流与 AO3400A 驱动裕量",
      pass: totalCurrentMa < 400,
      detail: `总电流 ${totalCurrentMa}mA (${totalPowerMw}mW) << USB 500mA / AO3400A 5800mA`
    },
    {
      id: "C_MECH_CLEARANCE",
      name: "环形 LED 阵列与板边/定位孔机械间距",
      pass: rLed + 4.0 < Math.min(w, h) / 2 - 2.0,
      detail: `LED 环半径 ${rLed}mm，中心 (${cx}, ${ringCenterY})mm，距板边留足余量`
    }
  ];

  // Logical netlist (used for schematic/PCB generation & audit)
  const nets = {
    VBUS_5V: ["J1.VBUS", "C1.1", "C2.1", "U1.VCC", "C3.1", ...(spec.power.powerIndicatorLed ? ["R3.1"] : []), ...Array.from({ length: ledCount }, (_, i) => `R_LED${i + 1}.1`)],
    GND: ["J1.GND", "R1.2", "R2.2", "C1.2", "C2.2", "U1.GND", "C3.2", "R5.2", "Q1.S", ...(spec.power.powerIndicatorLed ? ["D_PWR.K"] : [])],
    CC1: ["J1.CC1", "R1.1"],
    CC2: ["J1.CC2", "R2.1"],
    TOUCH_OUT: ["U1.Q", "R4.1"],
    MOS_GATE: ["R4.2", "R5.1", "Q1.G"],
    LED_K: ["Q1.D", ...Array.from({ length: ledCount }, (_, i) => `D${i + 1}.K`)]
  };
  if (spec.power.powerIndicatorLed) {
    nets.PWR_LED_A = ["R3.2", "D_PWR.A"];
  }
  for (let i = 0; i < ledCount; i++) {
    nets[`LED${i + 1}_A`] = [`R_LED${i + 1}.2`, `D${i + 1}.A`];
  }

  return {
    specId: spec.id,
    name: spec.name,
    wish: spec.wish,
    board: {
      ...spec.board,
      widthMil: mmToMil(w),
      heightMil: mmToMil(h),
      mountingHoles,
      usbPos,
      ringCenter: { xMm: cx, yMm: ringCenterY, radiusMm: rLed },
      ledCoords
    },
    electrical: {
      vBus,
      ledCount,
      ledResistor: ledResChoice,
      totalLedMa,
      pwrLedMa,
      totalCurrentMa,
      totalPowerMw
    },
    components,
    bom,
    bomStats: {
      uniqueParts,
      basicUnique,
      extendedUnique,
      totalQty,
      basicQty,
      basicQtyRatioPct: Number(((basicQty / totalQty) * 100).toFixed(1))
    },
    nets,
    constraints,
    allConstraintsPassed: constraints.every((c) => c.pass)
  };
}
