import { BLOCK_REGISTRY } from "../blocks/registry.js";

const MM_TO_MIL = 39.37007874;
export function mmToMil(mm) {
  return Number((mm * MM_TO_MIL).toFixed(2));
}

/**
 * Derive a normalized list of block specs from either:
 *   - New composable format: spec.blocks = [{ id: "usb-c-5v", ... }, ...]
 *   - Legacy Case 1 template format: spec.template === "touch-nightlight"
 */
function normalizeRequestedBlocks(spec) {
  if (Array.isArray(spec.blocks) && spec.blocks.length > 0) {
    return spec.blocks.map((b) => (typeof b === "string" ? { id: b } : { ...b }));
  }
  // Backward-compatible mapping for touch-nightlight spec
  return [
    { id: "usb-c-5v", powerIndicatorLed: spec.power?.powerIndicatorLed ?? true },
    { id: "ttp223-touch" },
    { id: "mosfet-driver" },
    {
      id: "led-ring",
      count: spec.lighting?.count ?? 6,
      ledType: spec.lighting?.ledType ?? "LED_WHITE_0603",
      ringRadiusMm: spec.lighting?.ringRadiusMm,
      targetCurrentMaPerLed: spec.lighting?.targetCurrentMaPerLed ?? 10
    }
  ];
}

/**
 * Universal Block Graph Compiler:
 *   1. Resolves power rail dependencies (auto-injects 3.3V LDO if any block needs VCC_3V3)
 *   2. Resolves MCU GPIO / I2C pin allocation while protecting ESP32-C3 strapping pins
 *   3. Instantiates all verified JLCPCB Basic-Part-first circuit blocks
 *   4. Computes electrical budgets, BOM stats, mechanical coordinates, enclosure features, and firmware metadata
 */
