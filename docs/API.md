# HTTP API

Base URL：`http://localhost:4318/api`。单用户本机服务，无账户 token；Host 和 Origin 经过本机边界检查。JSON 请求使用 `Content-Type: application/json`，请求体上限 64 KiB。

## 路由

| 方法 | 路径 | 结果 |
|---|---|---|
| GET | /health | ok、version、active、concurrency |
| GET | /projects | 项目数组 |
| POST | /projects | 创建项目，201 |
| DELETE | /projects/:id | 删除空项目，至少保留一个 |
| GET | /runs | 最近 500 条实验摘要，result 为 null |
| POST | /runs | 保存配置并入队，202 |
| GET | /runs/:id | 完整实验，包含完成后的 result |
| PATCH | /runs/:id | 编辑 name / notes / starred |
| DELETE | /runs/:id | 删除终态实验 |
| POST | /runs/:id/cancel | 取消 queued / running 任务 |
| GET | /runs/:id/export | 完整 JSON，schemaVersion = 1 |
| GET | /runs/:id/export?format=csv | 已完成实验的逐点 CSV |

HTML 报告由浏览器生成独立文件；配置导入在浏览器校验后生成草稿，再通过 POST /runs 重新计算。

## 示例

创建项目：

```json
{"name":"调制方式对比","description":"控制变量比较 BPSK 与 QPSK"}
```

提交实验：

```json
{
  "name": "QPSK AWGN 基准",
  "projectId": "从 GET /projects 获取的 UUID",
  "config": {
    "modulation": "QPSK",
    "channel": "AWGN",
    "bits": 200000,
    "seed": 2026,
    "snrStart": 0,
    "snrEnd": 12,
    "snrStep": 2,
    "phase": 0
  },
  "notes": ""
}
```

枚举、类型、整数、数值范围和未知字段均进行严格校验。bits 为每个扫描点的实际比特数；snrEnd 不恰好落在步进网格上时，扫描截止于不大于 snrEnd 的最后一个网格点。

## 返回模型

实验包括 id、projectId、name、notes、starred、config、status、progress、result、error、createdAt、updatedAt。

result 包括：

- points：snr、bits、errors、ber、lower、upper、theoretical、evm。
- diagnostics：中间扫描点 snr、constellation、reference、waveform、spectrum。
- elapsedMs、engineVersion。

理论值不适用时 theoretical 为 null。未完成或失败、取消的实验 result 为 null。列表额外返回 pointCount。

## 状态与错误

状态：queued、running、completed、failed、cancelled。progress 为已完成扫描点的百分比。

| HTTP 状态 | 含义 |
|---|---|
| 400 | 参数 / JSON / Origin 格式无效 |
| 403 | 非本机 Host 或外部 Origin |
| 404 | 对象、接口或静态文件不存在 |
| 405 | 方法不受支持 |
| 409 | 状态冲突，例如删除运行中实验 |
| 413 | 请求体超限 |
| 415 | Content-Type 无效 |
| 429 | 队列达到 12 个任务 |
| 500 | 内部异常，含 requestId |

错误响应：`{"error":"具体原因","requestId":"UUID"}`。响应头 X-Request-Id 与其对应。
