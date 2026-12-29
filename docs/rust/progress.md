# 重构进度

## 基准 48d8b7e

已比对双服务树、Android 入口、十源路由、通用模块、交接及变更记录，详见 plan.md 和 compatibility.md。属于静态审查和离线回归，尚无十源实网或设备证据。

Node 24.22.3，按原 CI 安装 server 锁定依赖并链接至内嵌目录。并行 node --test tests/*.mjs 首跑 99/101，独立服务 search-deadline 的 20ms 宽限断言失败，父测试也计失败。受限沙箱串行运行亦有启动等失败。在支持回环网络的环境 node --test --test-concurrency=1 tests/*.mjs 通过 101/101，未改阈值。JDK 17 编译运行 LayoutPolicyCheck、ShareAddressCheck 和 SourceDragCheck 全部通过。下一步为独立 Rust 服务。旧版 Node 18/22 CI 矩阵、真机及性能均待验。
