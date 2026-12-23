using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Automation.Text;
using Accessibility;

class Thing {
  public string Kind = "", Label = "", Value = "", Link = "", Text = "", Selection = "", Page = "", Address = "";
  public Rectangle Bounds;
  public bool IsPassword, IsWholeWindow;
  public List<Rectangle> Passwords = new List<Rectangle>();
}

class Budget {
  readonly Stopwatch since = Stopwatch.StartNew();
  readonly int most;
  public Budget(int milliseconds) { most = milliseconds; }
  public bool Spent { get { return since.ElapsedMilliseconds > most; } }
}

static class Words {
  public const int Longest = 4000;
  public static void Add(StringBuilder text, string words) {
    if (string.IsNullOrWhiteSpace(words) || text.Length >= Longest) return;
    if (text.Length > 0) text.Append('\n');
    text.Append(words.Trim());
  }
  public static string Cut(string text) { return text == null ? "" : text.Length <= Longest ? text : text.Substring(0, Longest); }
}

static class WebThings {
  [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr window, uint part, ref Guid type, [MarshalAs(UnmanagedType.Interface)] out object found);
  [DllImport("oleacc.dll")] static extern int AccessibleChildren(IAccessible parent, int from, int count, [Out, MarshalAs(UnmanagedType.LPArray, ArraySubType = UnmanagedType.Struct, SizeParamIndex = 2)] object[] children, out int found);
  [DllImport("oleacc.dll", CharSet = CharSet.Unicode)] static extern uint GetRoleText(uint role, StringBuilder text, uint size);

  const string PageClass = "Chrome_RenderWidgetHostHWND";
  const uint Client = 0xFFFFFFFC;
  enum Role { MenuItem = 12, Document = 15, Grouping = 20, Cell = 29, Link = 30, ListItem = 34, TreeItem = 36, Tab = 37, Picture = 40, Text = 41, Editable = 42, Button = 43, CheckBox = 44, RadioButton = 45, ComboBox = 46 }
  const int Protected = 0x20000000;
  const int Deepest = 60, ClimbAtMost = 4, UnreadPauseMs = 20, LabelAtMost = 80, HitsAtMost = 4, HitPauseMs = 40;
  static readonly HashSet<Role> Whole = new HashSet<Role> {
    Role.MenuItem, Role.Cell, Role.Link, Role.ListItem, Role.TreeItem, Role.Tab, Role.Button, Role.CheckBox, Role.RadioButton, Role.ComboBox,
  };
  static readonly HashSet<Role> PartOfOne = new HashSet<Role> { Role.Grouping, Role.Picture, Role.Text, Role.Editable };

  struct Node {
    public IAccessible Owner;
    public object Child;
    public string Name { get { return Owner.get_accName(Child); } }
    public string Value { get { return Owner.get_accValue(Child); } }
    public Role Role { get { object role = Owner.get_accRole(Child); return role is int ? (Role)(int)role : 0; } }
    public bool IsPassword { get { object state = Owner.get_accState(Child); return state is int && ((int)state & Protected) != 0; } }
    public Rectangle Bounds { get { int x, y, width, height; Owner.accLocation(out x, out y, out width, out height, Child); return new Rectangle(x, y, width, height); } }
    public Node? Parent {
      get {
        if ((int)Child != 0) return new Node { Owner = Owner, Child = 0 };
        IAccessible parent = Owner.accParent as IAccessible;
        return parent == null ? (Node?)null : new Node { Owner = parent, Child = 0 };
      }
    }
  }

  public static bool Handles(string kind) { return kind.StartsWith("Chrome_WidgetWin_") || kind == "MozillaWindowClass"; }

  static string Try(Func<string> read) {
    try { return read() ?? ""; }
    catch (COMException) { return ""; }
    catch (NotImplementedException) { return ""; }
    catch (ArgumentException) { return ""; }
  }

  static IAccessible Root(IntPtr window) {
    Guid type = typeof(IAccessible).GUID;
    object found;
    if (AccessibleObjectFromWindow(window, Client, ref type, out found) != 0) throw new InvalidOperationException("AccessibleObjectFromWindow");
    return (IAccessible)found;
  }

  // Chromium (Edge 149) leaves a page's accessibility tree empty and busy until UI Automation has asked its window for its contents.
  static void Wake(IntPtr page) {
    AutomationElement.FromHandle(page).FindFirst(TreeScope.Children, Condition.TrueCondition);
  }

  static IAccessible Read(IntPtr page, Budget budget) {
    for (; ; Thread.Sleep(UnreadPauseMs)) {
      IAccessible root = Root(page);
      if (root.accChildCount > 0) return root;
      if (budget.Spent) throw new TimeoutException("The page did not say what is in it");
      Wake(page);
    }
  }

  static Node? Hit(IAccessible from, Point at) {
    IAccessible owner = from;
    for (int depth = 0; depth < Deepest; depth++) {
      object hit = owner.accHitTest(at.X, at.Y);
      IAccessible deeper = hit as IAccessible;
      if (deeper == null) return hit is int ? new Node { Owner = owner, Child = hit } : (Node?)null;
      owner = deeper;
    }
    return new Node { Owner = owner, Child = 0 };
  }

