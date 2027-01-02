import { createPortal } from 'react-dom';
import { Button } from './ui';

export function PrivacyPolicy({ onClose }: { onClose: () => void }) {
  return createPortal(
    <div className="nc-privacy-sheet" role="dialog" aria-modal="true" aria-label="隐私政策" onClick={onClose}>
      <div className="nc-privacy-card" onClick={(e) => e.stopPropagation()}>
        <h2>隐私政策</h2>
        <p>聊天用于即时通讯。我们只收集提供聊天功能所必需的信息，不会把这些信息用于追踪或广告。</p>
        <ul>
          <li>账号信息：昵称、用户名、简介和头像，用于展示你的资料。</li>
          <li>通讯内容：消息、图片、文件、语音、动态和通话状态，用于把内容送达对方。</li>
          <li>通讯录关系：备注、星标和黑名单，只保存在你的账号下。</li>
          <li>设备权限：相机用于视频通话和拍照，麦克风用于语音消息和通话，相册用于选择和保存图片。</li>
        </ul>
        <p>你可以在设置里退出登录，或删除账号。删除后，昵称、头像、简介、动态和个人偏好会被清除，历史消息中的发送者会显示为已注销用户。</p>
        <p>本应用不接入第三方广告，也不出售个人信息。服务器日志仅用于保障服务可用和排查故障。</p>
        <Button variant="primary" size="lg" className="w-full" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>,
    document.body
  );
}
