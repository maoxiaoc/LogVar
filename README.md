# LogVar Rust Edition

本分支独立维护 Android 应用 `app.logvar.rust`。当前为渐进迁移测试版，部分弹幕处理已移至 Rust，仍保留 Node 兼容路径。与 [main 原版](https://github.com/maoxiaoc/LogVar/tree/main) 可并排安装，切换前先停止另一版服务。独立签名、构建、标签及迁移约定见 [双分支策略](docs/rust/editions.md)，实测范围见 [进度](docs/rust/progress.md)。

下方是原版 15 的历史使用说明。原版 APK、签名、构建命令及发布信息不适用于 Rust 版。Forward 和 Rex 请使用 main 的固定地址。

---

# LogVar

弹幕获取与多来源合并工具，提供 **Android 弹幕 API 服务**和 **Forward / Rex 通用弹幕模块**。

Android 当前版本为 **[测试版 15.0.0（15.0.0-beta）](https://github.com/maoxiaoc/LogVar/releases/tag/v15.0.0-beta)**。合并弹幕时支持按来源补搜、补下载，并改进短片名及不同类型作品的合并判断。服务随应用在手机本地运行，无需 Termux 或单独部署服务器。详见 [更新记录](CHANGELOG.md)。

## 适用范围：选择哪一种？

| 形式 | 适用播放器 / 环境 | 是否需要其他设备运行服务 |
| --- | --- | --- |
| Android APP（测试版 15.0.0） | 支持填写兼容自定义弹幕 API 地址的播放器；服务运行于 Android 手机，可供本机或同一局域网设备访问 | 需要 Android 手机运行服务 |
| 通用模块（1.3.1） | **Forward / Rex 播放器**中支持 JavaScript 弹幕模块的版本，面向 Apple TV / tvOS 使用场景 | 不需要 Android APP、电脑或 NAS 常驻 |

从 1.0.10 起，Forward 和 Rex 导入同一份 JS 文件。模块在播放器内部执行，不是独立 tvOS 应用或后台 HTTP 服务器；不适用于只接受弹幕 API 地址而不支持这类脚本的其他播放器。其他客户端平台未逐一验证，不据此宣称全部兼容。

## Forward / Rex 模块下载与导入

**固定导入与更新链接（Forward / Rex 通用）**

```text
https://raw.githubusercontent.com/maoxiaoc/LogVar/main/server/dist/logvar.js
```

首次使用时，复制上方网址到播放器的模块导入页面。以后刷新 LogVar 模块即可检查更新。若当前来源是本地文件或带版本号的链接，请先用上方网址重新导入一次。

当前通用版 **1.3.1** 支持补搜失败来源、补取缺失弹幕，并改进短剧名和同名作品的匹配。升级后若播放器仍显示旧的来源列表，请重新搜索并选择该集。

[下载 1.3.1 文件](https://github.com/maoxiaoc/LogVar/releases/download/widget-v1.3.1/logvar-1.3.1.js) · [通用说明](server/forward/README.md) · [Rex 说明](server/rex/README.md) · [完整更新说明](server/forward/CHANGELOG.md)

累计主要更新：两个播放器合用一份模块；修复去重间隔数字输入；增加自动缓存和完整清理；修复同一集切换策略后复用旧结果及来源标签；增加并发来源收集预算、迟到结果隔离和耗时日志；修复爱奇艺在无计时器环境下的重试异常。已移除本地测试中无法填写参数的“检测完整弹幕流程”入口及代码。

升级时停用旧独立模块，导入通用文件并按需重新填写配置。执行“清理弹幕缓存”后，重新搜索作品并选择分集，让播放器读取新 ID、来源标签和处理策略。清理涵盖搜索结果、预加载弹幕、已下载弹幕及来源标签记录，并校验、更新刷新标记。

5 秒搜索／10 秒下载是首个完整有效结果之后的等待目标。无计时器或宿主不执行 HTTP 超时参数时，不能保证严格的 5／10／30 秒上限。来源标签首次准确显示也需要播放器提供可识别的当前集号；现有页面需重新搜索或选集更新。已通过两种模拟宿主回归，部分接口已直连验证，完整实机表现仍需验证。

保留合并全部来源、仅保留弹幕最多来源、媒体资料匹配与标题兜底、屏蔽词及 B站 Cookie。模块在播放器内运行，不需要 Android APP、电脑或 NAS 常驻。它不提供独立后台 API；不支持此类 JavaScript 模块的其他播放器无法直接导入。

## 项目来源

本项目基于 [huangxd-/danmu_api](https://github.com/huangxd-/danmu_api) 的服务端代码开发，针对 Android 本地运行增加原生界面、前台服务、弹幕源管理、缓存管理及移动端资源控制。界面设计参考了 [m3e-canvas](https://github.com/lnkiai/m3e-canvas) 和本仓库中的设计稿。

本项目由独立维护者开发，属于非官方 Android 实现，不代表上游作者或任何视频平台。感谢上游项目及其贡献者。

## 功能

### 本地弹幕服务

- 在 Android 手机上直接启动本地弹幕 API 服务，无需安装 Termux 或单独部署服务器。
- 首页展示服务运行状态、当前网络、可访问的 IP 地址与监听端口；没有 Wi-Fi 或热点时，显示仅供本机使用的 `127.0.0.1` 地址。
- 支持复制完整 API 地址，方便粘贴到支持自定义弹幕接口的播放器。
- 可手动启动或停止服务；服务运行时会提供前台通知，降低被系统后台限制的概率。
- 在 Wi-Fi 或手机热点环境下，其他已连入同一局域网的设备可通过手机显示的地址访问服务。

### 弹幕源与检测

- 支持管理腾讯视频、爱奇艺、B站、弹弹play、芒果 TV、优酷、人人视频、韩剧TV、红果短剧和红果漫剧共 10 个来源。
- 可单独启用或停用每个弹幕源；未启用的来源不会参与搜索和下载。
- 支持通过左侧拖拽手柄调整来源顺序，用于控制查询优先级。
- 支持开启或关闭多源弹幕合并，减少同一内容来自多个来源时的重复弹幕。
- 可检测当前已启用的弹幕源，依次验证搜索、读取分集和下载单集弹幕流程，并展示每个来源的检测结果和弹幕数量。

### 缓存与资源管理

- 分别展示搜索缓存、弹幕缓存、匹配数据缓存和应用临时缓存。搜索与弹幕为服务内存数据估算；匹配数据及应用临时缓存为磁盘文件大小，与 Android 系统设置的统计口径不同。
- 进入首页或在首页恢复前台时读取缓存，清理完成后立即重新读取；不采用每两秒轮询缓存的方式。读取失败显示“暂时无法读取”，小于 1 KB 的缓存以 B 显示。
- 支持按类别清理缓存，也可一次清理全部缓存。
- 清理缓存不会删除 API Token、管理 Token 或弹幕源配置。
- 在「设置」中可查看最近 12 条弹幕调用记录，包括搜索、自动匹配和下载。记录仅保存在本机，可手动清空。
- 支持查看网络状态与服务监听状态，便于排查播放器无法连接的问题。

### 安全与应用设置

- API Token 与管理 Token 分开保存：播放器只使用 API Token，管理操作使用独立 Token。
- API Token 默认遮蔽显示；复制时才会取得完整内容。
- 支持重新生成 API Token；重新生成后，播放器需要更新为新的完整 API 地址。
- 可设置保持前台运行，以及是否在设备开机后自动启动服务。
- 服务信息页展示当前内置服务版本，便于确认应用版本与服务版本。

弹幕源的实际可用性会受平台接口、网络、地区与访问限制影响；一次检测成功不代表持续可用，零条弹幕也不一定表示接口失效。
## 下载与使用

从 [测试版 15.0.0 发布页](https://github.com/maoxiaoc/LogVar/releases/tag/v15.0.0-beta) 下载 APK 和 SHA256SUMS.txt。历史版本见 [Releases](https://github.com/maoxiaoc/LogVar/releases)。

| 安装包 | 适用设备 |
| --- | --- |
| [Logvar-15.0.0-beta-arm64-v8a.apk](https://github.com/maoxiaoc/LogVar/releases/download/v15.0.0-beta/Logvar-15.0.0-beta-arm64-v8a.apk)（21.83 MB） | 支持 64 位 ARM 应用的 Android 手机 |

最低支持 Android 8.0（API 26）。本次仅提供 arm64-v8a，不提供 32 位 ARM、x86_64 或通用安装包。

本次沿用原签名，versionCode 为 19，可从维护者签名的 arm64-v8a 旧版覆盖升级并保留应用数据。旧架构包仍保留在 6.0.0 Release 中。同签名不代表可以直接降级，Android 仍会检查内部版本号。

**升级提示** 覆盖安装会保留原有来源设置。可在「弹幕策略」中按剧名设置首选来源，保存后点击「应用策略」。红果在线补搜为默认关闭的实验选项。

1. 安装并打开应用，启动弹幕服务。
2. 点击首页“复制 API 地址”。
3. 在支持自定义弹幕接口的播放器中填写完整地址，包括 Token。
4. 同一部手机上的播放器使用 `127.0.0.1` 地址；其他设备使用时，需要填写首页显示的 Wi-Fi 或热点地址。仅开启移动数据且未开热点时，地址仅供本机使用。
5. 如需后台持续使用，开启“保持前台运行”，并根据系统提示允许相关通知和后台运行权限。

API Token 用于播放器访问；管理 Token 用于管理功能，不应填写到播放器或公开分享。当前 API 使用 HTTP，适合可信的本机或局域网环境，请勿直接暴露到公网。分享截图或日志前，请隐藏完整 API 地址、Token、Cookie 和个人信息。

## 源码与构建

### 反馈与自动检查

遇到问题或有功能建议，请使用 [Issues 模板](https://github.com/maoxiaoc/LogVar/issues/new/choose)，并移除 Token、Cookie、完整 API 地址和个人信息。个人项目不承诺响应或修复时间。

GitHub Actions 会在 main 更新及 Pull Request 时运行内嵌 Node.js 18.20.4 启动、弹幕格式转换、缓存、请求隔离、网络地址和拖拽逻辑等测试。自动检查只使用只读仓库权限，不读取签名密钥，也不发布 APK。Dependabot 安全修复需人工检查、测试后合并，不自动合并。

仓库根目录就是 Android 工程：

```text
app/                                  Android 界面、服务及原生桥接
app/src/main/assets/nodejs-project/    APK 内嵌服务代码与入口
app/libnode/                          Node 原生运行库及头文件
server/                               服务端源码、依赖清单与锁文件
scripts/                              构建准备脚本
tests/                                部分功能与资源控制检查
```

构建环境：JDK 17、Android SDK 36、NDK 27.3.13750724、CMake，以及 Node.js/npm 和兼容 Android Gradle Plugin 8.7.3 的 Gradle。当前仓库未提供 Gradle Wrapper，需自行配置 Gradle。

在 Windows PowerShell 中，从工程根目录准备嵌入式服务依赖：

```powershell
./scripts/prepare-android-assets.ps1
gradle :app:assembleDebug
```

依赖通过 `server/package-lock.json` 安装；`node_modules` 不纳入源码管理。Gradle 将 Android 服务代码、精简后的依赖和 `server/forward/hongguo-catalog.json` 一起打包。APK 实际加载的是 assets 下的服务代码，修改 `server/` 时需同步对应的内嵌代码。

构建签名 release 前，在本地创建 `release-signing.properties`：

```properties
storeFile=path/to/your-release.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=YOUR_KEY_ALIAS
keyPassword=YOUR_KEY_PASSWORD
```

然后执行 `gradle :app:assembleRelease`。以上均为占位值；签名私钥和密码不随仓库提供。自行签名的 APK 通常不能覆盖安装由维护者签名的版本。

## 开源许可与第三方资源

服务端代码依据上游 GNU AGPL v3 许可证使用和修改，许可全文见 [server/LICENSE](server/LICENSE)，项目来源和第三方依赖说明见 [NOTICE.md](NOTICE.md)。分发修改版本或 APK 时，应遵守适用许可证，包括保留版权声明、标明修改并提供对应源码等要求；第三方组件继续适用各自许可证。

当前沿用上游项目使用的 LogVar 名称及图标。本说明仅交代来源和非官方关系，不表示已取得名称、商标或图标的单独授权，也不向使用者授予相关权利。

本项目提供弹幕接口工具，不授予第三方平台内容的使用或再分发权利。使用者及分发者应遵守适用法律和平台规则；“学习交流”用途不豁免相应义务。

如有任何侵权行为，请联系本人删除。

