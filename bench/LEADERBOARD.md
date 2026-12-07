# Jambu Bench — 多模型硬件许愿能力天梯评测

> 测试集：`bench/prompts.json`（共 6 道自由组合许愿题，覆盖纯硬件触摸灯、ESP32-C3 + OLED + 按键、自动 3.3V LDO 注入、Strapping 启动脚保护与基础库选型）

| 模型 / 引擎 | 用例数 | Spec 合法率 | 图谱求解通过率 | 积木召回率 | 平均立创基础库占比 | 平均耗时 (ms) | 平均 Tokens |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Jambu Deterministic Baseline** (`local-rules`) | 6 | 100% | 100% | 100% | 91.8% | 0.2 | - |

_可通过 `node bench/run-bench.js --config bench/models.json` 接入任意 DeepSeek / Qwen / Gemini / Claude OpenAI-Compatible 模型一键复现评测。_