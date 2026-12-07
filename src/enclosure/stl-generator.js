import fs from "node:fs";
import path from "node:path";

/**
 * Zero-dependency binary STL writer for parametric Bambu Studio enclosures.
 * Uses the exact same mm coordinates as the solved PCB (Single Source of Truth).
 */
class StlBuilder {
  constructor() {
    this.tris = [];
  }

  addTri(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    this.tris.push([nx, ny, nz, a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]]);
  }

  addQuad(a, b, c, d) {
    this.addTri(a, b, c);
    this.addTri(a, c, d);
  }

  /** Axis-aligned solid box from [x0,y0,z0] to [x1,y1,z1] */
  addBox(x0, y0, z0, x1, y1, z1) {
    if (x1 <= x0 || y1 <= y0 || z1 <= z0) return;
    const p000 = [x0, y0, z0], p100 = [x1, y0, z0], p110 = [x1, y1, z0], p010 = [x0, y1, z0];
    const p001 = [x0, y0, z1], p101 = [x1, y0, z1], p111 = [x1, y1, z1], p011 = [x0, y1, z1];
    this.addQuad(p000, p010, p110, p100);
    this.addQuad(p001, p101, p111, p011);
    this.addQuad(p000, p100, p101, p001);
    this.addQuad(p110, p010, p011, p111);
    this.addQuad(p010, p000, p001, p011);
    this.addQuad(p100, p110, p111, p101);
  }

  /** Hollow vertical tube (real M2 self-tapping screw boss!) */
  addHollowCylinder(cx, cy, z0, z1, rOut, rIn, segments = 24) {
    if (z1 <= z0 || rOut <= rIn) return;
    for (let i = 0; i < segments; i++) {
      const a0 = (2 * Math.PI * i) / segments;
      const a1 = (2 * Math.PI * (i + 1)) / segments;
      const ox0 = cx + rOut * Math.cos(a0), oy0 = cy + rOut * Math.sin(a0);
      const ox1 = cx + rOut * Math.cos(a1), oy1 = cy + rOut * Math.sin(a1);
      const ix0 = cx + rIn * Math.cos(a0), iy0 = cy + rIn * Math.sin(a0);
      const ix1 = cx + rIn * Math.cos(a1), iy1 = cy + rIn * Math.sin(a1);
      // Outer wall
      this.addQuad([ox0, oy0, z0], [ox1, oy1, z0], [ox1, oy1, z1], [ox0, oy0, z1]);
      // Inner wall (reversed winding)
      this.addQuad([ix1, iy1, z0], [ix0, iy0, z0], [ix0, iy0, z1], [ix1, iy1, z1]);
      // Top ring
      this.addQuad([ox0, oy0, z1], [ox1, oy1, z1], [ix1, iy1, z1], [ix0, iy0, z1]);
      // Bottom ring
      this.addQuad([ix0, iy0, z0], [ix1, iy1, z0], [ox1, oy1, z0], [ox0, oy0, z0]);
    }
  }

  /** Plate with a horizontal row of rectangular cutouts (used for MacroPad 4-key top plate) */
  addPlateWithRowCutouts(x0, y0, x1, y1, z0, z1, holes) {
    if (!holes.length) {
      this.addBox(x0, y0, z0, x1, y1, z1);
      return;
    }
    const sorted = [...holes].sort((a, b) => a.x0 - b.x0);
    const bandY0 = Math.min(...sorted.map((h) => h.y0));
    const bandY1 = Math.max(...sorted.map((h) => h.y1));

    // Bottom strip below key row
    this.addBox(x0, y0, z0, x1, bandY0, z1);
    // Top strip above key row
    this.addBox(x0, bandY1, z0, x1, y1, z1);

    // Pillars between cutouts inside the key band
    let curX = x0;
    for (const h of sorted) {
      if (h.x0 > curX) this.addBox(curX, bandY0, z0, h.x0, bandY1, z1);
      if (h.y0 > bandY0) this.addBox(h.x0, bandY0, z0, h.x1, h.y0, z1);
      if (h.y1 < bandY1) this.addBox(h.x0, h.y1, z0, h.x1, bandY1, z1);
      curX = Math.max(curX, h.x1);
    }
    if (curX < x1) this.addBox(curX, bandY0, z0, x1, bandY1, z1);
  }

  toBinaryBuffer(headerText = "Jambu Parametric Enclosure STL") {
    const count = this.tris.length;
    const buf = Buffer.alloc(84 + count * 50);
    buf.write(headerText.slice(0, 80), 0, "ascii");
    buf.writeUInt32LE(count, 80);
    let offset = 84;
    for (const t of this.tris) {
      for (let i = 0; i < 12; i++) {
        buf.writeFloatLE(t[i], offset);
        offset += 4;
      }
      buf.writeUInt16LE(0, offset);
      offset += 2;
    }
    return buf;
  }
}

