import Foundation

struct ChatSession: Codable, Equatable {
    var token: String
    var uid: String
    var handle: String
    var displayName: String
    var photoURL: String

    enum CodingKeys: String, CodingKey {
        case token, uid, handle, displayName, photoURL
    }

    init(token: String, uid: String, handle: String, displayName: String, photoURL: String = "") {
        self.token = token
        self.uid = uid
        self.handle = handle
        self.displayName = displayName
        self.photoURL = photoURL
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        token = try c.decodeIfPresent(String.self, forKey: .token) ?? ""
        uid = try c.decodeIfPresent(String.self, forKey: .uid) ?? ""
        handle = try c.decodeIfPresent(String.self, forKey: .handle) ?? ""
        displayName = try c.decodeIfPresent(String.self, forKey: .displayName) ?? ""
        photoURL = try c.decodeIfPresent(String.self, forKey: .photoURL) ?? ""
    }
}

struct UserProfile: Codable, Identifiable, Equatable {
    var id: String { uid }
    var uid: String
    var handle: String
    var displayName: String
    var photoURL: String
    var bio: String
    var readReceiptsEnabled: Bool
    var lastSeenAt: Double?
    var createdAt: Double?
    var deleted: Bool?

    enum CodingKeys: String, CodingKey {
        case uid, handle, displayName, photoURL, bio, readReceiptsEnabled, lastSeenAt, createdAt, deleted
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        uid = try c.decodeIfPresent(String.self, forKey: .uid) ?? ""
        handle = try c.decodeIfPresent(String.self, forKey: .handle) ?? ""
        displayName = try c.decodeIfPresent(String.self, forKey: .displayName) ?? "联系人"
        photoURL = try c.decodeIfPresent(String.self, forKey: .photoURL) ?? ""
        bio = try c.decodeIfPresent(String.self, forKey: .bio) ?? ""
        readReceiptsEnabled = try c.decodeIfPresent(Bool.self, forKey: .readReceiptsEnabled) ?? true
        lastSeenAt = try c.decodeIfPresent(Double.self, forKey: .lastSeenAt)
        createdAt = try c.decodeIfPresent(Double.self, forKey: .createdAt)
        deleted = try c.decodeIfPresent(Bool.self, forKey: .deleted)
    }

    var isOnline: Bool {
        guard let ms = lastSeenAt else { return false }
        let seen = Date(timeIntervalSince1970: ms / 1000.0)
        return Date().timeIntervalSince(seen) < 90
    }
}

struct UserPrefs: Codable, Equatable {
    var uid: String
    var soundEnabled: Bool
    var theme: String
    var updatedAt: Double?

    enum CodingKeys: String, CodingKey {
        case uid, soundEnabled, theme, updatedAt
    }

    init(uid: String = "", soundEnabled: Bool = true, theme: String = "light", updatedAt: Double? = nil) {
        self.uid = uid
        self.soundEnabled = soundEnabled
        self.theme = theme
        self.updatedAt = updatedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        uid = try c.decodeIfPresent(String.self, forKey: .uid) ?? ""
        soundEnabled = try c.decodeIfPresent(Bool.self, forKey: .soundEnabled) ?? true
        theme = try c.decodeIfPresent(String.self, forKey: .theme) ?? "light"
        updatedAt = try c.decodeIfPresent(Double.self, forKey: .updatedAt)
    }
}

struct Conversation: Codable, Identifiable, Equatable {
    var id: String
    var type: String // saved | direct | group | channel
    var announcement: String?
    var memberIds: [String]
    var createdBy: String
    var title: String
    var disappearingTtlSeconds: Int
    var messageSeq: Int
    var pinnedMessageId: String?
    var pinnedMessagePreview: String?
    var lastMessageId: String
    var lastMessageText: String
    var lastMessageSenderId: String
    var lastMessageType: String
    var lastMessageSilent: Bool
    var updatedAt: Double?
    var createdAt: Double?

