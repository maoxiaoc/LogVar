# LogVar Android 原生引擎实验工程

本目录独立于 Gradle 生产构建。只对 IPv4 回环提供 GET /_logvar/health，ready 表示实验监听器已启动。端口 9321 由旧引擎保留。没有 LAN、配置加载或播放器路由。不要把此库作为完整服务交付。

在 Linux x86_64 使用官方 stable（验证版本 1.101.0）、JDK 17 和项目 NDK r27d。测试须允许回环 TCP。

```sh
cd rust-engine
rustup target add aarch64-linux-android
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
./check-jni.sh
export ANDROID_NDK_HOME="$ANDROID_HOME/ndk/27.3.13750724"
./build-arm64.sh
```

输出 target/aarch64-linux-android/release/liblogvar_engine.so。脚本使用 API 26 clang 并验证 ELF 架构和两个 JNI 符号。Java 绑定放在 jvm/，接入 APP 时需同时保留类名与 native 方法名，更新 R8 规则。

RustRuntime.start(0) 选择临时端口，返回正端口号。重复启动同端口返回已有端口。-1 为非法或保留端口，-2 为实例正在使用另一端口，-3 为地址占用，-4 为系统或工作线程异常。stop() 等待专属线程退出并释放连接，成功返回 0，可重复调用。启动和停止是阻塞操作，应在后台线程调用。当前停止会取消在途连接，接入有状态请求前需补限时排空和持久化测试。

## 弹幕兼容回归

comments 模块以解码后的 JSON 记录为输入。align 处理单个非基准来源，group 处理已规范化的 p/m，xml 输出旧版基础 XML。尚未接入 HTTP。调用方需要保证来源解析、过滤、处理顺序和权限。测试不需要联网或安装 Node 包。要重新生成对照数据，在干净仓库根目录执行以下命令，要求 Node 22 或更高版本。

```sh
npm ci --prefix server --omit=dev --ignore-scripts --no-audit --no-fund
ln -s "$PWD/server/node_modules" app/src/main/assets/nodejs-project/node_modules
cd rust-engine
node tests/reference.mjs
git diff --exit-code -- tests/reference.json
cargo test --locked --test parity
```

链接仅用于本地回归，已有内嵌依赖时跳过该步，不要提交链接。参考脚本直接导入内嵌 JS。XML 仅将非确定的 11 位 ID 按序归一化。Rust 输出以调用者提供的首 ID 递增，实际播放器兼容仍需验证。修改预期前先核对 JS 基线及输入，禁止为通过测试而覆盖差异。
