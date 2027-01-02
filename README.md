# 聊天

简洁耐看的实时聊天应用，支持网页端与纯原生 **Swift + SwiftUI** iOS 客户端（无 Capacitor / WebView 套壳）。打开后输入昵称即可进入，无需第三方登录弹窗。

## 功能

- 昵称进入、`@用户名` 查找、邀请码 / 邀请链接
- 私聊、群聊、频道、文件助手
- 文字、图片、文件、语音、贴纸、投票、阅后即焚、仅看一次图片
- 回复、编辑、撤回、转发、置顶、收藏、表情回应、已读与输入状态
- 归档、筛选、全局搜索
- 通讯录备注 / 星标 / 黑名单
- 24 小时动态
- 群公告、管理员、群邀请
- 网页端支持一对一语音 / 视频通话（WebRTC）

## 本地开发（网页端与后端）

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

默认端口 `8080`。会话数据写在 `data/` 目录（云端部署时自动持久化到 Firestore）。

## iOS 原生客户端（Swift + SwiftUI / App Store）

`ios/App/App.xcodeproj` 已重写为零第三方依赖的纯原生 **Swift 5 + SwiftUI (iOS 16.0+)** 工程，直接通过 `URLSession`、`URLSessionWebSocketTask`、`PhotosPicker`、`.fileImporter` 和 `AVFoundation` 对接现有 `server.js` REST / WebSocket 后端，彻底移除 Capacitor 与 WKWebView 套壳：

1. 在 macOS 上直接打开 Xcode 工程：
   ```bash
   open ios/App/App.xcodeproj
   ```
   （或运行 `npm run ios:open`）
2. 在 Xcode 的 **Signing & Capabilities** 中选择你的 Apple Developer 团队，确认 Bundle ID 为 `app.liaotian.chat`。
3. 生产上架前，在 `ios/App/App/Info.plist` 中把 `ChatServerOrigin` 填写为你的公网 HTTPS 后端地址（例如 `https://your-chat-host.example`）。模拟器默认回退连接 `http://127.0.0.1:8080`，也可以在 App 进入页或「我」页面里直接修改服务器地址并测试连接。
4. 已内置 `PrivacyInfo.xcprivacy` 隐私清单、相机 / 麦克风 / 相册权限说明、应用内「隐私政策」以及「删除账号」流程。
5. App Store 图标位于 `ios/App/App/Assets.xcassets/AppIcon.appiconset/` 与 `public/icon-1024.png`。
6. 注意：原生 iOS 客户端目前暂未内置 WebRTC 视频通话信令视图，语音消息录制与播放、文字/图片/文件/贴纸/投票、动态、通讯录、收藏、全局搜索与群管理均已原生实现。
