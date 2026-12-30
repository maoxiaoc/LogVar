# 安全与隐私

- 仅在可信的本机或局域网使用 HTTP 服务。请勿将端口 9321 直接暴露到公网。
- 播放器只使用 API Token。管理 Token 用于管理操作，两者应分别保管。地址、二维码、日志和截图可能包含凭据。
- 提交问题前移除 Token、Cookie、私有地址、设备标识和签名材料。切勿提交 .env、签名配置、证书私钥或个人设备日志。
- 凭据意外泄露时，先撤销或轮换凭据，再与维护者协调清理历史。只删除当前文件无法消除泄露。
- 这是个人维护项目，未承诺漏洞响应时间。不要在公开 Issue 中披露敏感信息。

## Security policy

## Do not commit secrets

Do not commit API tokens, cookies, passwords, signing keys, `local.properties`, release-signing properties, `.env` files, private certificates, or personal device logs. Use the example configuration files and environment variables instead.

If a secret is ever committed, revoke or rotate it first, then remove it from the full Git history. Deleting the current file alone does not invalidate a leaked secret.

## Support scope

This personal project does not provide a user support or vulnerability response service, and does not promise fixes or response times. Do not publish credentials or personal data. Use the HTTP service only on trusted networks.
