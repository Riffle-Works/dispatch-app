// Prints the CGWindowID of the first on-screen window owned by a pid, for `screencapture -l`.
import CoreGraphics
import Foundation

let pid = Int32(CommandLine.arguments[1])!
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for w in list where (w[kCGWindowOwnerPID as String] as? Int32) == pid {
    if let id = w[kCGWindowNumber as String] as? Int, (w[kCGWindowLayer as String] as? Int) == 0 {
        let b = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
        print(id, b["Width"] ?? 0, b["Height"] ?? 0)
        exit(0)
    }
}
exit(1)
