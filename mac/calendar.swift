// The only part of Aether that touches the Mac's calendars. It answers in JSON.
//   calendar ask | list FROM TO | add JSON | change JSON | remove JSON
// Times are milliseconds, "2026-01-31 13:00" on this Mac's clock, or a day such as "2026-01-31" for all-day events.
import EventKit
import Foundation

let store = EKEventStore(), args = CommandLine.arguments
func answer(_ x: [String: Any]) -> Never {
  let data = try! JSONSerialization.data(withJSONObject: x)
  FileHandle.standardOutput.write(data)
  exit(x["error"] == nil ? 0 : 1)
}
func fail(_ why: String) -> Never { answer(["error": why]) }

let days = DateFormatter(), times = DateFormatter()
for f in [days, times] { f.locale = Locale(identifier: "en_US_POSIX") }
days.dateFormat = "yyyy-MM-dd"
times.dateFormat = "yyyy-MM-dd HH:mm"
func moment(_ x: Any?) -> Date? {
  if let n = x as? NSNumber { return Date(timeIntervalSince1970: n.doubleValue / 1000) }
  guard let s = x as? String else { return nil }
  if let n = Double(s) { return Date(timeIntervalSince1970: n / 1000) }
  return times.date(from: String(s.replacingOccurrences(of: "T", with: " ").prefix(16))) ?? days.date(from: s)
}
let ms = { (d: Date) in Int((d.timeIntervalSince1970 * 1000).rounded()) }

// 3 is full access (macOS 14 and later) or access (before).
func allowed() -> Bool { EKEventStore.authorizationStatus(for: .event).rawValue == 3 }
func ask() {
  let wait = DispatchSemaphore(value: 0)
  if #available(macOS 14.0, *) { store.requestFullAccessToEvents { _, _ in wait.signal() } } else { store.requestAccess(to: .event) { _, _ in wait.signal() } }
  wait.wait()
}

func plain(_ e: EKEvent) -> [String: Any] {
  let start: Any, end: Any
  if e.isAllDay {
    // The end is the last second of the last day. Aether counts to the day after.
    let last = Calendar.current.startOfDay(for: max(e.startDate, e.endDate.addingTimeInterval(-1)))
    start = days.string(from: e.startDate)
    end = days.string(from: Calendar.current.date(byAdding: .day, value: 1, to: last)!)
  } else { start = ms(e.startDate); end = ms(e.endDate) }
  return ["id": e.eventIdentifier ?? "", "cal": e.calendar.calendarIdentifier, "title": e.title ?? "Busy", "start": start, "end": end, "allDay": e.isAllDay,
          "place": e.location ?? "", "notes": String((e.notes ?? "").prefix(5000)), "url": ["http", "https"].contains(e.url?.scheme ?? "") ? e.url!.absoluteString : "", "repeats": e.hasRecurrenceRules || e.isDetached]
}
func find(_ x: [String: Any]) -> EKEvent {
  guard let id = x["id"] as? String, let at = moment(x["at"]) else { fail("Say which event: id and at.") }
  // A repeating event has one id for all its days, so the start tells which one is meant.
  let near = store.events(matching: store.predicateForEvents(withStart: at.addingTimeInterval(-86400), end: at.addingTimeInterval(86400), calendars: nil))
  guard let e = near.first(where: { $0.eventIdentifier == id && abs($0.startDate.timeIntervalSince(at)) < 60 }) else { fail("That event is no longer in the calendar.") }
  return e
}
func fill(_ e: EKEvent, _ x: [String: Any]) {
  if let t = x["title"] as? String { e.title = t }
  if let t = x["place"] as? String { e.location = t }
  if let t = x["notes"] as? String { e.notes = t }
  if x["start"] != nil {
    guard let a = moment(x["start"]), let b = moment(x["end"]), b >= a else { fail("The start or the end is not right.") }
    e.isAllDay = x["allDay"] as? Bool ?? false
    e.startDate = a
    e.endDate = e.isAllDay ? max(a, b.addingTimeInterval(-1)) : b
  }
  if let id = x["calendar"] as? String, !id.isEmpty {
    guard let c = store.calendar(withIdentifier: id) else { fail("That calendar does not exist.") }
    e.calendar = c
  }
  if e.calendar == nil { e.calendar = store.defaultCalendarForNewEvents }
  guard let c = e.calendar else { fail("There is no calendar on this Mac to write to.") }
  if !c.allowsContentModifications { fail("The calendar \(c.title) cannot be changed from here.") }
}

guard args.count > 1 else { fail("Say what to do: ask, list, add, change or remove.") }
if args[1] == "ask" {
  if !allowed() { ask() }
  answer(["state": allowed() ? "on" : "off"])
}
if !allowed() { fail("Aether may not read this Mac's calendar. Allow full access in System Settings, Privacy & Security, Calendars.") }

if args[1] == "list" {
  guard args.count > 3, let from = moment(args[2]), let to = moment(args[3]), to > from else { fail("Say from when to when.") }
  store.refreshSourcesIfNecessary()
  let calendars = store.calendars(for: .event).map { c -> [String: Any] in
    return ["id": c.calendarIdentifier, "name": c.title, "from": c.source.title, "color": hex(c.cgColor), "edit": c.allowsContentModifications]
  }
  let events = store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: nil)).filter { $0.status != .canceled }.map(plain)
  answer(["calendars": calendars, "events": events])
}
guard args.count > 2, let x = (try? JSONSerialization.jsonObject(with: Data(args[2].utf8))) as? [String: Any] else { fail("The event must be JSON.") }
do {
  switch args[1] {
  case "add":
    let e = EKEvent(eventStore: store)
    guard x["title"] is String, x["start"] != nil else { fail("An event needs a title, a start and an end.") }
    fill(e, x)
    try store.save(e, span: .thisEvent, commit: true)
    answer(plain(e))
  case "change":
    let e = find(x)
    fill(e, x)
    try store.save(e, span: .thisEvent, commit: true)
    answer(plain(e))
  case "remove":
    try store.remove(find(x), span: .thisEvent, commit: true)
    answer(["ok": true])
  default: fail("Say what to do: ask, list, add, change or remove.")
  }
} catch { fail(error.localizedDescription) }

func hex(_ c: CGColor?) -> String {
  guard let c = c?.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil), let p = c.components, p.count >= 3 else { return "#f0b48f" }
  return String(format: "#%02x%02x%02x", Int(p[0] * 255), Int(p[1] * 255), Int(p[2] * 255))
}
