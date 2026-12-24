// 把 Gaussian 的 .chk 和 ORCA 的 .gbw 转成能读的文本，用的是本机装好的 formchk / orca_2mkl。
import Foundation

enum Converter {
    enum Outcome {
        case done(URL)
        case missing            // 没找到转换程序
        case failed(String)
    }

    static func tool(for url: URL) -> String? {
        switch url.pathExtension.lowercased() {
        case "chk": return "formchk"
        case "gbw": return "orca_2mkl"
        default: return nil
        }
    }

    // 转换后显示的文件名，解析器按后缀识别格式
    static func outputName(for url: URL) -> String {
        url.deletingPathExtension().lastPathComponent + (tool(for: url) == "formchk" ? ".fchk" : ".molden")
    }

    // 在后台线程调用。先用用户指定的位置，再按登录终端的设置找，最后看常见安装目录
    static func run(_ url: URL, custom: String?, timeout: Double = 180) -> Outcome {
        guard let tool = tool(for: url) else { return .failed("") }
        let files = FileManager.default
        let dir = files.temporaryDirectory.appendingPathComponent("molviewer-" + UUID().uuidString)
        defer { try? files.removeItem(at: dir) }
        let ext = url.pathExtension.lowercased()
        do {
            // 复制一份再转：避开路径里的空格和中文，也不碰原文件
            try files.createDirectory(at: dir, withIntermediateDirectories: true)
            try files.copyItem(at: url, to: dir.appendingPathComponent("job." + ext))
        } catch {
            return .failed(error.localizedDescription)
        }
        let arguments = tool == "formchk" ? "job.chk job.fchk" : "job -molden"
        let result = dir.appendingPathComponent(tool == "formchk" ? "job.fchk" : "job.molden.input")

        var programs: [String?] = []
        if let custom = custom, files.isExecutableFile(atPath: custom) { programs.append(custom) }
        programs.append(nil)
        programs += search(tool).map { Optional($0) }
        var log = ""
        for program in programs {
            // $1 是程序的完整路径；为空时交给终端环境自己找（包括别名）
            let command = program == nil ? "\(tool) \(arguments)" : "\"$1\" \(arguments)"
            let (code, output) = shell(command, program ?? "", in: dir, timeout: timeout)
            if let size = (try? files.attributesOfItem(atPath: result.path))?[.size] as? Int, size > 0, code == 0 {
                let keep = files.temporaryDirectory.appendingPathComponent(UUID().uuidString + "-" + outputName(for: url))
                do { try files.moveItem(at: result, to: keep) } catch { return .failed(error.localizedDescription) }
                return .done(keep)
            }
            if code == 127 { continue } // 没有这个命令
            log = code == -1 ? "超过 \(Int(timeout)) 秒没有完成" : output
            return .failed(log.isEmpty ? "\(tool) 退出码 \(code)" : log)
        }
        return .missing
    }

    // 常见安装位置：/Applications/orca_6_0_1/orca_2mkl、~/g16/formchk 之类，最多往下看两层
    static func search(_ tool: String, roots: [String]? = nil) -> [String] {
        let files = FileManager.default
        let home = files.homeDirectoryForCurrentUser.path
        let prefixes = tool == "formchk" ? ["g16", "g09", "gaussian", "gv"] : ["orca"]
        var found: [String] = []
        for root in roots ?? ["/Applications", home + "/Applications", home, home + "/Library", "/opt", "/usr/local", home + "/opt"] {
            let names = ((try? files.contentsOfDirectory(atPath: root)) ?? []).sorted().reversed()
            for name in names where prefixes.contains(where: { name.lowercased().hasPrefix($0) }) {
                let base = root + "/" + name
                let inner = ((try? files.contentsOfDirectory(atPath: base)) ?? []).map { base + "/" + $0 }
                for folder in [base] + inner {
                    let path = folder + "/" + tool
                    var isDirectory: ObjCBool = false
                    if files.fileExists(atPath: path, isDirectory: &isDirectory), !isDirectory.boolValue, files.isExecutableFile(atPath: path) { found.append(path) }
                }
            }
        }
        return found
    }

    // 用登录终端运行，这样 .zprofile / .zshrc 里给 Gaussian、ORCA 设的环境都在
    private static func shell(_ command: String, _ program: String, in dir: URL, timeout: Double) -> (Int, String) {
        let user = ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh"
        let known = ["zsh", "bash"].contains((user as NSString).lastPathComponent) && FileManager.default.isExecutableFile(atPath: user)
        let process = Process()
        process.executableURL = URL(fileURLWithPath: known ? user : "/bin/zsh")
        // 有些 .zshrc 会切换目录，所以在命令里再回来
        process.arguments = ["-lic", "cd \"$2\" && { \(command); } >job.log 2>&1", "molviewer", program, dir.path]
        process.currentDirectoryURL = dir
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        let finished = DispatchSemaphore(value: 0)
        process.terminationHandler = { _ in finished.signal() }
        do { try process.run() } catch { return (126, error.localizedDescription) }
        if finished.wait(timeout: .now() + timeout) == .timedOut {
            process.terminate()
            if finished.wait(timeout: .now() + 2) == .timedOut { kill(process.processIdentifier, SIGKILL) }
            return (-1, "")
        }
        let log = (try? Data(contentsOf: dir.appendingPathComponent("job.log"))).map { String(decoding: $0, as: UTF8.self) } ?? ""
        let tail = log.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.suffix(3).joined(separator: " ")
        return (Int(process.terminationStatus), String(tail.suffix(300)))
    }
}