/**
 * Generates matching Bambu-ready 3D printable enclosure STLs directly from solved PCB geometry:
 *   - enclosure-base.stl (USB-C cutout + 4 hollow M2 screw bosses)
 *   - enclosure-top-plate.stl (if button-hole features exist) OR enclosure-diffuser-lid.stl
 *   - enclosure-keycaps.stl (printable flanged keycap plungers when button-hole features exist!)
 */
export function generateEnclosureStls(solved, encSpec, outDir) {
  fs.mkdirSync(outDir, { recursive: true });

  const wall = encSpec.wallThicknessMm ?? 2.0;
  const clear = encSpec.clearanceMm ?? 0.4;
  const floorT = 2.0;
  const standoffH = 3.0;
  const baseH = encSpec.baseHeightMm ?? 10.0;
  const lidH = encSpec.lidHeightMm ?? 7.5;
  const pcbW = solved.board.widthMm;
  const pcbH = solved.board.heightMm;

  const innerW = pcbW + clear * 2;
  const innerH = pcbH + clear * 2;
  const outerW = innerW + wall * 2;
  const outerH = innerH + wall * 2;
  const ox = wall + clear;
  const oy = wall + clear;

  // --- 1. Base enclosure (USB-C cutout + 4 hollow M2 screw bosses) ---
  const base = new StlBuilder();
  base.addBox(0, 0, 0, outerW, outerH, floorT);
  base.addBox(0, 0, floorT, wall, outerH, baseH);
  base.addBox(outerW - wall, 0, floorT, outerW, outerH, baseH);
  base.addBox(wall, outerH - wall, floorT, outerW - wall, outerH, baseH);

  const usbX = ox + solved.board.usbPos.xMm;
  const cutW = encSpec.usbCutoutWidthMm ?? 10.0;
  const cutH = encSpec.usbCutoutHeightMm ?? 4.2;
  const cutX0 = Math.max(wall + 1, usbX - cutW / 2);
  const cutX1 = Math.min(outerW - wall - 1, usbX + cutW / 2);
  const cutZ0 = floorT + standoffH + (solved.board.thicknessMm || 1.6) - 0.5;
  const cutZ1 = Math.min(baseH, cutZ0 + cutH);

  base.addBox(wall, 0, floorT, cutX0, wall, baseH);
  base.addBox(cutX1, 0, floorT, outerW - wall, wall, baseH);
  if (cutZ0 > floorT) base.addBox(cutX0, 0, floorT, cutX1, wall, cutZ0);
  if (baseH > cutZ1) base.addBox(cutX0, 0, cutZ1, cutX1, wall, baseH);

  // 4 hollow M2 screw bosses (outer 5.2mm, inner 2.0mm self-tapping bore)
  for (const h of solved.board.mountingHoles) {
    base.addHollowCylinder(ox + h.xMm, oy + h.yMm, floorT, floorT + standoffH, 2.6, 1.0, 24);
  }

  const basePath = path.join(outDir, "enclosure-base.stl");
  fs.writeFileSync(basePath, base.toBinaryBuffer(`Jambu Base ${outerW.toFixed(1)}x${outerH.toFixed(1)}x${baseH.toFixed(1)}mm`));

  const files = [
    { name: "enclosure-base.stl", path: basePath, triangles: base.tris.length, bytes: fs.statSync(basePath).size }
  ];

  // Check if board has tactile macro keys requiring real top-plate openings + printable keycaps
  const buttonHoles = (solved.enclosureFeatures || []).filter((f) => f.type === "button-hole");
  const lipClear = 0.25;
  const lipT = 1.4;
  const lipH = 2.5;
  const lx0 = wall + lipClear, ly0 = wall + lipClear;
  const lx1 = outerW - wall - lipClear, ly1 = outerH - wall - lipClear;

  if (buttonHoles.length > 0) {
    // --- 2A. MacroPad Top Plate with exact keycap cutouts ---
    const topT = 2.0;
    const lid = new StlBuilder();
    lid.addBox(0, 0, 0, wall, outerH, lidH - topT);
    lid.addBox(outerW - wall, 0, 0, outerW, outerH, lidH - topT);
    lid.addBox(wall, 0, 0, outerW - wall, wall, lidH - topT);
    lid.addBox(wall, outerH - wall, 0, outerW - wall, outerH, lidH - topT);

    const holesRects = buttonHoles.map((b) => {
      const hw = (b.widthMm || 9.4) / 2;
      const hh = (b.heightMm || 9.4) / 2;
      return { x0: ox + b.xMm - hw, y0: oy + b.yMm - hh, x1: ox + b.xMm + hw, y1: oy + b.yMm + hh };
    });
    lid.addPlateWithRowCutouts(0, 0, outerW, outerH, lidH - topT, lidH, holesRects);

    // Snap-fit inner alignment lip
    lid.addBox(lx0, ly0, -lipH, lx0 + lipT, ly1, 0);
    lid.addBox(lx1 - lipT, ly0, -lipH, lx1, ly1, 0);
    lid.addBox(lx0 + lipT, ly0, -lipH, lx1 - lipT, ly0 + lipT, 0);
    lid.addBox(lx0 + lipT, ly1 - lipT, -lipH, lx1 - lipT, ly1, 0);

    const lidPath = path.join(outDir, "enclosure-top-plate.stl");
    fs.writeFileSync(lidPath, lid.toBinaryBuffer(`Jambu Top Plate ${buttonHoles.length} Keys`));
    files.push({ name: "enclosure-top-plate.stl", path: lidPath, triangles: lid.tris.length, bytes: fs.statSync(lidPath).size });

    // --- 3. Printable Flanged Keycap Plungers (1 per macro key, laid flat on Bambu bed) ---
    const caps = new StlBuilder();
    const pitch = 14.0;
    for (let i = 0; i < buttonHoles.length; i++) {
      const kx = i * pitch;
      // Anti-fallout bottom flange (11.2 x 11.2 x 1.2mm) — stays trapped under top plate
      caps.addBox(kx, 0, 0, kx + 11.2, 11.2, 1.2);
      // Center actuator stem protruding down 1.5mm? Placed upward for support-free flat printing:
      // Keycap body (8.8 x 8.8 x 5.2mm) — glides smoothly through 9.4 x 9.4mm opening
      caps.addBox(kx + 1.2, 1.2, 1.2, kx + 10.0, 10.0, 6.4);
    }
    const capsPath = path.join(outDir, `enclosure-keycaps-x${buttonHoles.length}.stl`);
    fs.writeFileSync(capsPath, caps.toBinaryBuffer(`Jambu Keycaps x${buttonHoles.length}`));
    files.push({ name: path.basename(capsPath), path: capsPath, triangles: caps.tris.length, bytes: fs.statSync(capsPath).size });
  } else {
    // --- 2B. Translucent Diffuser Lid (for touch nightlight) ---
    const diffuserT = 0.8;
    const lid = new StlBuilder();
    lid.addBox(0, 0, 0, wall, outerH, lidH - diffuserT);
    lid.addBox(outerW - wall, 0, 0, outerW, outerH, lidH - diffuserT);
    lid.addBox(wall, 0, 0, outerW - wall, wall, lidH - diffuserT);
    lid.addBox(wall, outerH - wall, 0, outerW - wall, outerH, lidH - diffuserT);
    lid.addBox(0, 0, lidH - diffuserT, outerW, outerH, lidH);
    lid.addBox(lx0, ly0, -lipH, lx0 + lipT, ly1, 0);
    lid.addBox(lx1 - lipT, ly0, -lipH, lx1, ly1, 0);
    lid.addBox(lx0 + lipT, ly0, -lipH, lx1 - lipT, ly0 + lipT, 0);
    lid.addBox(lx0 + lipT, ly1 - lipT, -lipH, lx1 - lipT, ly1, 0);

    const lidPath = path.join(outDir, "enclosure-diffuser-lid.stl");
    fs.writeFileSync(lidPath, lid.toBinaryBuffer(`Jambu Diffuser Lid ${outerW.toFixed(1)}x${outerH.toFixed(1)}x${lidH.toFixed(1)}mm`));
    files.push({ name: "enclosure-diffuser-lid.stl", path: lidPath, triangles: lid.tris.length, bytes: fs.statSync(lidPath).size });
  }

  return {
    outerDimensionsMm: { width: Number(outerW.toFixed(2)), height: Number(outerH.toFixed(2)), totalZ: Number((baseH + lidH).toFixed(2)) },
    usbCutoutMm: { centerX: Number(usbX.toFixed(2)), width: cutW, height: cutH, zBottom: Number(cutZ0.toFixed(2)) },
    standoffCount: solved.board.mountingHoles.length,
    keyCutoutCount: buttonHoles.length,
    files
  };
}
