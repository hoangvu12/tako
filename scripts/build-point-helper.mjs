import { compileHelper } from "./csc.mjs";

compileHelper("point-helper", ["point/helper/*.cs"],
  ["WPF\\UIAutomationClient.dll", "WPF\\UIAutomationTypes.dll", "WPF\\WindowsBase.dll", "Accessibility.dll", "System.Web.Extensions.dll", "System.Drawing.dll"]);
