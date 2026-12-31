# LogVar

在 Android 手机上启动本地弹幕服务，向本机或同一局域网内的播放器提供多来源弹幕。使用 Forward 或 Rex 时，可直接在播放器内导入通用模块。

**[下载 Android 16.0.0-beta](https://github.com/maoxiaoc/LogVar/releases/download/v16.0.0-beta/Logvar-16.0.0-beta-arm64-v8a.apk)** · [校验文件](https://github.com/maoxiaoc/LogVar/releases/download/v16.0.0-beta/SHA256SUMS.txt) · [更新记录](CHANGELOG.md) · [所有发布](https://github.com/maoxiaoc/LogVar/releases)

## 选择版本

| 版本 | 适用场景 | 获取方式 |
|---|---|---|
| **Android 原版** · 16.0.0-beta | 播放器支持自定义弹幕 API，使用手机运行 Node.js 服务 | [APK 与校验文件](https://github.com/maoxiaoc/LogVar/releases/tag/v16.0.0-beta) |
| **Rust 版** · 15.0.0-rust-beta.1 | 测试混合引擎，独立应用 ID | [测试说明与构建](https://github.com/maoxiaoc/LogVar/tree/rust-edition) |
| **Forward / Rex** · 1.4.1 测试版 | 支持 JavaScript 弹幕模块的播放器，无需手机提供服务 | [固定导入链接](https://raw.githubusercontent.com/maoxiaoc/LogVar/main/server/dist/logvar.js) · [1.3.1 正式版](https://github.com/maoxiaoc/LogVar/releases/tag/widget-v1.3.1) |

## Android 快速使用

1. 在支持 64 位 ARM 应用的 Android 8.0 或更高版本设备上安装原版 APK。包名为 `app.logvar`，versionCode 为 23。
2. 启动服务，在首页复制完整 API 地址，粘贴到播放器的自定义弹幕设置。
3. 本机使用 `127.0.0.1`。同一 Wi-Fi 或热点中的其他设备使用首页显示的局域网 IP 地址。

无需额外安装 Termux、Node.js 或部署服务器。原版和 Rust 版可以同时安装，两者都使用端口 `9321`，请先停用另一版服务。

[安装、升级和后台运行](docs/INSTALL.md) · [连接问题与缓存](docs/FAQ.md) · [保护 Token](SECURITY.md)

### 来源与功能

腾讯视频、爱奇艺、B站、弹弹play、芒果 TV、优酷、人人视频、韩剧TV、红果短剧、红果漫剧。

- **选择来源**　启用、停用、拖拽排序，按来源检测搜索、分集读取和下载。
- **弹弹play**　未登录且未配置官方开发者凭证时，默认通过 Weeblify 网关获取作品、分集和弹幕。如果手机恢复直连该网关，下次请求即可恢复使用，无需登录或重启服务。可在「来源 → 检测已启用来源」确认弹弹play显示「正常」及弹幕条数。在「设置 → 弹弹play 账号登录」使用已有账号登录后，请求改走 NipaPlay。
- **播放策略**　合并多源、按剧名设置首选来源，或仅保留弹幕最多的来源。可进行时间轴对齐、去重和屏蔽词过滤。
- **失败重试**　搜索或下载遇到部分来源失败时，重试可复用成功结果并补取失败来源。
- **日常管理**　支持前台通知、开机启动、分类缓存清理以及最近 12 条本机调用记录。

## Forward / Rex 模块

将下面的固定地址粘贴到播放器的模块导入页面。后续刷新模块即可检查更新。当前提供 **1.4.1 测试版**，支持[弹幕源检测和缓存清理](server/forward/README.md#模块操作)，改进弹弹play 登录后的下载跳转。账号和密码可留空，填写后会通过第三方 NipaPlay 网关登录。

```text
https://raw.githubusercontent.com/maoxiaoc/LogVar/main/server/dist/logvar.js
```

从 1.0.10 起两种播放器共用同一份 JS。升级旧独立模块时，停用旧模块并重新导入。清理弹幕缓存后重新搜索并选集。模块运行在播放器内，只支持 API 地址的客户端应选择 Android 服务。

[通用说明](server/forward/README.md) · [Rex 说明](server/rex/README.md) · [模块更新记录](server/forward/CHANGELOG.md)

## 开发与反馈

[反馈问题](https://github.com/maoxiaoc/LogVar/issues/new/choose) · [本地构建](docs/BUILD.md) · [参与开发](CONTRIBUTING.md)

服务端基于 [huangxd-/danmu_api](https://github.com/huangxd-/danmu_api)，Android 适配使用 Kotlin、Jetpack Compose 和前台服务，界面参考 [m3e-canvas](https://github.com/lnkiai/m3e-canvas)。本项目独立维护，属于非官方实现。分发时请按 [AGPL-3.0](LICENSE) 和 [第三方声明](NOTICE.md) 保留许可并提供对应源码。
