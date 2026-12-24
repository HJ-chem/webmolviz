// WebMolViz 的 Mac 外壳：窗口、菜单、文件、剪贴板。三维显示和解析都在 web/ 里，与网页版共用。
import AppKit
import WebKit

// 应用内的地址 mol://app/…：网页资源来自应用包，用户打开的文件凭一次性编号读取。不访问网络。
final class Assets: NSObject, WKURLSchemeHandler {
    private let root = Bundle.main.bundleURL.appendingPathComponent("Contents/Resources/web")
    private var files: [String: URL] = [:]

    // src 是这个文件在窗口里的编号，更新时网页靠它找到对应的结构
    func add(_ url: URL, name: String, src: String) -> [String: String] {
        let key = UUID().uuidString
        files[key] = url
        return ["name": name, "url": "mol://app/file/" + key, "src": src]
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let name = url.lastPathComponent
        let isFile = url.path.hasPrefix("/file/")
        let source = isFile ? files.removeValue(forKey: name) : root.appendingPathComponent(name)
        let type: String
        switch isFile ? "" : url.pathExtension {
        case "html": type = "text/html; charset=utf-8"
        case "js": type = "text/javascript; charset=utf-8"
        case "css": type = "text/css; charset=utf-8"
        default: type = "application/octet-stream"
        }
        var status = 200
        var data = Data()
        do {
            guard let source = source else { throw CocoaError(.fileNoSuchFile) }
            data = try Data(contentsOf: source, options: .mappedIfSafe)
        } catch {
            status = 404
        }
        let head = ["Content-Type": type, "Content-Length": String(data.count), "Cache-Control": "no-store"]
        guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: head) else { return }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

// WebKit 会强引用消息接收者；隔一层弱引用，窗口关掉后才能释放
final class Relay: NSObject, WKScriptMessageHandler {
    weak var target: Viewer?
    init(_ target: Viewer) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if let body = message.body as? [String: Any] { target?.receive(body) }
    }
}

// 网页视图；拖进来的文件由这里接手，才知道它在磁盘上的位置
final class DropWebView: WKWebView {
    var onDrop: (([URL]) -> Void)?

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let options: [NSPasteboard.ReadingOptionKey: Any] = [.urlReadingFileURLsOnly: true]
        let urls = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: options) as? [URL] ?? []
        guard !urls.isEmpty, let onDrop = onDrop else { return super.performDragOperation(sender) }
        super.draggingExited(sender) // 让网页收起“松开鼠标”的提示
        onDrop(urls)
        return true
    }
}

// 正在留意的磁盘文件
struct Watched {
    let url: URL
    var stamp: String      // 修改时间和大小
    var changed = false
    var busy = false       // 网页还在处理上一次更新
    var next = Date()      // 这个时间之前不再更新，大文件刷新得慢一些
}

// 一个窗口
final class Viewer: NSObject, NSWindowDelegate, WKNavigationDelegate {
    let window: NSWindow
    private var web: DropWebView!
    private unowned let app: AppDelegate
    private var pending: [URL]
    private var ready = false
    private var watched: [String: Watched] = [:]
    private var timer: Timer?
    private(set) var pristine = true // 还只显示着内置示例

