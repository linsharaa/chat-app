import Foundation
import SwiftUI

@MainActor
final class ChatStore: ObservableObject {
    private static let sessionKey = "chat.session"
    private static let appearanceKey = "chat.appearance" // system | light | dark

    @Published var session: ChatSession?
    @Published var isLoadingSession = false
    @Published var joinBusy = false
    @Published var joinError: String?
    @Published var isConnected = false

    @Published var profile: UserProfile?
    @Published var prefs = UserPrefs()
    @Published var usersById: [String: UserProfile] = [:]
    @Published var conversations: [Conversation] = []
    @Published var membersByConv: [String: [String: ConversationMember]] = [:]
    @Published var convStates: [String: UserConvState] = [:]
    @Published var messagesByConv: [String: [ChatMessage]] = [:]
    @Published var stars: [StarredMessage] = []
    @Published var statuses: [StatusItem] = []
    @Published var contacts: [String: ContactRelation] = [:]
    @Published var stickers: [String] = kDefaultStickers
    @Published var mediaCache: [String: String] = [:] // mediaId -> dataUrl

    @Published var selectedTab: Int = 0
    @Published var activeConvId: String?
    @Published var toastMessage: String?
    @Published var appearance: String = UserDefaults.standard.string(forKey: appearanceKey) ?? "system" {
        didSet { UserDefaults.standard.set(appearance, forKey: Self.appearanceKey) }
    }

    private let api = APIClient.shared
    private let ws = RealtimeWebSocket()
    private var toastTask: Task<Void, Never>?

    var preferredColorScheme: ColorScheme? {
        switch appearance {
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }

    init() {
        ws.onStatusChange = { [weak self] connected in
            Task { @MainActor in
                self?.isConnected = connected
            }
        }
        ws.onEvent = { [weak self] event in
            Task { @MainActor in
                self?.handleEvent(event)
            }
        }
        if let saved = loadSession() {
            self.session = saved
            Task { await resumeSavedSession(saved) }
        }
    }

    func showToast(_ message: String) {
        toastMessage = message
        toastTask?.cancel()
        toastTask = Task {
            try? await Task.sleep(nanoseconds: 2_200_000_000)
            if !Task.isCancelled {
                toastMessage = nil
            }
        }
    }

    func join(displayName: String, handle: String) async {
        joinBusy = true
        joinError = nil
        defer { joinBusy = false }
        do {
            let res = try await api.join(displayName: displayName, handle: handle)
            saveSession(res.session)
            session = res.session
            applyBootstrap(res.bootstrap)
            ws.connect(token: res.session.token)
        } catch {
            joinError = error.localizedDescription
        }
    }

    func resumeSavedSession(_ saved: ChatSession) async {
        isLoadingSession = true
        defer { isLoadingSession = false }
        do {
            let res = try await api.resume(token: saved.token)
            saveSession(res.session)
            session = res.session
            applyBootstrap(res.bootstrap)
            ws.connect(token: res.session.token)
        } catch let err as APIError where err.status == 401 {
            clearSession()
        } catch {
            joinError = error.localizedDescription
        }
    }

    func refreshBootstrap() async {
        guard let token = session?.token else { return }
        if let boot = try? await api.bootstrap(token: token) {
            applyBootstrap(boot)
        }
    }

    func signOut() {
        ws.disconnect()
        clearSession()
    }

    func deleteAccount() async {
        guard let token = session?.token else { return }
        do {
            try await api.deleteAccount(token: token)
            ws.disconnect()
            clearSession()
            showToast("账号已删除")
        } catch {
            showToast(error.localizedDescription)
        }
    }

    private func clearSession() {
        UserDefaults.standard.removeObject(forKey: Self.sessionKey)
        session = nil
        profile = nil
        conversations = []
        messagesByConv = [:]
        membersByConv = [:]
        convStates = [:]
        stars = []
        statuses = []
        contacts = [:]
        activeConvId = nil
    }

    private func saveSession(_ s: ChatSession) {
        if let data = try? JSONEncoder().encode(s) {
            UserDefaults.standard.set(data, forKey: Self.sessionKey)
        }
    }

    private func loadSession() -> ChatSession? {
        guard let data = UserDefaults.standard.data(forKey: Self.sessionKey) else { return nil }
        return try? JSONDecoder().decode(ChatSession.self, from: data)
    }

    private func applyBootstrap(_ boot: BootstrapPayload) {
        profile = boot.profile
        prefs = boot.prefs
        usersById = boot.users
        conversations = boot.conversations
        membersByConv = boot.members
        convStates = boot.convStates
        messagesByConv = boot.messages
        stars = boot.stars ?? []
        statuses = boot.statuses ?? []
        contacts = boot.contacts ?? [:]
        if let list = boot.stickers, !list.isEmpty {
            stickers = list
        }
    }

    private func handleEvent(_ event: WsEvent) {
        switch event.type {
        case "user":
            if let u = event.user {
                usersById[u.uid] = u
                if u.uid == profile?.uid { profile = u }
            }
        case "conversation":
            if let conv = event.conversation {
                upsertConversation(conv)
                if let members = event.members {
                    membersByConv[conv.id] = members
                }
            }
        case "member":
            if let cid = event.conversationId, let member = event.member {
                var map = membersByConv[cid] ?? [:]
                map[member.uid] = member
                membersByConv[cid] = map
            }
        case "message":
            if let cid = event.conversationId, let msg = event.message {
                upsertMessage(msg, in: cid)
            }
        case "status":
            if let st = event.status {
                if !statuses.contains(where: { $0.id == st.id }) {
                    statuses.insert(st, at: 0)
                }
            }
        default:
            break
        }
    }

    func upsertConversation(_ conv: Conversation) {
        if let idx = conversations.firstIndex(where: { $0.id == conv.id }) {
            conversations[idx] = conv
        } else {
            conversations.insert(conv, at: 0)
        }
    }

    func upsertMessage(_ msg: ChatMessage, in convId: String) {
        var list = messagesByConv[convId] ?? []
        if let idx = list.firstIndex(where: { $0.id == msg.id }) {
            list[idx] = msg
        } else {
            list.append(msg)
            list.sort { $0.seq < $1.seq }
        }
        messagesByConv[convId] = list
    }

    // MARK: - Display helpers

    func displayTitle(for conv: Conversation) -> String {
        switch conv.type {
        case "saved": return "文件助手"
        case "group": return conv.title.isEmpty ? "群聊" : conv.title
        case "channel": return conv.title.isEmpty ? "频道" : conv.title
        default:
            let peerUid = conv.memberIds.first(where: { $0 != profile?.uid })
            if let peerUid {
                let remark = contacts[peerUid]?.remark.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if !remark.isEmpty { return remark }
                if let user = usersById[peerUid] { return user.displayName }
            }
            return "联系人"
        }
    }

    func peerUser(for conv: Conversation) -> UserProfile? {
        guard conv.type == "direct" else { return nil }
        guard let peerUid = conv.memberIds.first(where: { $0 != profile?.uid }) else { return nil }
        return usersById[peerUid]
    }

    func displaySubtitle(for conv: Conversation) -> String {
        switch conv.type {
        case "saved": return "仅自己可见"
        case "group": return "\(conv.memberIds.count) 人"
        case "channel": return "\(conv.memberIds.count) 位订阅者"
        default:
            if let peer = peerUser(for: conv) {
                return TimeFormatters.lastSeen(peer.lastSeenAt)
            }
            return ""
        }
    }

    func unreadCount(for conv: Conversation) -> Int {
        guard let myUid = profile?.uid else { return 0 }
        let memberRead = membersByConv[conv.id]?[myUid]?.lastReadSeq ?? 0
        let stateRead = convStates[conv.id]?.privateReadSeq ?? 0
        return max(0, conv.messageSeq - max(memberRead, stateRead))
    }

    var totalUnreadCount: Int {
        conversations.reduce(0) { $0 + unreadCount(for: $1) }
    }

    func sortedConversations(filter: ChatFilterTab, query: String) -> [Conversation] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return conversations
            .filter { conv in
                let st = convStates[conv.id]
                let archived = st?.isArchived ?? false
                if filter == .archived {
                    if !archived { return false }
                } else if archived {
                    return false
                }
                if filter == .unread && unreadCount(for: conv) <= 0 { return false }
                if filter == .groups && conv.type != "group" { return false }
                if filter == .channels && conv.type != "channel" { return false }
                if !needle.isEmpty {
                    let hay = "\(displayTitle(for: conv)) \(conv.lastMessageText)".lowercased()
                    if !hay.contains(needle) { return false }
                }
                return true
            }
            .sorted { a, b in
                let pinA = convStates[a.id]?.isPinned ?? false
                let pinB = convStates[b.id]?.isPinned ?? false
                if pinA != pinB { return pinA }
                return (a.updatedAt ?? 0) > (b.updatedAt ?? 0)
            }
    }

