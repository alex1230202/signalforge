# SignalForge

**把通信理论变成可复现的工程实验。**

一个可直接运行的数字通信链路实验工作台，面向本科课程实验、算法核验和通信工程作品集。支持 BPSK、QPSK、Gray 16-QAM、AWGN / Rayleigh 信道，集成误码率扫描、星座图、I/Q 序列、频谱、实验管理与结果对比。

本机单用户应用，**运行时零第三方依赖**：Node.js 原生 HTTP + Worker Threads + SQLite，浏览器使用原生 ES Modules 和 SVG。所有计算在本机执行，无 API Key、账号或云端服务要求。

![SignalForge 仿真实验工作台（v1.0）](docs/screenshots/workbench-desktop.png)

[仿真页移动端](docs/screenshots/workbench-mobile.png) · [v1.1 I/Q 分析截图](docs/screenshots/iq-desktop.png) · [后续路线](docs/ROADMAP.md)

## 30 秒启动

安装 **Node.js 24 或更高版本**，在项目根目录运行：

```sh
npm start
```

打开 **http://localhost:4318**。启动无需 npm install。第一次启动会实际运行一个 QPSK / AWGN 基准实验，供直接查看和复验。

Windows 可双击根目录的 `start.cmd`。关闭运行窗口或按 Ctrl+C 停止服务。

## 能做什么

| 能力 | 实现 |
|---|---|
| 数字链路 | 随机比特 → Gray 调制 → 信道 → 相干硬判决 → 性能统计 |
| 可复现实验 | 固定 PRNG、逐扫描点派生种子、配置快照、引擎版本 |
| 统计核验 | BER、实际误码数、95% Wilson 区间、理论参考、RMS EVM |
| 外部 I/Q 诊断 | CSV / CF32 导入，去直流、Welch 频谱、时域、散点和 PSD 导出 |
| 信号观察 | 接收星座图、96 个 I/Q 符号、256 点 Hann 窗双边周期图 |
| 实验管理 | 项目分类、自动保存、名称与笔记编辑、收藏、检索、状态筛选 |
| 后台执行 | 两路 Worker 并行、最多 12 个待执行任务、进度、取消、重启恢复 |
| 对比分析 | 最多三组实验同图对比，完整配置表帮助控制变量 |
| 数据交付 | 完整 JSON、逐点 CSV、可打印的独立 HTML 实验报告 |
| 易用性 | 明暗主题、移动端布局、快捷键、错误提示、导入配置 |

### 用 GNU Radio 样本验证 I/Q 分析

1. 打开左侧「I/Q 信号分析」，先点「加载双音样例」。主峰应为 **+6 kHz**，还应看到 **−9 kHz**。
2. 导入 `examples/gnuradio-dual-tone.cf32`。这是 GNU Radio 3.10.12.0 生成的合成数据，不是无线电实采；设置采样率 **48,000 Hz**、FFT **1,024**。
3. 检查分辨率 **46.875 Hz**、直流偏置约 **I=0.18、Q=−0.09**，并导出 1,024 个格点的双边 PSD。
4. 取消勾选「频谱去直流」后重新分析，观察 0 Hz 分量。时域和散点仍展示原始数据，不受此开关影响。

可读两列 `I,Q`（有无表头均可）和小端交错 float32（`.cf32`、`.cfile`、`.fc32`）。原始输入仅在浏览器 Web Worker 中处理，不发给服务器、不持久化；采样率由用户输入。详见 [I/Q 模型与限制](docs/IQ.md)。

### 建议先做的三次仿真实验

1. 运行默认 QPSK / AWGN，检查实测 BER 与理论曲线的一致性。
2. 保持 Eb/N₀、样本数等参数不变，改为 BPSK，再加入结果对比。
3. 切换 Rayleigh 信道，观察衰落带来的 BER 变化，再增加样本数检查统计区间。

Ctrl+Enter 可提交实验。参数变更用于下一次运行；右侧结果始终标注当前已保存实验的名称和实际配置。

## 开发与验证

```sh
npm test                 # 数学、持久化、HTTP 与任务队列测试，无需安装依赖
npm run test:coverage    # Node 原生覆盖率
npm run check            # 全部模块语法检查 + 测试 + 静态资源构建
npm run benchmark        # 真实仿真吞吐量
npm run dev              # Node 服务文件监视；前端改动后刷新浏览器
```

