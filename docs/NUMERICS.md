# 数值模型与验算

## 星座与映射

平均符号能量 Es = 1。

- BPSK：bit 0 → −1，bit 1 → +1。
- QPSK：两个比特分别控制 I/Q 正负，轴幅度 1/√2。
- 16-QAM：每轴两比特 00、01、11、10 依次映射为 −3、−1、+1、+3，再除以 √10。相邻电平仅一位不同。

每次仿真按 k = log₂M 分组。比特数不能整除 k 时，最后一符号补齐；计算误码时排除补齐的低位，比特分母使用用户请求的实际数量。

## 随机性

使用非密码学 Mulberry32。每个 Eb/N₀ 点的种子为用户种子加上 pointIndex 对应的固定 32-bit 整数混合值；Box–Muller 将均匀变量转为独立标准高斯分量。

相同引擎版本、相同参数和种子产生相同 points、星座样本、I/Q 和频谱。elapsedMs 是机器测量值，不属于数值复现承诺。不同扫描区间中的同一 Eb/N₀ 点，如果索引不同，会使用不同随机样本。

## 信道

γb = 10^(Eb/N₀/10)，每个实噪声分量方差 σ² = 1/(2kγb)。

AWGN：y = x + n。

Rayleigh：y = hx + n，h 实虚部各为独立 N(0, 1/2)，逐符号独立。接收机精确知道 h，使用 z = y/h。h 能量的数值分母下限为 10⁻²⁰，避免浮点除零。

接收值再施加残余相位 exp(jφ)，最后按星座轴阈值硬判决。相位并非完整载波频偏或同步算法。

## 理论 BER

令 Q(x) 为标准高斯右尾概率：

- AWGN BPSK / QPSK：Q(√(2γb))。
- AWGN Gray 16-QAM：¾Q(a) + ½Q(3a) − ¼Q(5a)，a = √(0.8γb)。
- 相干 Rayleigh BPSK / QPSK：½(1 − √(γb/(1+γb)))。

Q 使用 Abramowitz–Stegun 7.1.26 的 erf 近似，绝对误差量级约 10⁻⁷；远低于该量级的尾概率只用于曲线趋势参考。代码测试使用独立的标准正态概率数值校验，并在 Monte Carlo 样本统计误差内检验 BER。

非零残余相位及 Rayleigh 16-QAM 时不显示不适用的理论线。

## 统计量

BER = errors / bits。

95% Wilson 区间采用 z = 1.959963984540054。零误码时保留 BER = 0，使用区间上界绘制独立的倒三角，不将上界连接为实测 BER。按比特 Wilson 对 Rayleigh 符号内相关错误属于近似区间。

EVM (%) = 100 × sqrt(Σ|z − x|² / Σ|x|²)，包含所有符号。AWGN 下期望 EVM ≈ 100/√(kγb)；Rayleigh 的深衰落会使零迫均衡噪声显著增强。

## 诊断数据

取扫描的中间点：

- 星座：前 900 个接收符号；图框为 ±2.6，越界符号计数明确显示，数据仍保存在 JSON。
- I/Q：前 96 个符号率样本，折线仅连接离散符号。
- 频谱：前 256 个复符号，Hann 窗；复 FFT 后使用 fftshift。PSD = |FFT(xw)|² / Σw²，频率 f/Rs ∈ [−0.5, 0.5)。

PSD 图的显示范围为 −45 至 +12 dB，完整值在 JSON 中保留。周期图本身具有随机起伏；调制符号未经过脉冲成形，因此不能用本图直接推断射频占用带宽。

## 参考资料

- John G. Proakis, Masoud Salehi, *Digital Communications*, 5th edition：数字调制、相干检测、AWGN 与衰落链路。
- Milton Abramowitz, Irene A. Stegun, *Handbook of Mathematical Functions*, 7.1.26：erf 近似。
- Edwin B. Wilson, “Probable Inference, the Law of Succession, and Statistical Inference”, JASA, 1927：Wilson score interval。
- Node.js 官方文档：[SQLite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)、[Worker Threads](https://nodejs.org/docs/latest-v24.x/api/worker_threads.html)、[Test runner](https://nodejs.org/docs/latest-v24.x/api/test.html)。
