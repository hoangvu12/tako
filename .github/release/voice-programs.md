The program that speaks on a person's own computer. Tako downloads it when they pick that voice; there is nothing here to install by hand.

| File | For |
|---|---|
| `phonon-9f321ec5-win32-x64.exe.gz` | Windows on an Intel or AMD processor with AVX2 |
| `phonon-9f321ec5-darwin-arm64.gz` | a Mac with Apple silicon |
| the two `-LICENSES.txt` files | every library inside each program, with its version and the full text of its licence |
| `rust-standard-library-licenses.html` | the licences of Rust's standard library, which is inside both |
| `SHA256SUMS` | the checksum of each file above |

**What it is.** Phonon's streaming server by Gradium, built from [gradium-ai/xn-ptts](https://github.com/gradium-ai/xn-ptts) at commit `9f321ec5cd13610376f8ec760cdaffc1010b13e4`, with one change: `--ends-with-stdin` ends it when the app that started it is gone. The change and the build script are in `native/speak` of this repository. The programs are not signed.

**No voice model is in it.** Gradium hosts the model and the voices, and Tako downloads them from there: [phonon-31m-en](https://huggingface.co/gradium/phonon-31m-en) and [phonon-voices](https://huggingface.co/gradium/phonon-voices).

**Licences**

- Phonon's server: MIT or Apache-2.0.
- Opus, the sound codec: BSD-3-Clause, with the royalty-free patent licences its text names. Its Rust bindings: MIT, and MIT or Apache-2.0.
- Symphonia (all `symphonia` libraries), `colored` and `option-ext`: MPL-2.0, unchanged. Their source, by name and version, is at `https://crates.io/crates/<name>/<version>`.
- Every other library: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, Zlib, Unicode-3.0, or a choice that includes one of these.
- Rust's standard library: MIT or Apache-2.0, with the parts its own list names.