  // Chromium answers a hit test at once from the page as it last knew it, and only then asks the page itself.
  static Node? HitPage(IAccessible page, Point at, Budget budget) {
    Node? hit = Hit(page, at);
    for (int again = 1; again < HitsAtMost && !budget.Spent; again++) {
      Thread.Sleep(HitPauseMs);
      hit = Hit(page, at);
      if (hit != null && hit.Value.Role != Role.Document) break;
    }
    return hit;
  }

  static Node WholeOf(Node node) {
    if (!PartOfOne.Contains(node.Role)) return node;
    Node? around = node.Parent;
    for (int step = 0; step < ClimbAtMost && around != null; step++) {
      Role role = around.Value.Role;
      if (Whole.Contains(role)) return around.Value;
      if (role == Role.Document) break;
      around = around.Value.Parent;
    }
    return node;
  }

  static string RoleName(Role role) {
    StringBuilder name = new StringBuilder(100);
    GetRoleText((uint)role, name, (uint)name.Capacity);
    return name.ToString();
  }

  public static Thing At(ScreenWindow window, Point at, bool isPicked, Budget budget) {
    IntPtr page = Desktop.ChildAt(window.Handle, PageClass, at);
    Node? hit = page == IntPtr.Zero ? Hit(Root(window.Handle), at) : HitPage(Read(page, budget), at, budget);
    if (hit == null) return new Thing { IsWholeWindow = true };
    Node node = WholeOf(hit.Value);
    Role role = node.Role;
    if (role == Role.Document) return new Thing { IsWholeWindow = true };
    Thing thing = new Thing { Kind = RoleName(role), Bounds = node.Bounds, IsPassword = node.IsPassword };
    if (thing.IsPassword) return thing;
    thing.Label = Try(() => node.Name);
    thing.Value = Words.Cut(Try(() => node.Value));
    for (Node? around = node; around != null; around = around.Value.Parent) {
      Node here = around.Value;
      Role kind = here.Role;
      if (kind == Role.Link && thing.Link.Length == 0) thing.Link = Try(() => here.Value);
      if (kind != Role.Document) continue;
      thing.Page = Try(() => here.Name);
      thing.Address = Try(() => here.Value);
      break;
    }
    if (thing.Value == thing.Link) thing.Value = "";
    if (string.IsNullOrWhiteSpace(thing.Label)) thing.Label = TextIn(node, thing.Bounds, budget, LabelAtMost);
    if (!isPicked) return thing;
    thing.Text = TextIn(node, thing.Bounds, budget, Words.Longest);
    thing.Passwords = page == IntPtr.Zero ? PasswordsUnder(new Node { Owner = Root(window.Handle), Child = 0 }, thing.Bounds, budget) : AppThings.PasswordsIn(page);
    return thing;
  }

  // Firefox puts a password field's dots in a child of their own.
  static IEnumerable<Node> LeavesOf(Node start, Rectangle inside) {
    Stack<Node> left = new Stack<Node>();
    left.Push(start);
    while (left.Count > 0) {
      Node node = left.Pop();
      if ((int)node.Child == 0 && !node.IsPassword) {
        int found = 0;
        object[] children = new object[node.Owner.accChildCount];
        if (children.Length > 0) AccessibleChildren(node.Owner, 0, children.Length, children, out found);
        for (int index = found - 1; index >= 0; index--) {
          IAccessible owner = children[index] as IAccessible;
          left.Push(owner == null ? new Node { Owner = node.Owner, Child = children[index] } : new Node { Owner = owner, Child = 0 });
        }
        if (found > 0) continue;
      }
      if (node.Bounds.IntersectsWith(inside)) yield return node;
    }
  }

  static string TextIn(Node start, Rectangle inside, Budget budget, int most) {
    StringBuilder text = new StringBuilder();
    foreach (Node leaf in LeavesOf(start, inside)) {
      if (budget.Spent || text.Length >= most) break;
      if (!leaf.IsPassword) Words.Add(text, Try(() => leaf.Name));
    }
    return Words.Cut(text.ToString());
  }

  static List<Rectangle> PasswordsUnder(Node start, Rectangle inside, Budget budget) {
    List<Rectangle> passwords = new List<Rectangle>();
    foreach (Node leaf in LeavesOf(start, inside)) {
      if (budget.Spent) throw new TimeoutException("Too much to look through for passwords");
      if (leaf.IsPassword) passwords.Add(leaf.Bounds);
    }
    return passwords;
  }

  public static List<Rectangle> PasswordsIn(ScreenWindow window, Rectangle area, Budget budget) {
    IntPtr page = Desktop.ChildAt(window.Handle, PageClass, new Point(area.X + area.Width / 2, area.Y + area.Height / 2));
    if (page == IntPtr.Zero) return PasswordsUnder(new Node { Owner = Root(window.Handle), Child = 0 }, area, budget);
    Read(page, budget);
    return AppThings.PasswordsIn(page);
  }
}

