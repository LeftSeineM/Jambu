import fs from "node:fs";
import path from "node:path";

/**
 * Generates self-test firmware (Arduino/ESP32-C3) directly from the solved MCU pin table,
 * or a zero-firmware plug-and-play card for pure hardware boards.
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

  const inoCode = `/*
 * Jambu Auto-Generated Self-Test Firmware
 * Board: ${solved.name} (${solved.specId})
 * Blocks: ${solved.blocksUsed.join(", ")}
 * Single Source of Truth: auto-synced with PCB pin assignments!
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
  Serial.println("[Jambu] Scanning I2C bus...");
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("  -> Found I2C device at 0x%02X\\n", addr);
    }
  }\n`
      : ""
  }}

void loop() {
${
  hasPwmLed
    ? `  // Smooth breathing LED self-test
  for (int b = 0; b <= 255; b += 5) { analogWrite(PIN_MCU_PWM_LED, b); delay(15); }
  for (int b = 255; b >= 0; b -= 5) { analogWrite(PIN_MCU_PWM_LED, b); delay(15); }\n`
    : "  delay(200);\n"
}${btns.map((b) => `  if (digitalRead(PIN_${b.net}) == LOW) Serial.println("[Jambu] ${b.net} pressed!");\n`).join("")}}
`;

  const inoPath = path.join(outDir, `${solved.specId}.ino`);
  fs.writeFileSync(inoPath, inoCode, "utf-8");
  return { mode: "esp32-arduino", files: [inoPath], pinCount: solved.pinTable.length };
}
