using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class StopGuard {
  [StructLayout(LayoutKind.Sequential)] struct MouseEvent { public Point At; public int Data; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] struct KeyEvent { public int Key, Scan; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] struct Edges { public int Left, Top, Right, Bottom; }
  delegate IntPtr Hook(int code, IntPtr message, IntPtr data);
  delegate bool EachWindow(IntPtr window, IntPtr data);

  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int kind, Hook hook, IntPtr module, uint thread);
  [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint process);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref int size);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Point point);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool EnumWindows(EachWindow each, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EachWindow each, IntPtr data);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Edges edges);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint which);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint which);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wide, IntPtr data, uint flags, uint within, out IntPtr answer);

  const int KeyboardHook = 13, MouseHook = 14;
  const int Moved = 0x200, WheelTurned = 0x20A, SideWheelTurned = 0x20E;
  const uint InjectedMouse = 1, InjectedKey = 0x10, KeyReleased = 0x80;
  const int Escape = 0x1B, WindowsKey = 0x5B, UnassignedKey = 0xE8;
  static readonly int[] UpOrDown = { 0x201, 0x202, 0x204, 0x205, 0x207, 0x208, 0x20B, 0x20C };
  static readonly Dictionary<int, int> ButtonOfKey = new Dictionary<int, int> { { 1, 0 }, { 2, 2 }, { 4, 1 }, { 5, 3 }, { 6, 4 } };
  static readonly HashSet<string> ShellWindows = new HashSet<string> { "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow" };

  const uint TopWindow = 2, Owner = 4;
  const string ChromiumPage = "Chrome_RenderWidgetHostHWND";
  const double PageShapeMayDiffer = 0.02;

  const int QuietForMs = 500, WaitsForQuietMs = 3000, ArrivesWithinMs = 500, ReleasesWithinMs = 2000, StaysWithinMs = 3000, EndsWithinMs = 1000, FrameMs = 16;

  static readonly object Gate = new object();
  static readonly HashSet<string> OpenCalls = new HashSet<string>();
  static readonly HashSet<int> HeldByPerson = new HashSet<int>();
  static readonly HashSet<int> Swallowed = new HashSet<int>();
  static readonly Dictionary<int, Point> PressedAt = new Dictionary<int, Point>();
  static readonly Stopwatch SincePerson = Stopwatch.StartNew();
  static readonly ManualResetEvent Stopped = new ManualResetEvent(false);
  static readonly ManualResetEvent StopIsTold = new ManualResetEvent(false);
  static readonly AutoResetEvent Arrived = new AutoResetEvent(false);
  static Rectangle bar;
  static string stoppedBy;
  static bool usesRealInput, isPointerWhereBotLeftIt, blocksSentInput, hasPersonPickedWindow, hasKeptBotOut;

  static readonly Semaphore DeskIsFree = new Semaphore(1, 1);
  static string callAtDesk;
  static readonly object GivingBack = new object();
  static Desk before;
  static IntPtr frontBotLeft;

  static readonly Hook OnKey = KeyHook, OnMouse = PointerHook;
  static SynchronizationContext hooksThread;
  static IntPtr keyHook, mouseHook;
  static string[] programs;
  static string app;

  class Desk {
    public Point Pointer;
    public IntPtr Front = GetForegroundWindow();
    public HashSet<IntPtr> Windows = new HashSet<IntPtr>(VisibleWindows());
    public Desk() { GetCursorPos(out Pointer); }
  }

  static void Say(string news) {
    lock (Console.Out) {
      Console.Out.Write(news + "\n");
      Console.Out.Flush();
    }
  }

  static void Stop(string by) {
    if (stoppedBy != null) return;
    stoppedBy = by;
    blocksSentInput = true;
    Stopped.Set();
  }

  static string ProgramOf(uint process) {
    IntPtr handle = OpenProcess(0x1000, false, process);
    if (handle == IntPtr.Zero) return null;
    try {
      StringBuilder path = new StringBuilder(32768);
      int size = path.Capacity;
      return QueryFullProcessImageName(handle, 0, path, ref size) ? path.ToString() : null;
    } finally { CloseHandle(handle); }
  }
  static bool Runs(uint process, string program) { return string.Equals(ProgramOf(process), program, StringComparison.OrdinalIgnoreCase); }
  static bool IsOfTheApp(string target) {
    long number = long.Parse(target.Substring(2));
    return Runs(target[0] == 'w' ? ProcessOf(new IntPtr(number)) : (uint)number, app);
  }
  static bool KeepsBotOut(IntPtr window) {
    bool keepsOut = usesRealInput && Runs(ProcessOf(window), app);
    hasKeptBotOut |= keepsOut;
    return keepsOut;
  }
  static bool OpensTheShell(int key) { return key == WindowsKey || (IsDown(WindowsKey) && key >= 'A' && key <= 'Z'); }

  static bool IsSwallowed(KeyEvent input) {
    if (input.Extra == SentInput.FromStopGuard) {
      if (input.Key == UnassignedKey) Arrived.Set();
      return input.Key == UnassignedKey;
    }
    bool isUp = (input.Flags & KeyReleased) != 0;
    if ((input.Flags & InjectedKey) != 0 && input.Extra != SentInput.FromPerson) return !isUp && (blocksSentInput || (!OpensTheShell(input.Key) && KeepsBotOut(GetForegroundWindow())));
    SincePerson.Restart();
    if (isUp) {
      HeldByPerson.Remove(input.Key);
      return Swallowed.Remove(input.Key);
    }
    HeldByPerson.Add(input.Key);
    if (Swallowed.Contains(input.Key)) return true;
    bool isEscape = input.Key == Escape;
    if (isEscape && usesRealInput) Swallowed.Add(Escape);
    if (isEscape || usesRealInput) Stop(isEscape ? "esc" : "keyboard");
    return isEscape && usesRealInput;
  }

  static bool IsSwallowed(int message, MouseEvent input) {
    if (input.Extra == SentInput.FromStopGuard) return false;
    int place = Array.IndexOf(UpOrDown, message);
    int key = place < 0 ? 0 : place < 6 ? new[] { 1, 2, 4 }[place / 2] : 4 + (input.Data >> 16);
    bool isUp = place >= 0 && place % 2 == 1, isDown = place >= 0 && !isUp;
    if ((input.Flags & InjectedMouse) != 0 && input.Extra != SentInput.FromPerson) {
      if (message == Moved) isPointerWhereBotLeftIt = true;
      else if (blocksSentInput || (!isUp && KeepsBotOut(WindowFromPoint(input.At)))) return !isUp;
      if (isDown) PressedAt[key] = input.At;
      return false;
    }
    SincePerson.Restart();
    isPointerWhereBotLeftIt = false;
    if (isUp) {
      HeldByPerson.Remove(key);
      return Swallowed.Remove(key);
    }
    if (isDown) HeldByPerson.Add(key);
    if (!usesRealInput || (!isDown && message != WheelTurned && message != SideWheelTurned)) return false;
    bool isOnBar = bar.Contains(input.At);
    Stop(isOnBar && isDown ? "bar" : "mouse");
    if (!isOnBar) {
      hasPersonPickedWindow = isDown;
      return false;
    }
    if (isDown) Swallowed.Add(key);
    return true;
  }

  static IntPtr KeyHook(int code, IntPtr message, IntPtr data) {
    if (code >= 0) lock (Gate) if (IsSwallowed((KeyEvent)Marshal.PtrToStructure(data, typeof(KeyEvent)))) return new IntPtr(1);
    return CallNextHookEx(IntPtr.Zero, code, message, data);
  }
  static IntPtr PointerHook(int code, IntPtr message, IntPtr data) {
    if (code >= 0) lock (Gate) if (IsSwallowed((int)message, (MouseEvent)Marshal.PtrToStructure(data, typeof(MouseEvent)))) return new IntPtr(1);
    return CallNextHookEx(IntPtr.Zero, code, message, data);
  }

  // Windows drops a hook that once answered late, without telling its program.
  static void HookAgain() {
    IntPtr oldKeyHook = keyHook, oldMouseHook = mouseHook, module = GetModuleHandle(null);
    keyHook = SetWindowsHookEx(KeyboardHook, OnKey, module, 0);
    if (keyHook == IntPtr.Zero) throw new Win32Exception();
    mouseHook = SetWindowsHookEx(MouseHook, OnMouse, module, 0);
    if (mouseHook == IntPtr.Zero) throw new Win32Exception();
    if (oldKeyHook == IntPtr.Zero) return;
    UnhookWindowsHookEx(oldKeyHook);
    UnhookWindowsHookEx(oldMouseHook);
  }

  static bool IsDown(int key) { return (GetAsyncKeyState(key) & 0x8000) != 0; }
  static HashSet<int> KeysDown() {
    HashSet<int> down = new HashSet<int>(Enumerable.Range(1, 0xE6).Where(IsDown));
    down.ExceptWith(new[] { 0x10, 0x11, 0x12 });
    lock (Gate) {
      HeldByPerson.IntersectWith(down);
      down.ExceptWith(HeldByPerson);
    }
    return down;
  }
  static void LetGo() {
    for (Stopwatch trying = Stopwatch.StartNew(); trying.ElapsedMilliseconds < ReleasesWithinMs; Thread.Sleep(10)) {
      HashSet<int> down = KeysDown();
      if (down.Count == 0) return;
      foreach (int key in down) {
        Point from;
        bool isButton = ButtonOfKey.ContainsKey(key), isKnown;
        lock (Gate) isKnown = PressedAt.TryGetValue(key, out from);
        if (isButton && isKnown) SetCursorPos(from.X, from.Y);
        SentInput.Send(SentInput.FromStopGuard, isButton ? SentInput.Button(ButtonOfKey[key], false) : SentInput.Key(key, false));
      }
    }
  }

  static List<IntPtr> VisibleWindows() {
    List<IntPtr> windows = new List<IntPtr>();
    EnumWindows(delegate (IntPtr window, IntPtr _) {
      if (IsWindowVisible(window)) windows.Add(window);
      return true;
    }, IntPtr.Zero);
    return windows;
  }
  static uint ProcessOf(IntPtr window) {
    uint process;
    GetWindowThreadProcessId(window, out process);
    return process;
  }
  static string ClassOf(IntPtr window) {
    StringBuilder name = new StringBuilder(256);
    GetClassName(window, name, name.Capacity);
    return name.ToString();
  }
  static string TitleOf(IntPtr window) {
    StringBuilder title = new StringBuilder(1024);
    GetWindowText(window, title, title.Capacity);
    return title.ToString();
  }
  static Rectangle BoundsOf(IntPtr window) {
    Edges edges;
    return GetWindowRect(window, out edges) ? Rectangle.FromLTRB(edges.Left, edges.Top, edges.Right, edges.Bottom) : Rectangle.Empty;
  }
  static bool ClosesWithoutFront(IntPtr front) {
    uint process = ProcessOf(front);
    return ShellWindows.Contains(ClassOf(front)) || VisibleWindows().Any(window =>
      !before.Windows.Contains(window) && ProcessOf(window) == process && !ClassOf(window).Contains("tooltips_class32"));
  }

  static void GiveBack() {
    lock (GivingBack) {
      if (before == null) return;
      bool isUntouched;
      lock (Gate) isUntouched = isPointerWhereBotLeftIt;
      if (isUntouched) SetCursorPos(before.Pointer.X, before.Pointer.Y);
      IntPtr front = GetForegroundWindow();
      if (front != before.Front && (callAtDesk != null || front == frontBotLeft)) {
        if (ClosesWithoutFront(front)) {
          frontBotLeft = front;
          GetCursorPos(out before.Pointer);
          return;
        }
        // Windows lets a program choose the front window only after it sent the last input.
        SentInput.Send(SentInput.FromStopGuard, SentInput.Mouse(SentInput.Moved, 0));
        if (IsWindowVisible(before.Front) && !IsIconic(before.Front)) SetForegroundWindow(before.Front);
      }
      before = null;
    }
  }
  static void WaitUntilSentInputArrived() {
    Arrived.Reset();
    SentInput.Send(SentInput.FromStopGuard, SentInput.Key(UnassignedKey, false));
    Arrived.WaitOne(ArrivesWithinMs);
    IntPtr answer;
    SendMessageTimeout(GetForegroundWindow(), 0, IntPtr.Zero, IntPtr.Zero, 2, ArrivesWithinMs, out answer);
  }

  static bool IsPersonQuiet() {
    KeysDown();
    lock (Gate) return HeldByPerson.Count == 0 && SincePerson.ElapsedMilliseconds >= QuietForMs;
  }
  static string TakeDesk(string call) {
    if (WaitHandle.WaitAny(new WaitHandle[] { Stopped, DeskIsFree }) == 0) return "stopped";
    for (Stopwatch waiting = Stopwatch.StartNew(); waiting.ElapsedMilliseconds < WaitsForQuietMs; Thread.Sleep(20)) {
      if (stoppedBy != null) return "stopped";
      if (!IsPersonQuiet()) continue;
      Desk now = new Desk();
      lock (Gate) {
        usesRealInput = stoppedBy == null && SincePerson.ElapsedMilliseconds >= QuietForMs;
        if (!usesRealInput) continue;
        hasKeptBotOut = false;
        if (before != null && isPointerWhereBotLeftIt) now.Pointer = before.Pointer;
      }
      if (before != null && now.Front == frontBotLeft) {
        now.Front = before.Front;
        now.Windows = before.Windows;
      }
      before = now;
      callAtDesk = call;
      return "go";
    }
    DeskIsFree.Release();
    return "busy";
  }
  static bool LeaveDesk(bool stays) {
    WaitUntilSentInputArrived();
    LetGo();
    if (stays) frontBotLeft = GetForegroundWindow();
    else GiveBack();
    lock (Gate) usesRealInput = false;
    callAtDesk = null;
    bool wasKeptOut = hasKeptBotOut;
    DeskIsFree.Release();
    return wasKeptOut;
  }

  class Spot {
    public IntPtr Window;
    public Point At;
  }

  static List<IntPtr> PagesIn(IntPtr window) {
    List<IntPtr> pages = new List<IntPtr>();
    EnumChildWindows(window, delegate (IntPtr child, IntPtr _) {
      if (IsWindowVisible(child) && ClassOf(child) == ChromiumPage) pages.Add(child);
      return true;
    }, IntPtr.Zero);
    return pages;
  }
  static Spot OnPage(double x, double y, double width, double height, string title) {
    foreach (IntPtr window in VisibleWindows()) {
      if (IsIconic(window) || !TitleOf(window).StartsWith(title, StringComparison.Ordinal)) continue;
      foreach (Rectangle page in PagesIn(window).ConvertAll(BoundsOf)) {
        double across = page.Width / width, down = page.Height / height;
        if (Math.Abs(across / down - 1) < PageShapeMayDiffer) return new Spot { Window = window, At = new Point(page.X + (int)(x * across), page.Y + (int)(y * down)) };
      }
    }
    return null;
  }
  static Spot InWindow(double x, double y, IntPtr window) {
    Rectangle bounds = BoundsOf(window);
    return bounds.IsEmpty ? null : new Spot { Window = window, At = new Point(bounds.X + (int)x, bounds.Y + (int)y) };
  }
  static bool IsOwnedBy(IntPtr window, IntPtr owner) {
    while (window != IntPtr.Zero && window != owner) window = GetWindow(window, Owner);
    return window == owner;
  }
  static Spot Find(string place, string[] about) {
    double[] numbers = Array.ConvertAll(about.Take(place == "page" ? 4 : 2).ToArray(), each => double.Parse(each, CultureInfo.InvariantCulture));
    if (place == "page") return OnPage(numbers[0], numbers[1], numbers[2], numbers[3], Encoding.UTF8.GetString(Convert.FromBase64String(about[4])));
    IntPtr window = new IntPtr(long.Parse(about[2]));
    return place == "window" ? InWindow(numbers[0], numbers[1], window) : new Spot { Window = window, At = new Point((int)numbers[0], (int)numbers[1]) };
  }
  static void FindSpot(string call, string place, string[] about) {
    Spot spot = Find(place, about);
    if (spot == null) {
      Say("nowhere " + call);
      return;
    }
    IntPtr seen = GetAncestor(WindowFromPoint(spot.At), TopWindow);
    bool isSeen = spot.Window == IntPtr.Zero || IsOwnedBy(seen, spot.Window);
    IntPtr window = isSeen ? seen : spot.Window;
    Rectangle bounds = BoundsOf(window);
    lock (Followed) Followed[window] = bounds.Location;
    Say(string.Join(",", isSeen ? "seen" : "covered", window, spot.At.X, spot.At.Y, bounds.X, bounds.Y, bounds.Width, bounds.Height) + " " + call);
  }

  static readonly Dictionary<IntPtr, Point> Followed = new Dictionary<IntPtr, Point>();
  static void FollowWindows() {
    IntPtr front = IntPtr.Zero;
    for (; ; Thread.Sleep(FrameMs)) {
      IntPtr wasInFront = front;
      front = GetForegroundWindow();
      lock (Followed) foreach (IntPtr window in Followed.Keys.ToArray()) {
        Rectangle bounds = BoundsOf(window);
        bool cameToFront = window == front && window != wasInFront;
        if (bounds.IsEmpty || bounds.Location == Followed[window] && !cameToFront) continue;
        Followed[window] = bounds.Location;
        Say("window " + (IsIconic(window) ? window.ToString() : string.Join(",", window, bounds.X, bounds.Y)));
      }
    }
  }

  static void Begin(string call, bool isReal, IEnumerable<string> targets) {
    hooksThread.Send(delegate { HookAgain(); }, null);
    string answer = targets.Any(IsOfTheApp) ? "own-window" : isReal ? TakeDesk(call) : "go";
    lock (Gate) {
      if (stoppedBy != null) answer = "stopped";
      if (answer != "go") OpenCalls.Remove(call);
    }
    if (answer == "stopped") StopIsTold.WaitOne();
    Say(answer + " " + call);
  }
  static void End(string call, bool stays) {
    bool wasKeptOut = stoppedBy == null && callAtDesk == call && LeaveDesk(stays);
    if (stoppedBy != null) StopIsTold.WaitOne();
    lock (Gate) OpenCalls.Remove(call);
    Say((wasKeptOut ? "own-window " : "ended ") + call);
  }

  static bool EndedSome(string program) {
    bool hasEndedSome = false;
    List<Process> ending = new List<Process>();
    foreach (Process process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(program))) {
      try {
        if (!Runs((uint)process.Id, program)) continue;
        process.Kill();
        ending.Add(process);
      } catch (Win32Exception) {
      } catch (InvalidOperationException) {
      }
    }
    foreach (Process process in ending) hasEndedSome |= process.WaitForExit(EndsWithinMs);
    return hasEndedSome;
  }
  static void EndPrograms() {
    while (programs.Count(EndedSome) > 0) { }
  }

  static void WaitForStop() {
    Stopped.WaitOne();
    EndPrograms();
    LetGo();
    lock (Gate) blocksSentInput = false;
    if (!hasPersonPickedWindow) GiveBack();
    Say("over " + stoppedBy);
    StopIsTold.Set();
    for (Stopwatch staying = Stopwatch.StartNew(); staying.ElapsedMilliseconds < StaysWithinMs; Thread.Sleep(20)) {
      lock (Gate) if (OpenCalls.Count + Swallowed.Count == 0) break;
      EndPrograms();
      LetGo();
    }
    Environment.Exit(0);
  }
  static void Leave() {
    LetGo();
    GiveBack();
    Environment.Exit(0);
  }

  static void Take(string[] line) {
    switch (line[0]) {
      case "begin":
        lock (Gate) OpenCalls.Add(line[1]);
        ThreadPool.QueueUserWorkItem(delegate { Begin(line[1], line[2] == "real", line.Skip(3)); });
        break;
      case "end":
        ThreadPool.QueueUserWorkItem(delegate { End(line[1], line[2] == "stays"); });
        break;
      case "spot":
        ThreadPool.QueueUserWorkItem(delegate { FindSpot(line[1], line[2], line.Skip(3).ToArray()); });
        break;
      case "bar":
        lock (Gate) bar = new Rectangle(int.Parse(line[1]), int.Parse(line[2]), int.Parse(line[3]), int.Parse(line[4]));
        break;
      case "stop":
        lock (Gate) Stop(line[1]);
        break;
      case "clean":
        lock (Gate) {
          HeldByPerson.Clear();
          Stop("clean");
        }
        break;
      case "leave":
        Leave();
        break;
    }
  }
  static void ReadLines() {
    string line;
    while ((line = Console.In.ReadLine()) != null) Take(line.Split(' '));
    lock (Gate) Stop("alone");
  }

  static void Start(ThreadStart work) {
    Thread thread = new Thread(work);
    thread.IsBackground = true;
    thread.Priority = ThreadPriority.Highest;
    thread.Start();
  }

  static void Main(string[] args) {
    app = ProgramOf(uint.Parse(args[0]));
    if (app == null) throw new Win32Exception();
    programs = args.Skip(1).ToArray();
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    Thread.CurrentThread.Priority = ThreadPriority.Highest;
    hooksThread = new WindowsFormsSynchronizationContext();
    HeldByPerson.UnionWith(KeysDown());
    HookAgain();
    Start(WaitForStop);
    Start(ReadLines);
    Start(FollowWindows);
    Application.Run();
  }
}
