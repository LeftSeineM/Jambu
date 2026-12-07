import fs from "node:fs";
import path from "node:path";

/**
 * Generates a self-contained, Bambu-Studio-inspired interactive HTML Hardware Slicer Report.
 */
export function generateSliceReportHtml(solved, liveBom, enclosure, edaBuild, outPath) {
  const w = solved.board.widthMm;
  const h = solved.board.heightMm;
  const scale = 6; // 1mm = 6px in SVG
  const pad = 28;
  const svgW = w * scale + pad * 2;
  const svgH = h * scale + pad * 2;
  const mapX = (xMm) => pad + xMm * scale;
  const mapY = (yMm) => pad + (h - yMm) * scale; // Y-up -> SVG Y-down

  const holesSvg = solved.board.mountingHoles
    .map(
      (mh) =>
        `<circle cx="${mapX(mh.xMm)}" cy="${mapY(mh.yMm)}" r="${(mh.diameterMm / 2) * scale}" fill="#0f172a" stroke="#f59e0b" stroke-width="2" />`
    )
    .join("\n");

  const compsSvg = solved.components
    .map((c) => {
      const cx = mapX(c.pcb.xMm);
      const cy = mapY(c.pcb.yMm);
      const isUsb = c.ref === "J1";
      const isLed = c.ref.startsWith("D");
      const isIc = c.ref === "U1" || c.ref === "Q1";
      const rw = isUsb ? 9.0 * scale : isIc ? 3.2 * scale : 2.2 * scale;
      const rh = isUsb ? 7.2 * scale : isIc ? 3.0 * scale : 1.4 * scale;
      const fill = isUsb ? "#94a3b8" : isLed ? "#fef08a" : isIc ? "#1e293b" : "#334155";
      const stroke = isLed ? "#facc15" : isUsb ? "#e2e8f0" : "#38bdf8";
      return `
        <g transform="translate(${cx.toFixed(1)},${cy.toFixed(1)}) rotate(${-c.pcb.angle})">
          <rect x="${(-rw / 2).toFixed(1)}" y="${(-rh / 2).toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="1.3" />
          ${isLed ? `<circle cx="0" cy="0" r="3.5" fill="#fde047" opacity="0.85" />` : ""}
        </g>
        <text x="${cx.toFixed(1)}" y="${(cy - rh / 2 - 4).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="9" font-family="monospace">${c.ref}</text>
      `;
    })
    .join("\n");

  const bomRows = (liveBom?.enrichedBom || solved.bom)
    .map((b) => {
      const isBasic = b.jlcpcbClass === "Basic Part";
      const badge = isBasic
        ? `<span class="badge ok">Basic Part · ¥0</span>`
        : `<span class="badge warn">Extended Part</span>`;
      return `
        <tr>
          <td><code>${b.lcsc}</code></td>
          <td>${b.name}</td>
          <td>${b.value || "-"}</td>
          <td>${b.footprint}</td>
          <td>${b.qty}</td>
          <td><code>${b.refs.join(", ")}</code></td>
          <td>${badge}</td>
        </tr>`;
    })
    .join("\n");

  const constraintRows = solved.constraints
    .map(
      (c) => `
      <div class="check-item ${c.pass ? "pass" : "fail"}">
        <span class="dot">${c.pass ? "✓" : "✗"}</span>
        <div>
          <div class="check-title">${c.name}</div>
          <div class="check-detail">${c.detail}</div>
        </div>
      </div>`
    )
    .join("\n");

  const shotsHtml = (edaBuild?.screenshots || []).length
    ? `<div class="card" style="margin-bottom:24px;">
        <h2>嘉立创 EDA 4.1.126 实拍画布渲染 <span class="badge ok">${edaBuild.screenshots.length} 张</span></h2>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px;">
          ${edaBuild.screenshots
            .map((p) => {
              const rel = path.relative(path.dirname(outPath), p).replace(/\\/g, "/");
              const label = path.basename(p);
              return `<div style="background:#090d16;border:1px solid #1e293b;border-radius:10px;padding:10px;">
                <div style="font-size:12px;color:#9ca3af;margin-bottom:8px;"><code>${label}</code></div>
                <img src="${rel}" alt="${label}" style="width:100%;border-radius:6px;display:block;" />
              </div>`;
            })
            .join("")}
        </div>
      </div>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Jambu 硬件切片报告 — ${solved.name}</title>
<style>
  :root { --bg: #0b1120; --card: #111827; --border: #1f2937; --text: #f3f4f6; --muted: #9ca3af; --green: #10b981; --amber: #f59e0b; --cyan: #06b6d4; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); line-height: 1.5; }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 28px 20px 60px; }
  .hero { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; border-bottom: 1px solid var(--border); padding-bottom: 20px; margin-bottom: 24px; }
  .brand { font-size: 13px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--green); font-weight: 700; }
  h1 { margin: 6px 0 8px; font-size: 28px; }
  .wish { color: var(--muted); font-size: 14px; max-width: 720px; background: #0f172a; border-left: 3px solid var(--green); padding: 10px 14px; border-radius: 6px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 24px; }
  .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
  .kpi-label { font-size: 12px; color: var(--muted); }
  .kpi-val { font-size: 24px; font-weight: 700; margin-top: 4px; color: var(--text); }
  .kpi-sub { font-size: 12px; color: var(--green); margin-top: 2px; }
  .grid { display: grid; grid-template-columns: 1.05fr 1fr; gap: 20px; margin-bottom: 24px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; }
  .card h2 { margin: 0 0 14px; font-size: 16px; display: flex; justify-content: space-between; align-items: center; }
  .svg-box { display: flex; justify-content: center; align-items: center; background: #090d16; border-radius: 10px; padding: 12px; border: 1px solid #1e293b; }
  .check-item { display: flex; gap: 10px; padding: 10px 12px; border-radius: 8px; background: #0f172a; margin-bottom: 8px; border: 1px solid #1e293b; }
  .check-item.pass .dot { color: var(--green); font-weight: 800; }
  .check-item.fail .dot { color: #ef4444; font-weight: 800; }
  .check-title { font-size: 13px; font-weight: 600; }
  .check-detail { font-size: 12px; color: var(--muted); }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); }
  th { color: var(--muted); font-weight: 600; font-size: 12px; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; }
  .badge.ok { background: rgba(16,185,129,0.16); color: #34d399; }
  .badge.warn { background: rgba(245,158,11,0.16); color: #fbbf24; }
  .artifacts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-top: 20px; }
  .art { background: #0f172a; border: 1px solid #1e293b; border-radius: 10px; padding: 14px; }
  .art h3 { margin: 0 0 6px; font-size: 14px; color: var(--cyan); }
  .art p { margin: 0; font-size: 12px; color: var(--muted); word-break: break-all; }
  code { font-family: Consolas, monospace; font-size: 12px; color: #93c5fd; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <div>
      <div class="brand">JAMBU HARDWARE SLICER · JLCEDA + BAMBU</div>
      <h1>${solved.name}</h1>
      <div class="wish">「${solved.wish}」</div>
    </div>
    <div>
      <span class="badge ok">切片就绪 · 机电软同源</span>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">PCB 板框与层数</div>
      <div class="kpi-val">${w} × ${h} mm</div>
      <div class="kpi-sub">2 层板 · 符合嘉立创免费/低价打板</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">立创基础库占比 (按颗数)</div>
      <div class="kpi-val">${solved.bomStats.basicQtyRatioPct}%</div>
      <div class="kpi-sub">${liveBom?.verified ? `CLI 实时验明 ${liveBom.matchedCount}/${liveBom.totalUnique} 种料` : "本地验证库"}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">电气总功耗</div>
      <div class="kpi-val">${solved.electrical.totalCurrentMa} mA</div>
      <div class="kpi-sub">${solved.electrical.totalPowerMw} mW @ ${solved.electrical.vBus}V USB-C</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">拓竹 3D 外壳尺寸</div>
      <div class="kpi-val">${enclosure.outerDimensionsMm.width} × ${enclosure.outerDimensionsMm.height} mm</div>
      <div class="kpi-sub">底壳 + 柔光顶盖 · ${enclosure.standoffCount} 颗 M2 螺柱对齐</div>
    </div>
  </div>

  <div class="grid">
    <div class="card">
      <h2>PCB 同源布局预览 (Y-Up · mm) <span class="badge ok">${solved.components.length} 颗器件</span></h2>
      <div class="svg-box">
        <svg width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">
          <rect x="${pad}" y="${pad}" width="${w * scale}" height="${h * scale}" rx="${(solved.board.cornerRadiusMm || 4) * scale}" fill="#064e3b" stroke="#10b981" stroke-width="2.5" />
          <circle cx="${mapX(solved.board.ringCenter.xMm)}" cy="${mapY(solved.board.ringCenter.yMm)}" r="${solved.board.ringCenter.radiusMm * scale}" fill="none" stroke="#34d399" stroke-dasharray="4 4" opacity="0.35" />
          ${holesSvg}
          ${compsSvg}
          <text x="${mapX(w / 2)}" y="${pad + 16}" text-anchor="middle" fill="#a7f3d0" font-size="11" font-family="monospace">${solved.board.silkscreenTitle || "JAMBU"}</text>
        </svg>
      </div>
    </div>

    <div class="card">
      <h2>约束求解与切片体检 <span class="badge ok">${solved.constraints.filter((c) => c.pass).length}/${solved.constraints.length} PASS</span></h2>
      ${constraintRows}
      <div class="check-item pass">
        <span class="dot">✓</span>
        <div>
          <div class="check-title">拓竹 3D 外壳同源生成 (Bambu Studio Ready)</div>
          <div class="check-detail">USB-C 开口 X=${enclosure.usbCutoutMm.centerX}mm (${enclosure.usbCutoutMm.width}×${enclosure.usbCutoutMm.height}mm)，已自动导出底壳与 0.8mm 柔光顶盖 STL</div>
        </div>
      </div>
      <div class="check-item ${edaBuild?.ok ? "pass" : "fail"}">
        <span class="dot">${edaBuild?.ok ? "✓" : "!"}</span>
        <div>
          <div class="check-title">嘉立创 EDA CLI 实测状态</div>
          <div class="check-detail">${edaBuild?.summary || "等待 4.1.126 升级后跑通全量 .eprj3 构建与 DRC 导出"}</div>
        </div>
      </div>
    </div>
  </div>

  ${shotsHtml}

  <div class="card">
    <h2>立创商城 BOM 物料清单（Basic Part 优先）</h2>
    <table>
      <thead>
        <tr><th>立创编号</th><th>型号</th><th>阻容/参数</th><th>封装</th><th>数量</th><th>位号</th><th>立创库级别</th></tr>
      </thead>
      <tbody>
        ${bomRows}
      </tbody>
    </table>
    <div class="artifacts">
      <div class="art">
        <h3>1. 嘉立创制造包 (可直接下单)</h3>
        <p>${
          (edaBuild?.manufactureFiles || []).length
            ? edaBuild.manufactureFiles.map((f) => `${f.name} (${(f.bytes / 1024).toFixed(1)} KB)`).join("<br/>")
            : edaBuild?.projectDir || "eprj3/"
        }</p>
      </div>
      <div class="art">
        <h3>2. 拓竹 3D 打印外壳 (STL)</h3>
        <p>${enclosure.files.map((f) => `${f.name} (${f.triangles} tris · ${(f.bytes / 1024).toFixed(1)} KB)`).join("<br/>")}</p>
      </div>
      <div class="art">
        <h3>3. 自愈与切片元数据</h3>
        <p>Client PCB DRC 违例: <b>${edaBuild?.drcResult?.violationCount ?? "-"}</b><br/>自动修复次数: <b>${(edaBuild?.healLog || []).length}</b><br/>单一真相源: <code>solved-design.json</code></p>
      </div>
    </div>
  </div>
</div>
</body>
</html>`;

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, "utf-8");
  return outPath;
}