    enum CodingKeys: String, CodingKey {
        case id, type, announcement, memberIds, createdBy, title
        case disappearingTtlSeconds, messageSeq, pinnedMessageId, pinnedMessagePreview
        case lastMessageId, lastMessageText, lastMessageSenderId, lastMessageType, lastMessageSilent
        case updatedAt, createdAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? ""
        type = try c.decodeIfPresent(String.self, forKey: .type) ?? "direct"
        announcement = try c.decodeIfPresent(String.self, forKey: .announcement)
        memberIds = try c.decodeIfPresent([String].self, forKey: .memberIds) ?? []
        createdBy = try c.decodeIfPresent(String.self, forKey: .createdBy) ?? ""
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
        disappearingTtlSeconds = try c.decodeIfPresent(Int.self, forKey: .disappearingTtlSeconds) ?? 0
        messageSeq = try c.decodeIfPresent(Int.self, forKey: .messageSeq) ?? 0
        pinnedMessageId = try c.decodeIfPresent(String.self, forKey: .pinnedMessageId)
        pinnedMessagePreview = try c.decodeIfPresent(String.self, forKey: .pinnedMessagePreview)
        lastMessageId = try c.decodeIfPresent(String.self, forKey: .lastMessageId) ?? ""
        lastMessageText = try c.decodeIfPresent(String.self, forKey: .lastMessageText) ?? ""
        lastMessageSenderId = try c.decodeIfPresent(String.self, forKey: .lastMessageSenderId) ?? ""
        lastMessageType = try c.decodeIfPresent(String.self, forKey: .lastMessageType) ?? ""
        lastMessageSilent = try c.decodeIfPresent(Bool.self, forKey: .lastMessageSilent) ?? false
        updatedAt = try c.decodeIfPresent(Double.self, forKey: .updatedAt)
        createdAt = try c.decodeIfPresent(Double.self, forKey: .createdAt)
    }

    var isGroupLike: Bool {
        type == "group" || type == "channel"
    }
}

struct ConversationMember: Codable, Equatable {
    var uid: String
    var role: String // owner | admin | member
    var lastDeliveredSeq: Int
    var lastReadSeq: Int
    var typingAt: Double?
    var joinedAt: Double?

    enum CodingKeys: String, CodingKey {
        case uid, role, lastDeliveredSeq, lastReadSeq, typingAt, joinedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        uid = try c.decodeIfPresent(String.self, forKey: .uid) ?? ""
        role = try c.decodeIfPresent(String.self, forKey: .role) ?? "member"
        lastDeliveredSeq = try c.decodeIfPresent(Int.self, forKey: .lastDeliveredSeq) ?? 0
        lastReadSeq = try c.decodeIfPresent(Int.self, forKey: .lastReadSeq) ?? 0
        typingAt = try c.decodeIfPresent(Double.self, forKey: .typingAt)
        joinedAt = try c.decodeIfPresent(Double.self, forKey: .joinedAt)
    }
}

struct UserConvState: Codable, Equatable {
    var convId: String
    var isPinned: Bool
    var isMuted: Bool
    var isArchived: Bool
    var folder: String
    var draftText: String
    var privateReadSeq: Int
    var updatedAt: Double?

    enum CodingKeys: String, CodingKey {
        case convId, isPinned, isMuted, isArchived, folder, draftText, privateReadSeq, updatedAt
    }

    init(
        convId: String,
        isPinned: Bool = false,
        isMuted: Bool = false,
        isArchived: Bool = false,
        folder: String = "",
        draftText: String = "",
        privateReadSeq: Int = 0,
        updatedAt: Double? = nil
    ) {
        self.convId = convId
        self.isPinned = isPinned
        self.isMuted = isMuted
        self.isArchived = isArchived
        self.folder = folder
        self.draftText = draftText
        self.privateReadSeq = privateReadSeq
        self.updatedAt = updatedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        convId = try c.decodeIfPresent(String.self, forKey: .convId) ?? ""
        isPinned = try c.decodeIfPresent(Bool.self, forKey: .isPinned) ?? false
        isMuted = try c.decodeIfPresent(Bool.self, forKey: .isMuted) ?? false
        isArchived = try c.decodeIfPresent(Bool.self, forKey: .isArchived) ?? false
        folder = try c.decodeIfPresent(String.self, forKey: .folder) ?? ""
        draftText = try c.decodeIfPresent(String.self, forKey: .draftText) ?? ""
        privateReadSeq = try c.decodeIfPresent(Int.self, forKey: .privateReadSeq) ?? 0
        updatedAt = try c.decodeIfPresent(Double.self, forKey: .updatedAt)
    }
}

