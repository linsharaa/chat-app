import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

struct ChatDetailView: View {
    @EnvironmentObject private var store: ChatStore
    let convId: String

    @StateObject private var audioRecorder = AudioRecorderManager()
    @StateObject private var audioPlayer = AudioPlayerManager()

    @State private var draft = ""
    @State private var replyTo: ReplyPreview?
    @State private var editingMessage: ChatMessage?
    @State private var silentMode = false
    @State private var viewOncePending = false
    @State private var sending = false

    @State private var photoItem: PhotosPickerItem?
    @State private var showPhotoPicker = false
    @State private var showFileImporter = false
    @State private var showStickerSheet = false
    @State private var showPollSheet = false
    @State private var forwardMessage: ChatMessage?
    @State private var previewImage: UIImage?
    @State private var showInfo = false

    private var conversation: Conversation? {
        store.conversations.first(where: { $0.id == convId })
    }

    private var messages: [ChatMessage] {
        (store.messagesByConv[convId] ?? []).sorted { $0.seq < $1.seq }
    }

    private var myUid: String {
        store.profile?.uid ?? ""
    }

    var body: some View {
        VStack(spacing: 0) {
            if let conv = conversation {
                if let pinned = conv.pinnedMessagePreview, !pinned.isEmpty, conv.pinnedMessageId != nil {
                    pinnedBanner(pinned, conv: conv)
                }
                if let announcement = conv.announcement, !announcement.isEmpty {
                    announcementBanner(announcement)
                }
            }

            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 8) {
                        ForEach(Array(messages.enumerated()), id: \.element.id) { idx, msg in
                            let prev = idx > 0 ? messages[idx - 1] : nil
                            let dateLabel = TimeFormatters.dateDivider(msg.createdAt)
                            let prevLabel = TimeFormatters.dateDivider(prev?.createdAt)
                            if dateLabel != prevLabel && !dateLabel.isEmpty {
                                Text(dateLabel)
                                    .font(.caption2.weight(.medium))
                                    .foregroundStyle(.secondary)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 3)
                                    .background(Color(.tertiarySystemFill), in: Capsule())
                                    .padding(.top, 8)
                            }

                            MessageRowView(
                                message: msg,
                                convId: convId,
                                isOwn: msg.senderId == myUid,
                                isGroup: conversation?.isGroupLike ?? false,
                                isPinned: conversation?.pinnedMessageId == msg.id,
                                isStarred: store.stars.contains(where: { $0.conversationId == convId && $0.messageId == msg.id }),
                                audioPlayer: audioPlayer,
                                onReply: { startReply(msg) },
                                onCopy: {
                                    UIPasteboard.general.string = msg.content
                                    store.showToast("已复制")
                                },
                                onEdit: {
                                    replyTo = nil
                                    editingMessage = msg
                                    draft = msg.content
                                },
                                onForward: { forwardMessage = msg },
                                onTogglePin: { Task { await togglePin(msg) } },
                                onToggleStar: { Task { await toggleStar(msg) } },
                                onReact: { emoji in Task { await react(msg, emoji: emoji) } },
                                onRecall: { Task { await recall(msg) } },
                                onVotePoll: { optionId in Task { await vote(msg, optionId: optionId) } },
                                onViewOnce: { Task { await markViewOnce(msg) } },
                                onOpenImage: { img in previewImage = img }
                            )
                            .id(msg.id)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                }
                .background(Color(.systemGroupedBackground))
                .onChange(of: messages.count) { _ in
                    if let last = messages.last {
                        withAnimation(.easeOut(duration: 0.2)) {
                            proxy.scrollTo(last.id, anchor: .bottom)
                        }
                    }
                }
                .onAppear {
                    if let last = messages.last {
                        proxy.scrollTo(last.id, anchor: .bottom)
                    }
                }
            }

