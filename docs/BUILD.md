# 构建 Android 原版

使用 main 分支，准备 JDK 17、SDK 36、NDK 27.3.13750724、CMake、Node.js 和 npm。仓库未附 Gradle Wrapper，请单独安装兼容 Android Gradle Plugin 8.7.3 的 Gradle。当前只构建 arm64-v8a。

## 调试包

从干净的原版工程目录使用 PowerShell 执行以下命令。准备脚本会重建内嵌 node_modules，请勿在其中存放手工修改。

```powershell
./scripts/prepare-android-assets.ps1
gradle :app:assembleDebug
```

依赖锁定在 `server/package-lock.json`。应用加载 `app/src/main/assets/nodejs-project/`，Gradle 同时打包精简后的运行依赖及 `server/forward/hongguo-catalog.json`。独立服务和内嵌服务有不同的接口适配与资源限制，修改时分别验证。

## 本地签名

在根目录本地配置 `release-signing.properties`，字段为 `storeFile`、`storePassword`、`keyAlias` 和 `keyPassword`。使用自己保管的密钥并运行 `gradle :app:assembleRelease`。禁止提交签名文件、密钥或密码。自行签名通常无法覆盖安装维护者签名的 APK。

[原版检查流程](../.github/workflows/checks.yml) 包含 Node 22 和内嵌 Node 18.20.4 的回归、Java 逻辑检查。检查不发布 APK。[Rust 版](https://github.com/maoxiaoc/LogVar/tree/rust-edition) 使用独立工程配置、工作流和签名。
