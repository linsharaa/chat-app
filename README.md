# 聊天

综合 Telegram、微信和 WhatsApp 常用能力的实时聊天应用。打开后输入昵称即可进入，无需第三方登录弹窗，也不会先弹出 Telegram 开屏。

## 功能

- 昵称进入、`@用户名` 查找、邀请链接
- 私聊、群聊、频道、文件助手
- 文字、图片、文件、语音、贴纸、投票、阅后即焚、阅后即焚图片
- 回复、编辑、撤回、转发、置顶、收藏、表情回应、已读与输入状态
- 归档、文件夹筛选、全局搜索
- 通讯录备注 / 星标 / 黑名单
- 24 小时动态
- 群公告、管理员、群邀请
- 一对一语音 / 视频通话

## 本地开发

```bash
npm install
npm run dev
```

开发时前端在 http://127.0.0.1:5173 ，聊天服务在 http://127.0.0.1:8080 。

```bash
npm run smoke
```

## 生产运行

```bash
npm run build
npm start
```

默认端口 `8080`。会话数据写在 `data/` 目录。

## iOS / App Store

界面已按 iPhone 安全区、主屏幕、键盘和 16px 输入框处理。iPhone / iPad 上使用 CSS 毛玻璃，避免 WKWebView 的 WebGL 进程把整页打空白。上架时用 Capacitor 包一层原生壳：

```bash
npm install
npm run build
npx cap add ios
npx cap sync ios
npx cap open ios
```

如果原生壳加载的是打包后的本地页面，而不是线上站点，构建前设置后端地址：

```bash
VITE_API_ORIGIN=https://your-chat-host.example npm run build
```

也可以让壳直接打开已部署的 HTTPS 站点：

```bash
CAPACITOR_SERVER_URL=https://your-chat-host.example npx cap sync ios
```

Xcode 里需要配置签名、Bundle ID `app.liaotian.chat`，并确认相机、麦克风、相册权限说明。App Store 图标使用 `public/icon-1024.png`。

上架前还需要：

- 用 Apple Developer 账号签名并归档
- 后端必须是公网 HTTPS，构建时写入 `VITE_API_ORIGIN`
- 在 App Store Connect 填写隐私政策链接；应用内的进入页和设置页也可以打开「隐私政策」
- 设置里提供「删除账号」，满足账号删除要求
- 真机确认安全区、键盘、刘海屏和底部横条不会挡住输入框与标签栏