struct MediaMeta: Codable, Equatable {
    var fileName: String
    var mimeType: String
    var sizeBytes: Int
    var width: Int?
    var height: Int?
    var durationSec: Double?
    var waveform: String?

    enum CodingKeys: String, CodingKey {
        case fileName, mimeType, sizeBytes, width, height, durationSec, waveform
    }

    init(
        fileName: String,
        mimeType: String,
        sizeBytes: Int,
        width: Int? = nil,
        height: Int? = nil,
        durationSec: Double? = nil,
        waveform: String? = nil
    ) {
        self.fileName = fileName
        self.mimeType = mimeType
        self.sizeBytes = sizeBytes
        self.width = width
        self.height = height
        self.durationSec = durationSec
        self.waveform = waveform
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        fileName = try c.decodeIfPresent(String.self, forKey: .fileName) ?? "attachment"
        mimeType = try c.decodeIfPresent(String.self, forKey: .mimeType) ?? "application/octet-stream"
        sizeBytes = try c.decodeIfPresent(Int.self, forKey: .sizeBytes) ?? 0
        width = try c.decodeIfPresent(Int.self, forKey: .width)
        height = try c.decodeIfPresent(Int.self, forKey: .height)
        durationSec = try c.decodeIfPresent(Double.self, forKey: .durationSec)
        waveform = try c.decodeIfPresent(String.self, forKey: .waveform)
    }
}

struct ReplyPreview: Codable, Equatable {
    var messageId: String
    var senderId: String
    var senderName: String
    var preview: String
}

struct PollOption: Codable, Identifiable, Equatable {
    var id: String
    var text: String
    var voterIds: [String]

    enum CodingKeys: String, CodingKey {
        case id, text, voterIds
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? ""
        text = try c.decodeIfPresent(String.self, forKey: .text) ?? ""
        voterIds = try c.decodeIfPresent([String].self, forKey: .voterIds) ?? []
    }
}

struct PollPayload: Codable, Equatable {
    var question: String
    var multiple: Bool
    var options: [PollOption]

    enum CodingKeys: String, CodingKey {
        case question, multiple, options
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        question = try c.decodeIfPresent(String.self, forKey: .question) ?? ""
        multiple = try c.decodeIfPresent(Bool.self, forKey: .multiple) ?? false
        options = try c.decodeIfPresent([PollOption].self, forKey: .options) ?? []
    }
}

struct ChatMessage: Codable, Identifiable, Equatable {
    var id: String
    var conversationId: String
    var senderId: String
    var seq: Int
    var type: String // text | image | voice | file | system | sticker | poll
    var content: String
    var mediaId: String?
    var mediaMeta: MediaMeta?
    var replyTo: ReplyPreview?
    var forwardedFrom: String?
    var reactions: [String: [String]]
    var isSilent: Bool
    var mentions: [String]?
    var poll: PollPayload?
    var viewOnce: Bool
    var viewedBy: [String]
    var editedAt: Double?
    var deletedAt: Double?
    var expiresAt: Double?
    var createdAt: Double?

