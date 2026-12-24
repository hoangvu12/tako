using System;
using System.Runtime.InteropServices;

static class SentInput {
  [StructLayout(LayoutKind.Sequential)] public struct MouseInput { public int X, Y, Data; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KeyInput { public ushort Key, Scan; public uint Flags, Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Explicit)] public struct EitherInput { [FieldOffset(0)] public MouseInput Mouse; [FieldOffset(0)] public KeyInput Key; }
  [StructLayout(LayoutKind.Sequential)] public struct Input { public uint Type; public EitherInput Data; }

  [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] inputs, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);

  public static readonly IntPtr FromPerson = new IntPtr(0x54616B6F);
  public static readonly IntPtr FromStopGuard = new IntPtr(0x54616B70);

  public const uint Moved = 0x0001;
  const uint Extended = 1, KeyUp = 2, Unicode = 4;
  static readonly uint[] ButtonDown = { 0x0002, 0x0020, 0x0008, 0x0080, 0x0080 };
  static readonly uint[] ButtonUp = { 0x0004, 0x0040, 0x0010, 0x0100, 0x0100 };
  static readonly int[] ButtonData = { 0, 0, 0, 1, 2 };

  public static bool Send(IntPtr from, params Input[] inputs) {
    for (int i = 0; i < inputs.Length; i++) {
      if (inputs[i].Type == 0) inputs[i].Data.Mouse.Extra = from;
      else inputs[i].Data.Key.Extra = from;
    }
    return SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) == inputs.Length;
  }
  public static Input Mouse(uint flags, int data) {
    Input input = new Input();
    input.Data.Mouse.Flags = flags;
    input.Data.Mouse.Data = data;
    return input;
  }
  public static Input Button(int button, bool down) { return Mouse((down ? ButtonDown : ButtonUp)[button], ButtonData[button]); }
  public static Input Key(int key, bool down) {
    bool extended = (key >= 0x21 && key <= 0x28) || key == 0x2C || key == 0x2D || key == 0x2E || (key >= 0x5B && key <= 0x5D) || key == 0x6F || key == 0xA3 || key == 0xA5;
    Input input = new Input();
    input.Type = 1;
    input.Data.Key.Key = (ushort)key;
    input.Data.Key.Scan = (ushort)MapVirtualKey((uint)key, 0);
    input.Data.Key.Flags = (extended ? Extended : 0) | (down ? 0 : KeyUp);
    return input;
  }
  public static Input Letter(char letter, bool down) {
    Input input = new Input();
    input.Type = 1;
    input.Data.Key.Scan = letter;
    input.Data.Key.Flags = Unicode | (down ? 0 : KeyUp);
    return input;
  }
}
