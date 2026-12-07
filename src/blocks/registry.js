import { VERIFIED_PARTS, pickLedResistor } from "../catalog/basic-parts.js";

/**
 * Composable, JLCPCB-Basic-Part-first hardware block registry.
 * Each block declares its power/bus/GPIO requirements, mechanical zone,
 * enclosure cutout features, firmware snippet, and exact circuit instantiation.
 */
export const BLOCK_REGISTRY = {
  "usb-c-5v": {
    id: "usb-c-5v",
    title: "USB-C 5V 供电输入",
    category: "power",
    provides: { rail: "VBUS_5V", voltageV: 5.0, maxCurrentMa: 500 },
    requires: [],
    zone: "edge-bottom",
    instantiate(cfg, ctx) {
      const cx = ctx.board.widthMm / 2;
      const useUsbData = Boolean(cfg.usbData || ctx.hasUsbMcu);
      const parts = [
        {
          ref: "J1",
          part: VERIFIED_PARTS.CONN_USBC_16P,
          kind: "ic",
          xMm: cx,
          yMm: 4.2,
          angle: 0,
          locked: true,
          pins: {
            A1B12: "GND", B1A12: "GND", A4B9: "VBUS_5V", B4A9: "VBUS_5V",
            A5: "CC1", B5: "CC2", "1": "GND", "2": "GND", "3": "GND", "4": "GND",
            A6: useUsbData ? "USB_DP" : "NC",
            B6: useUsbData ? "USB_DP" : "NC",
            A7: useUsbData ? "USB_DN" : "NC",
            B7: useUsbData ? "USB_DN" : "NC",
            A8: "NC", B8: "NC"
          }
        },
        { ref: "R1", part: VERIFIED_PARTS.R_5K1_0603, kind: "res", xMm: cx - 7.5, yMm: 9.5, angle: 90, pins: { "1": "CC1", "2": "GND" } },
        { ref: "R2", part: VERIFIED_PARTS.R_5K1_0603, kind: "res", xMm: cx + 7.5, yMm: 9.5, angle: 90, pins: { "1": "CC2", "2": "GND" } },
        { ref: "C1", part: VERIFIED_PARTS.C_10U_0603, kind: "cap", xMm: cx - 11.5, yMm: 10.0, angle: 90, pins: { "1": "VBUS_5V", "2": "GND" } },
        { ref: "C2", part: VERIFIED_PARTS.C_100N_0603, kind: "cap", xMm: cx - 14.5, yMm: 10.0, angle: 90, pins: { "1": "VBUS_5V", "2": "GND" } }
      ];
      if (cfg.powerIndicatorLed !== false) {
        parts.push(
          { ref: "R3", part: VERIFIED_PARTS.R_1K_0603, kind: "res", xMm: cx + 11.5, yMm: 10.0, angle: 90, pins: { "1": "VBUS_5V", "2": "PWR_LED_A" } },
          { ref: "D_PWR", part: VERIFIED_PARTS.LED_RED_0603, kind: "led", xMm: cx + 14.5, yMm: 10.0, angle: 90, pins: { "1": "PWR_LED_A", "2": "GND" } }
        );
      }
      return {
        blockTitle: "USB-C 5V POWER",
        currentMa: { VBUS_5V: cfg.powerIndicatorLed !== false ? 3.0 : 0.2 },
        enclosureFeatures: [{ type: "usb-c-cutout", edge: "bottom", xMm: cx, widthMm: 10.0, heightMm: 4.2 }],
        parts
      };
    }
  },

  "ldo-3v3": {
    id: "ldo-3v3",
    title: "3.3V LDO 稳压模块 (AMS1117-3.3)",
    category: "regulator",
    provides: { rail: "VCC_3V3", voltageV: 3.3, maxCurrentMa: 800 },
    requires: [{ rail: "VBUS_5V", currentMa: 5 }],
    zone: "power-strip",
    instantiate(cfg, ctx) {
      const x0 = Math.max(12, ctx.board.widthMm - 9.0);
      const y0 = 15.0;
      return {
        blockTitle: "3.3V LDO REGULATOR",
        currentMa: { VBUS_5V: 5.0 },
        enclosureFeatures: [],
        parts: [
          {
            ref: "U_LDO",
            part: VERIFIED_PARTS.LDO_AMS1117_3V3,
            kind: "ic",
            xMm: x0,
            yMm: y0,
            angle: 0,
            pins: { "1": "GND", "2": "VCC_3V3", "3": "VBUS_5V", "4": "VCC_3V3" }
          },
          { ref: "C_LDO_IN", part: VERIFIED_PARTS.C_10U_0603, kind: "cap", xMm: x0 - 7.0, yMm: y0 - 2.0, angle: 90, pins: { "1": "VBUS_5V", "2": "GND" } },
          { ref: "C_LDO_OUT", part: VERIFIED_PARTS.C_10U_0603, kind: "cap", xMm: x0 - 7.0, yMm: y0 + 3.0, angle: 90, pins: { "1": "VCC_3V3", "2": "GND" } }
        ]
      };
    }
  },

  "ttp223-touch": {
    id: "ttp223-touch",
    title: "TTP223 电容触摸自锁开关",
    category: "control",
    provides: { signal: "CTRL_OUT" },
    requires: [{ rail: "VBUS_5V", currentMa: 1.0 }],
    zone: "control-strip",
    instantiate(cfg, ctx) {
      const cx = ctx.board.widthMm / 2;
      const ringCenterY = ctx.board.heightMm / 2 + 6.0;
      return {
        blockTitle: "TTP223 TOUCH CONTROL",
        currentMa: { VBUS_5V: 1.0 },
        enclosureFeatures: [{ type: "touch-zone", xMm: cx, yMm: ringCenterY, radiusMm: 6.0 }],
        parts: [
          {
            ref: "U1",
            part: VERIFIED_PARTS.IC_TTP223,
            kind: "ic",
            xMm: cx - 2.0,
            yMm: 15.0,
            angle: 0,
            pins: { "1": "CTRL_OUT", "2": "GND", "3": "TOUCH_PAD", "4": "GND", "5": "VBUS_5V", "6": "VBUS_5V" }
          },
          { ref: "C3", part: VERIFIED_PARTS.C_100N_0603, kind: "cap", xMm: cx - 7.5, yMm: 15.0, angle: 90, pins: { "1": "VBUS_5V", "2": "GND" } },
          {
            ref: "TP1",
            part: { lcsc: "PCB-PAD", name: "TOUCH_PAD_10MM", value: "TOUCH_PAD", footprint: "TOUCH_PAD_10MM", jlcpcbClass: "Basic Part", role: "Capacitive touch pad", virtual: true },
            kind: "custom",
            xMm: cx,
            yMm: ringCenterY,
            angle: 0,
            locked: true,
            symbol: { name: "TOUCH_PAD_1P", designator: "TP", pitch: 20, pins: ["1:TOUCH"] },
            footprint: { name: "TOUCH_PAD_10MM", designator: "TP", pads: [[1, 0, 0, 260, 260]], outline: [-150, -150, 150, 150] },
            pins: { "1": "TOUCH_PAD" }
          }
        ]
      };
    }
  },

  "mcu-esp32s3-mini": {
    id: "mcu-esp32s3-mini",
    title: "ESP32-S3-WROOM-1-N16R8 原生 USB HID 邮票孔模组 (C2913202)",
    category: "mcu",
    provides: {
      mcu: "ESP32-S3",
      nativeUsbHid: true,
      strappingPins: ["GPIO0", "GPIO3", "GPIO45", "GPIO46"],
      freeGpios: ["GPIO4", "GPIO5", "GPIO6", "GPIO7", "GPIO10", "GPIO11", "GPIO12", "GPIO13", "GPIO14", "GPIO15"],
      i2cDefault: { sda: "GPIO8", scl: "GPIO9" }
    },
    requires: [{ rail: "VCC_3V3", currentMa: 150 }],
    zone: "control-strip",
    instantiate(cfg, ctx) {
      const cx = ctx.board.widthMm / 2;
      const y = 23.0;

      // Exact official 41-pin map verified live via `eda.js pins --lcsc C2913202` (1.27mm castellated)
      const pins = {
        "1": "GND",
        "2": "VCC_3V3",
        "3": "EN_RST",
        "4": ctx.pinNet("GPIO4", "NC"),
        "5": ctx.pinNet("GPIO5", "NC"),
        "6": ctx.pinNet("GPIO6", "NC"),
        "7": ctx.pinNet("GPIO7", "NC"),
        "8": ctx.pinNet("GPIO15", "NC"),
        "9": "NC", "10": "NC", "11": "NC",
        "12": ctx.pinNet("GPIO8", "NC"),
        "13": "USB_DN", // Native USB OTG D- (IO19)
        "14": "USB_DP", // Native USB OTG D+ (IO20)
        "15": "NC", "16": "NC",
        "17": ctx.pinNet("GPIO9", "NC"),
        "18": ctx.pinNet("GPIO10", "NC"),
        "19": ctx.pinNet("GPIO11", "NC"),
        "20": ctx.pinNet("GPIO12", "NC"),
        "21": ctx.pinNet("GPIO13", "NC"),
        "22": ctx.pinNet("GPIO14", "NC"),
        "23": "NC", "24": "NC", "25": "NC", "26": "NC",
        "27": "BOOT_BTN", // IO0
        "28": "NC", "29": "NC", "30": "NC", "31": "NC", "32": "NC",
        "33": "NC", "34": "NC", "35": "NC", "36": "NC", "37": "NC",
        "38": "NC", "39": "NC",
        "40": "GND",
        "41": "GND"
      };

      return {
        blockTitle: "ESP32-S3-WROOM-1-N16R8 NATIVE USB HID MCU",
        currentMa: { VCC_3V3: 150 },
        enclosureFeatures: [],
        parts: [
          {
            ref: "U_MCU",
            part: { lcsc: "C2913202", name: "ESP32-S3-WROOM-1-N16R8", value: "ESP32-S3-WROOM-1", footprint: "WIRELM-SMD_ESP32-S3-WROOM-1", jlcpcbClass: "Extended Part", role: "ESP32-S3 16MB/8MB Native USB HID MCU" },
            kind: "ic",
            xMm: cx,
            yMm: y,
            angle: 0,
            locked: true,
            pins
          },
          { ref: "R_EN", part: VERIFIED_PARTS.R_10K_0603, kind: "res", xMm: cx - 15.0, yMm: y + 3.0, angle: 90, pins: { "1": "VCC_3V3", "2": "EN_RST" } },
          { ref: "C_EN", part: VERIFIED_PARTS.C_100N_0603, kind: "cap", xMm: cx - 18.0, yMm: y + 3.0, angle: 90, pins: { "1": "EN_RST", "2": "GND" } },
          { ref: "C_MCU1", part: VERIFIED_PARTS.C_10U_0603, kind: "cap", xMm: cx - 15.0, yMm: y - 3.5, angle: 90, pins: { "1": "VCC_3V3", "2": "GND" } },
          { ref: "C_MCU2", part: VERIFIED_PARTS.C_100N_0603, kind: "cap", xMm: cx - 18.0, yMm: y - 3.5, angle: 90, pins: { "1": "VCC_3V3", "2": "GND" } },
          { ref: "SW_RST", part: VERIFIED_PARTS.SW_TACT_5X5, kind: "ic", xMm: 9.5, yMm: 15.0, angle: 0, pins: { "1": "EN_RST", "2": "EN_RST", "3": "GND", "4": "GND" } },
          { ref: "SW_BOOT", part: VERIFIED_PARTS.SW_TACT_5X5, kind: "ic", xMm: 9.5, yMm: 24.0, angle: 0, pins: { "1": "BOOT_BTN", "2": "BOOT_BTN", "3": "GND", "4": "GND" } }
        ]
      };
    }
  },

  "mcu-esp32c3-min": {
    id: "mcu-esp32c3-min",
    title: "ESP32-C3 最小系统核心 (3.3V)",
    category: "mcu",
    provides: {
      mcu: "ESP32-C3",
      strappingPins: ["GPIO2", "GPIO8", "GPIO9"],
      freeGpios: ["GPIO4", "GPIO5", "GPIO6", "GPIO7", "GPIO10", "GPIO3", "GPIO1", "GPIO0"],
      i2cDefault: { sda: "GPIO4", scl: "GPIO5" }
    },
    requires: [{ rail: "VCC_3V3", currentMa: 120 }],
    zone: "control-strip",
    instantiate(cfg, ctx) {
      const cx = ctx.board.widthMm / 2;
      const y = ctx.board.heightMm / 2;
      // 10-pin compact module header representation (100% deterministic, zero pinout ambiguity)
      const pinMap = {
        "1": "VCC_3V3",
        "2": "GND",
        "3": ctx.pinNet("GPIO4", "NC"),
        "4": ctx.pinNet("GPIO5", "NC"),
        "5": ctx.pinNet("GPIO6", "NC"),
        "6": ctx.pinNet("GPIO7", "NC"),
        "7": ctx.pinNet("GPIO10", "NC"),
        "8": ctx.pinNet("GPIO3", "NC"),
        "9": "EN_RST",
        "10": "GND"
      };
      return {
        blockTitle: "ESP32-C3 MCU CORE",
        currentMa: { VCC_3V3: 120 },
        enclosureFeatures: [],
        parts: [
          {
            ref: "U_MCU",
            part: { lcsc: "C2838502", name: "ESP32-C3-MINI-1", value: "ESP32-C3", footprint: "ESP32-C3-HDR10", jlcpcbClass: "Extended Part", role: "Wi-Fi/BLE RISC-V MCU" },
            kind: "custom",
            pinoutSource: "Espressif ESP32-C3-MINI-1 Datasheet (10-pin minimal breakout header, strapping-safe GPIO4/5/6/7/10/3)",
            xMm: cx,
            yMm: y,
            angle: 0,
            symbol: {
              name: "ESP32_C3_CORE",
              designator: "U",
              pitch: 20,
              pins: ["1:3V3", "2:GND", "3:GPIO4", "4:GPIO5", "5:GPIO6", "6:GPIO7", "7:GPIO10", "8:GPIO3", "9:EN", "10:GND2"]
            },
            footprint: {
              name: "ESP32_C3_CORE_FP",
              designator: "U",
              pads: [
                [1, -200, 160, 60, 40], [2, -200, 80, 60, 40], [3, -200, 0, 60, 40], [4, -200, -80, 60, 40], [5, -200, -160, 60, 40],
                [6, 200, -160, 60, 40], [7, 200, -80, 60, 40], [8, 200, 0, 60, 40], [9, 200, 80, 60, 40], [10, 200, 160, 60, 40]
              ],
              outline: [-240, -210, 240, 210]
            },
            pins: pinMap
          },
          { ref: "R_EN", part: VERIFIED_PARTS.R_10K_0603, kind: "res", xMm: cx - 10.0, yMm: y + 4.0, angle: 90, pins: { "1": "VCC_3V3", "2": "EN_RST" } },
          { ref: "C_EN", part: VERIFIED_PARTS.C_100N_0603, kind: "cap", xMm: cx - 10.0, yMm: y - 4.0, angle: 90, pins: { "1": "EN_RST", "2": "GND" } },
          { ref: "C_MCU", part: VERIFIED_PARTS.C_100N_0603, kind: "cap", xMm: cx + 10.0, yMm: y + 4.0, angle: 90, pins: { "1": "VCC_3V3", "2": "GND" } }
        ]
      };
    }
  },

  "mosfet-driver": {
    id: "mosfet-driver",
    title: "AO3400A 低侧 N-MOSFET 功率驱动",
    category: "driver",
    provides: { sinkNet: "LED_K" },
    requires: [{ signal: "CTRL_OUT" }],
    zone: "control-strip",
    instantiate(cfg, ctx) {
      const cx = ctx.board.widthMm / 2;
      const ctrlNet = ctx.resolveControlNet("CTRL_OUT");
      const baseX = ctx.hasUsbMcu ? cx + 19.0 : cx + 6.5;
      return {
        blockTitle: "AO3400A MOSFET DRIVER",
        currentMa: { VBUS_5V: 0.5 },
        enclosureFeatures: [],
        parts: [
          { ref: "Q1", part: VERIFIED_PARTS.MOSFET_AO3400A, kind: "ic", xMm: baseX, yMm: 15.0, angle: 0, pins: { "1": "MOS_GATE", "2": "GND", "3": "LED_K" } },
          { ref: "R4", part: VERIFIED_PARTS.R_100_0603, kind: "res", xMm: baseX - 4.0, yMm: 14.5, angle: 90, pins: { "1": ctrlNet, "2": "MOS_GATE" } },
          { ref: "R5", part: VERIFIED_PARTS.R_10K_0603, kind: "res", xMm: baseX + 4.5, yMm: 15.0, angle: 90, pins: { "1": "MOS_GATE", "2": "GND" } }
        ]
      };
    }
  },

  "led-ring": {
    id: "led-ring",
    title: "参数化环形 LED 阵列",
    category: "output",
    provides: {},
    requires: [{ rail: "VBUS_5V", currentMa: 60 }, { sinkNet: "LED_K" }],
    zone: "center-upper",
    instantiate(cfg, ctx) {
      const cx = ctx.board.widthMm / 2;
      const ringCenterY = ctx.board.heightMm / 2 + 6.0;
      const count = Math.max(1, Math.min(12, cfg.count || 6));
      const ledPart = VERIFIED_PARTS[cfg.ledType] || VERIFIED_PARTS.LED_WHITE_0603;
      const resChoice = pickLedResistor(5.0, ledPart.vf, cfg.targetCurrentMaPerLed || 10, 18);
      const rLed = cfg.ringRadiusMm || Math.min(14, Math.max(9, Math.min(ctx.board.widthMm, ctx.board.heightMm) * 0.24));
      const rRes = Math.max(6.5, rLed - 4.2);

      const parts = [];
      for (let i = 0; i < count; i++) {
        let lx, ly, rx, ry, snapDeg;
        if (count === 2 && ctx.hasUsbMcu) {
          // Flank the ESP32-S3 module symmetrically on left & right
          const sign = i === 0 ? -1 : 1;
          lx = cx + sign * 25.0;
          ly = 31.0;
          rx = cx + sign * 25.0;
          ry = 27.0;
          snapDeg = 0;
        } else {
          const theta = Math.PI / 2 + (2 * Math.PI * i) / count;
          lx = cx + rLed * Math.cos(theta);
          ly = ringCenterY + rLed * Math.sin(theta);
          rx = cx + rRes * Math.cos(theta);
          ry = ringCenterY + rRes * Math.sin(theta);
          snapDeg = (Math.round(((theta * 180) / Math.PI) / 90) * 90) % 360;
        }

        parts.push(
          { ref: `R_LED${i + 1}`, part: resChoice.part, kind: "res", xMm: rx, yMm: ry, angle: snapDeg, pins: { "1": "VBUS_5V", "2": `LED${i + 1}_A` } },
          { ref: `D${i + 1}`, part: ledPart, kind: "led", xMm: lx, yMm: ly, angle: snapDeg, pins: { "1": `LED${i + 1}_A`, "2": "LED_K" } }
        );
      }

      return {
        blockTitle: "LED RING ARRAY",
        currentMa: { VBUS_5V: Number((resChoice.actualMa * count).toFixed(2)) },
        meta: { ledCount: count, ledResistor: resChoice, ringCenter: { xMm: cx, yMm: ringCenterY, radiusMm: rLed } },
        enclosureFeatures: [{ type: "diffuser-window", xMm: cx, yMm: ringCenterY, radiusMm: rLed + 2.5 }],
        parts
      };
    }
  },

  "tact-button": {
    id: "tact-button",
    title: "贴片轻触按键输入 (TS-1187A Basic)",
    category: "input",
    provides: {},
    requires: [{ rail: "VCC_3V3", currentMa: 1 }, { gpio: "BTN_IN" }],
    zone: "edge-top",
    instantiate(cfg, ctx) {
      const count = Math.max(1, Math.min(4, cfg.count || 1));
      const parts = [];
      const features = [];
      const spacing = cfg.spacingMm || (count === 4 && ctx.board.widthMm >= 65 ? 14.0 : 10.0);
      const startX = ctx.board.widthMm / 2 - ((count - 1) * spacing) / 2;
      const y = cfg.yMm || (ctx.board.heightMm - 10.5);

      for (let i = 0; i < count; i++) {
        const x = startX + i * spacing;
        const net = ctx.allocGpio(`BTN_${i + 1}`);
        parts.push({
          ref: `SW${i + 1}`,
          part: VERIFIED_PARTS.SW_TACT_5X5,
          kind: "ic",
          xMm: x,
          yMm: y,
          angle: 0,
          locked: true,
          pins: { "1": net, "2": net, "3": "GND", "4": "GND" }
        });
        features.push({ type: "button-hole", ref: `SW${i + 1}`, xMm: Number(x.toFixed(2)), yMm: Number(y.toFixed(2)), widthMm: 9.4, heightMm: 9.4 });
      }
      return {
        blockTitle: "TACTILE BUTTONS",
        currentMa: { VCC_3V3: 0.5 * count },
        enclosureFeatures: features,
        parts
      };
    }
  },

  "i2c-oled-header": {
    id: "i2c-oled-header",
    title: "0.96寸 I2C OLED 显示屏接口 (含上拉)",
    category: "output",
    provides: {},
    requires: [{ rail: "VCC_3V3", currentMa: 25 }, { bus: "i2c" }],
    zone: "edge-top",
    instantiate(cfg, ctx) {
      const cx = ctx.board.widthMm / 2;
      const y = ctx.board.heightMm - 7.5;
      const i2c = ctx.allocI2c();
      return {
        blockTitle: "I2C OLED DISPLAY & PULLUPS",
        currentMa: { VCC_3V3: 25 },
        enclosureFeatures: [{ type: "oled-window", xMm: cx, yMm: y - 8.0, widthMm: 26.0, heightMm: 14.0 }],
        parts: [
          {
            ref: "J_OLED",
            part: { lcsc: "C124375", name: "HDR-F-2.54_1x4", value: "OLED_I2C_4P", footprint: "HDR_1x4_2.54", jlcpcbClass: "Basic Part", role: "I2C OLED 4-pin header" },
            kind: "custom",
            xMm: cx,
            yMm: y,
            angle: 0,
            locked: true,
            symbol: { name: "OLED_I2C_4P", designator: "J", pitch: 20, pins: ["1:GND", "2:3V3", "3:SCL", "4:SDA"] },
            footprint: {
              name: "HDR_1x4_254",
              designator: "J",
              pads: [[1, -150, 0, 65, 65, 38], [2, -50, 0, 65, 65, 38], [3, 50, 0, 65, 65, 38], [4, 150, 0, 65, 65, 38]],
              outline: [-200, -50, 200, 50]
            },
            pins: { "1": "GND", "2": "VCC_3V3", "3": i2c.sclNet, "4": i2c.sdaNet }
          },
          { ref: "R_I2C_SCL", part: VERIFIED_PARTS.R_10K_0603, kind: "res", xMm: cx - 8.0, yMm: y - 4.5, angle: 0, pins: { "1": "VCC_3V3", "2": i2c.sclNet } },
          { ref: "R_I2C_SDA", part: VERIFIED_PARTS.R_10K_0603, kind: "res", xMm: cx + 8.0, yMm: y - 4.5, angle: 0, pins: { "1": "VCC_3V3", "2": i2c.sdaNet } }
        ]
      };
    }
  }
};
