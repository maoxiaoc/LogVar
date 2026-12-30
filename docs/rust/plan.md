> 长期维护约定见 [双分支策略](editions.md)。本文记录最初的 15 版基线，旧包覆盖和分支约定已被取代。

# LogVar Rust 15.0.0-rust-beta.1 迁移计划

基准为 origin/main 的 48d8b7e6b3cd2fe1bf4e178522a405bec7094a8c，versionCode 19。只在 rust-edition 提交，保留全部标签。目标版本不代表可发布。验收逐项见 [兼容表](compatibility.md)，运行结果见 [进度](progress.md)。

## 现有架构和边界

* app/build.gradle 使用 compileSdk 36、target 35、min 26、NDK 27.3.13750724、Java 17，按 arm64-v8a 分包。stageRuntime 校验锁定依赖，排除开发文件，另拷贝 server/forward/hongguo-catalog.json。app/CMakeLists.txt 将 logvar_native 链接 libnode。不要因仓库含多 ABI 库就将它们计入 APK。
* MainActivity.kt 的 ServiceStore 负责设置、服务状态、检测、缓存及历史。ServiceLifecycle 用 300ms 连接和读取超时检查回环健康端点，仅启停时重试。BootReceiver 要求 boot 和 foreground。ServerService 在独立 :server 进程创建通知并 START_STICKY，销毁时结束该进程。NodeRuntime 在专用线程先 RuntimeAssets.prepare，再由 logvar_native.cpp 拷贝 argv 调 node::Start。入口是 main.cjs，设置 LOGVAR_ANDROID、首次生成两份独立随机凭据并加载 danmu_api/server.js。
* 下文 JS 相对 app/src/main/assets/nodejs-project/danmu_api。server.js 负责监听、限流和转发，worker.js 鉴权、规范路径和分派，apis/dandan-api.js 编排搜索、详情、匹配和下载。独立 server/danmu_api 与内嵌树比较有 24 个不同文件及 5 个内嵌独有文件（可用 diff -qr 复核）。差异涉及 configs、apis、worker/server、来源注册及适配、网络、日志和合并。内嵌独有 mobile-resources、playback、playback-title、player-address 和 hongguo-web。禁止用独立树覆盖。独立版默认开放 5321 转发，Android 仅有 HTTP(S) 代理配置才在回环开启。主服务默认 9321，DANMU_API_PORT 可覆盖，但 Kotlin 固定 9321，记录为既有限制。
* Forward/Rex 1.3.1 共用 server/forward/build.mjs 的产物。runtime、widget、stages、search-recovery、cache、media-match、episode-match 依赖宿主请求、计时和各自存储，不能把 Android 的计时器、JNI 或文件路径移入。保留 server/rex、server/dist 与 https://raw.githubusercontent.com/maoxiaoc/LogVar/main/server/dist/logvar.js 。在临时副本执行 npm run build-widget 和 test-widget，检查两宿主及无计时器场景。

## 阶段与回退点

1. 独立 Rust cdylib + rlib，先只监听临时回环端口。JNI 返回实际绑定结果，串行化状态变更，停机等待线程退出。验证冲突、重复启停、端口回收、真实 JVM 调用和 ARM64 ELF。生产 9321 仍完全归 Node。
2. 将输入规范化为保留来源、秒数、原 p、文本和扩展字段的记录。依序对照标题选择、候选评分、分集、各源解析、过滤、对齐、分组、点赞/上限和输出。用 tests/android-beta14/15、android-formats 和 JS 函数生成预期，只归一化随机 ID 等非确定字段。每个差异留复现输入。
3. 按兼容表逐行开发、验证、提交。每源需脱敏固定响应与获准网络实测，分别记录成功、正常空、部分、超时和失败。未通过的源继续由原版提供，不能把空数组视为成功。预先验证网络访问限制和请求隔离。
4. 在 :server 进程增加内部引擎选择，默认旧版。仅一方拥有 9321 与可写数据。Rust 读取不可变配置快照，路由层传入请求级权限与检测上下文，按来源分组限并发、单调时钟截止、取消迟到任务，结果按配置顺序收集。先对同一批脱敏请求离线回放，再测试本机/LAN、真机重启和播放器。不重复向第三方发送用户查询。启动失败先释放监听再回退 Node，不能在鉴权失败时降级。
5. 仅在兼容表、升级回滚、安全和真机长测通过后，独立提交剥离 Android 的 Node/V8、桥、assets 和构建依赖。先解除 ServiceStore 读取 globals.js 版本、RuntimeAssets 强依赖 node_modules、Gradle 绑定目录的耦合。保留独立服务及通用模块构建链。核查 AGPL-3.0、NOTICE、依赖许可和对应源码。
6. 锁定 Actions SHA、JDK、Gradle、SDK/NDK、Rust 版本及 Cargo.lock，干净环境双构建核对差异。仅上传 arm64-v8a 测试 APK、SHA256、变更日志及测试报告作工作流产物。覆盖升级需原签名，由持有人安全签署，禁止提交密钥、公开 Release 或合并 main。

## 数据迁移

继续使用 app.logvar 私有 files/nodejs-project 和 logvar SharedPreferences，allowBackup=false。升级先停服务，复用 .runtime-assets.lock，读取 config/.env、control.json、.cache/playback.json 与 prefs 原值。首次 Rust 接入只读旧格式，保留未知字段、Cookie、TOKEN、ADMIN_TOKEN、代理、source_order（含已停用项）、boot、foreground 和策略。已有文件缺失凭据或解析失败时禁止公开监听或重置凭据，交回旧引擎处理。新安装沿用现有初始化。后续若需变更格式，私有目录内备份，临时文件写入、同步、重新读取校验后原子替换，最后写迁移版本。中断重试应幂等。回滚恢复备份并用原播放器地址复验，缓存可重建部分单独版本化。不得把私有文件、请求 URL 或完整错误写入日志、测试夹具和产物。

## 依赖选择

Tokio 单线程运行时承载异步 I/O，Axum 使用 HTTP/1 路由，Serde 用于结构化响应。JNI 初期只传整型，不访问 JVM 对象，后续复杂类型再评估 jni crate。单 ABI 可直接调用 NDK clang，扩展 ABI 时再评估 cargo-ndk。Reqwest 需先验证证书、代理、DNS 和重定向策略。Quick-XML 和 Prost 按实际 XML、protobuf 来源引入，限制解压和解析上限。Moka 需对照现有按字节、条数、过期和代次清理语义及体积后决定。CPU 密集处理必须限流并移出 I/O 线程。
