# SignalForge 1.1.0 验证

本次在 Linux x86_64 云电脑上执行。Node.js v24.22.3，Playwright 1.62.1，Headless Chromium 158.0.8127.0。

| 检查 | 实测 |
|---|---:|
| JavaScript 语法、静态构建与服务冒烟检查 | 通过 |
| Node 测试（38 项原有，9 项新增 I/Q） | 47 / 47 |
| 浏览器场景（12 项原有，3 项新增 I/Q） | 15 / 15 |
| 浏览器异常与 console error | 0 |
| I/Q 页面在 390 px 下的页面横向溢出 | 0 |

新增浏览器场景覆盖内置双音、PSD 导出、CF32 与 CSV 文件选择、坏文件提示、GNU Radio 夹具导入与无写请求。GNU Radio 3.10.12.0 生成的合成夹具测得 +6000 Hz、−9000 Hz 两个主谱峰；48 kHz 采样和 1024 点 FFT 时频率格点间隔 46.875 Hz。算法同时以直接 DFT 和已知正弦功率独立验算。Windows 和 Docker 没有在本轮重新验证，也未执行远程 GitHub Actions。

- [npm run check 原始记录](verification/v1.1/check.txt)
- [浏览器结果 JSON](verification/v1.1/e2e-results.json)
- [GNU Radio 样本核验 JSON](verification/v1.1/gnuradio-capture.json)
- [I/Q 桌面](screenshots/iq-desktop.png) · [I/Q 移动端](screenshots/iq-mobile.png)
- [1.0 的历史 Windows 验证](VERIFICATION-1.0.md)，与本轮验证分开
