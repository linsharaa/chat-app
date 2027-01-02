import SwiftUI

struct SettingsTabView: View {
    @EnvironmentObject private var store: ChatStore

    @State private var displayName = ""
    @State private var handle = ""
    @State private var bio = ""
    @State private var serverOrigin = ServerConfig.currentOrigin
    @State private var saving = false
    @State private var showPrivacy = false
    @State private var confirmDelete = false
    @State private var loaded = false

    var body: some View {
        NavigationStack {
            Form {
                if let profile = store.profile {
                    Section {
                        HStack(spacing: 14) {
                            AvatarView(name: profile.displayName, seed: profile.uid, size: 58)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(profile.displayName)
                                    .font(.headline)
                                Button {
                                    UIPasteboard.general.string = "@\(profile.handle)"
                                    store.showToast("已复制 @\(profile.handle)")
                                } label: {
                                    Label("@\(profile.handle)", systemImage: "doc.on.doc")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.vertical, 4)
                    }

                    Section {
                        Button {
                            Task { await store.openFileHelper() }
                        } label: {
                            Label("文件助手", systemImage: "folder")
                        }
                        Button {
                            let link = "\(ServerConfig.currentOrigin)/?chat=@\(profile.handle)"
                            UIPasteboard.general.string = link
                            store.showToast("已复制邀请链接")
                        } label: {
                            Label("复制邀请链接", systemImage: "person.badge.plus")
                        }
                    }

                    Section("个人资料") {
                        TextField("昵称", text: $displayName)
                        TextField("用户名", text: $handle)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        TextField("简介", text: $bio)
                        Button(saving ? "保存中…" : "保存资料") {
                            Task { await saveProfile() }
                        }
                        .disabled(saving)
                    }

                    Section("偏好设置") {
                        Toggle("已读回执", isOn: Binding(
                            get: { store.profile?.readReceiptsEnabled ?? true },
                            set: { next in Task { await saveReceipts(next) } }
                        ))
                        Toggle("提示音", isOn: Binding(
                            get: { store.prefs.soundEnabled },
                            set: { next in Task { await saveSound(next) } }
                        ))
                        Picker("外观", selection: $store.appearance) {
                            Text("跟随系统").tag("system")
                            Text("浅色").tag("light")
                            Text("深色").tag("dark")
                        }
                    }

                    Section("服务器地址") {
                        TextField("https://your-server.example", text: $serverOrigin)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        Button("更新地址") {
                            ServerConfig.saveOrigin(serverOrigin)
                            store.showToast("已保存服务器地址")
                        }
                    }

                    Section {
                        Button("隐私政策") {
                            showPrivacy = true
                        }
                        Button("退出登录", role: .destructive) {
                            store.signOut()
                        }
                        Button("删除账号", role: .destructive) {
                            confirmDelete = true
                        }
                    }
                }
            }
            .navigationTitle("我")
            .onAppear {
                if !loaded, let p = store.profile {
                    displayName = p.displayName
                    handle = p.handle
                    bio = p.bio
                    serverOrigin = ServerConfig.currentOrigin
                    loaded = true
                }
            }
            .sheet(isPresented: $showPrivacy) {
                PrivacyPolicyView()
            }
            .confirmationDialog("确定删除账号？", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("永久删除账号", role: .destructive) {
                    Task { await store.deleteAccount() }
                }
                Button("取消", role: .cancel) {}
            } message: {
                Text("删除后，昵称、简介、动态和偏好将被清除，历史消息发送者将显示为已注销用户。")
            }
        }
    }

    private func saveProfile() async {
        guard let token = store.session?.token, let p = store.profile else { return }
        saving = true
        defer { saving = false }
        do {
            let updated = try await APIClient.shared.updateProfile(
                token: token,
                displayName: displayName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? p.displayName : displayName.trimmingCharacters(in: .whitespacesAndNewlines),
                handle: handle.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
                bio: bio.trimmingCharacters(in: .whitespacesAndNewlines),
                readReceiptsEnabled: p.readReceiptsEnabled
            )
            store.profile = updated
            store.usersById[updated.uid] = updated
            store.showToast("资料已保存")
        } catch {
            store.showToast(error.localizedDescription)
        }
    }

    private func saveReceipts(_ next: Bool) async {
        guard let token = store.session?.token, let p = store.profile else { return }
        if let updated = try? await APIClient.shared.updateProfile(
            token: token,
            displayName: p.displayName,
            handle: p.handle,
            bio: p.bio,
            readReceiptsEnabled: next
        ) {
            store.profile = updated
        }
    }

    private func saveSound(_ next: Bool) async {
        guard let token = store.session?.token else { return }
        if let updated = try? await APIClient.shared.updatePrefs(token: token, soundEnabled: next, theme: store.prefs.theme) {
            store.prefs = updated
        }
    }
}
