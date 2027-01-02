import SwiftUI

struct ConversationInfoView: View {
    @EnvironmentObject private var store: ChatStore
    @Environment(\.dismiss) private var dismiss
    let convId: String

    @State private var announcementDraft = ""
    @State private var editingAnnouncement = false
    @State private var inviteCode = ""
    @State private var imageThumbs: [(id: String, image: UIImage)] = []
    @State private var showAddMember = false

    private var conv: Conversation? {
        store.conversations.first(where: { $0.id == convId })
    }

    private var members: [String: ConversationMember] {
        store.membersByConv[convId] ?? [:]
    }

    private var myRole: String {
        guard let uid = store.profile?.uid else { return "member" }
        if let role = members[uid]?.role { return role }
        return conv?.createdBy == uid ? "owner" : "member"
    }

    private var nonMembers: [UserProfile] {
        guard let conv else { return [] }
        return store.usersById.values
            .filter { !conv.memberIds.contains($0.uid) && $0.deleted != true }
            .sorted { $0.displayName.localizedStandardCompare($1.displayName) == .orderedAscending }
    }

    var body: some View {
        Form {
            if let conv {
                let title = store.displayTitle(for: conv)
                let peer = store.peerUser(for: conv)

                Section {
                    VStack(spacing: 8) {
                        AvatarView(
                            name: title,
                            seed: peer?.uid ?? conv.id,
                            size: 68,
                            variant: conv.type == "saved" ? "saved" : (conv.isGroupLike ? "group" : "user")
                        )
                        Text(title)
                            .font(.headline)
                        Text(store.displaySubtitle(for: conv))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                }

                Section {
                    Toggle("置顶对话", isOn: Binding(
                        get: { store.convStates[conv.id]?.isPinned ?? false },
                        set: { next in Task { await saveState(conv: conv, pinned: next) } }
                    ))
                    Toggle("静音通知", isOn: Binding(
                        get: { store.convStates[conv.id]?.isMuted ?? false },
                        set: { next in Task { await saveState(conv: conv, muted: next) } }
                    ))
                    Picker("阅后即焚", selection: Binding(
                        get: { conv.disappearingTtlSeconds },
                        set: { ttl in Task { await saveTtl(conv: conv, ttl: ttl) } }
                    )) {
                        Text("关闭").tag(0)
                        Text("1 分钟").tag(60)
                        Text("24 小时").tag(86400)
                        Text("7 天").tag(604800)
                    }
                }

                if conv.isGroupLike {
                    Section(conv.type == "channel" ? "频道公告" : "群公告") {
                        if editingAnnouncement {
                            TextField("输入公告内容", text: $announcementDraft, axis: .vertical)
                                .lineLimit(3...6)
                            Button("发布公告") {
                                Task { await saveAnnouncement(conv) }
                            }
                        } else {
                            Text((conv.announcement?.isEmpty ?? true) ? "暂无公告" : (conv.announcement ?? ""))
                                .font(.subheadline)
                                .foregroundStyle((conv.announcement?.isEmpty ?? true) ? .secondary : .primary)
                            if myRole == "owner" || myRole == "admin" {
                                Button("编辑公告") {
                                    announcementDraft = conv.announcement ?? ""
                                    editingAnnouncement = true
                                }
                            }
                        }
                    }

                    Section("邀请链接") {
                        Button("生成邀请码") {
                            Task { await createInvite(conv) }
                        }
                        if !inviteCode.isEmpty {
                            HStack {
                                Text(inviteCode)
                                    .font(.caption.monospaced())
                                Spacer()
                                Button("复制") {
                                    UIPasteboard.general.string = inviteCode
                                    store.showToast("已复制邀请码")
                                }
                            }
                        }
                    }

                    Section {
                        ForEach(conv.memberIds, id: \.self) { uid in
                            let user = store.usersById[uid]
                            let role = members[uid]?.role ?? (uid == conv.createdBy ? "owner" : "member")
                            HStack(spacing: 10) {
                                AvatarView(name: user?.displayName ?? "成", seed: uid, size: 32)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(user?.displayName ?? "成员")
                                        .font(.subheadline)
                                    if let h = user?.handle {
                                        Text("@\(h)")
                                            .font(.caption2)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                                Spacer()
                                Text(role == "owner" ? "群主" : (role == "admin" ? "管理员" : "成员"))
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                if myRole == "owner" && uid != store.profile?.uid && role != "owner" {
                                    Button(role == "admin" ? "取消" : "设管理") {
                                        Task { await toggleRole(conv, uid: uid, role: role == "admin" ? "member" : "admin") }
                                    }
                                    .font(.caption)
                                }
                            }
                        }
                        if conv.type == "group" && !nonMembers.isEmpty {
                            Button("添加成员") {
                                showAddMember = true
                            }
                        }
                    } header: {
                        Text("成员 (\(conv.memberIds.count))")
                    }
                }

                Section("图片 (\(imageThumbs.count))") {
                    if imageThumbs.isEmpty {
                        Text("暂无图片")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    } else {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 84), spacing: 6)], spacing: 6) {
                            ForEach(imageThumbs, id: \.id) { item in
                                Image(uiImage: item.image)
                                    .resizable()
                                    .scaledToFill()
                                    .frame(width: 84, height: 84)
                                    .clipped()
                                    .clipShape(RoundedRectangle(cornerRadius: 8))
                            }
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
        }
        .navigationTitle("对话信息")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("完成") { dismiss() }
            }
        }
        .task {
            await loadThumbs()
        }
        .sheet(isPresented: $showAddMember) {
            NavigationStack {
                List(nonMembers) { user in
                    Button {
                        Task { await addMember(user.uid) }
                        showAddMember = false
                    } label: {
                        HStack(spacing: 10) {
                            AvatarView(name: user.displayName, seed: user.uid, size: 32)
                            VStack(alignment: .leading) {
                                Text(user.displayName).foregroundStyle(.primary)
                                Text("@\(user.handle)").font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                .navigationTitle("添加成员")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("取消") { showAddMember = false }
                    }
                }
            }
        }
    }

    private func loadThumbs() async {
        let msgs = (store.messagesByConv[convId] ?? [])
            .filter { !$0.isDeleted && $0.type == "image" && $0.mediaId != nil }
            .suffix(12)
            .reversed()
        var out: [(String, UIImage)] = []
        for m in msgs {
            guard let mid = m.mediaId,
                  let dataUrl = await store.mediaDataUrl(convId: convId, mediaId: mid),
                  let img = DataURLCodec.cachedImage(forKey: mid, dataUrl: dataUrl) else { continue }
            out.append((m.id, img))
        }
        imageThumbs = out
    }

    private func saveState(conv: Conversation, pinned: Bool? = nil, muted: Bool? = nil) async {
        guard let token = store.session?.token else { return }
        var st = store.convStates[conv.id] ?? UserConvState(convId: conv.id)
        if let pinned { st.isPinned = pinned }
        if let muted { st.isMuted = muted }
        store.convStates[conv.id] = st
        _ = try? await APIClient.shared.saveConvState(token: token, convId: conv.id, isPinned: pinned, isMuted: muted)
    }

    private func saveTtl(conv: Conversation, ttl: Int) async {
        guard let token = store.session?.token else { return }
        if let updated = try? await APIClient.shared.setTtl(token: token, convId: conv.id, ttl: ttl) {
            store.upsertConversation(updated)
            store.showToast(ttl == 0 ? "已关闭阅后即焚" : "已更新阅后即焚时长")
        }
    }

    private func saveAnnouncement(_ conv: Conversation) async {
        guard let token = store.session?.token else { return }
        do {
            let updated = try await APIClient.shared.setAnnouncement(
                token: token,
                convId: conv.id,
                announcement: announcementDraft.trimmingCharacters(in: .whitespacesAndNewlines)
            )
            store.upsertConversation(updated)
            editingAnnouncement = false
            store.showToast("已更新公告")
        } catch {
            store.showToast(error.localizedDescription)
        }
    }

    private func createInvite(_ conv: Conversation) async {
        guard let token = store.session?.token else { return }
        if let res = try? await APIClient.shared.createInvite(token: token, convId: conv.id) {
            inviteCode = res.code
            store.showToast("已生成邀请码")
        }
    }

    private func toggleRole(_ conv: Conversation, uid: String, role: String) async {
        guard let token = store.session?.token else { return }
        if let updated = try? await APIClient.shared.setMemberRole(token: token, convId: conv.id, uid: uid, role: role) {
            var map = store.membersByConv[conv.id] ?? [:]
            map[uid] = updated
            store.membersByConv[conv.id] = map
            store.showToast(role == "admin" ? "已设为管理员" : "已取消管理员")
        }
    }

    private func addMember(_ uid: String) async {
        guard let token = store.session?.token else { return }
        if let updated = try? await APIClient.shared.addMembers(token: token, convId: convId, memberUids: [uid]) {
            store.upsertConversation(updated)
            store.showToast("已添加成员")
        }
    }
}
