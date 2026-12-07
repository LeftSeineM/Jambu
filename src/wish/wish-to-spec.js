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

const SYSTEM_PROMPT = `You are Jambu, an AI hardware product designer that translates a user's natural-language wish into a strict JSON hardware spec (jambu.spec.json) using composable JLCPCB Basic-Part circuit blocks.

Available blocks for spec.blocks:
- { "id": "usb-c-5v", "powerIndicatorLed": true }
- { "id": "ldo-3v3" } (auto-injected whenever any 3.3V block is used)
- { "id": "ttp223-touch" } (pure-hardware capacitive touch toggle switch)
- { "id": "mcu-esp32c3-min" } (ESP32-C3 Wi-Fi/BLE MCU core, 3.3V, strapping-safe auto pinout)
- { "id": "mosfet-driver" } (AO3400A low-side driver, auto-injected when led-ring is used)
- { "id": "led-ring", "count": 6, "ledType": "LED_WHITE_0603"|"LED_RED_0603", "targetCurrentMaPerLed": 10 }
- { "id": "tact-button", "count": 2 } (1~4 tactile switches on top edge)
- { "id": "i2c-oled-header" } (0.96" I2C OLED 4-pin header with pull-ups)

Return ONLY valid JSON (no markdown fences) with schemaVersion, id, name, wish, blocks, board (widthMm 45..100, heightMm 45..100, cornerRadiusMm, thicknessMm: 1.6, layers: 2, mountingHoles, silkscreenTitle), enclosure.`;

/**
 * Deterministic composable NL parser when no LLM API key is configured.
 * Freely composes blocks from Chinese/English wish text; graph-compiler auto-injects LDO/MOSFET.
 */
function deterministicWishParse(wishText) {
  const dimMatch = wishText.match(/(\d{2,3})\s*[xX×*]\s*(\d{2,3})\s*(?:mm|毫米)?/);
  const widthMm = dimMatch ? Math.min(100, Math.max(45, Number(dimMatch[1]))) : 55;
  const heightMm = dimMatch ? Math.min(100, Math.max(45, Number(dimMatch[2]))) : 55;

  const blocks = [{ id: "usb-c-5v", powerIndicatorLed: true }];
  const wantsMcu = /esp32|mcu|主控|单片机|wifi|蓝牙|智能|屏幕|oled|按键|按钮|宏键盘/i.test(wishText);
  const wantsTouch = /触摸|touch|ttp223/i.test(wishText);
  const wantsOled = /oled|屏幕|显示/i.test(wishText);
  const btnMatch = wishText.match(/(\d)\s*(?:个|颗|键)?\s*(?:按键|按钮|键|button)/i);
  const wantsBtn = Boolean(btnMatch) || /按键|按钮|宏键盘/i.test(wishText);
  const ledMatch = wishText.match(/(\d{1,2})\s*(?:颗|个|只|pcs?)?\s*(?:白光|红光|暖白|呼吸|氛围)?\s*(?:LED|led|灯珠|灯)/i);
  const wantsLed = Boolean(ledMatch) || /夜灯|氛围灯|灯|led/i.test(wishText);

  if (wantsMcu) blocks.push({ id: "mcu-esp32c3-min" });
  if (wantsTouch && !wantsMcu) blocks.push({ id: "ttp223-touch" });
  if (wantsOled) blocks.push({ id: "i2c-oled-header" });
  if (wantsBtn) blocks.push({ id: "tact-button", count: btnMatch ? Math.min(4, Math.max(1, Number(btnMatch[1]))) : 2 });
  if (wantsLed || blocks.length === 1) {
    const count = ledMatch ? Math.min(12, Math.max(1, Number(ledMatch[1]))) : 6;
    const ledType = /红光|红色|red/i.test(wishText) ? "LED_RED_0603" : "LED_WHITE_0603";
    if (!wantsMcu && !wantsTouch) blocks.push({ id: "ttp223-touch" });
    blocks.push({ id: "led-ring", count, ledType, targetCurrentMaPerLed: 10 });
  }

  const silkMatch = wishText.match(/(?:印上?|丝印|文字|刻字)[:：\s“"']*([A-Za-z0-9 _\-]{2,24})/);
  const silkscreenTitle = silkMatch ? silkMatch[1].trim().toUpperCase() : "JAMBU BOARD v1";
  const tag = blocks.map((b) => b.id.split("-")[0]).slice(0, 3).join("-");
  const id = `wish-${tag}-${widthMm}x${heightMm}`;

  return {
    schemaVersion: "0.1.0",
    id,
    name: `Jambu 自由组合硬件 (${blocks.map((b) => b.id).join(" + ")})`,
    wish: wishText,
    blocks,
    board: {
      widthMm,
      heightMm,
      cornerRadiusMm: 5,
      thicknessMm: 1.6,
      layers: 2,
      mountingHoles: { enabled: true, diameterMm: 2.2, insetMm: 4.0 },
      silkscreenTitle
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
      diffuserWindow: wantsLed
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
