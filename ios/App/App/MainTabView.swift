import SwiftUI

struct MainTabView: View {
    @EnvironmentObject private var store: ChatStore

    var body: some View {
        TabView(selection: $store.selectedTab) {
            ChatsTabView()
                .tabItem {
                    Label("聊天", systemImage: "message")
                }
                .badge(store.totalUnreadCount)
                .tag(0)

            ContactsTabView()
                .tabItem {
                    Label("通讯录", systemImage: "person.2")
                }
                .tag(1)

            MomentsTabView()
                .tabItem {
                    Label("动态", systemImage: "safari")
                }
                .tag(2)

            SettingsTabView()
                .tabItem {
                    Label("我", systemImage: "person.crop.circle")
                }
                .tag(3)
        }
    }
}
