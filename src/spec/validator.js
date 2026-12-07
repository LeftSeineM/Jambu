/**
 * Strict validator & normalizer for jambu.spec.json (Single Source of Truth).
 */
export function validateAndNormalizeSpec(raw) {
  const errors = [];
  if (!raw || typeof raw !== "object") {
    return { ok: false, errors: ["Spec 必须是一个 JSON 对象"], spec: null };
  }

  const spec = structuredClone(raw);
  spec.schemaVersion = spec.schemaVersion || "0.1.0";
  spec.id = String(spec.id || "jambu-custom-board").replace(/[^a-zA-Z0-9_-]/g, "-");
  spec.name = String(spec.name || "Jambu 定制硬件");
  spec.wish = String(spec.wish || "");
  spec.template = spec.template || "touch-nightlight";

  // Board defaults & bounds
  spec.board = spec.board || {};
  spec.board.widthMm = Number(spec.board.widthMm ?? 50);
  spec.board.heightMm = Number(spec.board.heightMm ?? 50);
  spec.board.cornerRadiusMm = Number(spec.board.cornerRadiusMm ?? 5);
  spec.board.thicknessMm = Number(spec.board.thicknessMm ?? 1.6);
  spec.board.layers = Number(spec.board.layers ?? 2);
  spec.board.silkscreenTitle = String(spec.board.silkscreenTitle || "JAMBU v1").slice(0, 28);
  spec.board.mountingHoles = {
    enabled: spec.board.mountingHoles?.enabled ?? true,
    diameterMm: Number(spec.board.mountingHoles?.diameterMm ?? 2.2),
    insetMm: Number(spec.board.mountingHoles?.insetMm ?? 4.0)
  };

  if (spec.board.widthMm < 35 || spec.board.widthMm > 100) {
    errors.push(`board.widthMm=${spec.board.widthMm} 超出嘉立创免费/推荐范围 (35~100mm)`);
  }
  if (spec.board.heightMm < 35 || spec.board.heightMm > 100) {
    errors.push(`board.heightMm=${spec.board.heightMm} 超出嘉立创免费/推荐范围 (35~100mm)`);
  }
  if (![2, 4].includes(spec.board.layers)) {
    errors.push(`board.layers=${spec.board.layers} 仅支持 2 或 4 层板`);
  }

  // Power
  spec.power = {
    source: spec.power?.source || "usb-c-5v",
    voltageV: Number(spec.power?.voltageV ?? 5.0),
    usbEdge: spec.power?.usbEdge || "bottom",
    ccPullDown: spec.power?.ccPullDown ?? true,
    powerIndicatorLed: spec.power?.powerIndicatorLed ?? true
  };

  // Control
  spec.control = {
    mode: spec.control?.mode || "touch-toggle",
    ic: spec.control?.ic || "TTP223",
    driver: spec.control?.driver || "AO3400A"
  };

  // Lighting
  spec.lighting = {
    ledType: spec.lighting?.ledType || "LED_WHITE_0603",
    count: Math.round(Number(spec.lighting?.count ?? 6)),
    pattern: spec.lighting?.pattern || "ring",
    ringRadiusMm: Number(spec.lighting?.ringRadiusMm ?? Math.min(14, Math.max(9, Math.min(spec.board.widthMm, spec.board.heightMm) * 0.24))),
    targetCurrentMaPerLed: Number(spec.lighting?.targetCurrentMaPerLed ?? 10)
  };

  if (spec.lighting.count < 1 || spec.lighting.count > 12) {
    errors.push(`lighting.count=${spec.lighting.count} 超出支持范围 (1~12 颗)`);
  }

  // Enclosure
  spec.enclosure = {
    enabled: spec.enclosure?.enabled ?? true,
    printer: spec.enclosure?.printer || "Bambu Lab",
    wallThicknessMm: Number(spec.enclosure?.wallThicknessMm ?? 2.0),
    clearanceMm: Number(spec.enclosure?.clearanceMm ?? 0.4),
    baseHeightMm: Number(spec.enclosure?.baseHeightMm ?? 10.0),
    lidHeightMm: Number(spec.enclosure?.lidHeightMm ?? 8.0),
    usbCutoutWidthMm: Number(spec.enclosure?.usbCutoutWidthMm ?? 10.0),
    usbCutoutHeightMm: Number(spec.enclosure?.usbCutoutHeightMm ?? 4.2),
    diffuserWindow: spec.enclosure?.diffuserWindow ?? true
  };

  return { ok: errors.length === 0, errors, spec };
}
