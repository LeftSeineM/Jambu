# Jambu — 面向嘉立创EDA的「许愿式硬件切片机」

> **JLC + Bambu = 硬件界的拓竹**：一句话许愿，基于可组合立创基础库积木图谱与真实 `lceda-pro` CLI，端到端产出 **嘉立创可直接下单的 PCB 制造包 + 可直接拖进 Bambu Studio 的 3D 外壳 STL + 上电自检固件 + 单文件 HTML 硬件切片报告**。

## 核心特色

1. **通用可组合积木图谱编译器（告别写死模板）**：内置 8 类立创基础库认证积木（`usb-c-5v`、`ldo-3v3`、`ttp223-touch`、`mcu-esp32c3-min`、`mosfet-driver`、`led-ring`、`tact-button`、`i2c-oled-header`），支持自由混搭许愿；自动补全 3.3V 电源树与功率驱动，自动分配 MCU 引脚并保护 ESP32-C3 Strapping 启动脚（`GPIO2/8/9`）。
2. **一愿三产（机电软单一真相源）**：同一份 `jambu.spec.json` 同步编译 **① 嘉立创制造包（`Gerber.zip` + `BOM.xlsx` + `CPL.xlsx`） ② 拓竹 3D 打印外壳 `.stl`（4 颗 M2 螺柱与 USB-C 开口严丝合缝） ③ 引脚同源的 Arduino 自检固件**。
3. **零 Computer Use 自动布线 + DRC 自愈闭环**：基于 `lceda-pro 4.1.126` 真实客户端内核，自动完成原理图错位短线生成、官方器件导入、4 颗 M2 安装孔写入、封装重叠自动修复（Auto-Heal Loop）、原生自动布线、双面 GND 铺铜与真实 DRC 验收。
4. **立创基础库成本守门员 + `Jambu Bench` 多模型评测**：实时调用 `eda.lib_Device.getByLcscIds` 验明 `Basic Part` 占比，并提供 6 道自由组合评测集支持多模型横向对比。

## 目标验收表（已实测）

| 里程碑 | 验收项 | 实测指标（`JLCEDA Pro 4.1.126`） | 状态 |
|---|---|---|---|
| **M1** | 嘉立创 EDA CLI 连通与立创基础库实时校验 | `connected: true`，实时 `getByLcscIds` 核验通过 | ✅ 已完成 |
| **M2** | **Case 1：Type-C 桌面触摸氛围灯** (`50×50mm`) | 基础库 **91.7%** · 客户端 DRC **0 违例** · 制造包 3 份 + 实拍双图 + 拓竹 STL | ✅ 已通过 |
| **M3** | **Case 2：ESP32-C3 智能桌面摆件** (`65×65mm`) | 自动注入 LDO+MOSFET · 基础库 **94.1%** · 自愈 **2 轮** · 客户端 DRC **0 违例** · 含 `.ino` 固件 | ✅ 已通过 |
| **M4** | **Case 3：ESP32-S3 原生 USB HID 4 键宏键盘** (`76×52mm`) | 真实 41-pin `ESP32-S3-WROOM-1-N16R8` (`C2913202`) + USB-C 直连 + 自动注入 LDO/MOSFET · 基础库 **92.9%** · 客户端 DRC **0 违例** · 含 **3 件套拓竹外壳/键帽 STL** + 原生 USB HID `.ino` 固件 | ✅ 投产级通过 |
| **M5** | `Jambu Bench` 多模型实跑天梯 + 真打板/打壳实物视频 | 基准框架与 6 题集已就绪，待接入多模型 API 与实物实拍 | 🔄 进行中 |

## 快速开始

> 前置要求：本机安装并运行 **嘉立创 EDA 专业版 V4.1.94+**（实测版本 `4.1.126`），Node.js >= 18。

```bash
# 1. 检查嘉立创 EDA CLI 连通状态
npm run doctor

# 2. 一键运行 3 个完整可复现测试案例（真机生成 .eprj3 + Gerber/BOM/CPL + STL + 固件 + HTML 报告）
npm run case1
npm run case2
npm run case3

# 3. 自由一句话许愿（配置 .env 接入任意 OpenAI-Compatible 模型，或加 --offline 使用本地规则）
node src/cli.js wish "帮我做一个 60x60mm 带 8 颗白光 LED 的桌面触摸夜灯，正面印 MY DESK"

# 4. 运行 Jambu Bench 基准评测
npm run bench
```

## 目录结构

```text
Jambu/
├── skill/            # 标准 Agent Skill（兼容 Antigravity / Claude Code / Codex / Cursor）
├── src/
│   ├── blocks/       # 可组合立创基础库硬件积木注册表
│   ├── catalog/      # 实时核验的立创基础库器件目录
│   ├── spec/         # jambu.spec.json 严格校验器
│   ├── wish/         # 自然语言许愿 -> Spec 编译器（支持任意 OpenAI-Compatible API）
│   ├── solver/       # 通用积木图谱编译器（电源树自动注入 + MCU 引脚防冲突求解）
│   ├── eda/          # 无 Computer Use 的 .eprj3 构建、DRC 自愈、自动布线/铺铜与制造包导出
│   ├── enclosure/    # 同源参数化拓竹 3D 外壳二进制 STL 生成器
│   ├── firmware/     # 同源引脚映射 Arduino 自检固件生成器
│   └── report/       # 单文件交互式 HTML 硬件切片报告生成器
├── cases/            # 3 个已真机跑通 0 DRC 违例的标准测试案例
│   ├── case1-touch-nightlight/
│   ├── case2-esp32-smart-desk/
│   └── case3-macropad-4key/
└── bench/            # Jambu Bench 多模型硬件能力评测套件
```

## 开源协议

Apache-2.0