            composerBar
        }
        .navigationTitle(conversation.map { store.displayTitle(for: $0) } ?? "聊天")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    showInfo = true
                } label: {
                    Image(systemName: "info.circle")
                }
                .accessibilityLabel("对话信息")
            }
        }
        .task {
            await loadMessages()
        }
        .onDisappear {
            audioPlayer.stop()
            audioRecorder.cancel()
        }
        .photosPicker(isPresented: $showPhotoPicker, selection: $photoItem, matching: .images)
        .onChange(of: photoItem) { item in
            guard let item else { return }
            photoItem = nil
            Task { await sendPhoto(item) }
        }
        .fileImporter(isPresented: $showFileImporter, allowedContentTypes: [.data, .pdf, .image, .plainText]) { result in
            if case .success(let url) = result {
                Task { await sendFile(url) }
            }
        }
        .sheet(isPresented: $showStickerSheet) {
            StickerPickerSheet(stickers: store.stickers) { sticker in
                Task { await sendSticker(sticker) }
            }
        }
        .sheet(isPresented: $showPollSheet) {
            PollCreatorSheet { question, options in
                Task { await sendPoll(question: question, options: options) }
            }
        }
        .sheet(item: $forwardMessage) { msg in
            ForwardPickerSheet { targetConv in
                Task { await forward(msg, to: targetConv) }
            }
        }
        .sheet(isPresented: $showInfo) {
            NavigationStack {
                ConversationInfoView(convId: convId)
            }
        }
        .fullScreenCover(isPresented: Binding(
            get: { previewImage != nil },
            set: { if !$0 { previewImage = nil } }
        )) {
            if let img = previewImage {
                ZStack(alignment: .topTrailing) {
                    Color.black.ignoresSafeArea()
                    Image(uiImage: img)
                        .resizable()
                        .scaledToFit()
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    Button {
                        previewImage = nil
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.title)
                            .foregroundStyle(.white, .black.opacity(0.6))
                            .padding()
                    }
                }
            }
        }
    }

    private func pinnedBanner(_ text: String, conv: Conversation) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "pin.fill")
                .font(.caption)
                .foregroundStyle(Color.accentColor)
            Text(text)
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            Spacer()
            Button {
                guard let token = store.session?.token else { return }
                Task {
                    if let updated = try? await APIClient.shared.pinMessage(token: token, convId: conv.id, msgId: nil) {
                        store.upsertConversation(updated)
                    }
                }
            } label: {
                Image(systemName: "xmark")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 7)
        .background(Color(.secondarySystemGroupedBackground))
        .overlay(alignment: .bottom) { Divider() }
    }

    private func announcementBanner(_ text: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "megaphone.fill")
                .font(.caption)
                .foregroundStyle(.orange)
            Text(text)
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            Spacer()
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 6)
        .background(Color(.secondarySystemGroupedBackground))
        .overlay(alignment: .bottom) { Divider() }
    }

    private var composerBar: some View {
        VStack(spacing: 6) {
            if let editingMessage {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("正在编辑消息")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color.accentColor)
                        Text(editingMessage.content)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    Spacer()
                    Button {
                        self.editingMessage = nil
                        self.draft = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(.secondary)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.top, 6)
            } else if let replyTo {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("回复 \(replyTo.senderName)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color.accentColor)
                        Text(replyTo.preview)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    Spacer()
                    Button {
                        self.replyTo = nil
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(.secondary)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.top, 6)
            }

            HStack(alignment: .bottom, spacing: 8) {
                if audioRecorder.isRecording {
                    Button(role: .destructive) {
                        audioRecorder.cancel()
                    } label: {
                        Image(systemName: "trash")
                            .font(.title3)
                            .foregroundStyle(.red)
                            .frame(width: 34, height: 34)
                    }

                    HStack(spacing: 8) {
                        Circle().fill(.red).frame(width: 8, height: 8)
                        Text(TimeFormatters.duration(audioRecorder.elapsedSeconds))
                            .font(.subheadline.monospacedDigit())
                        Spacer()
                        HStack(spacing: 2) {
                            ForEach(Array(audioRecorder.bars.enumerated()), id: \.offset) { _, lvl in
                                RoundedRectangle(cornerRadius: 1.5)
                                    .fill(Color.accentColor)
                                    .frame(width: 2.5, height: max(4, lvl * 20))
                            }
                        }
                    }
                    .padding(.horizontal, 12)
                    .frame(height: 36)
                    .background(Color(.tertiarySystemFill), in: Capsule())

                    Button {
                        Task { await finishVoiceRecording() }
                    } label: {
                        Image(systemName: "arrow.up.circle.fill")
                            .font(.system(size: 32))
                            .foregroundStyle(Color.accentColor)
                    }
                } else {
                    Menu {
                        Button {
                            viewOncePending = false
                            showPhotoPicker = true
                        } label: {
                            Label("发送图片", systemImage: "photo")
                        }
                        Button {
                            viewOncePending = true
                            showPhotoPicker = true
                        } label: {
                            Label("仅看一次图片", systemImage: "eye.slash")
                        }
                        Button {
                            showFileImporter = true
                        } label: {
                            Label("发送文件", systemImage: "paperclip")
                        }
                        Button {
                            showStickerSheet = true
                        } label: {
                            Label("贴纸", systemImage: "face.smiling")
                        }
                        Button {
                            showPollSheet = true
                        } label: {
                            Label("发起投票", systemImage: "chart.bar")
                        }
                        Button {
                            silentMode.toggle()
                        } label: {
                            Label(silentMode ? "取消静音发送" : "静音发送", systemImage: silentMode ? "bell" : "bell.slash")
                        }
                    } label: {
                        Image(systemName: "plus.circle.fill")
                            .font(.system(size: 28))
                            .foregroundStyle(.secondary)
                    }

                    HStack(spacing: 6) {
                        if silentMode {
                            Image(systemName: "bell.slash.fill")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        TextField(editingMessage != nil ? "编辑消息" : (silentMode ? "静音发送…" : "消息"), text: $draft, axis: .vertical)
                            .lineLimit(1...5)
                            .font(.body)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 18, style: .continuous))

                    let trimmed = draft.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !trimmed.isEmpty || editingMessage != nil {
                        Button {
                            Task { await sendOrEditText() }
                        } label: {
                            Image(systemName: editingMessage != nil ? "checkmark.circle.fill" : "arrow.up.circle.fill")
                                .font(.system(size: 30))
                                .foregroundStyle(Color.accentColor)
                        }
                        .disabled(sending || trimmed.isEmpty)
                    } else {
                        Button {
                            Task { await startVoiceRecording() }
                        } label: {
                            Image(systemName: "mic.circle.fill")
                                .font(.system(size: 30))
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
        }
        .background(Color(.systemBackground))
        .overlay(alignment: .top) { Divider() }
    }

    // MARK: - Actions

    private func loadMessages() async {
        guard let token = store.session?.token else { return }
        if let (msgs, members) = try? await APIClient.shared.fetchMessages(token: token, convId: convId) {
            store.messagesByConv[convId] = msgs
            store.membersByConv[convId] = members
            if let conv = conversation {
                await store.markRead(conv: conv)
            }
        }
    }

    private func startReply(_ msg: ChatMessage) {
        let senderName = msg.senderId == myUid ? "我" : (store.usersById[msg.senderId]?.displayName ?? "成员")
        let preview: String
        switch msg.type {
        case "image": preview = msg.content.isEmpty ? "[图片]" : msg.content
        case "voice": preview = "[语音消息]"
        case "file": preview = "[文件] \(msg.mediaMeta?.fileName ?? "附件")"
        default: preview = String(msg.content.prefix(80))
        }
        editingMessage = nil
        replyTo = ReplyPreview(messageId: msg.id, senderId: msg.senderId, senderName: senderName, preview: preview)
    }

    private func sendOrEditText() async {
        guard let token = store.session?.token else { return }
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        sending = true
        defer { sending = false }
        do {
            if let target = editingMessage {
                let updated = try await APIClient.shared.editMessage(token: token, convId: convId, msgId: target.id, content: text)
                store.upsertMessage(updated, in: convId)
                editingMessage = nil
                draft = ""
            } else {
                let (msg, conv) = try await APIClient.shared.sendMessage(
                    token: token,
                    convId: convId,
                    type: "text",
                    content: text,
                    replyTo: replyTo,
                    isSilent: silentMode
                )
                store.upsertMessage(msg, in: convId)
                store.upsertConversation(conv)
                draft = ""
                replyTo = nil
                silentMode = false
            }
        } catch {
            store.showToast(error.localizedDescription)
        }
    }

    private func sendPhoto(_ item: PhotosPickerItem) async {
        guard let token = store.session?.token else { return }
        do {
            guard let raw = try await item.loadTransferable(type: Data.self),
                  let prepared = DataURLCodec.prepareImage(raw) else {
                store.showToast("图片读取失败")
                return
            }
            let (msg, conv) = try await APIClient.shared.sendMessage(
                token: token,
                convId: convId,
                type: "image",
                content: "",
                preparedMedia: prepared,
                replyTo: replyTo,
                isSilent: silentMode,
                viewOnce: viewOncePending
            )
            store.upsertMessage(msg, in: convId)
            store.upsertConversation(conv)
            replyTo = nil
            silentMode = false
            viewOncePending = false
        } catch {
            store.showToast(error.localizedDescription)
        }
    }

    private func sendFile(_ url: URL) async {
        guard let token = store.session?.token else { return }
        let secured = url.startAccessingSecurityScopedResource()
        defer { if secured { url.stopAccessingSecurityScopedResource() } }
        do {
            let data = try Data(contentsOf: url)
            if data.count > 950_000 {
                store.showToast("文件过大（上限约 900KB）")
                return
            }
            let meta = MediaMeta(fileName: url.lastPathComponent, mimeType: "application/octet-stream", sizeBytes: data.count)
            let dataUrl = DataURLCodec.encode(data: data, mimeType: meta.mimeType)
            let (msg, conv) = try await APIClient.shared.sendMessage(
                token: token,
                convId: convId,
                type: "file",
                content: "",
                preparedMedia: (dataUrl, meta),
                isSilent: silentMode
            )
            store.upsertMessage(msg, in: convId)
            store.upsertConversation(conv)
            silentMode = false
        } catch {
            store.showToast(error.localizedDescription)
        }
    }

    private func sendSticker(_ sticker: String) async {
        guard let token = store.session?.token else { return }
        do {
            let (msg, conv) = try await APIClient.shared.sendMessage(token: token, convId: convId, type: "sticker", content: sticker, isSilent: silentMode)
            store.upsertMessage(msg, in: convId)
            store.upsertConversation(conv)
            silentMode = false
        } catch {
            store.showToast(error.localizedDescription)
        }
    }

    private func sendPoll(question: String, options: [String]) async {
        guard let token = store.session?.token else { return }
        do {
            let (msg, conv) = try await APIClient.shared.sendMessage(
                token: token,
                convId: convId,
                type: "poll",
                content: question,
                isSilent: silentMode,
                pollQuestion: question,
                pollOptions: options
            )
            store.upsertMessage(msg, in: convId)
            store.upsertConversation(conv)
            silentMode = false
        } catch {
            store.showToast(error.localizedDescription)
        }
    }

    private func startVoiceRecording() async {
        do {
            try await audioRecorder.start()
        } catch {
            store.showToast(error.localizedDescription)
        }
    }

    private func finishVoiceRecording() async {
        guard let token = store.session?.token, let prepared = audioRecorder.finish() else { return }
        do {
            let (msg, conv) = try await APIClient.shared.sendMessage(
                token: token,
                convId: convId,
                type: "voice",
                content: "",
                preparedMedia: prepared,
                isSilent: silentMode
            )
            store.upsertMessage(msg, in: convId)
            store.upsertConversation(conv)
            silentMode = false
        } catch {
            store.showToast(error.localizedDescription)
        }
    }

    private func react(_ msg: ChatMessage, emoji: String) async {
        guard let token = store.session?.token else { return }
        if let updated = try? await APIClient.shared.toggleReaction(token: token, convId: convId, msgId: msg.id, emoji: emoji) {
            store.upsertMessage(updated, in: convId)
        }
    }

    private func togglePin(_ msg: ChatMessage) async {
        guard let token = store.session?.token else { return }
        let targetId: String? = (conversation?.pinnedMessageId == msg.id) ? nil : msg.id
        if let updated = try? await APIClient.shared.pinMessage(token: token, convId: convId, msgId: targetId) {
            store.upsertConversation(updated)
            store.showToast(targetId == nil ? "已取消置顶" : "已置顶消息")
        }
    }

    private func toggleStar(_ msg: ChatMessage) async {
        guard let token = store.session?.token else { return }
        let exists = store.stars.contains(where: { $0.conversationId == convId && $0.messageId == msg.id })
        if let list = try? await APIClient.shared.setStar(token: token, convId: convId, msgId: msg.id, starred: !exists) {
            store.stars = list
            store.showToast(exists ? "已取消收藏" : "已收藏消息")
        }
    }

    private func recall(_ msg: ChatMessage) async {
        guard let token = store.session?.token else { return }
        if let updated = try? await APIClient.shared.deleteMessage(token: token, convId: convId, msgId: msg.id) {
            store.upsertMessage(updated, in: convId)
            store.showToast("已撤回")
        }
    }

    private func vote(_ msg: ChatMessage, optionId: String) async {
        guard let token = store.session?.token else { return }
        if let updated = try? await APIClient.shared.votePoll(token: token, convId: convId, msgId: msg.id, optionId: optionId) {
            store.upsertMessage(updated, in: convId)
        }
    }

    private func markViewOnce(_ msg: ChatMessage) async {
        guard let token = store.session?.token else { return }
        if let updated = try? await APIClient.shared.markViewOnce(token: token, convId: convId, msgId: msg.id) {
            store.upsertMessage(updated, in: convId)
        }
    }

    private func forward(_ msg: ChatMessage, to target: Conversation) async {
        guard let token = store.session?.token else { return }
        let sender = store.usersById[msg.senderId]?.displayName ?? "成员"
        do {
            let (newMsg, conv) = try await APIClient.shared.sendMessage(
                token: token,
                convId: target.id,
                type: msg.type == "sticker" ? "sticker" : "text",
                content: msg.content.isEmpty ? "[\(msg.type)]" : msg.content,
                forwardedFrom: sender
            )
            store.upsertMessage(newMsg, in: target.id)
            store.upsertConversation(conv)
            store.showToast("已转发")
        } catch {
            store.showToast(error.localizedDescription)
        }
    }
}

private struct MessageRowView: View {
    @EnvironmentObject private var store: ChatStore
    let message: ChatMessage
    let convId: String
    let isOwn: Bool
    let isGroup: Bool
    let isPinned: Bool
    let isStarred: Bool
    @ObservedObject var audioPlayer: AudioPlayerManager

    let onReply: () -> Void
    let onCopy: () -> Void
    let onEdit: () -> Void
    let onForward: () -> Void
    let onTogglePin: () -> Void
    let onToggleStar: () -> Void
    let onReact: (String) -> Void
    let onRecall: () -> Void
    let onVotePoll: (String) -> Void
    let onViewOnce: () -> Void
    let onOpenImage: (UIImage) -> Void

    @State private var loadedImage: UIImage?
    @State private var loadedAudioData: Data?
    @State private var revealedViewOnce = false

    private var viewOnceLocked: Bool {
        message.viewOnce &&
        message.type == "image" &&
        !message.isDeleted &&
        !isOwn &&
        !message.viewedBy.contains(store.profile?.uid ?? "") &&
        !revealedViewOnce
    }

    var body: some View {
        if message.type == "system" {
            Text(message.content)
                .font(.caption)
                .foregroundStyle(.secondary)
                .padding(.vertical, 4)
        } else {
            HStack(alignment: .bottom, spacing: 8) {
                if isOwn { Spacer(minLength: 48) }

                if isGroup && !isOwn {
                    let sender = store.usersById[message.senderId]
                    AvatarView(name: sender?.displayName ?? "成", seed: message.senderId, size: 28)
                }

                VStack(alignment: isOwn ? .trailing : .leading, spacing: 3) {
                    if isGroup && !isOwn {
                        Text(store.usersById[message.senderId]?.displayName ?? "成员")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 4)
                    }

                    bubbleContent
                        .contextMenu {
                            if !message.isDeleted {
                                ForEach(kQuickReactions, id: \.self) { emoji in
                                    Button(emoji) { onReact(emoji) }
                                }
                                Divider()
                                Button("回复", systemImage: "arrowshape.turn.up.left", action: onReply)
                                if !message.content.isEmpty {
                                    Button("复制", systemImage: "doc.on.doc", action: onCopy)
                                }
                                if isOwn && message.type == "text" {
                                    Button("编辑", systemImage: "pencil", action: onEdit)
                                }
                                Button("转发", systemImage: "arrowshape.turn.up.right", action: onForward)
                                Button(isPinned ? "取消置顶" : "置顶", systemImage: isPinned ? "pin.slash" : "pin", action: onTogglePin)
                                Button(isStarred ? "取消收藏" : "收藏", systemImage: isStarred ? "star.slash" : "star", action: onToggleStar)
                                if isOwn {
                                    Button("撤回", systemImage: "trash", role: .destructive, action: onRecall)
                                }
                            }
                        }

                    if !message.reactions.isEmpty {
                        HStack(spacing: 4) {
                            ForEach(Array(message.reactions.keys.sorted()), id: \.self) { emoji in
                                let uids = message.reactions[emoji] ?? []
                                if !uids.isEmpty {
                                    let mine = uids.contains(store.profile?.uid ?? "")
                                    Button {
                                        onReact(emoji)
                                    } label: {
                                        Text("\(emoji) \(uids.count)")
                                            .font(.caption2)
                                            .padding(.horizontal, 7)
                                            .padding(.vertical, 2)
                                            .background(mine ? Color.accentColor : Color(.secondarySystemGroupedBackground), in: Capsule())
                                            .foregroundStyle(mine ? Color.white : Color.primary)
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }
                }

                if !isOwn { Spacer(minLength: 48) }
            }
            .task {
                await loadMediaIfNeeded()
            }
        }
    }

    @ViewBuilder
    private var bubbleContent: some View {
        if message.isDeleted {
            Text("已撤回一条消息")
                .font(.subheadline.italic())
                .foregroundStyle(.secondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 14))
        } else if message.type == "sticker" {
            VStack(alignment: isOwn ? .trailing : .leading, spacing: 2) {
                Text(message.content)
                    .font(.system(size: 56))
                Text(TimeFormatters.messageClock(message.createdAt))
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        } else {
            VStack(alignment: .leading, spacing: 6) {
                if let from = message.forwardedFrom, !from.isEmpty {
                    Text("转发自 \(from)")
                        .font(.caption2)
                        .opacity(0.75)
                }

                if let quote = message.replyTo {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(quote.senderName)
                            .font(.caption2.weight(.semibold))
                        Text(quote.preview)
                            .font(.caption2)
                            .lineLimit(1)
                            .opacity(0.85)
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 5)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(isOwn ? Color.white.opacity(0.18) : Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 8))
                }

                if message.type == "image" {
                    if viewOnceLocked {
                        Button {
                            revealedViewOnce = true
                            onViewOnce()
                            Task { await loadMediaIfNeeded() }
                        } label: {
                            Label("点击查看仅看一次图片", systemImage: "eye.slash")
                                .font(.subheadline)
                                .padding(.vertical, 8)
                        }
                    } else if let img = loadedImage {
                        Image(uiImage: img)
                            .resizable()
                            .scaledToFit()
                            .frame(maxWidth: 230, maxHeight: 280)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                            .onTapGesture { onOpenImage(img) }
                    } else {
                        ProgressView()
                            .frame(width: 140, height: 100)
                    }
                } else if message.type == "voice" {
                    HStack(spacing: 10) {
                        let isPlaying = audioPlayer.playingMediaId == (message.mediaId ?? "")
                        Button {
                            if let data = loadedAudioData, let mid = message.mediaId {
                                audioPlayer.toggle(mediaId: mid, data: data)
                            }
                        } label: {
                            Image(systemName: isPlaying ? "pause.fill" : "play.fill")
                                .frame(width: 30, height: 30)
                                .background(isOwn ? Color.white.opacity(0.24) : Color.accentColor, in: Circle())
                                .foregroundStyle(.white)
                        }
                        .disabled(loadedAudioData == nil)

                        VStack(alignment: .leading, spacing: 2) {
                            ProgressView(value: isPlaying ? audioPlayer.progress : 0)
                                .tint(isOwn ? .white : .accentColor)
                                .frame(width: 110)
                            HStack {
                                Text(TimeFormatters.duration(message.mediaMeta?.durationSec ?? 1))
                                    .font(.caption2.monospacedDigit())
                                Button("\(String(format: "%.1g", audioPlayer.playbackRate))x") {
                                    audioPlayer.cycleRate()
                                }
                                .font(.caption2.weight(.semibold))
                            }
                            .opacity(0.8)
                        }
                    }
                } else if message.type == "file" {
                    HStack(spacing: 8) {
                        Image(systemName: "doc.fill")
                            .font(.title3)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(message.mediaMeta?.fileName ?? "附件")
                                .font(.subheadline.weight(.medium))
                                .lineLimit(1)
                            if let size = message.mediaMeta?.sizeBytes {
                                Text(TimeFormatters.bytes(size))
                                    .font(.caption2)
                                    .opacity(0.75)
                            }
                        }
                    }
                } else if message.type == "poll", let poll = message.poll {
                    let total = poll.options.reduce(0) { $0 + $1.voterIds.count }
                    VStack(alignment: .leading, spacing: 6) {
                        Text(poll.question)
                            .font(.subheadline.weight(.semibold))
                        ForEach(poll.options) { opt in
                            let ratio = total > 0 ? Double(opt.voterIds.count) / Double(total) : 0
                            let picked = opt.voterIds.contains(store.profile?.uid ?? "")
                            Button {
                                onVotePoll(opt.id)
                            } label: {
                                VStack(alignment: .leading, spacing: 3) {
                                    HStack {
                                        Text(opt.text)
                                            .font(.caption)
                                        Spacer()
                                        Text("\(Int((ratio * 100).rounded()))%")
                                            .font(.caption2.monospacedDigit())
                                    }
                                    ProgressView(value: ratio)
                                        .tint(isOwn ? .white : (picked ? .accentColor : .secondary))
                                }
                                .padding(6)
                                .background(isOwn ? Color.white.opacity(picked ? 0.28 : 0.14) : Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 8))
                            }
                            .buttonStyle(.plain)
                        }
                        Text("\(total) 票")
                            .font(.caption2)
                            .opacity(0.75)
                    }
                    .frame(minWidth: 200)
                }

                if !message.content.isEmpty && message.type != "poll" {
                    Text(message.content)
                        .font(.body)
                }

                HStack(spacing: 4) {
                    if message.editedAt != nil {
                        Text("已编辑")
                    }
                    if message.isSilent {
                        Image(systemName: "bell.slash")
                    }
                    Text(TimeFormatters.messageClock(message.createdAt))
                }
                .font(.caption2)
                .opacity(0.72)
                .frame(maxWidth: .infinity, alignment: .trailing)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .foregroundStyle(isOwn ? Color.white : Color.primary)
            .background(isOwn ? Color.accentColor : Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 15, style: .continuous))
        }
    }

    private func loadMediaIfNeeded() async {
        guard !message.isDeleted, !viewOnceLocked, let mediaId = message.mediaId else { return }
        guard let dataUrl = await store.mediaDataUrl(convId: convId, mediaId: mediaId) else { return }
        if message.type == "image" {
            loadedImage = DataURLCodec.cachedImage(forKey: mediaId, dataUrl: dataUrl)
        } else if message.type == "voice", let parsed = DataURLCodec.parse(dataUrl) {
            loadedAudioData = parsed.data
        }
    }
}

private struct StickerPickerSheet: View {
    @Environment(\.dismiss) private var dismiss
    let stickers: [String]
    let onPick: (String) -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 68))], spacing: 12) {
                    ForEach(stickers, id: \.self) { s in
                        Button {
                            onPick(s)
                            dismiss()
                        } label: {
                            Text(s)
                                .font(.system(size: 40))
                                .frame(width: 64, height: 64)
                                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding()
            }
            .navigationTitle("贴纸")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }
                }
            }
        }
    }
}

