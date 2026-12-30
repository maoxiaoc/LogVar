# 重构进度

## 当前状态 · 15.0.0-rust-beta.1

当前交付为混合引擎测试版。版本沿用原版功能基线，构建号 20。以下阶段记录按时间排列，早期限制以当前状态和[双分支策略](editions.md)为准。

此前提交 b084486 的 APK 解包后在 Linux Node 18.20.4 上配合宿主 Rust 库及云端 HTTPS 代理逐源检测。十个来源均返回首集弹幕，五个来源的样本调用了 Rust 转换，优酷出现过上游 403。该次检测不能证明分片完整或新包真机可用。102 项 JS 回归、12 项 Rust 测试通过。

待完成十源网络适配、完整 HTTP 服务和缓存迁移，仍需真机验证应用共存、后台运行、局域网、16 KiB 页面设备及相同条件下的性能。未移除 Node。

## 基准 48d8b7e

已比对双服务树、Android 入口、十源路由、通用模块、交接及变更记录，详见 plan.md 和 compatibility.md。属于静态审查和离线回归，尚无十源实网或设备证据。

Node 24.22.3，按原 CI 安装 server 锁定依赖并链接至内嵌目录。并行 node --test tests/*.mjs 首跑 99/101，独立服务 search-deadline 的 20ms 宽限断言失败，父测试也计失败。受限沙箱串行运行亦有启动等失败。在支持回环网络的环境 node --test --test-concurrency=1 tests/*.mjs 通过 101/101，未改阈值。JDK 17 编译运行 LayoutPolicyCheck、ShareAddressCheck 和 SourceDragCheck 全部通过。下一步为独立 Rust 服务。旧版 Node 18/22 CI 矩阵、真机及性能均待验。

临时 git archive 副本中安装 server/forward 锁定依赖，build-widget、stages-test、Forward 和 Rex 离线检查通过。未修改仓库中的通用模块或固定更新地址。

## 阶段一 · 独立基础工程

Rust stable 1.101.0，Tokio 当前线程运行时、Axum HTTP/1、JNI 静态方法、NDK r27d API 26。命令见 rust-engine/README.md。沙箱拒绝监听，授权环境 cargo test --locked 3/3 通过，包括并发启动、HTTP 状态与非业务路径、半包停机重绑。JDK 17 -Xcheck:jni 验证非法端口、冲突恢复、重复调用和 5 轮请求/停止。fmt 与 clippy -D warnings 通过。

隔离限制：只允许回环，保留 9321 给 Node。尚未接入 Android 前台服务。下一步对照 JS 移植纯数据处理，再逐源验证。

ARM64 release 库经 llvm-readelf/llvm-nm 核对 AArch64、start/stop 两个 JNI 导出。首次默认 4 KiB，修正链接参数后四个 LOAD 段均为 16 KiB 对齐。阶段一动态依赖 libc、libdl。未在 Android 上加载，不代表整包已兼容。

## 阶段二 · 首批处理逻辑（进行中）

已实现独立的时间轴投票、排序、10ms 锚点与分钟分组、来源合并、点赞/渐变保留及基础 XML 输出。tests/reference.mjs 导入内嵌 JS，复用 android-beta14 的同句偏移与 251.25/26/27 秒样本并扩展边界。7 组分组、9 组对齐和 3 组 XML 对照全部通过，重复生成文件 SHA256 一致。数字消息同刻次序和 1.125 秒舍入曾分别与 Object.keys、toFixed 不同，已修正。另测异常记录拒绝。完整 Rust 7/7，fmt、Clippy、JVM JNI 和 ARM64 构建复测通过。

边界：纯函数尚未接到 HTTP。输入须为规范化记录，尚未证明所有 JS 类型转换、非法数据、玩家端 XML ID 行为或超大批次内存等价。下一步覆盖屏蔽词、繁简、限量、扩展格式与作品分集匹配，再按清单逐源迁移。未启用 Rust 作为 Android 服务，未移除任何旧运行时。尚无设备、签名升级、长测或性能结论。

## 阶段二 · 屏蔽词与繁简转换

按内嵌 splitBlockedWords、parseBlockedWord 与 zh-util 的顺序迁移。9 组 JS 屏蔽词分词/匹配对照通过。OpenCC 按原词典顺序导出，双向各 49 组测试通过，包括分批遍历词典键、最长匹配、字形描述序列和扩展区字符。数据与许可仅生成到 target/opencc。未接入生产配置。已知 ECMAScript 正则语义、UTF-16 和资源预算差异见工程 README，后续需验证配置回退。下一步串联解析、繁简、屏蔽、分组、点赞和限量。

## 阶段二 · 弹幕处理链

已串联基础 XML、danmuku 元组、progress、timepoint、4/8/9 字段 p 输入，真实来源标签、繁简、屏蔽、分组、点赞、按千条等距抽样、滚动与白色转换。12 组内嵌 convertToDanmakuJson 对照和转换后屏蔽保留 cid 用例通过。动态着色、异常输入及非整数分组等仍需旧实现处理。未删除任何输出格式。

## Rust Edition · 首个混合引擎集成

按新的双分支策略转到 rust-edition，独立 ID app.logvar.rust，15.0.0-rust-beta.1，versionCode 20。保留原版端口，Rust 客户端根据健康检查的版本标识识别冲突。设置允许用户手动迁移播放器 Token。仅修改 Rust 分支，main、独立服务和通用模块代码不变。

过渡期由 Android NodeRuntime 向 main.cjs 提供应用库目录，通过固定文件名加载 Node-API 适配器，调用本地 Rust。使用 JSON 处理受限批次，单次输入不超过 4 MiB，常规数组或对齐合计不超过 4096 项。插件缺失、异常数据、正则、繁简转换、动态颜色等走旧路径。HTTP 监听、鉴权、来源、缓存、分集匹配、扩展格式仍在内嵌服务中。阶段三未完成，此集成用于提前真机比对，不能据此去除旧引擎。

Rust 测试 12 项与 JVM 启停通过。Linux Node 18.20.4 和 Node 24 都通过 29 次实际插件对照。一次 Node 18 启动测试与清理宿主构建目录重叠，返回回退标识，恢复本地库后独立重跑通过，格式测试通过。仍需 Android 设备验证实际加载与耗时。未测得相对 15 版的性能变化。

## 独立构建与回归

Rust Edition 工作流编译 ARM64、检查 JNI 与 Node-API、收集第三方依赖许可、签署测试包，并复核包名、版本、ABI、动态依赖、APK 签名和资源一致性。具体测试结果以每次产物附带的报告为准。CI 仅为测试产物，不生成 Release 或标签。原版 checks 未在 main 改动。当前分支的兼容回归不再构建或更新 Forward/Rex。

## 扩展格式隔离复现与实网样本

针对迁移基线，向内嵌 convertDanAny 连续发送三次单条 artplayer.json 请求，内容依次为 first、second、third，返回数量依次 1、2、3。确认锁定的 @dan-uni/dan-any 2.3.9 的无参 init() 共用模块级空库，导致跨集串入与持续持有数据。影响八种扩展格式及 Rust 对照，修复限定在 rust-edition 的 Android 内嵌适配器，未改库文件、独立服务、Forward/Rex 或 main。

弹弹play 真实公开样本 19847 搜索结果一部、详情 12 集，首集 198470001 返回 5663 条。直接将同一批格式化数据传入 Rust 动态库与内嵌 JS，0/1/3 分钟分组得到 5663/5416/5337 条，逐条比较均无差异。网络由宿主机访问，超出 APP 兼容桥 4096 条上限，因此该项只验证算法，不代表已迁移来源或设备性能。原始数据未提交。

适配器在首次异步导入前调用 2.3.9 纯内存实例的 close()，使其切换到全新的私有映射。避免 dump() 依赖 Node 18 没有的迭代器方法。新回归覆盖顺序请求和八种格式并发导出，Node 18.20.4 与 Node 24 均通过。旧 Android 13 红果测试在 Node 18 下只替换 global fetch，未拦住内嵌服务 node-fetch 请求而出现网络超时。该套件按原 CI 在新 Node 版本执行，单独对照实网可用性。构建高负载下原 search-deadline 的 95ms 断言仍有偶发失败，未放宽阈值。
