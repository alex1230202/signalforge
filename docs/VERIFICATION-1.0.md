# 实测验证报告

验证日期：**2026-12-06（北京时间）**。以下为本次本机实际执行的结果。

## 环境

| 项目 | 实测 |
|---|---|
| 系统 | Windows x64 |
| Node.js | v24.22.1 |
| CPU | AMD Ryzen 7 6800H |
| 浏览器 | Microsoft Edge 156.0.4314.50，Headless |
| 浏览器驱动 | Playwright 1.62.1 |

## 检查结果

| 检查 | 结果 |
|---|---|
| 全部 JavaScript 模块语法检查 | 通过 |
| 数学、数据库、API 与任务队列 | **38 / 38 通过** |
| 真实浏览器工作流 | **12 / 12 通过** |
| 构建后的资源与接口冒烟检查 | 通过 |
| 浏览器未捕获异常、console error | 0 |
| 桌面与移动端宽度 | 1440 / 1024 / 768 / 390 px 页面无水平溢出 |

Node 测试加载的模块行覆盖率 **95.95%**，分支覆盖率 **89.34%**。范围包括服务端、数值模型、图表与工具模块；浏览器入口 main.js 通过 E2E 工作流验收，未计入此覆盖率。

## 数值验证

- BPSK / QPSK / 16-QAM 的无噪声映射与判决往返，平均符号能量均为 1。
- AWGN 下三种调制在 0、4、8 dB 使用每点 100 万 bit，实测 BER 在理论值的五倍标准误差加近似容差内。
- BPSK / QPSK 在 Rayleigh 中与相干衰落理论 BER 一致。
- Box–Muller 噪声均值与方差检查、标准正态 Q 函数参考值检查。
- 复正弦 FFT 定位与 Parseval 能量检查。
- Wilson 零误码和全误码边界、AWGN EVM 期望、末符号补齐比特排除。
- 相同参数产生完全相同的逐点统计、星座与频谱；真实 Worker 中断后重启的结果与独立直接计算一致。

## 浏览器验收场景

1. 初次启动实际生成基准结果，全部诊断图可见。
2. UI 创建项目、提交仿真并得到完整结果。
3. 名称和笔记编辑后刷新仍保留。
4. 档案搜索、收藏筛选与参数复用。
5. 两个独立实验的曲线与配置对比。
6. JSON / CSV / 独立 HTML 三种下载。
7. JSON 配置导入、非法 JSON 提示、名称转义。
8. 主题保存与四种窗口宽度。
9. 删除确认对话框和删除结果。
10. 实验方法文档与浏览器错误检查。
11. 起止信噪比冲突时给出可理解的错误。
12. 损坏的本地偏好和草稿恢复为有效默认配置。

## 性能记录

固定种子 2026，AWGN，Eb/N₀ = 0:2:12 dB，每点 100 万 bit，每种调制总计 700 万 bit。以下为一次本机测量，耗时包含统计与诊断计算。

| 调制 | 耗时 | 吞吐量 |
|---|---:|---:|
| BPSK | 978 ms | 7.16 Mbit/s |
| QPSK | 552 ms | 12.68 Mbit/s |
| 16-QAM | 364 ms | 19.23 Mbit/s |

不同调制每符号承载的比特数不同，按比特计的吞吐量随之不同。耗时会随硬件、JIT 与系统负载变化。

## 原始记录与复现

- [核心测试和覆盖率](verification/core-tests.txt)
- [机器可读测试摘要](verification/core-summary.json)
- [浏览器场景记录](verification/e2e-results.json)
- [性能原始数据](verification/benchmark.json)
- [桌面截图](screenshots/workbench-desktop.png)
- [移动端截图](screenshots/workbench-mobile.png)

```sh
npm run check
npm run test:coverage
npm run benchmark
npm ci
npx playwright install chromium
npm run test:e2e
```

本次环境禁止从 npm 下载包，因此浏览器验收复用了环境已有的 Playwright 与 Edge；运行时和核心测试不依赖 npm 下载。锁文件包含已知依赖的完整版本与完整性值。远程 GitHub Actions 和 Docker 构建尚未实际执行，相关配置随源码交付。
