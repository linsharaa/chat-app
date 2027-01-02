import SwiftUI
import PhotosUI

struct MomentsTabView: View {
    @EnvironmentObject private var store: ChatStore
    @State private var showComposer = false
    @State private var viewerItem: StatusItem?

    private var liveStatuses: [StatusItem] {
        let nowMs = Date().timeIntervalSince1970 * 1000.0
        return store.statuses
            .filter { $0.expiresAt > nowMs }
            .sorted { $0.createdAt > $1.createdAt }
    }

    var body: some View {
        NavigationStack {
            List {
                if liveStatuses.isEmpty {
                    VStack(spacing: 8) {
                        Image(systemName: "safari")
                            .font(.title2)
                            .foregroundStyle(.secondary)
                        Text("还没有动态")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                        Text("动态会保留 24 小时后自动消失")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 44)
                    .listRowBackground(Color.clear)
                } else {
                    ForEach(liveStatuses) { item in
                        Button {
                            viewerItem = item
                            Task { await markViewed(item) }
                        } label: {
                            StatusRowView(item: item)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("动态")
            .refreshable {
                await store.refreshBootstrap()
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showComposer = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel("发布动态")
                }
            }
            .sheet(isPresented: $showComposer) {
                MomentComposerSheet()
            }
            .fullScreenCover(item: $viewerItem) { item in
                StatusViewerSheet(item: item)
            }
        }
    }

    private func markViewed(_ item: StatusItem) async {
        guard let token = store.session?.token, let myUid = store.profile?.uid else { return }
        if item.uid == myUid || item.viewerIds.contains(myUid) { return }
        if let updated = try? await APIClient.shared.viewStatus(token: token, statusId: item.id),
           let idx = store.statuses.firstIndex(where: { $0.id == item.id }) {
            store.statuses[idx] = updated
        }
    }
}

private struct StatusRowView: View {
    @EnvironmentObject private var store: ChatStore
    let item: StatusItem

    private var authorName: String {
        store.usersById[item.uid]?.displayName ?? (item.uid == store.profile?.uid ? "我" : "未知用户")
    }

    private var image: UIImage? {
        guard !item.mediaDataUrl.isEmpty else { return nil }
        return DataURLCodec.cachedImage(forKey: "status-\(item.id)", dataUrl: item.mediaDataUrl)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                AvatarView(name: authorName, seed: item.uid, size: 38)
                VStack(alignment: .leading, spacing: 2) {
                    Text(authorName)
                        .font(.subheadline.weight(.semibold))
                    Text(TimeFormatters.sidebarTime(item.createdAt))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                if item.uid == store.profile?.uid {
                    let count = item.viewerIds.filter { $0 != item.uid }.count
                    Text("\(count) 人看过")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }

            if !item.text.isEmpty {
                Text(item.text)
                    .font(.body)
            }

            if let image {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
                    .frame(maxHeight: 240)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
        }
        .padding(.vertical, 4)
    }
}

private struct MomentComposerSheet: View {
    @EnvironmentObject private var store: ChatStore
    @Environment(\.dismiss) private var dismiss

    @State private var text = ""
    @State private var photoItem: PhotosPickerItem?
    @State private var mediaDataUrl = ""
    @State private var previewImage: UIImage?
    @State private var posting = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("分享此刻的想法…", text: $text, axis: .vertical)
                        .lineLimit(4...8)
                }

                Section {
                    PhotosPicker(selection: $photoItem, matching: .images) {
                        Label(previewImage == nil ? "添加图片" : "更换图片", systemImage: "photo")
                    }
                    if let previewImage {
                        ZStack(alignment: .topTrailing) {
                            Image(uiImage: previewImage)
                                .resizable()
                                .scaledToFit()
                                .frame(maxHeight: 220)
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                            Button {
                                self.previewImage = nil
                                self.mediaDataUrl = ""
                                self.photoItem = nil
                            } label: {
                                Image(systemName: "xmark.circle.fill")
                                    .foregroundStyle(.white, .black.opacity(0.6))
                            }
                            .padding(6)
                        }
                    }
                }
            }
            .navigationTitle("发布动态")
            .navigationBarTitleDisplayMode(.inline)
            .onChange(of: photoItem) { item in
                guard let item else { return }
                Task {
                    if let raw = try? await item.loadTransferable(type: Data.self),
                       let prepared = DataURLCodec.prepareImage(raw) {
                        mediaDataUrl = prepared.dataUrl
                        previewImage = UIImage(data: raw)
                    }
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(posting ? "发布中…" : "发布") {
                        Task { await submit() }
                    }
                    .disabled(posting || (text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && mediaDataUrl.isEmpty))
                }
            }
        }
    }

    private func submit() async {
        guard let token = store.session?.token else { return }
        posting = true
        defer { posting = false }
        do {
            let st = try await APIClient.shared.postStatus(
                token: token,
                text: String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(280)),
                mediaDataUrl: mediaDataUrl
            )
            store.statuses.insert(st, at: 0)
            store.showToast("已发布动态")
            dismiss()
        } catch {
            store.showToast(error.localizedDescription)
        }
    }
}

private struct StatusViewerSheet: View {
    @EnvironmentObject private var store: ChatStore
    @Environment(\.dismiss) private var dismiss
    let item: StatusItem

    private var authorName: String {
        store.usersById[item.uid]?.displayName ?? "动态"
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            VStack(spacing: 16) {
                HStack(spacing: 10) {
                    AvatarView(name: authorName, seed: item.uid, size: 36)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(authorName)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white)
                        Text(TimeFormatters.sidebarTime(item.createdAt))
                            .font(.caption)
                            .foregroundStyle(.white.opacity(0.7))
                    }
                    Spacer()
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.headline)
                            .foregroundStyle(.white)
                            .padding(8)
                    }
                }
                .padding(.horizontal)
                .padding(.top, 12)

                Spacer()
                if let img = DataURLCodec.cachedImage(forKey: "status-\(item.id)", dataUrl: item.mediaDataUrl) {
                    Image(uiImage: img)
                        .resizable()
                        .scaledToFit()
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .padding(.horizontal)
                }
                if !item.text.isEmpty {
                    Text(item.text)
                        .font(.body)
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                }
                Spacer()
            }
        }
    }
}
