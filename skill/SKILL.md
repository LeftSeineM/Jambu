---
name: jambu
description: Jambu (JLC + Bambu) — Wish-to-Board Hardware Slicer for LCEDA Pro (.eprj3 + CLI). Turns a user's natural-language hardware wish into a verified JLCEDA .eprj3 project, JLCPCB Basic-Part manufacturing pack (Gerber/BOM/CPL), matching Bambu Studio 3D-printable enclosure STL, self-test firmware, and an interactive HTML slice report.
---

# Jambu Hardware Slicer Skill

## 核心原则
1. **LLM 做决策，确定性引擎做几何与电气校验**：绝不使用 Computer Use 点击画线，绝不手算复杂 PCB 铜线坐标。
2. **基础库优先（¥0 换料费）**：所有选型优先调用 `lceda-pro` CLI 的 `lib_Device.getByLcscIds` 核验 `JLCPCB Part Class === "Basic Part"`。
3. **单一真相源（Single Source of Truth）**：所有板框、定位孔、接口位置、外设引脚均收敛到 `jambu.spec.json`，由该文件同步驱动 PCB、外壳 STL 与自检固件。
4. **真实客户端闭环**：必须通过 `lceda-pro` CLI 跑通客户端真实网表/DRC/导出，并在交付报告中如实展示实测结果。

## 标准工作流
1. **环境检查**：运行 `node src/cli.js doctor`，确认 `lceda-pro` 客户端版本与桥接连接正常。
2. **许愿转规格（Wish → Spec）**：将用户自然语言需求整理为 `jambu.spec.json`（含板框尺寸/圆角、供电、功能积木、自定义丝印、外壳参数），向用户确认关键参数。
3. **约束求解与切片**：运行 `node src/cli.js slice --spec <spec.json> --out <dir>`：
   - 电气与基础库校验（电压域、限流电阻、功耗、C 编号 Basic Part 校验）
   - 生成 `.eprj3` 工程并驱动 `lceda-pro` CLI 导入 PCB、分区布局、自动布线、铺铜与真实 DRC 检查
   - 导出 Gerber / BOM / Pick&Place 坐标 / 2D&3D 预览图
   - 基于同一份机械坐标生成适配 Bambu Studio 的 3D 外壳 `.stl`
   - 生成单文件 HTML《硬件切片报告》
4. **交付与复核**：向用户返回切片报告路径、关键指标（DRC 报错数、基础库占比、板框尺寸）以及后续打板/打壳建议。
