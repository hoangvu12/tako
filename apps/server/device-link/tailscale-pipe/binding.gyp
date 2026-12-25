{
  "targets": [
    {
      "target_name": "tailscale-pipe",
      "sources": ["tailscale-pipe.c"],
      "msvs_settings": {
        "VCCLCompilerTool": { "RuntimeLibrary": 0, "WarningLevel": 4, "WarnAsError": "true", "DisableSpecificWarnings": ["4100"], "AdditionalOptions": ["/Brepro"] },
        "VCLinkerTool": { "GenerateDebugInformation": "false", "AdditionalOptions": ["/Brepro"] }
      }
    }
  ]
}
