import SwiftUI

struct AvatarView: View {
    let name: String
    let seed: String
    var size: CGFloat = 44
    var variant: String = "user" // user | group | saved
    var online: Bool = false

    private static let palette: [Color] = [
        Color(red: 0.24, green: 0.51, blue: 0.88),
        Color(red: 0.19, green: 0.65, blue: 0.55),
        Color(red: 0.85, green: 0.48, blue: 0.22),
        Color(red: 0.48, green: 0.44, blue: 0.82),
        Color(red: 0.82, green: 0.34, blue: 0.42),
        Color(red: 0.27, green: 0.62, blue: 0.72),
        Color(red: 0.55, green: 0.58, blue: 0.64),
    ]

    private var tintColor: Color {
        if variant == "saved" {
            return Color.accentColor
        }
        let hash = seed.unicodeScalars.reduce(0) { ($0 &* 31) &+ Int($1.value) }
        let idx = abs(hash) % Self.palette.count
        return Self.palette[idx]
    }

    private var initials: String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "?" }
        return String(trimmed.prefix(1)).uppercased()
    }

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            RoundedRectangle(cornerRadius: variant == "group" ? size * 0.26 : size * 0.5, style: .continuous)
                .fill(tintColor)
                .frame(width: size, height: size)
                .overlay {
                    if variant == "saved" {
                        Image(systemName: "folder.fill")
                            .font(.system(size: size * 0.42, weight: .semibold))
                            .foregroundStyle(.white)
                    } else {
                        Text(initials)
                            .font(.system(size: size * 0.42, weight: .semibold))
                            .foregroundStyle(.white)
                    }
                }

            if online {
                Circle()
                    .fill(Color.green)
                    .frame(width: max(10, size * 0.24), height: max(10, size * 0.24))
                    .overlay(
                        Circle()
                            .stroke(Color(.systemBackground), lineWidth: 2)
                    )
            }
        }
    }
}

struct PrivacyPolicyView: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("「聊天」用于即时通讯。我们只收集提供聊天功能所必需的信息，不会用于追踪或广告。")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }

                Section("收集的信息") {
                    Label("账号信息：昵称、用户名和简介，用于展示你的资料。", systemImage: "person")
                    Label("通讯内容：消息、图片、文件、语音和动态，用于送达对方。", systemImage: "message")
                    Label("通讯录关系：备注、星标和黑名单，仅保存在你的账号下。", systemImage: "person.2")
                    Label("设备权限：相机用于拍照，麦克风用于语音，相册用于选择或保存图片。", systemImage: "lock.shield")
                }
                .font(.subheadline)

                Section("账号删除") {
                    Text("你可以在「我」页面随时退出登录或删除账号。删除后，昵称、简介、动态和个人偏好会被清除，历史消息中的发送者会显示为「已注销用户」。")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("隐私政策")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("关闭") { dismiss() }
                }
            }
        }
    }
}