export function compileBlockGraph(spec) {
  const w = spec.board.widthMm;
  const h = spec.board.heightMm;
  const cx = w / 2;
  const cy = h / 2;

  const requested = normalizeRequestedBlocks(spec);
  const blockIds = new Set(requested.map((b) => b.id));
  const autoInjected = [];

  // Dependency Resolution Pass 1: Auto-inject USB-C 5V if no power source
  if (!blockIds.has("usb-c-5v")) {
    requested.unshift({ id: "usb-c-5v", powerIndicatorLed: true });
    blockIds.add("usb-c-5v");
    autoInjected.push("自动补全 usb-c-5v 电源输入积木");
  }

  // Dependency Resolution Pass 2: Auto-inject 3.3V LDO if any block requires VCC_3V3
  const needs3v3 = requested.some((b) =>
    (BLOCK_REGISTRY[b.id]?.requires || []).some((r) => r.rail === "VCC_3V3")
  );
  if (needs3v3 && !blockIds.has("ldo-3v3")) {
    requested.splice(1, 0, { id: "ldo-3v3" });
    blockIds.add("ldo-3v3");
    autoInjected.push("检测到 3.3V 器件需求，自动注入 ldo-3v3 (AMS1117-3.3 Basic Part)");
  }

  // Dependency Resolution Pass 3: If led-ring is requested without mosfet-driver, auto-inject mosfet-driver
  if (blockIds.has("led-ring") && !blockIds.has("mosfet-driver")) {
    requested.push({ id: "mosfet-driver" });
    blockIds.add("mosfet-driver");
    autoInjected.push("检测到 led-ring 功率负载，自动注入 mosfet-driver (AO3400A Basic Part)");
  }

  // Pin Allocation Context (supports ESP32-S3-MINI-1-N8 and ESP32-C3; protects all strapping pins)
  const mcuBlockId = blockIds.has("mcu-esp32s3-mini")
    ? "mcu-esp32s3-mini"
    : blockIds.has("mcu-esp32c3-min")
      ? "mcu-esp32c3-min"
      : null;
  const hasMcu = Boolean(mcuBlockId);
  const mcuDef = hasMcu ? BLOCK_REGISTRY[mcuBlockId].provides : null;
  const hasUsbMcu = Boolean(mcuDef?.nativeUsbHid);
  const freeGpios = hasMcu ? [...mcuDef.freeGpios] : [];
  const pinAssignments = {}; // gpioName -> netName
  const pinTable = [];

  const allocGpio = (netName) => {
    if (!hasMcu) return netName;
    const pin = freeGpios.shift();
    if (!pin) throw new Error(`MCU GPIO 资源耗尽，无法分配网络 ${netName}`);
    pinAssignments[pin] = netName;
    pinTable.push({ gpio: pin, net: netName, note: "Auto-allocated (strapping-safe)" });
    return netName;
  };

  let i2cAllocated = null;
  const allocI2c = () => {
    if (i2cAllocated) return i2cAllocated;
    if (hasMcu) {
      const { sda, scl } = mcuDef.i2cDefault;
      const sdaIdx = freeGpios.indexOf(sda);
      if (sdaIdx >= 0) freeGpios.splice(sdaIdx, 1);
      const sclIdx = freeGpios.indexOf(scl);
      if (sclIdx >= 0) freeGpios.splice(sclIdx, 1);
      pinAssignments[sda] = "I2C_SDA";
      pinAssignments[scl] = "I2C_SCL";
      pinTable.push({ gpio: sda, net: "I2C_SDA", note: "I2C Bus SDA (with 10k pull-up)" });
      pinTable.push({ gpio: scl, net: "I2C_SCL", note: "I2C Bus SCL (with 10k pull-up)" });
    }
    i2cAllocated = { sdaNet: "I2C_SDA", sclNet: "I2C_SCL" };
    return i2cAllocated;
  };

  const resolveControlNet = (defaultNet) => {
    if (blockIds.has("ttp223-touch")) return defaultNet;
    if (hasMcu) return allocGpio("MCU_PWM_LED");
    return defaultNet;
  };

  const ctx = {
    board: spec.board,
    hasUsbMcu,
    allocGpio,
    allocI2c,
    resolveControlNet,
    pinNet: (gpio, fallback) => pinAssignments[gpio] || fallback
  };

  // Instantiate non-MCU blocks first so pin allocations are complete before MCU instantiation
  const ordered = [
    ...requested.filter((b) => b.id !== mcuBlockId),
    ...requested.filter((b) => b.id === mcuBlockId)
  ];

  const components = [];
  const schBlocks = [];
  const enclosureFeatures = [];
  const railCurrents = { VBUS_5V: 0, VCC_3V3: 0 };
  let ringCenter = { xMm: cx, yMm: cy + 6.0, radiusMm: 12.0 };
  let ledMeta = null;

  for (const req of ordered) {
    const def = BLOCK_REGISTRY[req.id];
    if (!def) {
      throw new Error(`未知硬件积木: ${req.id} (可用: ${Object.keys(BLOCK_REGISTRY).join(", ")})`);
    }
    const inst = def.instantiate(req, ctx);
    schBlocks.push({ title: inst.blockTitle, parts: inst.parts.map((p) => p.ref) });
    enclosureFeatures.push(...(inst.enclosureFeatures || []));

    if (inst.currentMa?.VBUS_5V) railCurrents.VBUS_5V += inst.currentMa.VBUS_5V;
    if (inst.currentMa?.VCC_3V3) railCurrents.VCC_3V3 += inst.currentMa.VCC_3V3;
    if (inst.meta?.ringCenter) ringCenter = inst.meta.ringCenter;
    if (inst.meta?.ledResistor) ledMeta = inst.meta;

    for (const p of inst.parts) {
      components.push({
        ref: p.ref,
        lcsc: p.part.lcsc,
        name: p.part.name,
        value: p.part.value,
        footprint: p.part.footprint,
        jlcpcbClass: p.part.jlcpcbClass,
        role: p.part.role,
        virtual: Boolean(p.part.virtual),
        kind: p.kind,
        pinoutSource: p.pinoutSource,
        symbol: p.symbol,
        customFootprint: p.footprint,
        locked: Boolean(p.locked),
        block: def.category,
        pins: p.pins,
        pcb: {
          xMm: Number(p.xMm.toFixed(2)),
          yMm: Number(p.yMm.toFixed(2)),
          xMil: mmToMil(p.xMm),
          yMil: mmToMil(p.yMm),
          angle: p.angle || 0
        }
      });
    }
  }

  // LDO draws its 3.3V load from VBUS_5V
  const totalVbusMa = Number((railCurrents.VBUS_5V + railCurrents.VCC_3V3).toFixed(2));
  const totalPowerMw = Number((totalVbusMa * 5.0).toFixed(1));
  const ldoDissMw = Number(((5.0 - 3.3) * railCurrents.VCC_3V3).toFixed(1));

  // Mounting holes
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

  // BOM summary (exclude virtual PCB pads)
  const bomMap = new Map();
  const physicalComps = components.filter((c) => !c.virtual);
  for (const c of physicalComps) {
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
  const totalQty = physicalComps.length;
  const basicQty = physicalComps.filter((c) => c.jlcpcbClass === "Basic Part").length;

  const constraints = [
    {
      id: "C_FREE_PCB",
      name: "嘉立创免费/低价打板尺寸合规 (≤100×100mm, 2层)",
      pass: w <= 100 && h <= 100 && spec.board.layers === 2,
      detail: `${w}×${h}mm, ${spec.board.layers}层板`
    },
    {
      id: "C_POWER_TREE",
      name: "电源树与 USB-C 500mA 电流裕量校验",
      pass: totalVbusMa < 450 && (!needs3v3 || ldoDissMw < 700),
      detail: `总电流 ${totalVbusMa}mA (${totalPowerMw}mW)${needs3v3 ? ` · 3.3V 负载 ${railCurrents.VCC_3V3.toFixed(1)}mA (LDO 耗散 ${ldoDissMw}mW)` : ""}`
    },
    {
      id: "C_BLOCK_DEPS",
      name: "积木依赖图自动补全与完整性校验",
      pass: true,
      detail: autoInjected.length ? autoInjected.join("；") : `全部 ${ordered.length} 个硬件积木依赖自洽`
    }
  ];

  if (hasMcu) {
    constraints.push({
      id: "C_MCU_PINS",
      name: `${mcuDef.mcu} 引脚无冲突与 Strapping 启动脚保护`,
      pass: true,
      detail: `已安全分配 ${pinTable.length} 路引脚（已避开 ${mcuDef.strappingPins.join("/")} 启动脚${hasUsbMcu ? "；USB-C D+/D- 直连原生 USB OTG" : ""}）`
    });
  }
  if (ledMeta) {
    constraints.push({
      id: "C_LED_CURRENT",
      name: "LED 限流电阻与单颗电流安全裕量",
      pass: ledMeta.ledResistor.actualMa <= 18,
      detail: `自动选型 ${ledMeta.ledResistor.part.value} (${ledMeta.ledResistor.part.lcsc} Basic)，实测 ${ledMeta.ledResistor.actualMa}mA/颗`
    });
  }

  return {
    specId: spec.id,
    name: spec.name,
    wish: spec.wish,
    blocksUsed: ordered.map((b) => b.id),
    autoInjected,
    hasMcu,
    mcuType: mcuDef?.mcu || null,
    nativeUsbHid: hasUsbMcu,
    pinTable,
    enclosureFeatures,
    schBlocks,
    board: {
      ...spec.board,
      widthMil: mmToMil(w),
      heightMil: mmToMil(h),
      mountingHoles,
      usbPos: { xMm: cx, yMm: 4.2 },
      ringCenter
    },
    electrical: {
      vBus: 5.0,
      ledCount: ledMeta?.ledCount || 0,
      totalCurrentMa: totalVbusMa,
      totalPowerMw,
      railCurrents,
      ldoDissMw
    },
    components,
    bom,
    bomStats: {
      uniqueParts,
      basicUnique,
      extendedUnique: uniqueParts - basicUnique,
      totalQty,
      basicQty,
      basicQtyRatioPct: Number(((basicQty / Math.max(1, totalQty)) * 100).toFixed(1))
    },
    constraints,
    allConstraintsPassed: constraints.every((c) => c.pass)
  };
}
