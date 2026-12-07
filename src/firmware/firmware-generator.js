import fs from "node:fs";
import path from "node:path";

/**
 * Generates ready-to-flash Arduino firmware directly from the solved MCU pin table:
 *   - ESP32-S3 (nativeUsbHid): real plug-and-play USB HID MacroPad Keyboard (USB.h + USBHIDKeyboard.h)
 *   - ESP32-C3: I2C scanner + PWM breathing LED + button self-test
 *   - Pure hardware: zero-firmware plug-and-play card
 */
export function generateFirmware(solved, outDir) {
  fs.mkdirSync(outDir, { recursive: true });

  if (!solved.hasMcu) {
    const readmePath = path.join(outDir, "README-FIRMWARE.txt");
    fs.writeFileSync(
      readmePath,
      [
        `Jambu 纯硬件免固件模式 — ${solved.name}`,
        "本设计采用纯硬件积木组合（无需烧录代码），收到嘉立创板子后插上 Type-C 即可直接工作！",
        `已启用积木: ${solved.blocksUsed.join(", ")}`
      ].join("\n"),
      "utf-8"
    );
    return { mode: "pure-hardware", files: [readmePath] };
  }

  const pinDefines = solved.pinTable
    .map((p) => `#define PIN_${p.net} ${p.gpio.replace("GPIO", "")}  // ${p.gpio} — ${p.note}`)
    .join("\n");

  const hasPwmLed = solved.pinTable.some((p) => p.net === "MCU_PWM_LED");
  const hasI2c = solved.pinTable.some((p) => p.net === "I2C_SDA");
  const btns = solved.pinTable.filter((p) => p.net.startsWith("BTN_"));

  if (solved.nativeUsbHid) {
    // True plug-and-play ESP32-S3 Native USB HID MacroPad firmware!
    const macroActions = [
      { label: "Copy (Ctrl+C)", code: `Keyboard.press(KEY_LEFT_CTRL); Keyboard.press('c'); delay(30); Keyboard.releaseAll();` },
      { label: "Paste (Ctrl+V)", code: `Keyboard.press(KEY_LEFT_CTRL); Keyboard.press('v'); delay(30); Keyboard.releaseAll();` },
      { label: "Screenshot (Win+Shift+S)", code: `Keyboard.press(KEY_LEFT_GUI); Keyboard.press(KEY_LEFT_SHIFT); Keyboard.press('s'); delay(30); Keyboard.releaseAll();` },
      { label: "Undo (Ctrl+Z)", code: `Keyboard.press(KEY_LEFT_CTRL); Keyboard.press('z'); delay(30); Keyboard.releaseAll();` }
    ];

    const keyChecks = btns
      .map((b, idx) => {
        const act = macroActions[idx % macroActions.length];
        return `  if (digitalRead(PIN_${b.net}) == LOW && (now - lastPress[${idx}] > 220)) {
    lastPress[${idx}] = now;
    ${act.code}
    Serial.println("[Jambu MacroPad] Key ${idx + 1}: ${act.label}");
${hasPwmLed ? "    pulseLed();\n" : ""}  }`;
      })
      .join("\n");

    const inoCode = `/*
 * Jambu Auto-Generated Native USB HID MacroPad Firmware (ESP32-S3)
 * Board: ${solved.name} (${solved.specId})
 * MCU: ESP32-S3-MINI-1-N8 (LCSC C2913206) — Native USB OTG on GPIO19(D-) / GPIO20(D+)
 *
 * Arduino IDE Flash Settings (via the same USB-C cable, hold BOOT + tap RST once):
 *   - Board: "ESP32S3 Dev Module"
 *   - USB Mode: "USB-OTG (TinyUSB)"
 *   - USB CDC On Boot: "Enabled"
 */
#include "USB.h"
#include "USBHIDKeyboard.h"

USBHIDKeyboard Keyboard;

${pinDefines}

unsigned long lastPress[${Math.max(1, btns.length)}] = {0};

${
  hasPwmLed
    ? `void pulseLed() {
  for (int b = 40; b <= 255; b += 35) { analogWrite(PIN_MCU_PWM_LED, b); delay(8); }
  for (int b = 255; b >= 30; b -= 35) { analogWrite(PIN_MCU_PWM_LED, b); delay(8); }
}\n`
    : ""
}
void setup() {
  Serial.begin(115200);
${btns.map((b) => `  pinMode(PIN_${b.net}, INPUT_PULLUP);`).join("\n")}
${hasPwmLed ? "  pinMode(PIN_MCU_PWM_LED, OUTPUT);\n  analogWrite(PIN_MCU_PWM_LED, 30);" : ""}
  Keyboard.begin();
  USB.begin();
  Serial.println("[Jambu] ESP32-S3 Native USB HID MacroPad Ready!");
}

void loop() {
  unsigned long now = millis();
${keyChecks}
  delay(5);
}
`;
    const inoPath = path.join(outDir, `${solved.specId}.ino`);
    fs.writeFileSync(inoPath, inoCode, "utf-8");
    return { mode: "esp32s3-usb-hid-keyboard", files: [inoPath], pinCount: solved.pinTable.length };
  }

  // Generic ESP32-C3 self-test firmware
  const inoCode = `/*
 * Jambu Auto-Generated Self-Test Firmware
 * Board: ${solved.name} (${solved.specId})
 * Blocks: ${solved.blocksUsed.join(", ")}
 */
#include <Arduino.h>
${hasI2c ? "#include <Wire.h>\n" : ""}
${pinDefines}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("[Jambu] Self-test boot: ${solved.specId}");
${hasPwmLed ? "  pinMode(PIN_MCU_PWM_LED, OUTPUT);\n" : ""}${btns.map((b) => `  pinMode(PIN_${b.net}, INPUT_PULLUP);\n`).join("")}${
    hasI2c
      ? `  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) Serial.printf("  -> Found I2C device at 0x%02X\\n", addr);
  }\n`
      : ""
  }}

void loop() {
${
  hasPwmLed
    ? `  for (int b = 0; b <= 255; b += 5) { analogWrite(PIN_MCU_PWM_LED, b); delay(15); }
  for (int b = 255; b >= 0; b -= 5) { analogWrite(PIN_MCU_PWM_LED, b); delay(15); }\n`
    : "  delay(200);\n"
}${btns.map((b) => `  if (digitalRead(PIN_${b.net}) == LOW) Serial.println("[Jambu] ${b.net} pressed!");\n`).join("")}}
`;
  const inoPath = path.join(outDir, `${solved.specId}.ino`);
  fs.writeFileSync(inoPath, inoCode, "utf-8");
  return { mode: "esp32-arduino", files: [inoPath], pinCount: solved.pinTable.length };
}