static class AppThings {
  const int Deepest = 40;
  static readonly HashSet<ControlType> Whole = new HashSet<ControlType> {
    ControlType.Button, ControlType.CheckBox, ControlType.ComboBox, ControlType.DataItem, ControlType.Hyperlink, ControlType.ListItem,
    ControlType.MenuItem, ControlType.RadioButton, ControlType.SplitButton, ControlType.TabItem, ControlType.TreeItem,
  };
  static readonly HashSet<ControlType> PartOfOne = new HashSet<ControlType> { ControlType.Edit, ControlType.Image, ControlType.Text };
  static readonly PropertyCondition IsPassword = new PropertyCondition(AutomationElement.IsPasswordProperty, true);

  static CacheRequest Details() {
    CacheRequest request = new CacheRequest();
    request.TreeFilter = Automation.ControlViewCondition;
    foreach (AutomationProperty property in new[] {
      AutomationElement.NameProperty, AutomationElement.ControlTypeProperty, AutomationElement.LocalizedControlTypeProperty,
      AutomationElement.BoundingRectangleProperty, AutomationElement.IsOffscreenProperty, AutomationElement.IsPasswordProperty,
    }) request.Add(property);
    return request;
  }

  static Rectangle BoundsOf(AutomationElement element) {
    System.Windows.Rect rect = element.Cached.BoundingRectangle;
    return rect.IsEmpty ? Rectangle.Empty : Rectangle.FromLTRB((int)rect.Left, (int)rect.Top, (int)rect.Right, (int)rect.Bottom);
  }

  static AutomationElement SmallestAt(AutomationElement parent, Point at) {
    AutomationElement smallest = null;
    long size = long.MaxValue;
    foreach (AutomationElement child in parent.FindAll(TreeScope.Children, Condition.TrueCondition)) {
      Rectangle bounds = BoundsOf(child);
      long area = (long)bounds.Width * bounds.Height;
      if (area <= 0 || area >= size || !bounds.Contains(at) || child.Cached.IsOffscreen) continue;
      smallest = child;
      size = area;
    }
    return smallest;
  }

  public static Thing At(ScreenWindow window, Point at, bool isPicked, Budget budget) {
    using (Details().Activate()) {
      List<AutomationElement> path = new List<AutomationElement> { AutomationElement.FromHandle(window.Handle) };
      while (path.Count < Deepest && !budget.Spent) {
        AutomationElement deeper = SmallestAt(path[path.Count - 1], at);
        if (deeper == null) break;
        path.Add(deeper);
      }
      int last = path.Count - 1;
      if (last > 0 && PartOfOne.Contains(path[last].Cached.ControlType) && Whole.Contains(path[last - 1].Cached.ControlType)) last--;
      AutomationElement element = path[last];
      Thing thing = new Thing {
        Kind = element.Cached.LocalizedControlType ?? "", Bounds = Rectangle.Intersect(BoundsOf(element), window.Frame),
        IsPassword = element.Cached.IsPassword, IsWholeWindow = last == 0,
      };
      if (thing.IsPassword) return thing;
      thing.Label = element.Cached.Name ?? "";
      if (!isPicked) return thing;
      thing.Value = ValueOf(element);
      if (element.Cached.ControlType == ControlType.Hyperlink) { thing.Link = thing.Value; thing.Value = ""; }
      foreach (AutomationElement field in element.FindAll(TreeScope.Descendants, IsPassword)) thing.Passwords.Add(BoundsOf(field));
      thing.Text = TextOf(element, thing.Value);
      for (int index = last; index >= 0 && thing.Selection.Length == 0; index--) thing.Selection = SelectionIn(path[index]);
      return thing;
    }
  }

  static string ValueOf(AutomationElement element) {
    object pattern;
    return element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern) ? Words.Cut(((ValuePattern)pattern).Current.Value) : "";
  }

  static string TextOf(AutomationElement element, string value) {
    object pattern;
    if (element.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) {
      string whole = ((TextPattern)pattern).DocumentRange.GetText(Words.Longest);
      return whole == value ? "" : whole;
    }
    StringBuilder text = new StringBuilder();
    foreach (AutomationElement child in element.FindAll(TreeScope.Children, Condition.TrueCondition)) {
      if (!child.Cached.IsPassword) Words.Add(text, child.Cached.Name);
    }
    return Words.Cut(text.ToString());
  }

  static string SelectionIn(AutomationElement element) {
    object pattern;
    if (!element.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) return "";
    TextPattern written = (TextPattern)pattern;
    if (written.SupportedTextSelection == SupportedTextSelection.None) return "";
    StringBuilder text = new StringBuilder();
    foreach (TextPatternRange range in written.GetSelection()) Words.Add(text, range.GetText(Words.Longest));
    return Words.Cut(text.ToString());
  }

  public static List<Rectangle> PasswordsIn(IntPtr window) {
    using (Details().Activate()) {
      List<Rectangle> passwords = new List<Rectangle>();
      foreach (AutomationElement field in AutomationElement.FromHandle(window).FindAll(TreeScope.Descendants, IsPassword)) passwords.Add(BoundsOf(field));
      return passwords;
    }
  }
}
