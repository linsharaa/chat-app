# 聊天 (Liquid Glass Chat App)

极简实时通讯 Web / PWA 应用，采用 React 19 + TypeScript + Vite + Tailwind CSS v4 + Firebase Auth / Firestore，并集成原版 WebGL2 [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) 折射材质组件。

## 功能特性

- **实时聊天**：私聊、群聊、文件助手（仅自己可见）、`@用户名` 精确查找与专属邀请链接（`?chat=@handle`）。
- **消息能力**：回复引用、消息编辑、撤回重编、转发、消息置顶、表情回应、图片/文件发送、60 秒语音录制与倍速播放、阅后即焚、静音发送、已读回执（对称隐私）、输入状态、云端草稿同步。
- **全站 WebGL2 液态玻璃 UI**：集成 `GlassCard`、`GlassButton`、`GlassButtonGroup`、`GlassTabBar`、`GlassTabs`、`GlassInput`、`GlassSelect`、`Switch`（位于 `src/components/liquid-glass/`），支持浅色 / 深色双主题自适应。
- **移动端与 PWA 就绪**：独立全屏模式（`manifest.json` + iOS `apple-mobile-web-app-capable`）、安全区适配（`env(safe-area-inset-*)`）、iOS Safari 26 Firestore 长轮询兼容配置，方便后续通过 Capacitor 打包为 iOS / Android 原生 App。

## 本地开发

推荐使用 [Bun](https://bun.sh/) 或 Node.js 22+：

```bash
# 安装依赖
bun install
# 或 npm install

# 启动本地开发服务器 (http://127.0.0.1:5173)
bun run dev

# 类型检查与生产构建
bun run build

# 启动生产静态服务 (默认端口 8080)
bun run start
```

## Firebase 配置说明

- 前端 Firebase 客户端配置位于 `firebase-applet-config.json`（如需切换到你自己的 Firebase 项目，替换该文件与 `.firebaserc` 并在 Firebase 控制台启用 Google 登录与 Firestore）。
- 安全规则定义在 `firestore.rules`，可通过 `bun run lint:rules` 校验。

## 打包为手机 App（Capacitor）

如需将本仓库打包为 iOS / Android App，可在本地拉取仓库后初始化 Capacitor：

```bash
npm install @capacitor/core @capacitor/cli
npx cap init "聊天" "com.example.chatapp" --web-dir dist
bun run build
npx cap add ios
npx cap add android
npx cap sync
```

之后按需补齐原生 PNG 图标集、APNs / FCM 推送以及触觉反馈（`@capacitor/haptics`）即可。