    enum CodingKeys: String, CodingKey {
        case id, conversationId, senderId, seq, type, content, mediaId, mediaMeta
        case replyTo, forwardedFrom, reactions, isSilent, mentions, poll
        case viewOnce, viewedBy, editedAt, deletedAt, expiresAt, createdAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? UUID().uuidString
        conversationId = try c.decodeIfPresent(String.self, forKey: .conversationId) ?? ""
        senderId = try c.decodeIfPresent(String.self, forKey: .senderId) ?? ""
        seq = try c.decodeIfPresent(Int.self, forKey: .seq) ?? 0
        type = try c.decodeIfPresent(String.self, forKey: .type) ?? "text"
        content = try c.decodeIfPresent(String.self, forKey: .content) ?? ""
        mediaId = try c.decodeIfPresent(String.self, forKey: .mediaId)
        mediaMeta = try c.decodeIfPresent(MediaMeta.self, forKey: .mediaMeta)
        replyTo = try c.decodeIfPresent(ReplyPreview.self, forKey: .replyTo)
        forwardedFrom = try c.decodeIfPresent(String.self, forKey: .forwardedFrom)
        reactions = try c.decodeIfPresent([String: [String]].self, forKey: .reactions) ?? [:]
        isSilent = try c.decodeIfPresent(Bool.self, forKey: .isSilent) ?? false
        mentions = try c.decodeIfPresent([String].self, forKey: .mentions)
        poll = try c.decodeIfPresent(PollPayload.self, forKey: .poll)
        viewOnce = try c.decodeIfPresent(Bool.self, forKey: .viewOnce) ?? false
        viewedBy = try c.decodeIfPresent([String].self, forKey: .viewedBy) ?? []
        editedAt = try c.decodeIfPresent(Double.self, forKey: .editedAt)
        deletedAt = try c.decodeIfPresent(Double.self, forKey: .deletedAt)
        expiresAt = try c.decodeIfPresent(Double.self, forKey: .expiresAt)
        createdAt = try c.decodeIfPresent(Double.self, forKey: .createdAt)
    }

    var isDeleted: Bool {
        deletedAt != nil
    }
}

struct StarredMessage: Codable, Identifiable, Equatable {
    var id: String { "\(conversationId):\(messageId)" }
    var conversationId: String
    var messageId: String
    var preview: String
    var starredAt: Double

    enum CodingKeys: String, CodingKey {
        case conversationId, messageId, preview, starredAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        conversationId = try c.decodeIfPresent(String.self, forKey: .conversationId) ?? ""
        messageId = try c.decodeIfPresent(String.self, forKey: .messageId) ?? ""
        preview = try c.decodeIfPresent(String.self, forKey: .preview) ?? ""
        starredAt = try c.decodeIfPresent(Double.self, forKey: .starredAt) ?? 0
    }
}

struct StatusItem: Codable, Identifiable, Equatable {
    var id: String
    var uid: String
    var text: String
    var mediaDataUrl: String
    var createdAt: Double
    var expiresAt: Double
    var viewerIds: [String]

    enum CodingKeys: String, CodingKey {
        case id, uid, text, mediaDataUrl, createdAt, expiresAt, viewerIds
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? ""
        uid = try c.decodeIfPresent(String.self, forKey: .uid) ?? ""
        text = try c.decodeIfPresent(String.self, forKey: .text) ?? ""
        mediaDataUrl = try c.decodeIfPresent(String.self, forKey: .mediaDataUrl) ?? ""
        createdAt = try c.decodeIfPresent(Double.self, forKey: .createdAt) ?? 0
        expiresAt = try c.decodeIfPresent(Double.self, forKey: .expiresAt) ?? 0
        viewerIds = try c.decodeIfPresent([String].self, forKey: .viewerIds) ?? []
    }
}

struct ContactRelation: Codable, Equatable {
    var uid: String
    var remark: String
    var blocked: Bool
    var starred: Bool

    enum CodingKeys: String, CodingKey {
        case uid, remark, blocked, starred
    }

    init(uid: String, remark: String = "", blocked: Bool = false, starred: Bool = false) {
        self.uid = uid
        self.remark = remark
        self.blocked = blocked
        self.starred = starred
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        uid = try c.decodeIfPresent(String.self, forKey: .uid) ?? ""
        remark = try c.decodeIfPresent(String.self, forKey: .remark) ?? ""
        blocked = try c.decodeIfPresent(Bool.self, forKey: .blocked) ?? false
        starred = try c.decodeIfPresent(Bool.self, forKey: .starred) ?? false
    }
}

struct MediaDocResponse: Codable {
    var uploaderId: String?
    var fileName: String?
    var mimeType: String?
    var sizeBytes: Int?
    var dataUrl: String
}

struct SearchHit: Codable, Identifiable {
    var id: String { "\(conversationId):\(message.id)" }
    var conversationId: String
    var message: ChatMessage
}