    init(app: AppDelegate, files: [URL]) {
        self.app = app
        pending = files
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 800),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        super.init()
        if !files.isEmpty { pristine = false }
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(app.assets, forURLScheme: "mol")
        config.userContentController.add(Relay(self), name: "mol")
        config.preferences.setValue(true, forKey: "developerExtrasEnabled") // 右键“检查元素”，方便排查问题
        web = DropWebView(frame: window.contentLayoutRect, configuration: config)
        web.navigationDelegate = self
        web.onDrop = { [weak self] urls in self?.open(urls) }
        window.contentView = web
        window.makeFirstResponder(web)
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 640, height: 480)
        window.title = "WebMolViz"
        loadPage()
        timer = Timer.scheduledTimer(timeInterval: 1.5, target: self, selector: #selector(checkFiles), userInfo: nil, repeats: true)
    }

    private func loadPage() {
        ready = false
        watched = [:]
        if let url = URL(string: "mol://app/index.html") { web.load(URLRequest(url: url)) }
    }

    // 网页进程意外退出时重新载入
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { loadPage() }

    func windowWillClose(_ notification: Notification) {
        timer?.invalidate() // 计时器会强引用窗口
        web.configuration.userContentController.removeScriptMessageHandler(forName: "mol")
        app.closed(self)
    }

    // ---------- 发给网页 ----------
    private func js(_ function: String, _ args: [Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: args), let list = String(data: data, encoding: .utf8) else { return }
        web.evaluateJavaScript("\(function)(...\(list)); null", completionHandler: nil)
    }

    private func reply(_ id: Int, _ value: Any = NSNull(), error: String? = nil) {
        js("molReply", [id, error.map { $0 as Any } ?? NSNull(), value])
    }

    func command(_ name: String, key: String) { js("molCmd", [name, key]) }

    func open(_ urls: [URL]) {
        guard !urls.isEmpty else { return }
        pristine = false
        if app.selfTest == nil { for url in urls { NSDocumentController.shared.noteNewRecentDocumentURL(url) } }
        guard ready else { pending += urls; return }
        let plain = urls.filter { Converter.tool(for: $0) == nil }
        if !plain.isEmpty { js("molOpen", [plain.map { register($0) }]) }
        for url in urls where Converter.tool(for: url) != nil { convertAndOpen(url) }
    }

    private func register(_ url: URL) -> [String: String] {
        let src = UUID().uuidString
        watched[src] = Watched(url: url, stamp: Viewer.stamp(url))
        return app.assets.add(url, name: url.lastPathComponent, src: src)
    }

    // ---------- .chk 和 .gbw ----------
    private func convertAndOpen(_ url: URL) {
        js("molToast", ["正在转换 \(url.lastPathComponent)…", false])
        let stamp = Viewer.stamp(url)
        convert(url) { outcome in
            switch outcome {
            case .done(let file):
                let src = UUID().uuidString
                self.watched[src] = Watched(url: url, stamp: stamp)
                self.js("molOpen", [[self.app.assets.add(file, name: Converter.outputName(for: url), src: src)]])
            case .missing:
                self.askForTool(url)
            case .failed(let reason):
                self.js("molToast", ["\(url.lastPathComponent) 转换失败：\(reason)", true])
            }
        }
    }

    private func convert(_ url: URL, then finish: @escaping (Converter.Outcome) -> Void) {
        let custom = UserDefaults.standard.string(forKey: "tool-" + (Converter.tool(for: url) ?? ""))
        DispatchQueue.global(qos: .userInitiated).async {
            let outcome = Converter.run(url, custom: custom)
            DispatchQueue.main.async { finish(outcome) }
        }
    }

    private func askForTool(_ url: URL) {
        guard let tool = Converter.tool(for: url), window.attachedSheet == nil else { return }
        let alert = NSAlert()
        alert.messageText = app.text("没有找到 \(tool)", "\(tool) was not found")
        alert.informativeText = tool == "formchk"
            ? app.text("打开 .chk 需要 Gaussian 自带的 formchk。如果这台电脑上有，请指出它的位置；没有的话，请在计算用的服务器上运行 formchk，再打开得到的 .fchk。",
                       "Opening .chk needs formchk, which comes with Gaussian. If it is on this Mac, choose it; otherwise run formchk where the job ran and open the .fchk file.")
            : app.text("打开 .gbw 需要 ORCA 自带的 orca_2mkl。如果这台电脑上有，请指出它的位置；没有的话，请在计算用的服务器上运行 orca_2mkl 名称 -molden，再打开得到的 .molden.input。",
                       "Opening .gbw needs orca_2mkl, which comes with ORCA. If it is on this Mac, choose it; otherwise run orca_2mkl name -molden where the job ran and open the .molden.input file.")
        alert.addButton(withTitle: app.text("选择位置…", "Choose…"))
        alert.addButton(withTitle: app.text("取消", "Cancel"))
        alert.beginSheetModal(for: window) { result in
            guard result == .alertFirstButtonReturn else { return }
            DispatchQueue.main.async { // 等提示框收起
                let panel = self.app.openPanel()
                panel.allowsMultipleSelection = false
                panel.beginSheetModal(for: self.window) { result in
                    guard result == .OK, let choice = panel.urls.first else { return }
                    guard choice.lastPathComponent == tool else {
                        self.js("molToast", [self.app.text("请选择名为 \(tool) 的程序", "Choose the program named \(tool)"), true])
                        return
                    }
                    UserDefaults.standard.set(choice.path, forKey: "tool-" + tool)
                    self.convertAndOpen(url)
                }
            }
        }
    }

    // ---------- 自动刷新 ----------
    nonisolated static func stamp(_ url: URL) -> String {
        guard let a = try? FileManager.default.attributesOfItem(atPath: url.path) else { return "" }
        let time = (a[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
        let size = (a[.size] as? NSNumber)?.int64Value ?? 0
        return "\(time)/\(size)"
    }

    @objc private func checkFiles() {
        guard ready, app.autoRefresh, !watched.isEmpty else { return }
        let urls = watched.mapValues { $0.url }
        // 在后台查看，网络磁盘卡住时窗口不会跟着卡
        DispatchQueue.global(qos: .utility).async {
            let stamps = urls.mapValues { Viewer.stamp($0) }
            DispatchQueue.main.async { self.compare(stamps) }
        }
    }

    private func compare(_ stamps: [String: String]) {
        guard ready else { return }
        for (src, stamp) in stamps {
            guard var file = watched[src], !stamp.isEmpty else { continue } // 文件暂时不在，等它回来
            let moved = stamp != file.stamp
            if moved { file.stamp = stamp; file.changed = true }
            // 二进制文件等写完（连续两次没变）再转换
            let wait = moved && Converter.tool(for: file.url) != nil
            if file.changed, !file.busy, !wait, Date() >= file.next {
                file.changed = false
                file.busy = true
                watched[src] = file
                refresh(src, file.url)
            } else {
                watched[src] = file
            }
        }
    }

    private func refresh(_ src: String, _ url: URL) {
        guard Converter.tool(for: url) != nil else {
            js("molReload", [app.assets.add(url, name: url.lastPathComponent, src: src)])
            return
        }
        convert(url) { outcome in
            if case .done(let file) = outcome {
                self.js("molReload", [self.app.assets.add(file, name: Converter.outputName(for: url), src: src)])
            } else {
                self.refreshed(src, 0)
            }
        }
    }

    private func refreshed(_ src: String, _ milliseconds: Int) {
        watched[src]?.busy = false
        watched[src]?.next = Date().addingTimeInterval(max(1, Double(milliseconds) / 200)) // 最多占用五分之一的时间
    }

    // ---------- 网页发来 ----------
    func receive(_ body: [String: Any]) {
        guard let op = body["op"] as? String, let id = body["id"] as? Int else { return }
        let text = body["text"] as? String ?? ""
        switch op {
        case "ready":
            ready = true
            let files = pending
            pending = []
            reply(id, files.filter { Converter.tool(for: $0) == nil }.map { register($0) })
            if app.selfTest == nil { for url in files { NSDocumentController.shared.noteNewRecentDocumentURL(url) } }
            // 网页收到回复后先建好页面，再送需要转换的文件
            for url in files where Converter.tool(for: url) != nil { convertAndOpen(url) }
            if app.selfTest != nil { app.say("      页面已载入"); js("molSelfTest", []) }
        case "open":
            reply(id)
            guard window.attachedSheet == nil else { return }
            let panel = app.openPanel()
            panel.beginSheetModal(for: window) { result in
                if result == .OK { self.open(panel.urls) }
            }
        case "save":
            save(id, name: body["name"] as? String ?? "molecule", data: Data(base64Encoded: body["data"] as? String ?? ""))
        case "copyText":
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(text, forType: .string)
            reply(id)
        case "copyImage":
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setData(Data(base64Encoded: body["data"] as? String ?? ""), forType: .png)
            reply(id)
        case "title":
            window.title = text
            if body["sample"] as? Bool != true { pristine = false }
            reply(id)
        case "lang":
            app.setLanguage(body["lang"] as? String ?? "zh")
            reply(id)
        case "log":
            FileHandle.standardError.write(Data(("网页: " + text + "\n").utf8))
            reply(id)
        case "reloaded":
            refreshed(body["src"] as? String ?? "", body["ms"] as? Int ?? 0)
            reply(id)
        case "touch": // 自检：给测试文件追加一帧，看画面会不会跟上
            app.appendTestFrame()
            reply(id)
        case "selftest":
            app.finishSelfTest(ok: body["ok"] as? Bool ?? false, lines: body["lines"] as? [String] ?? [],
                               image: Data(base64Encoded: body["data"] as? String ?? ""))
        default:
            reply(id, error: "unknown: " + op)
        }
    }

    private func save(_ id: Int, name: String, data: Data?) {
        guard let data = data else { return reply(id, error: "no data") }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        panel.beginSheetModal(for: window) { result in
            guard result == .OK, let url = panel.url else { return self.reply(id, "cancelled") }
            do {
                try data.write(to: url, options: .atomic)
                self.reply(id, "saved")
            } catch {
                self.reply(id, error: error.localizedDescription)
            }
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate, NSMenuItemValidation {
    let assets = Assets()
    let selfTest = ProcessInfo.processInfo.environment["MOL_SELFTEST"] // 出图路径；只有 build.sh 会设
    private(set) var autoRefresh = UserDefaults.standard.object(forKey: "autoRefresh") as? Bool ?? true
    private let testFile = FileManager.default.temporaryDirectory.appendingPathComponent("molviewer-selftest.xyz")
    private var viewers: [Viewer] = []
    private var language = UserDefaults.standard.string(forKey: "language") ?? "zh"
    private let recentMenu = NSMenu()

    func text(_ zh: String, _ en: String) -> String { language == "en" ? en : zh }

    // ---------- 启动与窗口 ----------
    func applicationWillFinishLaunching(_ notification: Notification) {
        recentMenu.delegate = self
        buildMenu()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        if selfTest != nil {
            say("      程序已启动")
            try? FileManager.default.removeItem(at: testFile)
            try? FileManager.default.copyItem(at: Bundle.main.bundleURL.appendingPathComponent("Contents/Resources/caffeine.xyz"), to: testFile)
            newWindow([testFile])
            DispatchQueue.main.asyncAfter(deadline: .now() + 60) {
                self.say("FAIL  60 秒内没有完成")
                exit(2)
            }
        } else if viewers.isEmpty {
            newWindow([])
        }
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if viewers.isEmpty { newWindow([]) }
        return true
    }

    // 访达双击、“打开方式”、拖到程序坞图标、最近使用，都走这里
    func application(_ application: NSApplication, open urls: [URL]) { openFiles(urls) }

    private func openFiles(_ urls: [URL]) {
        let files = urls.filter { $0.isFileURL }
        guard !files.isEmpty else { return }
        if let viewer = front ?? viewers.last, viewer.pristine {
            viewer.open(files)
            viewer.window.makeKeyAndOrderFront(nil)
        } else {
            newWindow(files)
        }
    }

    private var front: Viewer? {
        viewers.first { $0.window == NSApp.keyWindow } ?? viewers.first { $0.window == NSApp.mainWindow }
    }

    private func newWindow(_ files: [URL]) {
        let last = front ?? viewers.last
        let viewer = Viewer(app: self, files: files)
        if let last = last {
            viewer.window.setFrame(last.window.frame.offsetBy(dx: 26, dy: -26), display: false)
        } else {
            viewer.window.center()
            viewer.window.setFrameUsingName("viewer")
        }
        viewer.window.setFrameAutosaveName("viewer") // 只有第一个窗口会占用这个名字
        viewers.append(viewer)
        viewer.window.makeKeyAndOrderFront(nil)
    }

    func closed(_ viewer: Viewer) {
        // 等关闭过程走完再释放
        DispatchQueue.main.async { self.viewers.removeAll { $0 === viewer } }
    }

    func openPanel() -> NSOpenPanel {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = true
        panel.canChooseDirectories = false
        return panel
    }

    // ---------- 菜单 ----------
    func setLanguage(_ code: String) {
        guard code != language else { return }
        language = code
        UserDefaults.standard.set(code, forKey: "language")
        buildMenu()
    }

    @objc func newDocument(_ sender: Any?) { newWindow([]) }

    @objc func webCommand(_ sender: NSMenuItem) {
        guard let name = sender.representedObject as? String else { return }
        if let viewer = front {
            viewer.command(name, key: sender.keyEquivalent)
        } else if name == "open" {
            let panel = openPanel()
            if panel.runModal() == .OK { openFiles(panel.urls) }
        }
    }

    @objc func toggleRefresh(_ sender: Any?) {
        autoRefresh.toggle()
        UserDefaults.standard.set(autoRefresh, forKey: "autoRefresh")
    }

    @objc func openRecent(_ sender: NSMenuItem) {
        if let url = sender.representedObject as? URL { openFiles([url]) }
    }

    @objc func clearRecent(_ sender: Any?) { NSDocumentController.shared.clearRecentDocuments(nil) }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if item.action == #selector(webCommand(_:)) { return front != nil || item.representedObject as? String == "open" }
        if item.action == #selector(toggleRefresh(_:)) { item.state = autoRefresh ? .on : .off }
        return true
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let urls = NSDocumentController.shared.recentDocumentURLs
        for url in urls {
            let item = menu.addItem(withTitle: url.lastPathComponent, action: #selector(openRecent(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = url
            item.toolTip = url.path
        }
        if !urls.isEmpty { menu.addItem(.separator()) }
        let clear = menu.addItem(withTitle: text("清除菜单", "Clear Menu"), action: urls.isEmpty ? nil : #selector(clearRecent(_:)), keyEquivalent: "")
        clear.target = self
    }

    private func buildMenu() {
        let main = NSMenu()

        func add(_ title: String, _ build: (NSMenu) -> Void) {
            let menu = NSMenu(title: title)
            let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            item.submenu = menu
            main.addItem(item)
            build(menu)
        }
        func web(_ menu: NSMenu, _ title: String, _ name: String, _ key: String = "") {
            let item = menu.addItem(withTitle: title, action: #selector(webCommand(_:)), keyEquivalent: key)
            item.target = self
            item.representedObject = name
        }

        let appName = "WebMolViz"
        add(appName) { m in
            m.addItem(withTitle: text("关于", "About ") + appName, action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: text("隐藏", "Hide ") + appName, action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
            let others = m.addItem(withTitle: text("隐藏其他", "Hide Others"), action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
            others.keyEquivalentModifierMask = [.command, .option]
            m.addItem(withTitle: text("全部显示", "Show All"), action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
            m.addItem(.separator())
            m.addItem(withTitle: text("退出", "Quit ") + appName, action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        }
        add(text("文件", "File")) { m in
            let new = m.addItem(withTitle: text("新窗口", "New Window"), action: #selector(newDocument(_:)), keyEquivalent: "n")
            new.target = self
            web(m, text("打开…", "Open…"), "open", "o")
            let recent = m.addItem(withTitle: text("最近使用", "Open Recent"), action: nil, keyEquivalent: "")
            recentMenu.supermenu?.items.first { $0.submenu === recentMenu }?.submenu = nil // 换语言时先从旧菜单取下
            recent.submenu = recentMenu
            m.addItem(.separator())
            web(m, text("存透明 PNG…", "Save Transparent PNG…"), "png", "s")
            web(m, text("导出…", "Export…"), "tab-out", "e")
            m.addItem(.separator())
            m.addItem(withTitle: text("关闭窗口", "Close Window"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        }
        add(text("编辑", "Edit")) { m in
            web(m, text("撤销", "Undo"), "undo", "z")
            m.addItem(.separator())
            m.addItem(withTitle: text("剪切", "Cut"), action: #selector(NSText.cut(_:)), keyEquivalent: "x")
            m.addItem(withTitle: text("拷贝", "Copy"), action: #selector(NSText.copy(_:)), keyEquivalent: "c")
            m.addItem(withTitle: text("粘贴", "Paste"), action: #selector(NSText.paste(_:)), keyEquivalent: "v")
            m.addItem(withTitle: text("全选", "Select All"), action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
            m.addItem(.separator())
            web(m, text("连键 / 断键", "Add / Remove Bond"), "bond", "b")
        }
        add(text("显示", "View")) { m in
            web(m, text("样式", "Style"), "tab-style", "1")
            web(m, text("轨道", "Orbitals"), "tab-orb", "2")
            web(m, text("动画", "Motion"), "tab-anim", "3")
            web(m, text("原子", "Atoms"), "tab-atoms", "4")
            m.addItem(.separator())
            web(m, text("沿 x 轴看", "View Along x"), "x")
            web(m, text("沿 y 轴看", "View Along y"), "y")
            web(m, text("沿 z 轴看", "View Along z"), "z")
            web(m, text("适合窗口", "Fit to Window"), "fit", "0")
            m.addItem(.separator())
            let refresh = m.addItem(withTitle: text("文件更新时自动刷新", "Refresh When File Changes"), action: #selector(toggleRefresh(_:)), keyEquivalent: "")
            refresh.target = self
            m.addItem(.separator())
            let full = m.addItem(withTitle: text("进入或退出全屏幕", "Toggle Full Screen"), action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
            full.keyEquivalentModifierMask = [.command, .control]
        }
        add(text("窗口", "Window")) { m in
            m.addItem(withTitle: text("最小化", "Minimize"), action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
            m.addItem(withTitle: text("缩放", "Zoom"), action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
            NSApp.windowsMenu = m
        }
        NSApp.mainMenu = main
    }

    // ---------- 编译后的自检 ----------
    // 直接写出，不经过缓冲；程序中途被终止时也能看到走到了哪一步
    func say(_ line: String) { FileHandle.standardOutput.write(Data((line + "\n").utf8)) }

    func appendTestFrame() {
        guard let text = try? String(contentsOf: testFile, encoding: .utf8) else { return }
        try? (text + text).write(to: testFile, atomically: true, encoding: .utf8)
    }

    func finishSelfTest(ok: Bool, lines: [String], image: Data?) {
        try? FileManager.default.removeItem(at: testFile)
        say(lines.joined(separator: "\n"))
        if let path = selfTest, let image = image, !image.isEmpty { try? image.write(to: URL(fileURLWithPath: path)) }
        exit(ok ? 0 : 1)
    }
}

@main
enum Launch {
    @MainActor static let delegate = AppDelegate() // NSApplication 只弱引用它，这里留住

    @MainActor static func main() {
        let app = NSApplication.shared
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
    }
}
