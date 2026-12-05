# Jambu — 面向嘉立创EDA的「许愿式硬件切片机」

> **JLC + Bambu = 硬件界的拓竹**：一句话许愿，端到端产出 **嘉立创可直接下单的 PCB 制造包 + 可直接拖进 Bambu Studio 的 3D 外壳 STL + 上电自检固件**。

## 为什么做 Jambu？

传统硬件开发哪怕画一块简单的桌面小夜灯，也需要经历器件选型、查手册、画原理图、PCB 布局布线、查 DRC、导出制造文件、再单独用 CAD 画外壳。

**Jambu** 站在嘉立创 EDA 专业版（`lceda-pro` CLI + `.eprj3` 工程格式）与官方 `easyeda-eprj3-skill` 的基础上，将硬件开发重构为 **Skill-First 的「硬件切片」体验**：

1. **一愿三产（机电软单一真相源）**：一份 `jambu.spec.json` 同时驱动 PCB 编译器、拓竹外壳 STL 编译器、固件编译器——改尺寸/灯数/接口，板子、外壳、代码三方严丝合缝联动更新。
2. **零 Computer Use 混合布线与 DRC 自愈**：LLM 只负责理解愿望与工程决策；电压域/电流/引脚约束求解、原理图分块正交连线、PCB 机械约束布局、CLI 自动布线与铺铜、真实 DRC 校验与修复全部代码化、可 100% 复现。
3. **立创基础库 ¥0 换料费守门员**：实时调用 `eda.lib_Device.getByLcscIds` 核验 `Basic Part` 属性，确保低成本直接打板贴片。
4. **单文件交互式《硬件切片报告》**：每次切片自动生成包含 2D/3D 预览、BOM 成本明细、DRC 绿灯徽章、外壳预览与一键交付路径的 HTML 报告。

## 目标验收表

| 里程碑 | 验收项 | 状态 |
|---|---|---|
| M1 | 嘉立创 EDA 专业版 CLI（`4.1.126+`）连通与立创基础库实时校验 | 进行中 |
| M2 | Case 1：Type-C 桌面触摸氛围灯（全基础库 `.eprj3` + 自动布线/铺铜/DRC + Gerber/BOM/坐标 + 外壳 STL + 切片报告） | 进行中 |
| M3 | Case 2：ESP32-C3 桌面温湿度监测仪（含 Strapping 引脚约束求解 + 自检固件） | 待启动 |
| M4 | Case 3：USB-C 迷你 4 键宏键盘 / 旋钮控制器（机械定位与外壳开孔联动） | 待启动 |
| M5 | `jambu bench` 多模型横向评测基准 + 实打板/打壳实物验证与演示视频 | 待启动 |

## 目录结构

```text
Jambu/
├── skill/            # 标准 Agent Skill（即插即用，兼容 Antigravity / Claude Code / Codex / Cursor）
├── src/
│   ├── spec/         # Jambu Spec Schema 与参数校验
│   ├── catalog/      # 立创基础库验证积木目录（Basic Part 优先）
│   ├── solver/       # 电气与机械约束求解器（电压域/限流/功耗/引脚防冲突）
│   ├── eda/          # 无 Computer Use 的 .eprj3 生成与 lceda-pro CLI 切片引擎
│   ├── enclosure/    # 与 PCB 坐标同源的参数化 3D 外壳 STL 生成器（适配 Bambu Studio）
│   ├── firmware/     # 同源引脚映射的上电自检固件生成器
│   └── report/       # 单文件交互式 HTML 硬件切片报告生成器
├── cases/            # 可运行测试案例（Case 1 ~ Case 3+）
└── bench/            # 多模型硬件能力评测套件（Jambu Bench）
```

## 快速开始

```bash
# 1. 检查本机嘉立创 EDA 专业版 CLI 环境
npm run doctor

# 2. 运行 Case 1：Type-C 桌面触摸氛围灯全链路切片
npm run case1
```

## 开源协议

Apache-2.0
