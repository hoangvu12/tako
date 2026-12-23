using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

static class PointHelper {
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);

  const int LookAtMostMs = 1500, TakeAtMostMs = 3000;
  static readonly HashSet<string> Refused = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "1password", "bitwarden", "dashlane", "enpass", "keepass", "keepassxc", "nordpass", "protonpass", "proton pass",
    "credentialuibroker", "sechealthui", "consent",
  };

  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
  static readonly HashSet<string> IconsSent = new HashSet<string>();
  static HashSet<IntPtr> overlays = new HashSet<IntPtr>();
  static uint app;

  static bool IsRefused(ScreenWindow window) {
    return window.Program.Length == 0 || window.Process == app || Refused.Contains(Path.GetFileNameWithoutExtension(window.Program));
  }

  static bool IsDesktop(ScreenWindow window) { return window.Class == "Progman" || window.Class == "WorkerW"; }

  static Dictionary<string, object> Box(Rectangle box) {
    return new Dictionary<string, object> { { "x", box.X }, { "y", box.Y }, { "width", box.Width }, { "height", box.Height } };
  }

  static Dictionary<string, object> Answer(string found, ScreenWindow window) {
    Dictionary<string, object> answer = new Dictionary<string, object> { { "found", found } };
    if (window == null) return answer;
    Program program = Desktop.Describe(window.Program);
    answer["app"] = program.Name;
    answer["program"] = window.Program;
    if (program.Icon != null && IconsSent.Add(window.Program)) answer["icon"] = program.Icon;
    return answer;
  }

  // Chromium 159 tells accessibility where moving elements are only twice a second (AXObjectCacheImpl::GetLocationSerializationDelay).
  const int ChromiumPlaceDelayMs = 550;

  static void AddPicture(Dictionary<string, object> answer, Rectangle area, List<ScreenWindow> windows, Func<List<Rectangle>> passwords) {
    answer["box"] = Box(area);
    List<Rectangle> covered = passwords();
    Picture picture = Desktop.Picture(area, windows, IsRefused, covered);
    if (covered.Count > 0) Thread.Sleep(ChromiumPlaceDelayMs);
    if (!covered.SequenceEqual(passwords())) throw new InvalidOperationException("A password field moved");
    answer["picture"] = Convert.ToBase64String(picture.Bytes);
    answer["pictureType"] = picture.Type;
  }

  static Dictionary<string, object> At(Point at, bool isPicked) {
    ScreenWindow window = Desktop.Windows(overlays).Find(each => each.Frame.Contains(at));
    if (window == null) return Answer("nothing", null);
    if (IsRefused(window)) return Answer("refused", null);
    Budget budget = new Budget(isPicked ? TakeAtMostMs : LookAtMostMs);
    Thing thing = WebThings.Handles(window.Class) ? WebThings.At(window, at, isPicked, budget) : AppThings.At(window, at, isPicked, budget);
    if (thing.IsPassword) return Answer("refused", null);
    if (thing.IsWholeWindow || thing.Bounds.Contains(window.Frame)) return IsDesktop(window) ? Answer("nothing", null) : Answer("window", window);
    Rectangle area = Rectangle.Intersect(Rectangle.Intersect(thing.Bounds, window.Frame), Desktop.DisplayAt(at));
    if (area.Width <= 0 || area.Height <= 0) return Answer("nothing", null);
    Dictionary<string, object> answer = Answer("thing", window);
    answer["box"] = Box(area);
    answer["in"] = window.Handle.ToInt64().ToString();
    answer["kind"] = thing.Kind;
    answer["label"] = thing.Label;
    if (!isPicked) return answer;
    answer["window"] = window.Title;
    answer["page"] = thing.Page;
    answer["url"] = thing.Address;
    answer["value"] = thing.Value;
    answer["link"] = thing.Link;
    answer["text"] = thing.Text;
    answer["selection"] = thing.Selection;
    AddPicture(answer, area, new List<ScreenWindow> { window }, thing.PasswordsNow);
    if (thing.BoundsNow() != thing.Bounds) throw new InvalidOperationException("It moved");
    return answer;
  }

  static Dictionary<string, object> In(Rectangle area) {
    List<ScreenWindow> windows = Desktop.Windows(overlays).FindAll(each => each.Frame.IntersectsWith(area));
    Point middle = new Point(area.X + area.Width / 2, area.Y + area.Height / 2);
    ScreenWindow window = windows.Find(each => each.Frame.Contains(middle));
    if (window == null) return Answer("nothing", null);
    if (IsRefused(window)) return Answer("refused", null);
    Budget budget = new Budget(TakeAtMostMs);
    Dictionary<string, object> answer = Answer("area", window);
    answer["window"] = window.Title;
    AddPicture(answer, area, windows, () => PasswordsIn(windows, area, budget));
    return answer;
  }

  static List<Rectangle> PasswordsIn(List<ScreenWindow> windows, Rectangle area, Budget budget) {
    List<Rectangle> passwords = new List<Rectangle>();
    foreach (ScreenWindow each in windows) {
      if (!IsRefused(each) && !IsDesktop(each)) passwords.AddRange(WebThings.Handles(each.Class) ? WebThings.PasswordsIn(each, Rectangle.Intersect(area, each.Frame), budget) : AppThings.PasswordsIn(each.Handle));
      if (each.Frame.Contains(area)) break;
    }
    return passwords;
  }

  static Dictionary<string, object> Do(string[] line) {
    int[] numbers = Array.ConvertAll(line[2].Split(','), int.Parse);
    if (line[1] == "area") return In(new Rectangle(numbers[0], numbers[1], numbers[2], numbers[3]));
    return At(new Point(numbers[0], numbers[1]), line[1] == "take");
  }

  static Dictionary<string, object> Answered(string[] line) {
    try { return Do(line); }
    catch (Exception error) {
      if (!(error is COMException || error is ElementNotAvailableException || error is InvalidOperationException || error is TimeoutException
        || error is UnauthorizedAccessException || error is ArgumentException || error is NotImplementedException || error is InvalidCastException)) throw;
      return new Dictionary<string, object> { { "found", "failed" }, { "error", error.GetType().Name + " " + error.Message } };
    }
  }

  static void LoadUiAutomation() { AutomationElement.RootElement.FindFirst(TreeScope.Element, Condition.TrueCondition); }

  [MTAThread]
  static void Main(string[] args) {
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    app = uint.Parse(args[0]);
    TextReader asked = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    TextWriter said = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
    LoadUiAutomation();
    said.WriteLine(Json.Serialize(new Dictionary<string, object> { { "ready", true } }));
    string next;
    while ((next = asked.ReadLine()) != null) {
      string[] line = next.Split(' ');
      if (line[0] == "overlays") {
        overlays = new HashSet<IntPtr>(Array.ConvertAll(line[1].Split(','), each => new IntPtr(long.Parse(each))));
        continue;
      }
      Dictionary<string, object> answer = Answered(line);
      answer["id"] = int.Parse(line[0]);
      said.WriteLine(Json.Serialize(answer));
    }
  }
}
