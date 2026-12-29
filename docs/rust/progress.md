# 重构进度

## 基准 48d8b7e

已比对双服务树、Android 入口、十源路由、通用模块、交接及变更记录，详见 plan.md 和 compatibility.md。属于静态审查和离线回归，尚无十源实网或设备证据。

Node 24.22.3，按原 CI 安装 server 锁定依赖并链接至内嵌目录。并行 node --test tests/*.mjs 首跑 99/101，独立服务 search-deadline 的 20ms 宽限断言失败，父测试也计失败。受限沙箱串行运行亦有启动等失败。在支持回环网络的环境 node --test --test-concurrency=1 tests/*.mjs 通过 101/101，未改阈值。JDK 17 编译运行 LayoutPolicyCheck、ShareAddressCheck 和 SourceDragCheck 全部通过。下一步为独立 Rust 服务。旧版 Node 18/22 CI 矩阵、真机及性能均待验。

临时 git archive 副本中安装 server/forward 锁定依赖，build-widget、stages-test、Forward 和 Rex 离线检查通过。未修改仓库中的通用模块或固定更新地址。

## 阶段一 · 独立基础工程

Rust stable 1.101.0，Tokio 当前线程运行时、Axum HTTP/1、JNI 静态方法、NDK r27d API 26。命令见 rust-engine/README.md。沙箱拒绝监听，授权环境 cargo test --locked 3/3 通过，包括并发启动、HTTP 状态与非业务路径、半包停机重绑。JDK 17 -Xcheck:jni 验证非法端口、冲突恢复、重复调用和 5 轮请求/停止。fmt 与 clippy -D warnings 通过。

隔离限制：只允许回环，保留 9321 给 Node。尚未接入 Android 前台服务。下一步对照 JS 移植纯数据处理，再逐源验证。

ARM64 release 库经 llvm-readelf/llvm-nm 核对 AArch64、start/stop 两个 JNI 导出。首次默认 4 KiB，修正链接参数后四个 LOAD 段均为 16 KiB 对齐。阶段一动态依赖 libc、libdl。未在 Android 上加载，不代表整包已兼容。
