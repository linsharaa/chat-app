import Foundation

enum ServerConfig {
    private static let defaultsKey = "chat.serverOrigin"

    static var currentOrigin: String {
        if let saved = UserDefaults.standard.string(forKey: defaultsKey)?.trimmingCharacters(in: .whitespacesAndNewlines),
           !saved.isEmpty {
            return normalize(saved)
        }
        if let plist = Bundle.main.object(forInfoDictionaryKey: "ChatServerOrigin") as? String {
            let trimmed = plist.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                return normalize(trimmed)
            }
        }
        #if targetEnvironment(simulator)
        return "http://127.0.0.1:8080"
        #else
        return ""
        #endif
    }

    static func saveOrigin(_ raw: String) {
        let normalized = normalize(raw)
        if normalized.isEmpty {
            UserDefaults.standard.removeObject(forKey: defaultsKey)
        } else {
            UserDefaults.standard.set(normalized, forKey: defaultsKey)
        }
    }

    static func normalize(_ raw: String) -> String {
        var value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        while value.hasSuffix("/") {
            value.removeLast()
        }
        return value
    }

    static func restURL(path: String) -> URL? {
        let origin = currentOrigin
        guard !origin.isEmpty else { return nil }
        return URL(string: origin + path)
    }

    static func webSocketURL(token: String) -> URL? {
        let origin = currentOrigin
        guard !origin.isEmpty, var comps = URLComponents(string: origin) else { return nil }
        comps.scheme = (comps.scheme == "https") ? "wss" : "ws"
        comps.path = "/ws"
        comps.queryItems = [URLQueryItem(name: "token", value: token)]
        return comps.url
    }
}

struct APIError: LocalizedError {
    let status: Int
    let message: String

    var errorDescription: String? { message }
}

private struct ErrorBody: Decodable {
    let error: String?
}

private struct EmptyResponse: Decodable {}

final class APIClient {
    static let shared = APIClient()

    private let session: URLSession
    private let decoder = JSONDecoder()

    init() {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 20
        config.timeoutIntervalForResource = 45
        self.session = URLSession(configuration: config)
    }

    func request<T: Decodable>(
        _ path: String,
        method: String = "GET",
        token: String? = nil,
        body: [String: Any]? = nil
    ) async throws -> T {
        guard let url = ServerConfig.restURL(path: path) else {
            throw APIError(status: 0, message: "请先在「服务器地址」填写后端 HTTPS 地址")
        }

        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token, !token.isEmpty {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }

        let (data, response) = try await session.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0

        if !(200...299).contains(status) {
            let errText = (try? decoder.decode(ErrorBody.self, from: data))?.error
            throw APIError(status: status, message: errText ?? "请求失败 (\(status))")
        }

        if T.self == EmptyResponse.self {
            return EmptyResponse() as! T
        }
        return try decoder.decode(T.self, from: data)
    }

    func checkHealth() async throws -> Bool {
        struct Health: Decodable { let status: String? }
        let res: Health = try await request("/api/health")
        return res.status == "ok"
    }

    func join(displayName: String, handle: String) async throws -> JoinOrResumeResponse {
        var payload: [String: Any] = ["displayName": displayName]
        if !handle.isEmpty { payload["handle"] = handle }
        return try await request("/api/join", method: "POST", body: payload)
    }

    func resume(token: String) async throws -> JoinOrResumeResponse {
        try await request("/api/resume", method: "POST", body: ["token": token])
    }

    func bootstrap(token: String) async throws -> BootstrapPayload {
        try await request("/api/bootstrap", token: token)
    }

