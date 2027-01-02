import SwiftUI

struct ChatsTabView: View {
    @EnvironmentObject private var store: ChatStore
    @State private var searchText = ""
    @State private var filter: ChatFilterTab = .all
    @State private var showNewChat = false
    @State private var showGlobalSearch = false
    @State private var navPath: [String] = []

    private var filteredConversations: [Conversation] {
        store.sortedConversations(filter: filter, query: searchText)
    }

    var body: some View {
        NavigationStack(path: $navPath) {
            List {
                Section {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(ChatFilterTab.allCases) { tab in
                                Button {
                                    filter = tab
                                } label: {
                                    Text(tab.title)
                                        .font(.subheadline.weight(.medium))
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 6)
                                        .background(
                                            filter == tab ? Color.accentColor.opacity(0.14) : Color(.secondarySystemGroupedBackground),
                                            in: Capsule()
                                        )
                                        .foregroundStyle(filter == tab ? Color.accentColor : Color.secondary)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.vertical, 2)
                    }
                    .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                }

                if filteredConversations.isEmpty {
                    Section {
                        VStack(spacing: 6) {
                            Text(searchText.isEmpty && filter == .all ? "暂无对话" : "没有匹配的对话")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 32)
                    }
                    .listRowBackground(Color.clear)
                } else {
                    Section {
                        ForEach(filteredConversations) { conv in
                            NavigationLink(value: conv.id) {
                                ConversationRowView(conv: conv)
                            }
                            .swipeActions(edge: .leading, allowsFullSwipe: false) {
                                let pinned = store.convStates[conv.id]?.isPinned ?? false
                                Button {
                                    Task { await togglePin(conv, pinned: !pinned) }
                                } label: {
                                    Label(pinned ? "取消置顶" : "置顶", systemImage: pinned ? "pin.slash" : "pin")
                                }
                                .tint(.accentColor)
                            }
                            .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                                let muted = store.convStates[conv.id]?.isMuted ?? false
                                let archived = store.convStates[conv.id]?.isArchived ?? false
                                Button {
                                    Task { await toggleArchive(conv, archived: !archived) }
                                } label: {
                                    Label(archived ? "取消归档" : "归档", systemImage: archived ? "tray.and.arrow.up" : "archivebox")
                                }
                                .tint(.orange)

                                Button {
                                    Task { await toggleMute(conv, muted: !muted) }
                                } label: {
                                    Label(muted ? "取消静音" : "静音", systemImage: muted ? "bell" : "bell.slash")
                                }
                                .tint(.gray)
                            }
                        }
                    }
                }
            }
            .listStyle(.plain)
            .navigationTitle("聊天")
            .searchable(text: $searchText, prompt: "搜索对话")
            .refreshable {
                await store.refreshBootstrap()
            }
            .navigationDestination(for: String.self) { convId in
                ChatDetailView(convId: convId)
            }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    NavigationLink {
                        StarredMessagesView()
                    } label: {
                        Image(systemName: "star")
                    }
                    .accessibilityLabel("收藏消息")
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        showGlobalSearch = true
                    } label: {
                        Image(systemName: "magnifyingglass")
                    }
                    .accessibilityLabel("全局搜索")

                    Button {
                        showNewChat = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel("新对话")
                }
            }
            .sheet(isPresented: $showNewChat) {
                NewChatSheet()
            }
            .sheet(isPresented: $showGlobalSearch) {
                GlobalSearchSheet { convId in
                    store.activeConvId = convId
                }
            }
            .onChange(of: store.activeConvId) { target in
                if let target, navPath.last != target {
                    navPath = [target]
                }
            }
            .onChange(of: navPath) { next in
                if next.isEmpty && store.activeConvId != nil {
                    store.activeConvId = nil
                }
            }
            .onAppear {
                if let target = store.activeConvId, navPath.last != target {
                    navPath = [target]
                }
            }
        }
    }

    private func togglePin(_ conv: Conversation, pinned: Bool) async {
        guard let token = store.session?.token else { return }
        var st = store.convStates[conv.id] ?? UserConvState(convId: conv.id)
        st.isPinned = pinned
        store.convStates[conv.id] = st
        _ = try? await APIClient.shared.saveConvState(token: token, convId: conv.id, isPinned: pinned)
        store.showToast(pinned ? "已置顶" : "已取消置顶")
    }

    private func toggleMute(_ conv: Conversation, muted: Bool) async {
        guard let token = store.session?.token else { return }
        var st = store.convStates[conv.id] ?? UserConvState(convId: conv.id)
        st.isMuted = muted
        store.convStates[conv.id] = st
        _ = try? await APIClient.shared.saveConvState(token: token, convId: conv.id, isMuted: muted)
        store.showToast(muted ? "已静音" : "已恢复通知")
    }

    private func toggleArchive(_ conv: Conversation, archived: Bool) async {
        guard let token = store.session?.token else { return }
        var st = store.convStates[conv.id] ?? UserConvState(convId: conv.id)
        st.isArchived = archived
        store.convStates[conv.id] = st
        _ = try? await APIClient.shared.saveConvState(token: token, convId: conv.id, isArchived: archived)
        store.showToast(archived ? "已归档" : "已取消归档")
    }
}