浏览器验收是可选开发依赖：

```sh
npm ci
npx playwright install chromium
npm run test:e2e
```

Linux CI 安装浏览器使用 `npx playwright install --with-deps chromium`。如使用系统浏览器，可通过 `SIGNALFORGE_BROWSER` 指定可执行文件；复用已有 Playwright 安装可设置 `SIGNALFORGE_PLAYWRIGHT` 为模块入口路径。

E2E 使用独立临时数据库和随机端口，不修改日常实验。测试报告和截图写入 `test-results/`。本次实测记录见 [验证报告](docs/VERIFICATION.md)，具体环境数据见 `docs/verification/`。

## 模型与结果解释

- 所有星座归一化为平均符号能量 Es = 1，k = log₂M，横轴是 **Eb/N₀**。
- 复噪声实部和虚部的方差各为 **1 / (2k · 10^(Eb/N₀/10))**。
- Rayleigh 为逐符号独立平坦快衰落，h ~ CN(0,1)，接收机使用精确 CSI 做零迫均衡。
- 残余相位在均衡后施加。非零相位时不绘制零相位理论线。
- 零误码的 BER 保存为 0，图上独立的 ▼ 显示 95% 区间上界，不将其与观测 BER 连成折线。
- Rayleigh 中同符号比特误码有相关性，按比特 Wilson 区间为近似统计。深衰落会使均衡后的 EVM 增大。
- 星座与频谱取扫描的中间点。I/Q 是符号率采样；仿真页的频谱表示该序列的周期图，尚未加入脉冲成形或射频前端。

完整定义、公式和验证方法见 [数值模型](docs/NUMERICS.md)。

## 架构

```mermaid
flowchart TD
  UI["浏览器工作台"]
  API["Node HTTP API"]
  DB[("SQLite WAL")]
  Queue["持久化任务调度"]
  Workers["两个仿真 Worker"]
  UI --> API
  API --> DB
  API --> Queue
  Queue --> Workers
  Workers --> Queue
  Queue --> DB
```

目录：

```text
server/       HTTP、SQLite、后台队列与 Worker
shared/       严格配置校验、DSP、统计与 FFT
src/          工作台视图、交互、图表与响应式样式
tests/        数值、数据库和 HTTP 集成测试
e2e/          真实浏览器验收脚本
scripts/      构建、校验和性能基准
docs/         架构、模型、API、验证与面试说明
.github/      跨平台持续集成与贡献模板
```

[架构与取舍](docs/ARCHITECTURE.md) · [HTTP API](docs/API.md) · [简历与面试讲解](docs/PORTFOLIO.md)

## 配置与数据

| 环境变量 | 默认值 | 含义 |
|---|---|---|
| PORT | 4318 | HTTP 端口 |
| HOST | 127.0.0.1 | 服务绑定地址 |
| SIGNALFORGE_DB | data/signalforge.sqlite | SQLite 路径 |
| SIGNALFORGE_STATIC | . | 静态资源根；构建后可设为 dist |

实验、笔记、项目和任务状态存储在 SQLite；主题、对比选择和未提交的参数草稿存储在浏览器。备份时先关闭服务，再复制 `data/`；运行中备份应使用 SQLite 一致性备份工具。

重启后，原先运行中的实验会从头重新计算；已完成实验保留原始结果。固定配置和种子保证重算的数值一致，耗时随机器负载变化。

本版只接受 localhost / 回环 Host，同源写入，默认监听回环地址。适用于本机单用户；如需公网多用户服务，应先添加账户权限、配额隔离和部署级防护。

## Docker

```sh
docker compose up --build
```

访问 http://localhost:4318，数据库保存在命名卷中。Docker 配置已经提供，本次执行环境未安装 Docker，容器构建未在此环境运行。

## GitHub 使用

本项目已按源码仓库组织，包含 MIT 许可证、锁文件、CI、贡献指南和问题模板。创建空 GitHub 仓库后，将本目录推送到自己的仓库即可。真实截图、测试报告与性能记录可供审阅。

建议先复现三次实验、读懂噪声归一化与取消任务逻辑，再扩展一个功能，例如 RRC 成形或 OFDM。简历中使用自己能解释、能验证的技术细节；可参考 [作品集说明](docs/PORTFOLIO.md)。

## License

[MIT](LICENSE)
