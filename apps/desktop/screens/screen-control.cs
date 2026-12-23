using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class ScreenControl {
  [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MouseInput { public int X, Y, Data; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] struct KeyInput { public ushort Key, Scan; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Explicit)] struct EitherInput { [FieldOffset(0)] public MouseInput Mouse; [FieldOffset(0)] public KeyInput Key; }
  [StructLayout(LayoutKind.Sequential)] struct Input { public uint Type; public EitherInput Data; }
  [StructLayout(LayoutKind.Sequential)] struct RawDevice { public ushort UsagePage, Usage; public uint Flags; public IntPtr Window; }
  [StructLayout(LayoutKind.Sequential)] struct RawHeader { public uint Type, Size; public IntPtr Device, WParam; }
  [StructLayout(LayoutKind.Sequential)] struct RawMouse { public RawHeader Header; public uint Flags, Buttons, RawButtons; public int X, Y; public uint Extra; }

  [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] inputs, int size);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Point point);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
  [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterRawInputDevices(RawDevice[] devices, uint count, uint size);
  [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr input, uint command, out RawHeader data, ref uint size, uint headerSize);
  [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr input, uint command, out RawMouse data, ref uint size, uint headerSize);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint process);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token, int kind, IntPtr data, int size, out int needed);
  [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthority(IntPtr sid, uint index);
  [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);

  const uint Moved = 0x0001, Wheel = 0x0800, SideWheel = 0x1000, WholeDesktop = 0x4000, Absolute = 0x8000;
  const uint Extended = 1, KeyUp = 2, Unicode = 4;
  static readonly uint[] ButtonDown = { 0x0002, 0x0020, 0x0008, 0x0080, 0x0080 };
  static readonly uint[] ButtonUp = { 0x0004, 0x0040, 0x0010, 0x0100, 0x0100 };
  static readonly int[] ButtonData = { 0, 0, 0, 1, 2 };

  static readonly object Gate = new object();
  static readonly HashSet<int> HeldKeys = new HashSet<int>();
  static readonly HashSet<int> HeldButtons = new HashSet<int>();
  static readonly HashSet<int> LateKeys = new HashSet<int>();
  static readonly HashSet<int> LateButtons = new HashSet<int>();
  const int ReleaseWithinMs = 2000;
  const int SilentMs = 2000;
  static readonly Stopwatch SinceHeard = Stopwatch.StartNew();
  static readonly uint OwnLevel = LevelOf((uint)Process.GetCurrentProcess().Id);
  static int left, top, width, height;
  static string refusal;
  static bool over;

  static void Say(string news) { Console.Out.Write(news + "\n"); Console.Out.Flush(); }

  static bool Send(params Input[] inputs) { return SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) == inputs.Length; }
  static Input Mouse(uint flags, int data) {
    Input input = new Input();
    input.Data.Mouse.Flags = flags;
    input.Data.Mouse.Data = data;
    return input;
  }
  static Input Move(Point to) {
    int fromLeft = GetSystemMetrics(76), fromTop = GetSystemMetrics(77), across = GetSystemMetrics(78), down = GetSystemMetrics(79);
    Input input = Mouse(Moved | Absolute | WholeDesktop, 0);
    input.Data.Mouse.X = (int)(((to.X - fromLeft) * 65536L + 32768) / across);
    input.Data.Mouse.Y = (int)(((to.Y - fromTop) * 65536L + 32768) / down);
    return input;
  }
  static Input Key(int key, bool down) {
    bool extended = (key >= 0x21 && key <= 0x28) || key == 0x2C || key == 0x2D || key == 0x2E || (key >= 0x5B && key <= 0x5D) || key == 0x6F || key == 0xA3 || key == 0xA5;
    Input input = new Input();
    input.Type = 1;
    input.Data.Key.Key = (ushort)key;
    input.Data.Key.Scan = (ushort)MapVirtualKey((uint)key, 0);
    input.Data.Key.Flags = (extended ? Extended : 0) | (down ? 0 : KeyUp);
    return input;
  }
  static Input Letter(char letter, bool down) {
    Input input = new Input();
    input.Type = 1;
    input.Data.Key.Scan = letter;
    input.Data.Key.Flags = Unicode | (down ? 0 : KeyUp);
    return input;
  }

  static uint LevelOf(uint process) {
    IntPtr handle = OpenProcess(0x1000, false, process), token = IntPtr.Zero, data = IntPtr.Zero;
    try {
      if (handle == IntPtr.Zero || !OpenProcessToken(handle, 8, out token)) return uint.MaxValue;
      int size;
      GetTokenInformation(token, 25, IntPtr.Zero, 0, out size);
      data = Marshal.AllocHGlobal(size);
      if (!GetTokenInformation(token, 25, data, size, out size)) return uint.MaxValue;
      IntPtr sid = Marshal.ReadIntPtr(data);
      uint last = (uint)Marshal.ReadByte(GetSidSubAuthorityCount(sid)) - 1;
      return (uint)Marshal.ReadInt32(GetSidSubAuthority(sid, last));
    } finally {
      if (data != IntPtr.Zero) Marshal.FreeHGlobal(data);
      if (token != IntPtr.Zero) CloseHandle(token);
      if (handle != IntPtr.Zero) CloseHandle(handle);
    }
  }
  static string WhyRefused(IntPtr window) {
    IntPtr desktop = OpenInputDesktop(0, false, 1);
    if (desktop == IntPtr.Zero) return "prompt";
    CloseDesktop(desktop);
    if (window == IntPtr.Zero) return null;
    uint process;
    GetWindowThreadProcessId(window, out process);
    return LevelOf(process) > OwnLevel ? "admin" : null;
  }
  static bool Allowed(IntPtr window) {
    string now = WhyRefused(window);
    if (now != refusal) Say(now == null ? "allowed" : "refused " + now);
    refusal = now;
    return now == null;
  }

  // SendInput may report success for input that Windows kept from an administrator window, so what has the input counts too.
  static void ReleaseLate() {
    Point at;
    GetCursorPos(out at);
    foreach (int button in new List<int>(LateButtons)) {
      if (!(Send(Mouse(ButtonUp[button], ButtonData[button])) & Allowed(WindowFromPoint(at)))) continue;
      LateButtons.Remove(button);
      HeldButtons.Remove(button);
    }
    foreach (int key in new List<int>(LateKeys)) {
      if (!(Send(Key(key, false)) & Allowed(GetForegroundWindow()))) continue;
      LateKeys.Remove(key);
      HeldKeys.Remove(key);
    }
  }

  static Point PointAt(string x, string y) {
    Point point;
    point.X = left + Math.Min(width - 1, (int)(double.Parse(x, CultureInfo.InvariantCulture) * width));
    point.Y = top + Math.Min(height - 1, (int)(double.Parse(y, CultureInfo.InvariantCulture) * height));
    return point;
  }

  static void Do(string[] line) {
    switch (line[0]) {
      case "area":
        left = int.Parse(line[1]); top = int.Parse(line[2]); width = int.Parse(line[3]); height = int.Parse(line[4]);
        break;
      case "move":
        Send(Move(PointAt(line[1], line[2])));
        break;
      case "button": {
        int button = int.Parse(line[1]);
        Point at = PointAt(line[3], line[4]);
        if (line[2] == "0") {
          if (!HeldButtons.Contains(button)) break;
          Send(Move(at));
          LateButtons.Add(button);
          ReleaseLate();
        } else if (Allowed(WindowFromPoint(at)) && Send(Move(at), Mouse(ButtonDown[button], ButtonData[button]))) {
          HeldButtons.Add(button);
          LateButtons.Remove(button);
        }
        break;
      }
      case "wheel": {
        Point at;
        GetCursorPos(out at);
        if (!Allowed(WindowFromPoint(at))) break;
        if (line[1] != "0") Send(Mouse(SideWheel, int.Parse(line[1])));
        if (line[2] != "0") Send(Mouse(Wheel, int.Parse(line[2])));
        break;
      }
      case "key": {
        int key = int.Parse(line[1]);
        if (line[2] == "0") {
          if (!HeldKeys.Contains(key)) break;
          LateKeys.Add(key);
          ReleaseLate();
        } else if (Allowed(GetForegroundWindow()) && Send(Key(key, true))) {
          HeldKeys.Add(key);
          LateKeys.Remove(key);
        }
        break;
      }
      case "text": {
        if (!Allowed(GetForegroundWindow())) break;
        List<Input> letters = new List<Input>();
        foreach (char letter in Encoding.UTF8.GetString(Convert.FromBase64String(line[1]))) {
          letters.Add(Letter(letter, true));
          letters.Add(Letter(letter, false));
        }
        Send(letters.ToArray());
        break;
      }
    }
  }

  static void Leave(string news) {
    lock (Gate) {
      if (over) return;
      over = true;
      if (news != null) Say(news);
      LateButtons.UnionWith(HeldButtons);
      LateKeys.UnionWith(HeldKeys);
      Stopwatch trying = Stopwatch.StartNew();
      ReleaseLate();
      while (HeldButtons.Count + HeldKeys.Count > 0 && trying.ElapsedMilliseconds < ReleaseWithinMs) {
        Thread.Sleep(50);
        ReleaseLate();
      }
    }
    Environment.Exit(0);
  }

  // Windows names the device for what a person does and none for what a program sends. A precision touchpad's pointer moves
  // name none either, so the touchpad's, touch screen's and pen's own reports are listened to as well.
  class PersonWatch : NativeWindow {
    const int RawInputMessage = 0x00FF;
    const uint EvenInBackground = 0x100;

    public PersonWatch() {
      CreateParams parameters = new CreateParams();
      parameters.Parent = new IntPtr(-3);
      CreateHandle(parameters);
      ushort[,] kinds = { { 1, 2 }, { 1, 6 }, { 13, 2 }, { 13, 4 }, { 13, 5 } };
      RawDevice[] devices = new RawDevice[kinds.GetLength(0)];
      for (int i = 0; i < devices.Length; i++) {
        devices[i].UsagePage = kinds[i, 0];
        devices[i].Usage = kinds[i, 1];
        devices[i].Flags = EvenInBackground;
        devices[i].Window = Handle;
      }
      if (!RegisterRawInputDevices(devices, (uint)devices.Length, (uint)Marshal.SizeOf(typeof(RawDevice)))) throw new InvalidOperationException("Raw Input " + Marshal.GetLastWin32Error());
    }

    static bool ByPerson(IntPtr input) {
      uint headerSize = (uint)Marshal.SizeOf(typeof(RawHeader)), size = headerSize;
      RawHeader header;
      if (GetRawInputData(input, 0x10000005, out header, ref size, headerSize) == uint.MaxValue || header.Device == IntPtr.Zero) return false;
      if (header.Type != 0) return true;
      RawMouse mouse;
      size = (uint)Marshal.SizeOf(typeof(RawMouse));
      return GetRawInputData(input, 0x10000003, out mouse, ref size, headerSize) != uint.MaxValue && (mouse.X != 0 || mouse.Y != 0 || mouse.Buttons != 0);
    }

    protected override void WndProc(ref Message message) {
      if (message.Msg == RawInputMessage && ByPerson(message.LParam)) Leave("person");
      base.WndProc(ref message);
    }
  }

  static void ReadLines() {
    try {
      string line;
      while ((line = Console.In.ReadLine()) != null) lock (Gate) {
        SinceHeard.Restart();
        if (!over) Do(line.Split(' '));
      }
    } finally {
      Leave(null);
    }
  }

  static void KeepUp() {
    while (true) {
      Thread.Sleep(100);
      bool silent;
      lock (Gate) {
        if (over) return;
        ReleaseLate();
        silent = SinceHeard.ElapsedMilliseconds > SilentMs;
      }
      if (silent) Leave(null);
    }
  }

  static void Main() {
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    PersonWatch person = new PersonWatch();
    Thread reader = new Thread(ReadLines);
    reader.IsBackground = true;
    reader.Start();
    Thread listener = new Thread(KeepUp);
    listener.IsBackground = true;
    listener.Start();
    Say("ready");
    Application.Run();
    GC.KeepAlive(person);
  }
}