private struct ConversationRowView: View {
    @EnvironmentObject private var store: ChatStore
    let conv: Conversation

    var body: some View {
        let title = store.displayTitle(for: conv)
        let peer = store.peerUser(for: conv)
        let st = store.convStates[conv.id]
        let unread = store.unreadCount(for: conv)
        let variant = conv.type == "saved" ? "saved" : (conv.isGroupLike ? "group" : "user")

        HStack(spacing: 12) {
            AvatarView(
                name: title,
                seed: peer?.uid ?? conv.id,
                size: 46,
                variant: variant,
                online: peer?.isOnline ?? false
            )

            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(title)
                        .font(.body.weight(.medium))
                        .lineLimit(1)
                    if conv.type == "channel" {
                        Text("频道")
                            .font(.caption2.weight(.medium))
                            .padding(.horizontal, 5)
                            .padding(.vertical, 1)
                            .background(Color.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: 4))
                            .foregroundStyle(Color.accentColor)
                    }
                    if st?.isMuted == true {
                        Image(systemName: "bell.slash.fill")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 4)
                    Text(TimeFormatters.sidebarTime(conv.updatedAt))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                HStack(spacing: 6) {
                    if let draft = st?.draftText, !draft.isEmpty {
                        Text("[草稿] \(draft)")
                            .font(.subheadline)
                            .foregroundStyle(.red)
                            .lineLimit(1)
                    } else {
                        Text(conv.lastMessageText.isEmpty ? (conv.type == "saved" ? "文件与备忘" : "暂无消息") : conv.lastMessageText)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    if unread > 0 {
                        Text(unread > 99 ? "99+" : "\(unread)")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(st?.isMuted == true ? Color.secondary.opacity(0.5) : Color.accentColor, in: Capsule())
                    } else if st?.isPinned == true {
                        Image(systemName: "pin.fill")
                            .font(.caption2)
                            .foregroundStyle(.tertiary)
                    }
                }
            }
        }
        .padding(.vertical, 3)
    }
}

struct StarredMessagesView: View {
    @EnvironmentObject private var store: ChatStore

    var body: some View {
        List {
            if store.stars.isEmpty {
                VStack(spacing: 8) {
                    Image(systemName: "star")
                        .font(.title2)
                        .foregroundStyle(.secondary)
                    Text("暂无收藏消息")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    Text("长按聊天消息可选择「收藏」")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 40)
            } else {
                ForEach(store.stars.sorted { $0.starredAt > $1.starredAt }) { star in
                    NavigationLink(destination: ChatDetailView(convId: star.conversationId)) {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(title(for: star.conversationId))
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(Color.accentColor)
                                Spacer()
                                Text(TimeFormatters.sidebarTime(star.starredAt))
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                            Text(star.preview.isEmpty ? "消息" : star.preview)
                                .font(.subheadline)
                                .foregroundStyle(.primary)
                                .lineLimit(2)
                        }
                        .padding(.vertical, 2)
                    }
                }
            }
        }
        .navigationTitle("收藏")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func title(for convId: String) -> String {
        guard let conv = store.conversations.first(where: { $0.id == convId }) else { return "对话" }
        return store.displayTitle(for: conv)
    }
}

