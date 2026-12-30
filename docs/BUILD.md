# 构建 Rust 版

在 `rust-edition` 分支使用 Linux x86_64。工具版本、依赖安装命令和测试签名位置见[独立构建说明](rust/editions.md)。不要复用原版签名。项目未附 Gradle Wrapper。

## 版本与产物

`python3 scripts/rust-version.py` 读取 Rust 工程版本并校验 Android、内嵌服务和发布资料。保持 Cargo.toml 与 Cargo.lock 一致。`./scripts/build-rust-apk.sh` 生成测试密钥或复用本工作区的测试密钥，构建并验证 APK，输出到 `app/build/rust-edition/<版本>/`。校验涵盖 v2 签名验证、安装标识、关键资源、ABI、桥接符号及 SHA256。

## 测试与发布边界

[ARM64 工作流](../.github/workflows/rust-edition.yml) 执行 Rust 与 JS 对照、JNI 生命周期及测试包构建。[兼容回归](../.github/workflows/checks.yml) 覆盖缓存、网络限制、播放器行为和界面逻辑。更多命令见[引擎说明](../rust-engine/README.md)。

CI 仅生成带临时签名的构建附件，不会创建 Git 标签或 Release。正式分发前必须确认独立的长期签名、依赖许可与源码、目标设备验证和发布授权。
