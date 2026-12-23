using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;

struct PagePart {
  public IntPtr Handle;
  public Rectangle Bounds;
}

class ScreenWindow {
  public IntPtr Handle;
  public uint Process;
  public string Program, Class, Title;
  public Rectangle Bounds, Frame;
  public List<PagePart> Pages;
}

class Program {
  public string Name, Icon;
}

class Picture {
  public string Type;
  public byte[] Bytes;
}

static class Desktop {
  [StructLayout(LayoutKind.Sequential)] struct Edges { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct XY { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct Monitor { public int Size; public Edges Whole, Work; public uint Flags; }
  delegate bool EachWindow(IntPtr window, IntPtr extra);

  [DllImport("user32.dll")] static extern bool EnumWindows(EachWindow each, IntPtr extra);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EachWindow each, IntPtr extra);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(XY at, uint otherwise);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref Monitor found);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Edges edges);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int InternalGetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr window, int index);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr canvas, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint PrivateExtractIcons(string file, int index, int width, int height, IntPtr[] icons, uint[] ids, uint count, uint flags);
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Edges edges, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint process);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref int size);

  const string PageClass = "Chrome_RenderWidgetHostHWND";
  const uint Nearest = 2;
  const int ExtendedStyle = -20, FrameBounds = 9, Cloaked = 14;
  const long ClicksFallThrough = 0x20;
  const uint WithRenderedContent = 2;
  const int IconSize = 64;
  const uint Unknown = 0;
  const int PngAtMost = 9 * 1024 * 1024;

  static readonly Dictionary<uint, string> Programs = new Dictionary<uint, string>();
  static readonly Dictionary<string, Program> Known = new Dictionary<string, Program>();

  static Rectangle From(Edges edges) { return Rectangle.FromLTRB(edges.Left, edges.Top, edges.Right, edges.Bottom); }

  static Rectangle BoundsOf(IntPtr window) {
    Edges edges;
    return GetWindowRect(window, out edges) ? From(edges) : Rectangle.Empty;
  }

  static string ClassOf(IntPtr window) {
    StringBuilder name = new StringBuilder(256);
    GetClassName(window, name, name.Capacity);
    return name.ToString();
  }

  static string ProgramOf(uint process) {
    string file;
    if (Programs.TryGetValue(process, out file)) return file;
    IntPtr handle = OpenProcess(0x1000, false, process);
    StringBuilder name = new StringBuilder(1024);
    int size = name.Capacity;
    file = handle != IntPtr.Zero && QueryFullProcessImageName(handle, 0, name, ref size) ? name.ToString() : "";
    if (handle != IntPtr.Zero) CloseHandle(handle);
    if (file.Length > 0) Programs[process] = file;
    return file;
  }

  static List<IntPtr> ChildrenOf(IntPtr window) {
    List<IntPtr> children = new List<IntPtr>();
    EnumChildWindows(window, delegate(IntPtr child, IntPtr extra) { children.Add(child); return true; }, IntPtr.Zero);
    return children;
  }

  // A Store app's window belongs to ApplicationFrameHost; the app itself owns the CoreWindow inside.
  static uint OwnerOf(IntPtr window, string kind) {
    uint process;
    GetWindowThreadProcessId(window, out process);
    if (kind != "ApplicationFrameWindow") return process;
    foreach (IntPtr child in ChildrenOf(window)) {
      uint inside;
      GetWindowThreadProcessId(child, out inside);
      if (inside != process) return inside;
    }
    return Unknown;
  }

  public static List<ScreenWindow> Windows(HashSet<IntPtr> skipped) {
    List<ScreenWindow> found = new List<ScreenWindow>();
    EnumWindows(delegate(IntPtr window, IntPtr extra) {
      int cloaked;
      if (skipped.Contains(window) || !IsWindowVisible(window) || IsIconic(window)) return true;
      if (DwmGetWindowAttribute(window, Cloaked, out cloaked, 4) == 0 && cloaked != 0) return true;
      if ((GetWindowLongPtr(window, ExtendedStyle).ToInt64() & ClicksFallThrough) != 0) return true;
      Edges frame;
      Rectangle bounds = BoundsOf(window);
      Rectangle seen = DwmGetWindowAttribute(window, FrameBounds, out frame, Marshal.SizeOf(typeof(Edges))) == 0 ? From(frame) : bounds;
      if (seen.Width <= 0 || seen.Height <= 0) return true;
      string kind = ClassOf(window);
      StringBuilder title = new StringBuilder(512);
      InternalGetWindowText(window, title, title.Capacity);
      uint process = OwnerOf(window, kind);
      found.Add(new ScreenWindow { Handle = window, Process = process, Program = ProgramOf(process), Class = kind, Title = title.ToString(), Bounds = bounds, Frame = seen, Pages = PagesOf(window) });
      return true;
    }, IntPtr.Zero);
    return found;
  }

  static List<PagePart> PagesOf(IntPtr window) {
    return ChildrenOf(window).FindAll(child => IsWindowVisible(child) && ClassOf(child) == PageClass).ConvertAll(child => new PagePart { Handle = child, Bounds = BoundsOf(child) });
  }

  public static bool IsWhereItWas(ScreenWindow window) {
    return BoundsOf(window.Handle) == window.Bounds && PagesOf(window.Handle).SequenceEqual(window.Pages);
  }

  public static List<ScreenWindow> SeenIn(Rectangle area, List<ScreenWindow> windows) {
    List<ScreenWindow> seen = windows.FindAll(window => window.Frame.IntersectsWith(area));
    int covering = seen.FindIndex(window => window.Frame.Contains(area));
    return covering < 0 ? seen : seen.GetRange(0, covering + 1);
  }

  public static Rectangle DisplayAt(Point at) {
    Monitor found = new Monitor { Size = Marshal.SizeOf(typeof(Monitor)) };
    if (!GetMonitorInfo(MonitorFromPoint(new XY { X = at.X, Y = at.Y }, Nearest), ref found)) throw new InvalidOperationException("GetMonitorInfo");
    return From(found.Whole);
  }

  public static Program Describe(string file) {
    Program known;
    if (Known.TryGetValue(file, out known)) return known;
    known = new Program { Name = Path.GetFileNameWithoutExtension(file), Icon = null };
    try {
      string described = FileVersionInfo.GetVersionInfo(file).FileDescription;
      if (!string.IsNullOrWhiteSpace(described)) known.Name = described.Trim();
    } catch (FileNotFoundException) { }
    IntPtr[] icons = new IntPtr[1];
    if (file.Length > 0 && PrivateExtractIcons(file, 0, IconSize, IconSize, icons, new uint[1], 1, 0) == 1 && icons[0] != IntPtr.Zero) {
      using (Icon icon = Icon.FromHandle(icons[0]))
      using (Bitmap picture = icon.ToBitmap())
      using (MemoryStream bytes = new MemoryStream()) {
        picture.Save(bytes, ImageFormat.Png);
        known.Icon = Convert.ToBase64String(bytes.ToArray());
      }
      DestroyIcon(icons[0]);
    }
    return Known[file] = known;
  }

  static void Draw(Graphics onto, ScreenWindow window, Rectangle area) {
    using (Bitmap whole = new Bitmap(window.Bounds.Width, window.Bounds.Height, PixelFormat.Format32bppRgb)) {
      using (Graphics canvas = Graphics.FromImage(whole)) {
        IntPtr handle = canvas.GetHdc();
        bool drawn = PrintWindow(window.Handle, handle, WithRenderedContent);
        canvas.ReleaseHdc(handle);
        if (!drawn) throw new InvalidOperationException("PrintWindow");
      }
      Rectangle seen = Rectangle.Intersect(area, window.Frame);
      onto.DrawImage(whole, new Rectangle(seen.X - area.X, seen.Y - area.Y, seen.Width, seen.Height),
        new Rectangle(seen.X - window.Bounds.X, seen.Y - window.Bounds.Y, seen.Width, seen.Height), GraphicsUnit.Pixel);
    }
  }

  /// <summary>Security invariant: a window for which
  /// <paramref name="hidden"/> is true, and every rectangle in <paramref name="covered"/>, is only a plain block.</summary>
  public static Picture Picture(Rectangle area, List<ScreenWindow> windows, Predicate<ScreenWindow> hidden, List<Rectangle> covered) {
    using (Bitmap picture = new Bitmap(area.Width, area.Height, PixelFormat.Format24bppRgb)) {
      using (Graphics canvas = Graphics.FromImage(picture)) {
        canvas.InterpolationMode = InterpolationMode.NearestNeighbor;
        canvas.PixelOffsetMode = PixelOffsetMode.Half;
        foreach (ScreenWindow window in Enumerable.Reverse(windows)) {
          if (hidden(window)) canvas.FillRectangle(Brushes.Gray, Moved(window.Frame, area));
          else Draw(canvas, window, area);
        }
        foreach (Rectangle block in covered) canvas.FillRectangle(Brushes.Gray, Moved(block, area));
      }
      byte[] png = Encoded(picture, ImageFormat.Png);
      return png.Length <= PngAtMost ? new Picture { Type = "image/png", Bytes = png } : new Picture { Type = "image/jpeg", Bytes = Encoded(picture, ImageFormat.Jpeg) };
    }
  }

  static Rectangle Moved(Rectangle block, Rectangle area) { return new Rectangle(block.X - area.X, block.Y - area.Y, block.Width, block.Height); }

  static byte[] Encoded(Bitmap picture, ImageFormat format) {
    using (MemoryStream bytes = new MemoryStream()) {
      picture.Save(bytes, format);
      return bytes.ToArray();
    }
  }
}
