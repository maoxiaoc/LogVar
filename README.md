# LogVar Rust Edition

在 Android 手机上运行弹幕服务，供本机或同一局域网的播放器使用。Rust 版沿用原版 15.0.0 的功能和界面，逐步把内嵌引擎迁移到 Rust。

**[获取 ARM64 测试包](https://github.com/maoxiaoc/LogVar/actions/workflows/rust-edition.yml?query=branch%3Arust-edition+is%3Asuccess)** · [安装与切换](docs/INSTALL.md) · [本版变化](docs/rust/CHANGELOG.md) · [原版下载](https://github.com/maoxiaoc/LogVar/releases/tag/v15.0.0-beta)

|  | Rust 版 | 原版 |
|---|---|---|
| 当前版本 | **15.0.0-rust-beta.1** | 15.0.0-beta |
| Android 应用 ID | `app.logvar.rust` | `app.logvar` |
| 服务引擎 | Rust 与 Node.js 混合 | Node.js |
| 维护分支 | `rust-edition` | [main](https://github.com/maoxiaoc/LogVar/tree/main) |

## 开始测试

1. 使用 Android 8.0 或更高版本的 ARM64 手机。登录 GitHub，打开上方最近一次成功构建，在 **Artifacts** 中下载并解压附件。核对同目录的 SHA256 后安装 `LogVar-Rust-15.0.0-rust-beta.1-arm64-v8a.apk`。
2. 保留原版。先停止原版服务，再打开 **LogVar Rust** 并启动服务。两版都使用端口 `9321`，请只为一个版本启用开机自启。
3. 复制首页的完整 API 地址到播放器。想继续使用旧地址，可在设置中选择「沿用原版播放器地址」，只粘贴原版 API Token。

当前提供 GitHub Actions 测试附件，保留 14 天。尚未发布 Rust Release。不同构建的临时签名可能不同，无法保证覆盖安装。请先保留现有配置。

## 哪些功能已迁移

- **Rust 参与处理**　播放器搜索词选择、弹幕解析、字面量屏蔽、时间轴对齐、合并去重、点赞及采样。部分选项和大批量输入仍走 JS 兼容路径。
- **内嵌服务继续处理**　HTTP、鉴权、十源请求、作品及分集匹配、缓存和扩展输出。仍包含 Node.js，尚无真机性能提升结论。
- **来源**　腾讯视频、爱奇艺、B站、弹弹play、芒果 TV、优酷、人人视频、韩剧TV、红果短剧、红果漫剧。支持启停、拖拽排序、检测、多源合并、首选来源和仅保留弹幕最多的来源。

[测试与已知问题](docs/rust/progress.md) · [功能兼容清单](docs/rust/compatibility.md) · [常见问题](docs/FAQ.md) · [安全提示](SECURITY.md)

## 其他版本与开发

Forward / Rex 模块由 [main](https://github.com/maoxiaoc/LogVar/tree/main/server/forward) 维护，固定更新地址为 [logvar.js](https://raw.githubusercontent.com/maoxiaoc/LogVar/main/server/dist/logvar.js)。模块在播放器中独立运行，无需安装 Android 应用。

[构建](docs/BUILD.md) · [架构与计划](docs/rust/plan.md) · [双分支策略](docs/rust/editions.md) · [参与开发](CONTRIBUTING.md) · [历史文档](docs/archive/)

服务端基于 [huangxd-/danmu_api](https://github.com/huangxd-/danmu_api)，界面参考 [m3e-canvas](https://github.com/lnkiai/m3e-canvas)。本项目为独立维护的非官方实现。分发请遵守 [AGPL-3.0](LICENSE) 和 [第三方声明](NOTICE.md)，并提供对应源码。