struct NewChatSheet: View {
    @EnvironmentObject private var store: ChatStore
    @Environment(\.dismiss) private var dismiss

    enum Mode: String, CaseIterable, Identifiable {
        case direct, group, channel, invite
        var id: String { rawValue }
        var label: String {
            switch self {
            case .direct: return "私聊"
            case .group: return "群聊"
            case .channel: return "频道"
            case .invite: return "邀请码"
            }
        }
    }

    @State private var mode: Mode = .direct
    @State private var query = ""
    @State private var groupTitle = ""
    @State private var channelTitle = ""
    @State private var inviteCode = ""
    @State private var selectedUids: Set<String> = []
    @State private var statusMsg = ""
    @State private var busy = false

    private var others: [UserProfile] {
        let myUid = store.profile?.uid ?? ""
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().replacingOccurrences(of: "@", with: "")
        return store.usersById.values
            .filter { $0.uid != myUid && ($0.deleted != true) }
            .filter {
                needle.isEmpty ||
                $0.displayName.lowercased().contains(needle) ||
                $0.handle.lowercased().contains(needle)
            }
            .sorted { $0.displayName.localizedStandardCompare($1.displayName) == .orderedAscending }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("类型", selection: $mode) {
                        ForEach(Mode.allCases) { m in
                            Text(m.label).tag(m)
                        }
                    }
                    .pickerStyle(.segmented)
                }

                if mode == .group {
                    Section("群聊名称") {
                        TextField("输入群名称", text: $groupTitle)
                    }
                }