    func findUser(token: String, handle: String) async throws -> UserProfile? {
        struct Res: Decodable { let user: UserProfile? }
        let clean = handle.trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: "@", with: "")
        let res: Res = try await request("/api/handles/\(clean)", token: token)
        return res.user
    }

    func updateProfile(
        token: String,
        displayName: String,
        handle: String,
        bio: String,
        readReceiptsEnabled: Bool
    ) async throws -> UserProfile {
        struct Res: Decodable { let profile: UserProfile }
        let res: Res = try await request(
            "/api/profile",
            method: "POST",
            token: token,
            body: [
                "displayName": displayName,
                "handle": handle,
                "bio": bio,
                "readReceiptsEnabled": readReceiptsEnabled,
            ]
        )
        return res.profile
    }

    func updatePrefs(token: String, soundEnabled: Bool, theme: String) async throws -> UserPrefs {
        struct Res: Decodable { let prefs: UserPrefs }
        let res: Res = try await request(
            "/api/prefs",
            method: "POST",
            token: token,
            body: ["soundEnabled": soundEnabled, "theme": theme]
        )
        return res.prefs
    }

    func deleteAccount(token: String) async throws {
        let _: EmptyResponse = try await request("/api/account/delete", method: "POST", token: token, body: [:])
    }

    func startDirect(token: String, peerUid: String) async throws -> Conversation {
        struct Res: Decodable { let conversation: Conversation }
        let res: Res = try await request(
            "/api/conversations/direct",
            method: "POST",
            token: token,
            body: ["peerUid": peerUid]
        )
        return res.conversation
    }

    func createGroup(token: String, title: String, memberUids: [String]) async throws -> Conversation {
        struct Res: Decodable { let conversation: Conversation }
        let res: Res = try await request(
            "/api/conversations/group",
            method: "POST",
            token: token,
            body: ["title": title, "memberUids": memberUids]
        )
        return res.conversation
    }

    func createChannel(token: String, title: String) async throws -> Conversation {
        struct Res: Decodable { let conversation: Conversation }
        let res: Res = try await request(
            "/api/conversations/channel",
            method: "POST",
            token: token,
            body: ["title": title]
        )
        return res.conversation
    }

    func joinInvite(token: String, code: String) async throws -> Conversation {
        struct Res: Decodable { let conversation: Conversation }
        let res: Res = try await request(
            "/api/join-invite",
            method: "POST",
            token: token,
            body: ["code": code]
        )
        return res.conversation
    }

    func fetchMessages(token: String, convId: String) async throws -> ([ChatMessage], [String: ConversationMember]) {
        struct Res: Decodable {
            let messages: [ChatMessage]
            let members: [String: ConversationMember]
        }
        let encoded = encodeSegment(convId)
        let res: Res = try await request("/api/conversations/\(encoded)/messages", token: token)
        return (res.messages, res.members)
    }

    func fetchMedia(token: String, convId: String, mediaId: String) async throws -> MediaDocResponse {
        try await request(
            "/api/conversations/\(encodeSegment(convId))/media/\(encodeSegment(mediaId))",
            token: token
        )
    }

    func sendMessage(
        token: String,
        convId: String,
        type: String,
        content: String,
        preparedMedia: (dataUrl: String, meta: MediaMeta)? = nil,
        replyTo: ReplyPreview? = nil,
        forwardedFrom: String? = nil,
        isSilent: Bool = false,
        viewOnce: Bool = false,
        pollQuestion: String? = nil,
        pollOptions: [String]? = nil
    ) async throws -> (ChatMessage, Conversation) {
        struct Res: Decodable {
            let message: ChatMessage
            let conversation: Conversation
        }
        var body: [String: Any] = [
            "type": type,
            "content": content,
            "isSilent": isSilent,
            "viewOnce": viewOnce,
        ]
        if let replyTo {
            body["replyTo"] = [
                "messageId": replyTo.messageId,
                "senderId": replyTo.senderId,
                "senderName": replyTo.senderName,
                "preview": replyTo.preview,
            ]
        }
        if let forwardedFrom {
            body["forwardedFrom"] = forwardedFrom
        }
        if let preparedMedia {
            var metaDict: [String: Any] = [
                "fileName": preparedMedia.meta.fileName,
                "mimeType": preparedMedia.meta.mimeType,
                "sizeBytes": preparedMedia.meta.sizeBytes,
            ]
            if let w = preparedMedia.meta.width { metaDict["width"] = w }
            if let h = preparedMedia.meta.height { metaDict["height"] = h }
            if let d = preparedMedia.meta.durationSec { metaDict["durationSec"] = d }
            if let wf = preparedMedia.meta.waveform { metaDict["waveform"] = wf }
            body["preparedMedia"] = [
                "dataUrl": preparedMedia.dataUrl,
                "meta": metaDict,
            ]
        }
        if type == "poll", let pollQuestion, let pollOptions {
            body["poll"] = [
                "question": pollQuestion,
                "options": pollOptions.map { ["text": $0] },
            ]
        }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/messages",
            method: "POST",
            token: token,
            body: body
        )
        return (res.message, res.conversation)
    }

    func editMessage(token: String, convId: String, msgId: String, content: String) async throws -> ChatMessage {
        struct Res: Decodable { let message: ChatMessage }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/messages/\(encodeSegment(msgId))/edit",
            method: "POST",
            token: token,
            body: ["content": content]
        )
        return res.message
    }

    func deleteMessage(token: String, convId: String, msgId: String) async throws -> ChatMessage {
        struct Res: Decodable { let message: ChatMessage }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/messages/\(encodeSegment(msgId))/delete",
            method: "POST",
            token: token,
            body: [:]
        )
        return res.message
    }

    func toggleReaction(token: String, convId: String, msgId: String, emoji: String) async throws -> ChatMessage {
        struct Res: Decodable { let message: ChatMessage }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/messages/\(encodeSegment(msgId))/react",
            method: "POST",
            token: token,
            body: ["emoji": emoji]
        )
        return res.message
    }

    func setStar(token: String, convId: String, msgId: String, starred: Bool) async throws -> [StarredMessage] {
        struct Res: Decodable { let stars: [StarredMessage] }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/messages/\(encodeSegment(msgId))/star",
            method: "POST",
            token: token,
            body: ["starred": starred]
        )
        return res.stars
    }

    func votePoll(token: String, convId: String, msgId: String, optionId: String) async throws -> ChatMessage {
        struct Res: Decodable { let message: ChatMessage }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/messages/\(encodeSegment(msgId))/vote",
            method: "POST",
            token: token,
            body: ["optionId": optionId]
        )
        return res.message
    }

    func markViewOnce(token: String, convId: String, msgId: String) async throws -> ChatMessage {
        struct Res: Decodable { let message: ChatMessage }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/messages/\(encodeSegment(msgId))/view-once",
            method: "POST",
            token: token,
            body: [:]
        )
        return res.message
    }

    func pinMessage(token: String, convId: String, msgId: String?) async throws -> Conversation {
        struct Res: Decodable { let conversation: Conversation }
        var body: [String: Any] = [:]
        if let msgId { body["messageId"] = msgId }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/pin",
            method: "POST",
            token: token,
            body: body
        )
        return res.conversation
    }

    func setTtl(token: String, convId: String, ttl: Int) async throws -> Conversation {
        struct Res: Decodable { let conversation: Conversation }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/ttl",
            method: "POST",
            token: token,
            body: ["ttl": ttl]
        )
        return res.conversation
    }

    func addMembers(token: String, convId: String, memberUids: [String]) async throws -> Conversation {
        struct Res: Decodable { let conversation: Conversation }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/members",
            method: "POST",
            token: token,
            body: ["memberUids": memberUids]
        )
        return res.conversation
    }

    func saveConvState(
        token: String,
        convId: String,
        isPinned: Bool? = nil,
        isMuted: Bool? = nil,
        isArchived: Bool? = nil,
        draftText: String? = nil,
        privateReadSeq: Int? = nil
    ) async throws -> UserConvState {
        struct Res: Decodable { let state: UserConvState }
        var body: [String: Any] = [:]
        if let isPinned { body["isPinned"] = isPinned }
        if let isMuted { body["isMuted"] = isMuted }
        if let isArchived { body["isArchived"] = isArchived }
        if let draftText { body["draftText"] = draftText }
        if let privateReadSeq { body["privateReadSeq"] = privateReadSeq }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/state",
            method: "POST",
            token: token,
            body: body
        )
        return res.state
    }

    func updateMemberState(
        token: String,
        convId: String,
        lastDeliveredSeq: Int? = nil,
        lastReadSeq: Int? = nil,
        typing: Bool? = nil
    ) async throws -> ConversationMember {
        struct Res: Decodable { let member: ConversationMember }
        var body: [String: Any] = [:]
        if let lastDeliveredSeq { body["lastDeliveredSeq"] = lastDeliveredSeq }
        if let lastReadSeq { body["lastReadSeq"] = lastReadSeq }
        if let typing { body["typing"] = typing }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/member",
            method: "POST",
            token: token,
            body: body
        )
        return res.member
    }

    func setAnnouncement(token: String, convId: String, announcement: String) async throws -> Conversation {
        struct Res: Decodable { let conversation: Conversation }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/announce",
            method: "POST",
            token: token,
            body: ["announcement": announcement]
        )
        return res.conversation
    }

    func createInvite(token: String, convId: String) async throws -> (code: String, url: String) {
        struct Res: Decodable { let code: String; let url: String }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/invite",
            method: "POST",
            token: token,
            body: [:]
        )
        return (res.code, res.url)
    }

    func setMemberRole(token: String, convId: String, uid: String, role: String) async throws -> ConversationMember {
        struct Res: Decodable { let member: ConversationMember }
        let res: Res = try await request(
            "/api/conversations/\(encodeSegment(convId))/role",
            method: "POST",
            token: token,
            body: ["uid": uid, "role": role]
        )
        return res.member
    }

    func postStatus(token: String, text: String, mediaDataUrl: String) async throws -> StatusItem {
        struct Res: Decodable { let status: StatusItem }
        let res: Res = try await request(
            "/api/status",
            method: "POST",
            token: token,
            body: ["text": text, "mediaDataUrl": mediaDataUrl]
        )
        return res.status
    }

    func viewStatus(token: String, statusId: String) async throws -> StatusItem {
        struct Res: Decodable { let status: StatusItem }
        let res: Res = try await request(
            "/api/status/\(encodeSegment(statusId))/view",
            method: "POST",
            token: token,
            body: [:]
        )
        return res.status
    }

    func updateContact(
        token: String,
        peerUid: String,
        remark: String? = nil,
        blocked: Bool? = nil,
        starred: Bool? = nil
    ) async throws -> ContactRelation {
        struct Res: Decodable { let contact: ContactRelation }
        var body: [String: Any] = [:]
        if let remark { body["remark"] = remark }
        if let blocked { body["blocked"] = blocked }
        if let starred { body["starred"] = starred }
        let res: Res = try await request(
            "/api/contacts/\(encodeSegment(peerUid))",
            method: "POST",
            token: token,
            body: body
        )
        return res.contact
    }

    func searchMessages(token: String, query: String) async throws -> [SearchHit] {
        struct Res: Decodable { let hits: [SearchHit] }
        let encoded = query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
        let res: Res = try await request("/api/search?q=\(encoded)", token: token)
        return res.hits
    }

    private func encodeSegment(_ raw: String) -> String {
        raw.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? raw
    }
}

