# 长期双分支策略

本文件优先于早期迁移计划中的单包覆盖与分支约定。rust-rewrite 已原地改名为 rust-edition。两条路线长期独立，没有自动终止日期。

|项目|原版|Rust 版|
|---|---|---|
|维护分支|main|rust-edition|
|应用 ID|app.logvar|app.logvar.rust|
|签名配置|release-signing.properties|rust-signing.properties|
|标签示例|v15.0.0-beta|rust-v16.0.0-beta.1|
|产物示例|Logvar-15.0.0-beta-arm64-v8a.apk|LogVar-Rust-16.0.0-rust-beta.1-arm64-v8a.apk|

保留 Kotlin namespace app.logvar 和 JNI 符号以兼容源码。Android 安装、进程及数据沙箱由不同 applicationId 分隔。仅 Rust 版内部可在同一签名下覆盖升级。不得自动同步、合并或发版，跨线修复必须逐项人工确认。Forward/Rex 源码、构建与固定更新地址继续由 main 维护。Rust 构建只读取本分支已有的红果目录，不更新通用模块。

## 共存和配置

两包可以同时安装。为使原有播放器保留 9321，每次只运行一个版本的服务，切换前先在当前版本停止服务，避免同时开机自启。优先使用各自随机生成的 API 与管理凭据。Rust 版不读取 main 的私有目录、SharedPreferences 或签名文件，不从剪贴板自动取值。可在原版页面查看并按需手动迁移配置。不得将凭据写入日志、云端或仓库。两个版本的缓存、历史、Cookie 均单独维护。

Rust 版首次成功启动后，如要复用播放器 URL，在原版设置复制 **API Token**（不是管理 Token），停止原版服务，在 Rust 版设置选择「沿用原版播放器地址」。由用户手动粘贴、确认替换当前 Rust 播放器令牌，支持原版自动生成的 32 位十六进制令牌。保留独立管理凭据，切勿粘贴管理 Token。完成后清理系统剪贴板，不向第三方分享 URL。两包共用一个播放器令牌会扩大泄露影响，若不需要兼容旧地址请使用默认独立令牌。来源排序、开关和策略可按原版界面手动设置，Cookie 应在 Rust 版重新授权。无跨包自动导入。