struct BootstrapPayload: Codable {
    var profile: UserProfile
    var prefs: UserPrefs
    var users: [String: UserProfile]
    var conversations: [Conversation]
    var members: [String: [String: ConversationMember]]
    var convStates: [String: UserConvState]
    var messages: [String: [ChatMessage]]
    var stars: [StarredMessage]?
    var statuses: [StatusItem]?
    var contacts: [String: ContactRelation]?
    var stickers: [String]?
}

struct JoinOrResumeResponse: Codable {
    var session: ChatSession
    var bootstrap: BootstrapPayload
}

struct WsEvent: Codable {
    var type: String
    var user: UserProfile?
    var conversation: Conversation?
    var members: [String: ConversationMember]?
    var conversationId: String?
    var member: ConversationMember?
    var message: ChatMessage?
    var status: StatusItem?
}

enum ChatFilterTab: String, CaseIterable, Identifiable {
    case all, unread, groups, channels, archived

    var id: String { rawValue }
    var title: String {
        switch self {
        case .all: return "全部"
        case .unread: return "未读"
        case .groups: return "群聊"
        case .channels: return "频道"
        case .archived: return "归档"
        }
    }
}

enum TimeFormatters {
    static let clock: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "HH:mm"
        return f
    }()

    static let monthDay: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "M月d日"
        return f
    }()

    static let fullDate: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyy年M月d日"
        return f
    }()

    static func sidebarTime(_ ms: Double?) -> String {
        guard let ms else { return "" }
        let date = Date(timeIntervalSince1970: ms / 1000.0)
        let cal = Calendar.current
        if cal.isDateInToday(date) {
            return clock.string(from: date)
        }
        if cal.isDateInYesterday(date) {
            return "昨天"
        }
        return monthDay.string(from: date)
    }

    static func messageClock(_ ms: Double?) -> String {
        guard let ms else { return "" }
        let date = Date(timeIntervalSince1970: ms / 1000.0)
        return clock.string(from: date)
    }

    static func dateDivider(_ ms: Double?) -> String {
        guard let ms else { return "" }
        let date = Date(timeIntervalSince1970: ms / 1000.0)
        let cal = Calendar.current
        if cal.isDateInToday(date) { return "今天" }
        if cal.isDateInYesterday(date) { return "昨天" }
        if cal.component(.year, from: date) == cal.component(.year, from: Date()) {
            return monthDay.string(from: date)
        }
        return fullDate.string(from: date)
    }

    static func lastSeen(_ ms: Double?) -> String {
        guard let ms else { return "离线" }
        let date = Date(timeIntervalSince1970: ms / 1000.0)
        let diff = Date().timeIntervalSince(date)
        if diff < 90 { return "在线" }
        if diff < 3600 { return "\(max(1, Int(diff / 60))) 分钟前在线" }
        if diff < 86400 { return "\(max(1, Int(diff / 3600))) 小时前在线" }
        return "\(monthDay.string(from: date)) 在线"
    }

    static func bytes(_ count: Int) -> String {
        if count < 1024 { return "\(count) B" }
        if count < 1024 * 1024 { return String(format: "%.1f KB", Double(count) / 1024.0) }
        return String(format: "%.1f MB", Double(count) / (1024.0 * 1024.0))
    }

    static func duration(_ seconds: Double) -> String {
        let total = max(0, Int(seconds.rounded()))
        return String(format: "%d:%02d", total / 60, total % 60)
    }
}

let kQuickReactions = ["👍", "❤️", "😂", "😮", "😢", "🙏"]
let kDefaultStickers = ["😀", "😂", "🥰", "😎", "😭", "😡", "👍", "🙏", "🎉", "🔥", "❤️", "🌹", "🍀", "⭐", "💯", "🤝"]
let kCommonEmojis = [
    "😀", "😄", "😁", "😂", "🤣", "😊", "😍", "🥰",
    "😘", "😎", "🤔", "😅", "😭", "😤", "😮", "😴",
    "👍", "👎", "👌", "✌️", "🤝", "👏", "🙏", "💪",
    "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "💔",
    "🔥", "✨", "🎉", "🎊", "💯", "✅", "❌", "⭐",
    "☀️", "🌙", "☕", "🍵", "🍔", "🍕", "🎂", "🚀",
]