private struct PollCreatorSheet: View {
    @Environment(\.dismiss) private var dismiss
    let onSubmit: (String, [String]) -> Void

    @State private var question = ""
    @State private var options = ["", ""]

    private var ready: Bool {
        !question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
        options.filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.count >= 2
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("投票问题") {
                    TextField("想问大家什么？", text: $question)
                }
                Section("选项（2–4 个）") {
                    ForEach(options.indices, id: \.self) { idx in
                        TextField("选项 \(idx + 1)", text: $options[idx])
                    }
                    if options.count < 4 {
                        Button("添加选项") {
                            options.append("")
                        }
                    }
                }
            }
            .navigationTitle("发起投票")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("发送") {
                        let cleanOpts = options.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
                        onSubmit(question.trimmingCharacters(in: .whitespacesAndNewlines), cleanOpts)
                        dismiss()
                    }
                    .disabled(!ready)
                }
            }
        }
    }
}

private struct ForwardPickerSheet: View {
    @EnvironmentObject private var store: ChatStore
    @Environment(\.dismiss) private var dismiss
    let onPick: (Conversation) -> Void

    var body: some View {
        NavigationStack {
            List(store.conversations) { conv in
                Button {
                    onPick(conv)
                    dismiss()
                } label: {
                    HStack(spacing: 10) {
                        AvatarView(
                            name: store.displayTitle(for: conv),
                            seed: conv.id,
                            size: 34,
                            variant: conv.type == "saved" ? "saved" : (conv.isGroupLike ? "group" : "user")
                        )
                        Text(store.displayTitle(for: conv))
                            .foregroundStyle(.primary)
                    }
                }
            }
            .navigationTitle("转发给")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
            }
        }
    }
}