                if mode == .channel {
                    Section("频道名称") {
                        TextField("输入频道名称", text: $channelTitle)
                    }
                    Section {
                        Button("创建频道") {
                            Task { await createChannel() }
                        }
                        .disabled(busy || channelTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }

                if mode == .invite {
                    Section("加入群聊 / 频道") {
                        TextField("粘贴邀请码", text: $inviteCode)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        Button("加入") {
                            Task { await joinByInvite() }
                        }
                        .disabled(busy || inviteCode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }

                if mode == .direct || mode == .group {
                    Section {
                        HStack {
                            TextField("@用户名或昵称", text: $query)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                            if mode == .direct && !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                                Button("查找") {
                                    Task { await lookupHandle() }
                                }
                                .disabled(busy)
                            }
                        }
                    }

                    Section(mode == .group ? "选择成员（可选）" : "联系人") {
                        if others.isEmpty {
                            Text("暂无其他用户")
                                .foregroundStyle(.secondary)
                        } else {
                            ForEach(others) { user in
                                Button {
                                    if mode == .group {
                                        if selectedUids.contains(user.uid) {
                                            selectedUids.remove(user.uid)
                                        } else {
                                            selectedUids.insert(user.uid)
                                        }
                                    } else {
                                        Task {
                                            if await store.startDirectChat(peerUid: user.uid) != nil {
                                                dismiss()
                                            }
                                        }
                                    }
                                } label: {
                                    HStack(spacing: 10) {
                                        AvatarView(name: user.displayName, seed: user.uid, size: 34, online: user.isOnline)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(user.displayName)
                                                .foregroundStyle(.primary)
                                            Text("@\(user.handle)")
                                                .font(.caption)
                                                .foregroundStyle(.secondary)
                                        }
                                        Spacer()
                                        if mode == .group && selectedUids.contains(user.uid) {
                                            Image(systemName: "checkmark.circle.fill")
                                                .foregroundStyle(Color.accentColor)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if mode == .group {
                    Section {
                        Button(selectedUids.isEmpty ? "创建群聊" : "创建群聊 (\(selectedUids.count))") {
                            Task { await createGroup() }
                        }
                        .disabled(busy || groupTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }

                if !statusMsg.isEmpty {
                    Section {
                        Text(statusMsg)
                            .font(.footnote)
                            .foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle("新对话")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
            }
        }
    }

    private func lookupHandle() async {
        guard let token = store.session?.token else { return }
        busy = true
        statusMsg = ""
        defer { busy = false }
        do {
            if let user = try await APIClient.shared.findUser(token: token, handle: query) {
                if await store.startDirectChat(peerUid: user.uid) != nil {
                    dismiss()
                }
            } else {
                statusMsg = "未找到该用户名"
            }
        } catch {
            statusMsg = error.localizedDescription
        }
    }

    private func createGroup() async {
        guard let token = store.session?.token else { return }
        busy = true
        statusMsg = ""
        defer { busy = false }
        do {
            let conv = try await APIClient.shared.createGroup(
                token: token,
                title: groupTitle.trimmingCharacters(in: .whitespacesAndNewlines),
                memberUids: Array(selectedUids)
            )
            store.upsertConversation(conv)
            dismiss()
        } catch {
            statusMsg = error.localizedDescription
        }
    }

    private func createChannel() async {
        guard let token = store.session?.token else { return }
        busy = true
        statusMsg = ""
        defer { busy = false }
        do {
            let conv = try await APIClient.shared.createChannel(
                token: token,
                title: channelTitle.trimmingCharacters(in: .whitespacesAndNewlines)
            )
            store.upsertConversation(conv)
            dismiss()
        } catch {
            statusMsg = error.localizedDescription
        }
    }

    private func joinByInvite() async {
        guard let token = store.session?.token else { return }
        busy = true
        statusMsg = ""
        defer { busy = false }
        do {
            let raw = inviteCode.trimmingCharacters(in: .whitespacesAndNewlines)
            let code = raw.components(separatedBy: "join=").last ?? raw
            let conv = try await APIClient.shared.joinInvite(token: token, code: code)
            store.upsertConversation(conv)
            store.showToast("已加入「\(conv.title)」")
            dismiss()
        } catch {
            statusMsg = error.localizedDescription
        }
    }
}

struct GlobalSearchSheet: View {
    @EnvironmentObject private var store: ChatStore
    @Environment(\.dismiss) private var dismiss
    let onOpenConversation: (String) -> Void

    @State private var query = ""
    @State private var hits: [SearchHit] = []
    @State private var busy = false

    var body: some View {
        NavigationStack {
            List {
                if query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    Text("输入关键词搜索消息记录")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                } else if busy && hits.isEmpty {
                    ProgressView("搜索中…")
                } else if hits.isEmpty {
                    Text("无匹配消息")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(hits) { hit in
                        Button {
                            onOpenConversation(hit.conversationId)
                            dismiss()
                        } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(convTitle(hit.conversationId))
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(Color.accentColor)
                                Text(hit.message.content.isEmpty ? (hit.message.mediaMeta?.fileName ?? "消息") : hit.message.content)
                                    .font(.subheadline)
                                    .foregroundStyle(.primary)
                                    .lineLimit(2)
                            }
                        }
                    }
                }
            }
            .navigationTitle("搜索")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $query, prompt: "搜索消息")
            .onChange(of: query) { next in
                Task { await runSearch(next) }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }
                }
            }
        }
    }

    private func convTitle(_ convId: String) -> String {
        guard let conv = store.conversations.first(where: { $0.id == convId }) else { return "会话" }
        return store.displayTitle(for: conv)
    }

    private func runSearch(_ raw: String) async {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let token = store.session?.token else {
            hits = []
            return
        }
        busy = true
        defer { busy = false }
        if let res = try? await APIClient.shared.searchMessages(token: token, query: trimmed) {
            hits = res
        }
    }
}
