# 常见问题

### 为什么两版都写 15.0.0？

两版共用功能版本。`rust-beta.1` 标识引擎路线和测试批次，Android 的 versionCode 20 是 Rust 包的内部构建号，原版仍为 19。两者使用独立包名。

### 为什么 Releases 中找不到 Rust 包？

两个分支共用[发布列表](https://github.com/maoxiaoc/LogVar/releases)。当前 Rust 包属于 [Actions 测试附件](https://github.com/maoxiaoc/LogVar/actions/workflows/rust-edition.yml)。分支切换不会筛选 Release。测试附件过期和正式发布无关。

### 如何判断原生库是否加载？

在手机本机访问 `http://127.0.0.1:9321/_logvar/health`。响应中的 `ready` 和 `version` 表示服务状态和版本。检查响应头 `X-Logvar-Processing`，`rust+node` 表示插件已加载，`node-fallback` 表示兼容模式。加载成功后仍可能按请求回退，例如正则、繁简、动态着色或超过 4,096 条的数组。

### 无法启动或连接怎么办？

先确认另一版已停止，端口 9321 空闲。检查播放器的 API 地址和令牌，局域网设备不能使用手机的回环地址。请在可信网络中使用 HTTP。通知及后台限制可能影响锁屏后的持续运行。

原有 libnode.so 仍为 4 KiB ELF 段对齐，16 KiB 页面设备的安装和启动尚未验证。暂不承诺体积或内存改善。

### 检测有结果是否说明弹幕完整？

检测只查询指定作品及首个分集。地区、上游限流、Cookie、网络和分片缺失都可能影响结果。请在[反馈](https://github.com/maoxiaoc/LogVar/issues/new/choose)中说明具体来源、分集、应用版本和复现步骤，隐藏所有令牌和私人信息。
