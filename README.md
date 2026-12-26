# Surge Probe · iOS 与 Mac

## Scripting 版 · v0.2.0

[一键导入 Surge Probe](https://scripting.fun/import_scripts?urls=%5B%22https%3A%2F%2Fraw.githubusercontent.com%2FShennai1%2FSurgeProbe%2Fmain%2FScripting%2FSurge-Probe.zip%22%5D) · [下载 ZIP](https://raw.githubusercontent.com/Shennai1/SurgeProbe/main/Scripting/Surge-Probe.zip) · [设置与使用](Scripting/README.md)

此版本在 Scripting 内运行，可按策略组选择节点，支持 HTTPS、Surge 原生（试验）及预热后复测。无需启用下方卡片模块。更新时选择更新同名脚本。首次使用请在 Surge 开启本机 HTTP API。基于 [number5meme 的 Loon Probe](https://github.com/number5meme/Loon/tree/main/Plugin/LoonProbe) v0.5.7 改编。

### 0.2.0 更新

- **线路评分**可切换近 24 小时与近 7 天。点开线路查看各项得分和样本量。高峰数据不够时标注参考分。
- **曲线查值**可点击图表、指定时间或逐轮查看原始记录。无采样时保留空档。
- **面板与小组件**把评分、高峰、异常和明细分开显示。小组件按近 24 小时展示，支持单线路、多线路和带趋势图的布局。

Mac 上可保持脚本面板运行并最小化。退出后面板定时器停止，小组件刷新由系统调度。此版本不安装后台采样模块。请参阅[采样规则与评分依据](Scripting/README.md)。

## Surge 原生卡片版

在 Surge 策略页面查看最近 24 小时的 HTTPS 请求耗时、抖动和失败率。支持 1 至 4 条线路。无需安装 Scripting、开启 MCP 或配置 MITM。

### 卡片安装和更新

在 Surge 的模块管理中选择从 URL 安装，粘贴下方地址并启用模块。

```text
https://raw.githubusercontent.com/Shennai1/SurgeProbe/main/SurgeProbe.sgmodule
```

如果曾安装本地版，请先停用旧模块，避免重复采样。核对默认策略名 `proxy`，启动 Surge 后进入策略页面，点卡片刷新。面板需有效订阅。脚本更新间隔设为 86400 秒。模块配置变更时，在模块管理中更新原订阅即可。远程脚本会随 main 分支更新，请只订阅信任的来源。

## 固定第一条线路的组内节点

1. 在模块参数中将 policy 设为策略组全名。node 默认 GROUP，沿用原来的整组测速。
2. 已知节点名可直接填入 node。也可先填 LIST，保存后刷新卡片，查看每页 5 个成员。LIST2、LIST3 依次翻页。查看列表期间所有采样暂停。
3. 把 node 换成其中一个节点的完整名称（包括空格、符号），刷新后确认卡片显示「组名 › 节点名」。切换日常出口不会改变该测试目标。GROUP、LIST 和 LIST 加数字是保留值。

订阅组需要 Surge iOS 6.0 或以上版本。用内置只读接口查询成员及订阅标识，无需打开外部控制。嵌套组请直接指定包含节点的下一级组。名称缺失、重名或无法解析时暂停本轮并提示，不回退到组。固定线路按组、名称和标识隔离统计，切换目标后重新累计。第二到第四条仍按原策略名运行。

## 配置与读数

second、third、fourth 默认均为 OFF，表示停用。填 DIRECT 可作直连对照。名称不要包含竖线、双引号或换行。GROUP 模式下策略组切换出口后历史仍按组名汇总。

minutes 默认 5，可选 1、2、3、4、5、6、10、12、15、20、30。iOS 休眠可能漏采，不补点。手动刷新会额外采样。定时采集和卡片重绘分开，返回策略页时才检查是否刷新。

target 默认 cp.cloudflare.com/generate_204（自动添加 https://，只填域名和路径）。可换为可信的 HTTPS 204 地址，所有线路共用。更换后下次采样重新积累历史。每轮每条线路发起一次 GET，目标站可看到各线路出口 IP。无需 MITM、MCP、API Key 或 Scripting。



读数

最近 24 小时，每条最多 1500 个样本。柱形从左到右为最近 18 次，分界 50/100/150/200/300/500/800 ms，× 表示未成功。仅一条线路时提供完整统计，多条时压缩显示。

耗时为请求发起到回调的时间，可受连接复用和目标站影响。成功要求 6 秒内返回 204。均值、P50、P95 只统计成功值，抖动为相邻成功耗时绝对差的均值。失败率包括超时、请求错误和非 204 响应，不等于丢包率。

历史保存于 Surge 本地脚本存储 SurgeProbe.ios.1，取消监测的线路在下一轮写入时移除。请只启用一份模块。

若无卡片，检查模块开关、订阅和策略页面。若脚本下载失败，检查能否访问 raw.githubusercontent.com。若连续失败，先核对策略名称，再检查该线路能否访问测试地址并返回 204。
