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
    // Bottom (-Z)
    this.addQuad(p000, p010, p110, p100);
    // Top (+Z)
    this.addQuad(p001, p101, p111, p011);
    // Front (-Y)
    this.addQuad(p000, p100, p101, p001);
    // Back (+Y)
    this.addQuad(p110, p010, p011, p111);
    // Left (-X)
    this.addQuad(p010, p000, p001, p011);
    // Right (+X)
    this.addQuad(p100, p110, p111, p101);
  }

  /** Vertical cylinder (e.g. M2 PCB standoff) */
  addCylinder(cx, cy, z0, z1, radius, segments = 20) {
    if (z1 <= z0 || radius <= 0) return;
    for (let i = 0; i < segments; i++) {
      const a0 = (2 * Math.PI * i) / segments;
      const a1 = (2 * Math.PI * (i + 1)) / segments;
      const x0 = cx + radius * Math.cos(a0), y0 = cy + radius * Math.sin(a0);
      const x1 = cx + radius * Math.cos(a1), y1 = cy + radius * Math.sin(a1);
      // Side
      this.addQuad([x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]);
      // Top & bottom caps
      this.addTri([cx, cy, z1], [x0, y0, z1], [x1, y1, z1]);
      this.addTri([cx, cy, z0], [x1, y1, z0], [x0, y0, z0]);
    }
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
 * Generates matching Bambu-ready 3D printable base + translucent diffuser lid STLs
 * directly from the solved PCB dimensions, mounting holes, and USB-C port coordinates.
 */
export function generateEnclosureStls(solved, encSpec, outDir) {
  fs.mkdirSync(outDir, { recursive: true });

  const wall = encSpec.wallThicknessMm ?? 2.0;
  const clear = encSpec.clearanceMm ?? 0.4;
  const floorT = 2.0;
  const standoffH = 3.0;
  const baseH = encSpec.baseHeightMm ?? 10.0;
  const lidH = encSpec.lidHeightMm ?? 8.0;
  const pcbW = solved.board.widthMm;
  const pcbH = solved.board.heightMm;

  const innerW = pcbW + clear * 2;
  const innerH = pcbH + clear * 2;
  const outerW = innerW + wall * 2;
  const outerH = innerH + wall * 2;

  // Offset so PCB origin (0,0) sits at (wall + clear, wall + clear) inside enclosure
  const ox = wall + clear;
  const oy = wall + clear;

  // --- 1. Base enclosure (with exact USB-C cutout & M2 standoffs) ---
  const base = new StlBuilder();
  // Floor
  base.addBox(0, 0, 0, outerW, outerH, floorT);
  // Left wall (-X)
  base.addBox(0, 0, floorT, wall, outerH, baseH);
  // Right wall (+X)
  base.addBox(outerW - wall, 0, floorT, outerW, outerH, baseH);
  // Back wall (+Y)
  base.addBox(wall, outerH - wall, floorT, outerW - wall, outerH, baseH);

  // Front wall (-Y) split around exact USB-C receptacle cutout
  const usbX = ox + solved.board.usbPos.xMm;
  const cutW = encSpec.usbCutoutWidthMm ?? 10.0;
  const cutH = encSpec.usbCutoutHeightMm ?? 4.2;
  const cutX0 = Math.max(wall + 1, usbX - cutW / 2);
  const cutX1 = Math.min(outerW - wall - 1, usbX + cutW / 2);
  const cutZ0 = floorT + standoffH + (solved.board.thicknessMm || 1.6) - 0.5;
  const cutZ1 = Math.min(baseH, cutZ0 + cutH);

  // Left segment of front wall
  base.addBox(wall, 0, floorT, cutX0, wall, baseH);
  // Right segment of front wall
  base.addBox(cutX1, 0, floorT, outerW - wall, wall, baseH);
  // Sill below USB-C cutout
  if (cutZ0 > floorT) {
    base.addBox(cutX0, 0, floorT, cutX1, wall, cutZ0);
  }
  // Lintel above USB-C cutout (if wall extends above it)
  if (baseH > cutZ1) {
    base.addBox(cutX0, 0, cutZ1, cutX1, wall, baseH);
  }

  // 4 internal M2 PCB standoffs aligned to exact solved mounting holes
  for (const h of solved.board.mountingHoles) {
    base.addCylinder(ox + h.xMm, oy + h.yMm, floorT, floorT + standoffH, 2.4, 20);
  }

  const basePath = path.join(outDir, "enclosure-base.stl");
  fs.writeFileSync(basePath, base.toBinaryBuffer(`Jambu Base ${outerW.toFixed(1)}x${outerH.toFixed(1)}x${baseH.toFixed(1)}mm`));

  // --- 2. Translucent Diffuser Lid (snap-fit lip + thin diffuser ceiling) ---
  const lid = new StlBuilder();
  const diffuserT = 0.8; // 0.8mm (4 layers at 0.2mm) for warm light diffusion on Bambu PLA White
  const lipClear = 0.25;
  const lipT = 1.4;
  const lipH = 2.5;

  // Outer skirt of lid
  lid.addBox(0, 0, 0, wall, outerH, lidH - diffuserT);
  lid.addBox(outerW - wall, 0, 0, outerW, outerH, lidH - diffuserT);
  lid.addBox(wall, 0, 0, outerW - wall, wall, lidH - diffuserT);
  lid.addBox(wall, outerH - wall, 0, outerW - wall, outerH, lidH - diffuserT);
  // Diffuser roof
  lid.addBox(0, 0, lidH - diffuserT, outerW, outerH, lidH);
  // Inner snap-fit alignment lip (sits inside base walls)
  const lx0 = wall + lipClear, ly0 = wall + lipClear;
  const lx1 = outerW - wall - lipClear, ly1 = outerH - wall - lipClear;
  lid.addBox(lx0, ly0, -lipH, lx0 + lipT, ly1, 0);
  lid.addBox(lx1 - lipT, ly0, -lipH, lx1, ly1, 0);
  lid.addBox(lx0 + lipT, ly0, -lipH, lx1 - lipT, ly0 + lipT, 0);
  lid.addBox(lx0 + lipT, ly1 - lipT, -lipH, lx1 - lipT, ly1, 0);

  const lidPath = path.join(outDir, "enclosure-diffuser-lid.stl");
  fs.writeFileSync(lidPath, lid.toBinaryBuffer(`Jambu Diffuser Lid ${outerW.toFixed(1)}x${outerH.toFixed(1)}x${lidH.toFixed(1)}mm`));

  return {
    outerDimensionsMm: { width: Number(outerW.toFixed(2)), height: Number(outerH.toFixed(2)), totalZ: Number((baseH + lidH).toFixed(2)) },
    usbCutoutMm: { centerX: Number(usbX.toFixed(2)), width: cutW, height: cutH, zBottom: Number(cutZ0.toFixed(2)) },
    standoffCount: solved.board.mountingHoles.length,
    files: [
      { name: "enclosure-base.stl", path: basePath, triangles: base.tris.length, bytes: fs.statSync(basePath).size },
      { name: "enclosure-diffuser-lid.stl", path: lidPath, triangles: lid.tris.length, bytes: fs.statSync(lidPath).size }
    ]
  };
}
