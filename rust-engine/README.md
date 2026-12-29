# LogVar Android 原生引擎实验工程

Gradle 从本目录构建 Rust 动态库，通过 Node-API 适配器调用弹幕处理函数。独立 JNI 实验监听器不随 APK 启动，只对 IPv4 回环提供 GET /_logvar/health，ready 表示实验监听器已启动。端口 9321 由旧引擎保留。没有 LAN、配置加载或播放器路由。不要把此库作为完整服务交付。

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

comments 模块以解码后的 JSON 记录为输入。align 处理单个非基准来源，group 处理已规范化的 p/m，xml 输出旧版基础 XML。当前仅将已验证的输入子集接入 APP，完整 HTTP 服务仍由 Node 承担。调用方需要保证来源解析、过滤、处理顺序和权限。测试不需要联网或安装 Node 包。要重新生成对照数据，在干净仓库根目录执行以下命令，要求 Node 22 或更高版本。

```sh
npm ci --prefix server --omit=dev --ignore-scripts --no-audit --no-fund
ln -s "$PWD/server/node_modules" app/src/main/assets/nodejs-project/node_modules
cd rust-engine
node tests/reference.mjs
git diff --exit-code -- tests/reference.json
cargo test --locked --test parity
```

链接仅用于本地回归，已有内嵌依赖时跳过该步，不要提交链接。参考脚本直接导入内嵌 JS。XML 仅将非确定的 11 位 ID 按序归一化。Rust 输出以调用者提供的首 ID 递增，实际播放器兼容仍需验证。修改预期前先核对 JS 基线及输入，禁止为通过测试而覆盖差异。

## 屏蔽词与繁简转换

在上述 Node 依赖就绪后，从 rust-engine 执行以下命令。

```sh
node tests/blocked.mjs
cargo test --locked --test blocked
node tests/opencc.mjs
cargo run --locked --example check_opencc
```

OpenCC 数据只在构建、测试时由 server/package-lock.json 锁定的 opencc-js 1.4.2 导出，Rust 运行时读取有序字典组。target/opencc 中的 simplified.json 和 traditional.json 为重新封装的 opencc-data 派生数据（Apache-2.0），同时导出原包许可、第三方声明和 Apache 许可。后续打包必须一起保留这些声明并注明格式变更，排除 *.checks。当前未修改 Android 打包。regex、regex-automata、regex-syntax 和 aho-corasick 的许可证见 Cargo 元数据，发布前随依赖清单核对。

屏蔽词只在配置变更时编译。Rust regex 不保证 ECMAScript 完全等价。已识别的环视、反向引用、属性转义和 v 标志返回错误，接入层必须保留旧版路径，不得替换为空规则。错误信息不包含原规则或弹幕。64 KiB 配置、128 个斜杠开头的词条和单正则 1 MiB 编译上限是实验引擎的资源保护，不能据此删除原有配置。
