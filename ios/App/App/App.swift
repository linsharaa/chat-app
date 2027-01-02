import SwiftUI

@main
struct ChatApp: App {
    @StateObject private var store = ChatStore()

    var body: some Scene {
        WindowGroup {
            ZStack(alignment: .bottom) {
                Group {
                    if store.session != nil && store.profile != nil {
                        MainTabView()
                    } else if store.isLoadingSession {
                        VStack(spacing: 12) {
                            ProgressView()
                            Text("正在连接…")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(Color(.systemGroupedBackground))
                    } else {
                        JoinView()
                    }
                }

                if let toast = store.toastMessage {
                    Text(toast)
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 9)
                        .background(Color.black.opacity(0.82), in: Capsule())
                        .padding(.bottom, 76)
                        .transition(.opacity)
                        .allowsHitTesting(false)
                }
            }
            .animation(.easeInOut(duration: 0.2), value: store.toastMessage)
            .environmentObject(store)
            .preferredColorScheme(store.preferredColorScheme)
            .onOpenURL { url in
                store.handleInviteURL(url)
            }
        }
    }
}
