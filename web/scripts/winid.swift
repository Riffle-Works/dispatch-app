// winid <pid>: prints the window server id of pid's first on-screen normal window, or exits 1.
import CoreGraphics
import Foundation
let pid = Int(CommandLine.arguments[1])!
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for w in list where (w[kCGWindowOwnerPID as String] as? Int) == pid && (w[kCGWindowLayer as String] as? Int) == 0 {
  let b = w[kCGWindowBounds as String] as! [String: Any]
  if (b["Height"] as! Double) > 100 { print(w[kCGWindowNumber as String] as! Int); exit(0) }
}
exit(1)
