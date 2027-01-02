import SwiftUI

struct JoinView: View {
    @EnvironmentObject private var store: ChatStore
    @State private var displayName = ""
    @State private var handle = ""
    @State private var serverOrigin = ServerConfig.currentOrigin
    @State private var showServerConfig = ServerConfig.currentOrigin.isEmpty
    @State private var testingServer = false
    @State private var serverStatus: String?
    @State private var showPrivacy = false

    private var canSubmit: Bool {
        !displayName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !store.joinBusy
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 14) {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .fill(Color.accentColor)
                            .frame(width: 56, height: 56)
                            .overlay(
                                Image(systemName: "bubble.left.and.bubble.right.fill")
                                    .font(.system(size: 24))
                                    .foregroundStyle(.white)
                            )
                        VStack(alignment: .leading, spacing: 4) {
                            Text("聊天")
                                .font(.title2.weight(.bold))
                            Text("输入昵称即可开始对话")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 6)
                }

                Section {
                    TextField("昵称（例如：小林）", text: $displayName)
                        .textContentType(.nickname)
                    TextField("用户名（可选，用于 @ 查找）", text: $handle)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }

                if let error = store.joinError, !error.isEmpty {
                    Section {
                        Text(error)
                            .font(.footnote)
                            .foregroundStyle(.red)
                    }
                }

                Section {
                    Button {
                        ServerConfig.saveOrigin(serverOrigin)
                        let cleanName = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
                        let cleanHandle = handle.trimmingCharacters(in: .whitespacesAndNewlines)
                            .replacingOccurrences(of: "@", with: "")
                            .lowercased()
                        Task {
                            await store.join(displayName: cleanName, handle: cleanHandle)
                        }
                    } label: {
                        HStack {
                            Spacer()
                            if store.joinBusy {
                                ProgressView()
                                    .tint(.white)
                            } else {
                                Text("进入聊天")
                                    .fontWeight(.semibold)
                            }
                            Spacer()
                        }
                        .padding(.vertical, 4)
                    }
                    .buttonStyle(.borderedProminent)
                    .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
                    .listRowBackground(Color.clear)
                    .disabled(!canSubmit)
                }

                Section {
                    DisclosureGroup("服务器连接设置", isExpanded: $showServerConfig) {
                        TextField("https://your-server.example", text: $serverOrigin)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()

                        Button {
                            testConnection()
                        } label: {
                            HStack {
                                Text(testingServer ? "正在测试…" : "测试连接")
                                Spacer()
                                if let serverStatus {
                                    Text(serverStatus)
                                        .font(.caption)
                                        .foregroundStyle(serverStatus == "连接正常" ? .green : .red)
                                }
                            }
                        }
                        .disabled(testingServer)
                    }
                } footer: {
                    Text("连接到自部署或 Cloud Run 的聊天服务地址（生产环境须使用 HTTPS）。")
                }

                Section {
                    Button("隐私政策") {
                        showPrivacy = true
                    }
                    .frame(maxWidth: .infinity, alignment: .center)
                    .foregroundStyle(.secondary)
                    .font(.footnote)
                }
                .listRowBackground(Color.clear)
            }
            .navigationTitle("")
            .navigationBarHidden(true)
            .sheet(isPresented: $showPrivacy) {
                PrivacyPolicyView()
            }
        }
    }

    private func testConnection() {
        ServerConfig.saveOrigin(serverOrigin)
        testingServer = true
        serverStatus = nil
        Task {
            defer { testingServer = false }
            do {
                let ok = try await APIClient.shared.checkHealth()
                serverStatus = ok ? "连接正常" : "响应异常"
            } catch {
                serverStatus = "无法连接"
            }
        }
    }
}
