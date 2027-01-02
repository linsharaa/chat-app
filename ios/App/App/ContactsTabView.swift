import SwiftUI

struct ContactsTabView: View {
    @EnvironmentObject private var store: ChatStore
    @State private var query = ""
    @State private var tab = 0 // 0 all | 1 starred | 2 blocked

    private var people: [(user: UserProfile, relation: ContactRelation, display: String)] {
        let myUid = store.profile?.uid ?? ""
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().replacingOccurrences(of: "@", with: "")
        return store.usersById.values
            .filter { $0.uid != myUid && ($0.deleted != true) }
            .map { user in
                let rel = store.contacts[user.uid] ?? ContactRelation(uid: user.uid)
                let shown = rel.remark.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? user.displayName : rel.remark
                return (user, rel, shown)
            }
            .filter { row in
                if !needle.isEmpty {
                    let hay = "\(row.user.displayName) \(row.user.handle) \(row.relation.remark)".lowercased()
                    return hay.contains(needle)
                }
                if tab == 1 { return row.relation.starred && !row.relation.blocked }
                if tab == 2 { return row.relation.blocked }
                return !row.relation.blocked
            }
            .sorted { $0.display.localizedStandardCompare($1.display) == .orderedAscending }
    }

    var body: some View {
        NavigationStack {
            List {
                if query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    Section {
                        Picker("筛选", selection: $tab) {
                            Text("全部").tag(0)
                            Text("星标").tag(1)
                            Text("黑名单").tag(2)
                        }
                        .pickerStyle(.segmented)
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
                }

                if people.isEmpty {
                    Text(query.isEmpty ? "暂无联系人" : "无匹配联系人")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 32)
                        .listRowBackground(Color.clear)
                } else {
                    Section {
                        ForEach(people, id: \.user.uid) { row in
                            NavigationLink(destination: ContactDetailView(user: row.user)) {
                                HStack(spacing: 12) {
                                    AvatarView(
                                        name: row.display,
                                        seed: row.user.uid,
                                        size: 40,
                                        online: row.user.isOnline && !row.relation.blocked
                                    )
                                    VStack(alignment: .leading, spacing: 2) {
                                        HStack(spacing: 5) {
                                            if row.relation.starred && !row.relation.blocked {
                                                Image(systemName: "star.fill")
                                                    .font(.caption2)
                                                    .foregroundStyle(.orange)
                                            }
                                            Text(row.display)
                                                .font(.body)
                                        }
                                        Text("@\(row.user.handle) · \(row.relation.blocked ? "黑名单" : TimeFormatters.lastSeen(row.user.lastSeenAt))")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("通讯录")
            .searchable(text: $query, prompt: "搜索姓名、用户名或备注")
            .refreshable {
                await store.refreshBootstrap()
            }
        }
    }
}

struct ContactDetailView: View {
    @EnvironmentObject private var store: ChatStore
    let user: UserProfile

    @State private var remark = ""
    @State private var editingRemark = false
    @State private var confirmBlock = false
    @State private var busy = false

    private var relation: ContactRelation {
        store.contacts[user.uid] ?? ContactRelation(uid: user.uid)
    }

    private var shownName: String {
        let r = relation.remark.trimmingCharacters(in: .whitespacesAndNewlines)
        return r.isEmpty ? user.displayName : r
    }

    var body: some View {
        Form {
            Section {
                HStack(spacing: 14) {
                    AvatarView(name: shownName, seed: user.uid, size: 60, online: user.isOnline && !relation.blocked)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(shownName)
                            .font(.title3.weight(.semibold))
                        if !relation.remark.isEmpty {
                            Text("昵称：\(user.displayName)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Text("@\(user.handle)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        Text(relation.blocked ? "已加入黑名单" : TimeFormatters.lastSeen(user.lastSeenAt))
                            .font(.caption)
                            .foregroundStyle(user.isOnline && !relation.blocked ? .green : .secondary)
                    }
                }
                .padding(.vertical, 4)
            }

            if !user.bio.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Section("简介") {
                    Text(user.bio)
                        .font(.subheadline)
                }
            }

            Section {
                Button {
                    Task {
                        if let conv = await store.startDirectChat(peerUid: user.uid) {
                            store.activeConvId = conv.id
                        }
                    }
                } label: {
                    Label("发消息", systemImage: "message.fill")
                        .frame(maxWidth: .infinity, alignment: .center)
                }
                .disabled(relation.blocked || busy)
            }

            Section {
                if editingRemark {
                    HStack {
                        TextField("输入备注名", text: $remark)
                        Button("保存") {
                            Task {
                                await patch(remark: remark.trimmingCharacters(in: .whitespacesAndNewlines), ok: "已更新备注")
                                editingRemark = false
                            }
                        }
                        .disabled(busy)
                    }
                } else {
                    Button {
                        remark = relation.remark
                        editingRemark = true
                    } label: {
                        HStack {
                            Text("备注")
                                .foregroundStyle(.primary)
                            Spacer()
                            Text(relation.remark.isEmpty ? "未设置" : relation.remark)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                Toggle("星标朋友", isOn: Binding(
                    get: { relation.starred },
                    set: { next in
                        Task { await patch(starred: next, ok: next ? "已设为星标朋友" : "已取消星标朋友") }
                    }
                ))
            }

            Section {
                Button(role: relation.blocked ? nil : .destructive) {
                    if relation.blocked {
                        Task { await patch(blocked: false, ok: "已移出黑名单") }
                    } else {
                        confirmBlock = true
                    }
                } label: {
                    Text(relation.blocked ? "移出黑名单" : "加入黑名单")
                        .frame(maxWidth: .infinity, alignment: .center)
                }
            }
        }
        .navigationTitle("详细资料")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("确定加入黑名单？", isPresented: $confirmBlock, titleVisibility: .visible) {
            Button("加入黑名单", role: .destructive) {
                Task { await patch(blocked: true, ok: "已加入黑名单") }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("拉黑后，对方将无法给你发消息。")
        }
    }

    private func patch(remark: String? = nil, blocked: Bool? = nil, starred: Bool? = nil, ok: String) async {
        guard let token = store.session?.token else { return }
        busy = true
        defer { busy = false }
        do {
            let next = try await APIClient.shared.updateContact(
                token: token,
                peerUid: user.uid,
                remark: remark,
                blocked: blocked,
                starred: starred
            )
            store.contacts[user.uid] = next
            store.showToast(ok)
        } catch {
            store.showToast(error.localizedDescription)
        }
    }
}