final class RealtimeWebSocket {
    private var task: URLSessionWebSocketTask?
    private var pingTimer: Timer?
    private var retryCount = 0
    private var isStopped = true
    private var token: String = ""
    private let decoder = JSONDecoder()

    var onEvent: ((WsEvent) -> Void)?
    var onStatusChange: ((Bool) -> Void)?

    func connect(token: String) {
        self.token = token
        self.isStopped = false
        self.retryCount = 0
        openSocket()
    }

    func disconnect() {
        isStopped = true
        pingTimer?.invalidate()
        pingTimer = nil
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        onStatusChange?(false)
    }

    private func openSocket() {
        guard !isStopped, let url = ServerConfig.webSocketURL(token: token) else { return }
        task?.cancel(with: .goingAway, reason: nil)
        let ws = URLSession.shared.webSocketTask(with: url)
        self.task = ws
        ws.resume()
        retryCount = 0
        DispatchQueue.main.async { [weak self] in
            self?.onStatusChange?(true)
        }
        startPing()
        receiveLoop(for: ws)
    }

    private func startPing() {
        DispatchQueue.main.async { [weak self] in
            self?.pingTimer?.invalidate()
            self?.pingTimer = Timer.scheduledTimer(withTimeInterval: 25, repeats: true) { [weak self] _ in
                self?.sendPing()
            }
        }
    }

    private func sendPing() {
        guard let task else { return }
        task.send(.string("{\"type\":\"ping\"}")) { _ in }
    }

    private func receiveLoop(for ws: URLSessionWebSocketTask) {
        ws.receive { [weak self] result in
            guard let self, !self.isStopped else { return }
            switch result {
            case .success(let message):
                if case .string(let text) = message,
                   let data = text.data(using: .utf8),
                   let event = try? self.decoder.decode(WsEvent.self, from: data) {
                    DispatchQueue.main.async {
                        self.onEvent?(event)
                    }
                }
                self.receiveLoop(for: ws)
            case .failure:
                DispatchQueue.main.async {
                    self.onStatusChange?(false)
                    self.scheduleReconnect()
                }
            }
        }
    }

    private func scheduleReconnect() {
        guard !isStopped else { return }
        pingTimer?.invalidate()
        pingTimer = nil
        let delay = min(8.0, 0.8 * pow(2.0, Double(retryCount)))
        retryCount += 1
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            self?.openSocket()
        }
    }
}