    func mediaDataUrl(convId: String, mediaId: String) async -> String? {
        if let cached = mediaCache[mediaId] {
            return cached
        }
        guard let token = session?.token else { return nil }
        guard let doc = try? await api.fetchMedia(token: token, convId: convId, mediaId: mediaId) else {
            return nil
        }
        mediaCache[mediaId] = doc.dataUrl
        return doc.dataUrl
    }

    func markRead(conv: Conversation) async {
        guard let token = session?.token else { return }
        let seq = conv.messageSeq
        var st = convStates[conv.id] ?? UserConvState(convId: conv.id)
        if seq <= st.privateReadSeq { return }
        st.privateReadSeq = seq
        convStates[conv.id] = st
        _ = try? await api.saveConvState(token: token, convId: conv.id, privateReadSeq: seq)
        _ = try? await api.updateMemberState(token: token, convId: conv.id, lastDeliveredSeq: seq, lastReadSeq: seq)
    }

    func openFileHelper() async {
        guard let uid = profile?.uid else { return }
        let savedId = "saved_\(uid)"
        if conversations.contains(where: { $0.id == savedId }) {
            selectedTab = 0
            activeConvId = savedId
            return
        }
        guard let token = session?.token else { return }
        if let conv = try? await api.startDirect(token: token, peerUid: uid) {
            upsertConversation(conv)
            selectedTab = 0
            activeConvId = conv.id
        }
    }

    func startDirectChat(peerUid: String) async -> Conversation? {
        guard let token = session?.token else { return nil }
        do {
            let conv = try await api.startDirect(token: token, peerUid: peerUid)
            upsertConversation(conv)
            selectedTab = 0
            activeConvId = conv.id
            return conv
        } catch {
            showToast(error.localizedDescription)
            return nil
        }
    }

    func handleInviteURL(_ url: URL) {
        guard let comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let code = comps.queryItems?.first(where: { $0.name == "join" })?.value,
              !code.isEmpty,
              let token = session?.token else {
            return
        }
        Task {
            do {
                let conv = try await api.joinInvite(token: token, code: code)
                upsertConversation(conv)
                selectedTab = 0
                activeConvId = conv.id
                showToast("已加入「\(conv.title)」")
            } catch {
                showToast(error.localizedDescription)
            }
        }
    }
}
