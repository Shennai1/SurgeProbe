# Surge Probe · Scripting 0.1.2

基于 number5meme 的 [Loon Probe 0.5.7](https://github.com/number5meme/Loon/tree/main/Plugin/LoonProbe) 适配。保留上游图表、采样统计、自动保存、快捷指令入口和小组件布局。Surge 连接层及组内选择为新增代码。本项目为独立适配版本。

[一键导入或更新](https://scripting.fun/import_scripts?urls=%5B%22https%3A%2F%2Fraw.githubusercontent.com%2FShennai1%2FSurgeProbe%2Fmain%2FScripting%2FSurge-Probe.zip%22%5D)

远程脚本导入地址

```text
https://raw.githubusercontent.com/Shennai1/SurgeProbe/main/Scripting/Surge-Probe.zip
```

## 0.1.2 测速方式

在齿轮设置中选择测速方式。保留原有 HTTPS 默认值。所有模式均使用 https://cp.cloudflare.com/generate_204 ，不改变当前出口。

- Surge 原生（试验）调用 [POST /v1/policies/test](https://manual.nssurge.com/tools/http-api.html)。结果取接口返回值，不包含脚本调用耗时。订阅节点标识是否被支持、无单位数值的单位均需真机确认。带单位的结果优先按返回单位换算。无单位数值默认按毫秒，也可在设置中选择秒。无法识别的结果标为未完成，不计为线路失败。与 Surge 自带测试对比时，请使用相同节点和相同测试地址。
- HTTPS 请求耗时沿用旧版的一次 GET 计时。
- 预热后复测在首次 GET 返回 204 后再发起一次 GET，仅记录第二次耗时。首次失败计请求失败。连接复用由系统决定。流量和耗电可能增加。
- 切换方式或原生单位后单独统计。清除历史只作用于当前选项。各模式都不提供 ICMP 或独立 TCP 握手耗时。

## 0.1.1 更新

- 展开自建组内的名称引用、已解析的嵌套策略组及外部节点标识。同名候选会显示来源。若组内仅返回名称而多个来源同名，请按实际来源选择。
- 读取组成员不全时，尝试补读手动选择组。固定线路按标识独立测速，不修改 Surge 的出口或配置。若标识失效，请重新选取。
- 每轮相同目标只发一次测速请求。日常采样不再单独拉取策略组详情。未启用额外后台定时器。

## 首次使用

在 Scripting 中导入此包并运行 Surge Probe。与 Loon Probe 及 Surge 卡片数据独立，不要求安装任何模块。推荐 Surge iOS 6 或以上版本。

使用 Surge 的本机 HTTP API。若尚未启用，在可编辑配置的现有 [General] 段内添加以下一行，先将示例占位符换成独立的随机密钥。不要复制第二个 [General]，已有配置时沿用原端口与密钥。请勿把含密钥的配置公开分享。

    http-api = 替换为自己的随机密钥@127.0.0.1:6171

重载配置，保持 Surge 运行。脚本只连接本机 HTTP 接口，不适用于启用 TLS 的监听端口。无需 MCP 或 MITM。在脚本中输入密钥及端口，点保存。密钥仅保存于本机钥匙串，不传给测速目标。HTTP API 具有控制权限，请勿将其开放到公网。

## 选线路

在设置中点「读取 Surge 节点列表」，选择策略组，再点选节点并添加。需要监测组本身时选择「跟随策略组」。默认添加 DIRECT，若仅需代理测试可移除。顶部显示第一条启用线路的最近耗时与 P95。订阅更新后标识失效时需要重新选择。只在设置中列出能解析的组成员。

## 采样

HTTPS 和预热模式使用 Surge 的 /v1/policies 与 /v1/policy_groups 读取策略，通过 /v1/scripting/evaluate 执行包内固定测速脚本，使用 $httpClient 按策略请求 https://cp.cloudflare.com/generate_204。目标站能看到出口 IP。超时或非 204 算请求失败。接口未回传结果不计入线路失败，不切换当前出口。指标为 HTTPS 请求耗时，不是 TCP 握手或网络丢包率。

手动刷新立即采样。自动采样仅在打开或小组件刷新时检查时间，不保证每分钟执行。未安装 Cron。可通过 Scripting 快捷指令入口触发一次采样。仪表板最多展示 4 条，最多配置 12 条，保留最近 24 小时内最多 1440 个样本。

若连接成功但测速没有结果，请记录脚本给出的错误与 Surge 版本，反馈时隐去密钥和订阅信息。基础版已在 iPhone 读取线路及采样。新增的自建组解析通过模拟测试，实际可见成员取决于 Surge 接口返回内容。
