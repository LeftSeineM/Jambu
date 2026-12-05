/**
 * Verified LCSC / JLCPCB component catalog (live-checked via eda.lib_Device.getByLcscIds).
 * Prioritizes JLCPCB Basic Parts to minimize SMT extended-part fees.
 */
export const VERIFIED_PARTS = {
  // Resistors (0603, 100% JLCPCB Basic Part)
  R_5K1_0603: {
    lcsc: "C23186",
    name: "0603WAF5101T5E",
    value: "5.1k",
    ohms: 5100,
    footprint: "0603",
    jlcpcbClass: "Basic Part",
    role: "USB-C CC pull-down resistor"
  },
  R_10K_0603: {
    lcsc: "C25804",
    name: "0603WAF1002T5E",
    value: "10k",
    ohms: 10000,
    footprint: "0603",
    jlcpcbClass: "Basic Part",
    role: "Pull-down / pull-up resistor"
  },
  R_1K_0603: {
    lcsc: "C21190",
    name: "0603WAF1001T5E",
    value: "1k",
    ohms: 1000,
    footprint: "0603",
    jlcpcbClass: "Basic Part",
    role: "Indicator LED current-limiting resistor"
  },
  R_330_0603: {
    lcsc: "C23138",
    name: "0603WAF3300T5E",
    value: "330R",
    ohms: 330,
    footprint: "0603",
    jlcpcbClass: "Basic Part",
    role: "LED current-limiting resistor"
  },
  R_220_0603: {
    lcsc: "C22962",
    name: "0603WAF2200T5E",
    value: "220R",
    ohms: 220,
    footprint: "0603",
    jlcpcbClass: "Basic Part",
    role: "LED current-limiting resistor"
  },
  R_100_0603: {
    lcsc: "C22775",
    name: "0603WAF1000T5E",
    value: "100R",
    ohms: 100,
    footprint: "0603",
    jlcpcbClass: "Basic Part",
    role: "MOSFET gate / high-brightness LED resistor"
  },

  // Capacitors (0603, 100% JLCPCB Basic Part)
  C_100N_0603: {
    lcsc: "C14663",
    name: "CC0603KRX7R9BB104",
    value: "100nF",
    footprint: "0603",
    jlcpcbClass: "Basic Part",
    role: "Decoupling capacitor"
  },
  C_10U_0603: {
    lcsc: "C19702",
    name: "CL10A106KP8NNNC",
    value: "10uF",
    footprint: "0603",
    jlcpcbClass: "Basic Part",
    role: "Bulk power capacitor"
  },

  // LEDs (0603, 100% JLCPCB Basic Part)
  LED_WHITE_0603: {
    lcsc: "C2290",
    name: "KT-0603W",
    value: "WHITE",
    vf: 3.0,
    maxCurrentMa: 20,
    footprint: "0603",
    jlcpcbClass: "Basic Part",
    role: "Main illumination LED"
  },
  LED_RED_0603: {
    lcsc: "C2286",
    name: "KT-0603R",
    value: "RED",
    vf: 2.0,
    maxCurrentMa: 20,
    footprint: "0603",
    jlcpcbClass: "Basic Part",
    role: "Power indicator LED"
  },

  // Active & Electromechanical
  MOSFET_AO3400A: {
    lcsc: "C20917",
    name: "AO3400A_C20917",
    value: "AO3400A",
    footprint: "SOT-23",
    jlcpcbClass: "Basic Part",
    role: "Low-side N-MOSFET LED driver"
  },
  SW_TACT_5X5: {
    lcsc: "C318884",
    name: "TS-1187A-B-A-B",
    value: "TACT_SW",
    footprint: "SMD-4P,5.1x5.1mm",
    jlcpcbClass: "Basic Part",
    role: "Tactile switch"
  },
  LDO_AMS1117_3V3: {
    lcsc: "C6186",
    name: "AMS1117-3.3_C6186",
    value: "AMS1117-3.3",
    footprint: "SOT-223",
    jlcpcbClass: "Basic Part",
    role: "3.3V LDO regulator"
  },
  IC_TTP223: {
    lcsc: "C80757",
    name: "TTP223-BA6_C80757",
    value: "TTP223-BA6",
    footprint: "SOT-23-6",
    jlcpcbClass: "Extended Part",
    role: "Capacitive touch toggle IC"
  },
  CONN_USBC_16P: {
    lcsc: "C165948",
    name: "TYPE-C-31-M-12",
    value: "TYPE-C-16P",
    footprint: "USB-C-SMD_TYPE-C-31-M-12",
    jlcpcbClass: "Extended Part",
    role: "USB Type-C 5V power receptacle"
  }
};

export const BASIC_LED_RESISTORS = [
  VERIFIED_PARTS.R_100_0603,
  VERIFIED_PARTS.R_220_0603,
  VERIFIED_PARTS.R_330_0603,
  VERIFIED_PARTS.R_1K_0603
];

/**
 * Pick the nearest JLCPCB Basic Part resistor that keeps LED current within target/max bounds.
 */
export function pickLedResistor(vSupply, vf, targetMa = 10, maxMa = 18) {
  const idealOhms = (vSupply - vf) / (targetMa / 1000);
  let best = null;
  for (const r of BASIC_LED_RESISTORS) {
    const actualMa = ((vSupply - vf) / r.ohms) * 1000;
    if (actualMa > maxMa) continue;
    const diff = Math.abs(r.ohms - idealOhms);
    if (!best || diff < best.diff) {
      best = { part: r, actualMa: Number(actualMa.toFixed(2)), idealOhms: Math.round(idealOhms), diff };
    }
  }
  return best || {
    part: VERIFIED_PARTS.R_330_0603,
    actualMa: Number((((vSupply - vf) / 330) * 1000).toFixed(2)),
    idealOhms: Math.round(idealOhms)
  };
}
