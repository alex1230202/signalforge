# SignalForge

本地数字通信实验工作台：用仿真核对误码率，用 I/Q 数据检查信号。无需账号或云服务，运行时无需安装第三方依赖。

- **链路仿真**：BPSK、QPSK、Gray 16-QAM，支持 AWGN 和平坦 Rayleigh 信道。可对比仿真 BER 与适用的理论曲线，并查看置信区间、EVM 和接收星座图。
- **I/Q 分析**：导入 CSV 或 CF32，查看原始波形、I/Q 散点、直流偏置和双边 Welch 频谱，支持导出 PSD。样本只在浏览器里处理。
- **复现实验**：固定随机种子，自动保存实验和笔记，支持对比及导出 JSON、CSV、HTML。

![SignalForge I/Q 信号分析](docs/screenshots/iq-desktop.png)

[仿真实验工作台](docs/screenshots/workbench-desktop.png) · [移动端 I/Q 分析](docs/screenshots/iq-mobile.png)

## 启动

安装 **Node.js 24+**，在项目根目录运行：

```sh
npm start
```

打开 [localhost:4318](http://localhost:4318)。Windows 也可双击 `start.cmd`。应用面向本机单用户，首次启动会自动运行 QPSK / AWGN 基准实验。

## 试试两个实验

1. **对照理论 BER**：运行默认 QPSK / AWGN，再用相同 Eb/N₀ 扫描和样本数跑 BPSK。把两组结果放在同一张图上，检查它们是否接近同一条理论曲线。
2. **验证 I/Q 导入**：在「I/Q 信号分析」打开 [GNU Radio 双音样本](examples/gnuradio-dual-tone.cf32)，选 **48,000 Hz** 和 **1,024 点 FFT**。应看到 **+6 kHz** 和 **−9 kHz** 两个峰，频率格点间隔 **46.875 Hz**。这是 GNU Radio 生成的合成样本，不是硬件实采。

## 验证与文档

`npm run check` 运行语法检查、自动测试、构建和冒烟检查。v1.1 在 Linux 云电脑上通过 **47 项自动测试和 15 个浏览器场景**，复测方法与原始记录见[验证报告](docs/VERIFICATION.md)。

[数值模型](docs/NUMERICS.md) · [I/Q 格式与测量限制](docs/IQ.md) · [架构](docs/ARCHITECTURE.md) · [API](docs/API.md) · [后续路线](docs/ROADMAP.md)

[MIT 许可证](LICENSE)
