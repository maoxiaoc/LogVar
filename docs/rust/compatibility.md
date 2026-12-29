> 长期维护约定见 [双分支策略](editions.md)。本文记录最初的 15 版基线，旧包覆盖和分支约定已被取代。

# 功能兼容清单

所有方框指 Rust 在 Android 端通过验收，JS 测试通过不勾选。路径基准见 [架构与计划](plan.md)。

## 每源独立验收

逐行用 checkSource 完成 search/anime → bangumi → comment?format=json，核对 animeId、episodeId、数量和来源标签。再测停用后旧链接、缺集、限流、超时、损坏响应、正常空、失败补取和并发检测不改变普通请求。每行需记录脱敏样本、实网日期和测试提交。

|状态与来源键|sources 下实现及实际调用链|专项边界|
|---|---|---|
|[ ] dandan 弹弹play|dandan.js，weeblify ddp/v1 转发 v2/search/anime、bangumi、search/episodes、comment|详情空集仅用同 ID 补齐，保留元数据及关联弹幕|
|[ ] tencent 腾讯|tencent.js，MultiTerminalSearch、PageServer、cid/vid、dm.video.qq.com/barrage/base 和 segment|不依赖播放页标题，分片限流、缺片重试|
|[ ] iqiyi 爱奇艺|iqiyi.js，homePageV3、base_info、baseinfo、tvid、cmts bullet 分片|本地解码、压缩内容、数字/字符串风控码|
|[ ] bilibili B站|bilibili.js，search/type、PGC season/section 或视频 view、cid、seg.so 360 秒 protobuf|Cookies、正片/特别篇、HTTP 200 错误体不可缓存为空|
|[ ] imgo 芒果TV|mango.js，rebirth/v2、showlist、video/info、getctlbarrage、CDN JSON/rdbarrage|电影单集、综艺分页、分片回退|
|[ ] youku 优酷|youku.js，api/search、shows/videos.json、videos/show.json、mopen.youku.danmu.list|会话过期、vid 格式、分页和异常响应|
|[ ] renren 人人视频|renren.js，m-station/search/drama、drama/page、produce/danmu/EPISODE|Web、TV、Win、Mac 分支和真实集 ID|
|[ ] hanjutv 韩剧TV|hanjutv.js，search/s5 或 aggregate/search、series/detail、episodes、playItem/list 或 bulletchat/episode/get|App/TV 回退、prevId 与时间窗口停止条件|
|[ ] hongguo 红果短剧|registry → hongguo-web.js，目录、detail?series_id、api/pc/danmaku|旧非 web 键转 hongguo.js；秒/毫秒、游标停滞、24 页/600 秒|
|[ ] hongguomanju 红果漫剧|同一 Web 类独立实例，旧名、季号、分类、web 键绑定季，标签 hgmj|不借短剧结果，两个红果源仅开启 LOGVAR_RED_ONLINE 且合规未命中时才向 api/search/result/ 补搜，检测不补搜|

## 横向契约

- [ ] 8 版 UI 文档及 LayoutPolicyCheck、layout-insets、SourceDragCheck、ShareAddressCheck。保留 Material 3、系统安全区、字号回退、胶囊提示、首页/来源/策略/检测/缓存/设置/关于、拖拽反转、复制局域网地址、启停进度、通知、自启和退出行为。无空闲轮询。
- [ ] 10 至 12 交接文档。来源键与显示名分离，hg/hgmj 兼容。SOURCE_ORDER、PLATFORM_ORDER、MERGE_SOURCE_PAIRS、MAX_DANMU_SOURCE 和 URL 编码的 LOGVAR_TITLE_SOURCES 保留。首次默认十源启用但合并串只有前八源。11 版新增爱壹帆已被 12 版关闭，旧键及隐藏源不能恢复请求。保留代理 POST 请求体、头和取消语义。验证 dandan-episodes、aiyifan-app、android-disabled-source、proxy-forwarding、iqiyi-local-decode、tencent-no-page。
- [ ] 13 至 15 更新记录与 android-beta13/14/15。playback-title 优先剧名，电影、URL 和长 ID 特判。merge-util 的 findSecondaryMatches、applyMergeLogic 检查短标题/完整别名、年份、类型、配音、季、合集、特别篇、小数集和偏移，缺集不借邻集。当前集预取、切换按需加载。优先、合并和按过滤后最多三策略，match-source-labels 仅标实际贡献源。
- [ ] search-deadline 在有集数且有详情后再等最多 5 秒。comment-deadline 首条过滤后可见弹幕后最多 10 秒，两者总预算分别 30 秒。同源分组间隔 1 秒，单源 30 秒，segment 例外。保留成功分量，仅补失败、超时来源，正常空短缓存。过期任务不得写回。server.js 同时最多两个匹配的 comment 请求，超限 503 和 Retry-After 2。验证所有 deadline 测试。
- [ ] danmu-util、merge-util、dan-any。p/t/progress 单位、屏蔽词与正则、繁简、渐变、点赞、条数限制、标签。dandan 最早同文作基准，偏移投票匹配率 ≥80%、有效率 ≥5%、集中度 ≥15%、至少 1 秒，不改共享输入。多源零分钟以首条为锚 10ms，单源零分钟不合并，分钟分组按独立源计数。android-formats 覆盖 JSON、XML 和八种扩展输出。
- [ ] Android ResourceCache 搜索 64 条/4 MiB/默认 10 分钟，弹幕 32 条/16 MiB/30 分钟，重写、超大项、过期、清理代次和检测隔离见 mobile-resources。GET api/cache/stats 的 cache.search/comments 是估算字节，POST api/cache/clear 的 items 使用 searchCache、commentCache、bangumiData。另核对 bangumi-data-cache.json、cacheDir 与 codeCacheDir，不清配置。playback.js 仅本地白名单摘要，最近 12 条，支持清空。
- [ ] worker.js 与 android-startup。回环 /_logvar/health 返回 ready/version。保留根 UI、OPTIONS、/{token}/api/v2/、重复及简写前缀、GET search/anime、search/episodes、bangumi/:id、comment/:id、comment 或 extcomment 的 url 参数、POST match 和 segmentcomment、GET/POST fongmi/danmaku 与 /danmaku，以及 favorite 增删、列表、刷新和计划。对照状态码、MIME、错误体、字段类型、顺序和播放器实际播放。
- [ ] 无效凭据 401，播放器访问 cache/env/logs/deploy/cookie/ai/debug/reqrecords 返回 403，核对管理凭据和 favorite 独立策略、config 有限响应、速率和来源限制。独立端默认凭据特例不得放宽 Android 权限。player-address.js 的外部地址限制覆盖 DNS、重定向、IPv4/6 和代理。旧 worker 部分错误日志拼接路径，Rust 禁止照抄，原代码未修改。
- [ ] 同签覆盖升级、断电重试、回滚、锁屏、进程重建、重启、切换 Wi-Fi/热点、IPv6 及播放器保留地址。Forward/Rex 固定链接及构建回归。

## 性能记录要求

同一 ARM64 设备、系统、电量和温度区间，记录提交、签名构建参数、夹具摘要、网络条件。两版本交替冷启动至少 10 次，用 am start -W 和独立健康探测区分 UI 与服务。固定空闲时长及相同并发梯度，分别记录两进程 dumpsys meminfo PSS、CPU、缓存统计与磁盘字节。相同批量输入记录合并耗时、吞吐、错误率、p50/p95、弹幕数量、逐条差异与标注集正确率。独立记录 APK 字节、长跑时长、崩溃、ANR 和内存趋势。保留脱敏原始数据，离线和实网分表，不以宿主机结果推断真机性能。
