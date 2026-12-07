import fs from "node:fs";
import path from "node:path";
import { validateAndNormalizeSpec } from "../spec/validator.js";

/**
 * Load simple key=value pairs from .env if present (zero dependencies).
 */
function loadDotEnv(cwd = process.cwd()) {
  const envPath = path.join(cwd, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

const SYSTEM_PROMPT = `You are Jambu, an AI hardware product designer that translates a user's natural-language wish into a strict JSON hardware spec (jambu.spec.json) for a JLCPCB-manufacturable PCB + Bambu Lab 3D-printable enclosure.

Return ONLY valid JSON (no markdown fences, no explanation) matching this schema:
{
  "schemaVersion": "0.1.0",
  "id": "short-kebab-case-id",
  "name": "Chinese or English board title",
  "wish": "<original user wish>",
  "template": "touch-nightlight",
  "board": {
    "widthMm": 50,
    "heightMm": 50,
    "cornerRadiusMm": 5,
    "thicknessMm": 1.6,
    "layers": 2,
    "mountingHoles": { "enabled": true, "diameterMm": 2.2, "insetMm": 4.0 },
    "silkscreenTitle": "SHORT ASCII TITLE"
  },
  "power": { "source": "usb-c-5v", "voltageV": 5.0, "usbEdge": "bottom", "ccPullDown": true, "powerIndicatorLed": true },
  "control": { "mode": "touch-toggle", "ic": "TTP223", "driver": "AO3400A" },
  "lighting": { "ledType": "LED_WHITE_0603", "count": 6, "pattern": "ring", "ringRadiusMm": 12.0, "targetCurrentMaPerLed": 10 },
  "enclosure": { "enabled": true, "printer": "Bambu Lab", "wallThicknessMm": 2.0, "clearanceMm": 0.4, "baseHeightMm": 10.0, "lidHeightMm": 8.0, "usbCutoutWidthMm": 10.0, "usbCutoutHeightMm": 4.2, "diffuserWindow": true }
}

Rules:
- widthMm and heightMm MUST be between 45 and 100.
- lighting.count MUST be between 1 and 12.
- lighting.ledType: "LED_WHITE_0603" (default warm/white) or "LED_RED_0603" (red mood light).
- Keep ringRadiusMm <= min(widthMm, heightMm) * 0.28 so LEDs never collide with mounting holes or board edge.`;

/**
 * Deterministic fallback parser when no LLM API key is configured.
 * Parses dimensions (e.g. 60x60mm), LED count (e.g. 8颗), color (红/白), and silkscreen text.
 */
function deterministicWishParse(wishText) {
  const dimMatch = wishText.match(/(\d{2,3})\s*[xX×*]\s*(\d{2,3})\s*(?:mm|毫米)?/);
  const widthMm = dimMatch ? Math.min(100, Math.max(45, Number(dimMatch[1]))) : 50;
  const heightMm = dimMatch ? Math.min(100, Math.max(45, Number(dimMatch[2]))) : 50;

  const ledMatch = wishText.match(/(\d{1,2})\s*(?:颗|个|只|pcs?)?\s*(?:白光|红光|暖白|呼吸|氛围)?\s*(?:LED|led|灯珠|灯)/i);
  const count = ledMatch ? Math.min(12, Math.max(1, Number(ledMatch[1]))) : 6;

  const isRed = /红光|红色|red/i.test(wishText);
  const ledType = isRed ? "LED_RED_0603" : "LED_WHITE_0603";

  const silkMatch = wishText.match(/(?:印上?|丝印|文字|刻字)[:：\s“"']*([A-Za-z0-9 _\-]{2,24})/);
  const silkscreenTitle = silkMatch ? silkMatch[1].trim().toUpperCase() : "JAMBU WISH v1";

  const id = `wish-${widthMm}x${heightMm}-${count}led`;
  return {
    schemaVersion: "0.1.0",
    id,
    name: `Jambu 定制触摸氛围灯 (${widthMm}×${heightMm}mm · ${count}灯)`,
    wish: wishText,
    template: "touch-nightlight",
    board: {
      widthMm,
      heightMm,
      cornerRadiusMm: 5,
      thicknessMm: 1.6,
      layers: 2,
      mountingHoles: { enabled: true, diameterMm: 2.2, insetMm: 4.0 },
      silkscreenTitle
    },
    power: { source: "usb-c-5v", voltageV: 5.0, usbEdge: "bottom", ccPullDown: true, powerIndicatorLed: true },
    control: { mode: "touch-toggle", ic: "TTP223", driver: "AO3400A" },
    lighting: {
      ledType,
      count,
      pattern: "ring",
      ringRadiusMm: Number(Math.min(16, Math.max(10, Math.min(widthMm, heightMm) * 0.24)).toFixed(1)),
      targetCurrentMaPerLed: 10
    },
    enclosure: {
      enabled: true,
      printer: "Bambu Lab",
      wallThicknessMm: 2.0,
      clearanceMm: 0.4,
      baseHeightMm: 10.0,
      lidHeightMm: 8.0,
      usbCutoutWidthMm: 10.0,
      usbCutoutHeightMm: 4.2,
      diffuserWindow: true
    }
  };
}

/**
 * Translate natural-language wish into a validated jambu.spec.json.
 * Uses OpenAI-compatible LLM API when JAMBU_API_KEY (or OPENAI_API_KEY) is present;
 * gracefully falls back to deterministic NL parser otherwise.
 */
export async function wishToSpec(wishText, opts = {}) {
  loadDotEnv();
  const apiKey = opts.apiKey || process.env.JAMBU_API_KEY || process.env.OPENAI_API_KEY;
  const baseUrl = (opts.baseUrl || process.env.JAMBU_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = opts.model || process.env.JAMBU_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini";

  if (!apiKey || opts.offline) {
    const raw = deterministicWishParse(wishText);
    const v = validateAndNormalizeSpec(raw);
    return { ...v, provider: "deterministic-fallback", model: "local-rules" };
  }

  const started = Date.now();
  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: wishText }
      ]
    })
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`LLM API ${resp.status}: ${errText.slice(0, 240)}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content || "";
  const cleaned = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  const parsed = JSON.parse(cleaned);
  parsed.wish = wishText;
  const v = validateAndNormalizeSpec(parsed);
  return {
    ...v,
    provider: baseUrl,
    model,
    durationMs: Date.now() - started,
    usage: data?.usage || null
  };
}
