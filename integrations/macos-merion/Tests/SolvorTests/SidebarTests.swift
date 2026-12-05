// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import AppKit
import SwiftUI
import XCTest
@testable import Solvor

private final class Selection: ObservableObject { @Published var pane: Pane? = .approvals }

private struct Sidebar: View {
    @ObservedObject var selection: Selection
    var body: some View {
        List(selection: $selection.pane) { PaneRows(approvals: 0) }.listStyle(.sidebar)
    }
}

@MainActor final class SidebarTests: XCTestCase {
    func testTheSidebarShowsTheSelectedPaneAndFollowsARowClick() throws {
        let selection = Selection()
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 240, height: 320), styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: Sidebar(selection: selection))
        window.orderFront(nil)
        defer { window.close() }
        settle()
        let table = try XCTUnwrap(find(window.contentView), "the sidebar is backed by a table")
        XCTAssertEqual(table.selectedRow, 1, "the current pane is highlighted")
        table.selectRowIndexes([5], byExtendingSelection: false)
        settle()
        XCTAssertEqual(selection.pane, .folders)
    }

    private func settle() { RunLoop.main.run(until: Date().addingTimeInterval(1)) }

    private func find(_ view: NSView?) -> NSTableView? {
        guard let view else { return nil }
        if let t = view as? NSTableView { return t }
        return view.subviews.lazy.compactMap { self.find($0) }.first
    }
}
