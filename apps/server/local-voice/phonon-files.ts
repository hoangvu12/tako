// Licenses: Phonon 31M weights and voices Apache-2.0 (Gradium). The program MIT or Apache-2.0 (Gradium);
// the licenses of everything inside it are published beside it.
import type { ModelFile } from "./models.ts";

const MODEL = "https://huggingface.co/gradium/phonon-31m-en/resolve/a924866d9e6e2ad91fc3c797d3ef28587f021026";
const VOICES = "https://huggingface.co/gradium/phonon-voices/resolve/6eb682034a8b7ddf8b0cc14664975b93f1bcb403";

const model = (name: string, bytes: number, sha256: string): ModelFile => ({ path: `phonon/${name}`, url: `${MODEL}/${name}`, bytes, sha256 });
const voice = (id: string, sha256: string): ModelFile => ({ path: `phonon-voices/voices/${id}.safetensors`, url: `${VOICES}/voices/${id}.safetensors`, bytes: 256136, sha256 });

export const PHONON_FILES: readonly ModelFile[] = [
  model("model.q8.gguf", 64512352, "a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae"),
  model("config.json", 4634, "b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85"),
  model("tokenizer.json", 277967, "691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936"),
  model("default-voice.safetensors", 256136, "dc537478eaadc1a5257fcda2e3501ab81e14c111a5d95a5838f350db2afd0f1a"),
  voice("NbpkqMVS3CJeq2j8", "97c7f8c253413574406ab80dd23f49c3ebb2517163b00a9bf86b9c4cf43e7e23"),
  voice("NIWIOv5vTi5eRMj8", "444378eb06b7c492b86e8fc7d13e4db1a3c0cf3e68891a960bf6f0a41a13ef35"),
  voice("vjFyp2BcCyTlUmYb", "958ea94da14f46dd48c7f64adac11ed2ad2aa45f7ccd165dfebab5272664402e"),
  voice("4SZHfMpw-p46Ywgs", "6b3da6e2d796a20c51af892c482bd6509fb88267a221aff83c870843dee2a123"),
  voice("bXwrkHhURL1VFJdG", "a879938aa9a2df0a8220bdadef88137929f71e887bd91e7db205bd5fa11661d2"),
  voice("nGzMHMPAWGaJFHOo", "a0c3dcb91b2247eca56536be9ae8e8becc1c807b1136c5fe101552d6a155b24a"),
  voice("LMDIYE0Oa377Qh6Z", "45c582673cb20edb04ddcca2b5a8865ddfb0a82599efadb269021e87d20fbdd4"),
  voice("40QrMVgAxFiUnP9f", "0de1098d1051686a138d068e83ff09deb5053328bc74ec9541a1fdb90bfc24da"),
  voice("0zLApsZfVLLNaEGl", "dc1341c8937af5534e6bbcc5c0fc5e7c10312229b59061228074f93683fe2261"),
  voice("_6Aslh2DxfmnRLmP", "beae9e4030efce0a935fcb0f807dc0784d598bcaa87ad4aacb047436b1eaa411"),
  voice("qIxlZ7Ei8KvWlyQH", "6e04b84d3ae8751b22bca0a4f63936f9cb648f4f2182b2d0788071ea1c0b68a1"),
  voice("d9XCyhjo4JhkHF1d", "eab20e4f159b48cfbc01b1885804e24f681f80e7a64f909182763a4e3361bee8"),
  voice("6MFfc37kq0sBjBjy", "0447c106505097813fd0101518973934e288341b187adbfb2d0bf9b4c9a0c02e"),
  voice("Bla6SbVMczYnOhfK", "f739e8c4c76ee7f92e7c94a82002748c8cd22e99582ac49f7b9b94cd63786e18"),
  voice("D6COLz20Hw7uh3UK", "b7bf782fc1bc8b4f6200becee34d2b40f97a11bdcea0d0385e0880a3d70fda8f"),
  voice("6PWnV0Nq4wu7RVBT", "56494ee67d533ad227ff0dfd0b1c13ff5aa91f1ad6e596e66c2986ba3005e844"),
  voice("GgfEkEJtxZR7gnpy", "eb3cd47418349e618408c16bea7153988b3ad04b41a6033039dd474a9a4dcd23"),
  voice("uem82D50GRv2Dwma", "d41a8f01d6e33450f1ce062d332914da10beee99e585dab531750706f187c48a"),
  voice("y9bQqIDnyxwqK01t", "21eade9d83b2e66b9364e1b6cd999a3a6704c000a71f27f34e05ace5cdfd58bb"),
  voice("gDT1nz7Ie36ZhL-C", "1980ab3c35fa98a25b5f3b5e643fd852e14ca8a12a4a26b06aaf1abf2a8c68b1"),
  voice("m9MxpY6IUGXtWp76", "a906ebf17e43fded12b3d6bd077abb2df33bc86eff51c1beeb82e5d416527db3"),
  voice("X6NceqF285Gr04gb", "4de75497fff3030168e8aa6dca23ffeb332b1bc8c25d0bf3507ceadac953ae9c"),
  voice("YyKcxPG7iIgS3jsK", "3169d74b47a54d1eb15e4c243f56393abe9fe90c7e1c308ecf96ee67618b152a"),
  voice("zUCxzrOrugTSis03", "ff1d0735b8b45710462b1d1f846da040f970c6eb62c7c2f36dbfb8e5bde74f1e"),
  voice("JOW0vchyswkQUMDS", "cc9ac1107b0ffce282374a19beb7bfa95847724e6b7afbac991b4ae4277d5e6d"),
  voice("dME3IWyZBvmh1n1q", "09ab315c7f4b72b4d71e66cb756184cedfb1f14d222d096e115bf95bfe7b29dc"),
  voice("Zn7g6NxLqXlJb7Qi", "baea0ea9506f3237a5ebfc61afb7c72dbd189c5603b199ef42fbb00dbda379e0"),
  voice("gfP44RlHwr2kEwk7", "bcc207a73b7885e45b49ab633d3377a10158292e3a7cef9cd6764ad107f1cb9b"),
  voice("CF0NgaMwHMMrHZn0", "dc537478eaadc1a5257fcda2e3501ab81e14c111a5d95a5838f350db2afd0f1a"),
  voice("4rdlkbxRv4m3UQTW", "1825368996affd46d115dc77a8e3b0b07dbc375e86109f8e3db44897d842c079"),
  voice("xPDpsV3F592srkjA", "a09f615b0084980ebc4076d71550bf73ccd8d4df076bbbee4a9beb523a1379d9"),
  voice("nOykTmcH9ydsGGIc", "2ff2db91e70648623df8d42c0dcd7c336b2f14cb4362d602a20f292a4d862154"),
  voice("lX3LavMNdlIbgEHH", "d3f9429205e5906dcd3c78edaf7c9d5148c7e389e34c82c86f72f154adb5d923"),
  voice("dGyGDKo2osj7h3s7", "83900e020c14946426614c6553c5a138ba6277e1aaa69832223bd0f0f8b73893"),
  voice("cXoIXJ2llS8S0WOW", "a05944e4c69d61d10d66f689175ba0b081930df2d77b22f04d00ac40d3d69ecb"),
  voice("GXaSqMEmOg12OIYb", "bfa37bac98aefbb9de80f792c47d01a0f9e3b94e73776169040c249c8b722759"),
  voice("xO8xQo3BrB8FuI6J", "63ab4b15427844a804480a1603774262e8903dee33cb279e2749860dbfaedd10"),
  voice("cYtsRSxV5q9IMehn", "b30fa847686ec1eb6be8c5bea4b6a5c5076ea66c3ff053cf98210a155d8aad1e"),
  voice("gSgG5Tor0GPEnqzC", "a83430cc022b85c83753f859f9e44f406651646dab994fced8ef7a9a88005971"),
  voice("NIWoEurJHMJjyUTe", "bc8a8fcb95bb4f32d2d4376aa69d81b186b3ba2f8e9b6cb6a403b2b194590e85"),
  voice("y2eiKxtQo2B67deU", "b3cea6789aeb58822af16ba08c4e5105d7febb840dcb67b47f426c19d1a8f209"),
  voice("QXNr0SvkukLB4wPq", "f390c09f5e279c0f2171995a534b92f5ca5c83443906879da68fc27445f89d89"),
  { path: "phonon-voices/voices.jsonl", url: `${VOICES}/voices.jsonl`, bytes: 53602, sha256: "50a7de1a03d86e95fa6c490e8dda15dd74e764d3ec3f851253fa806cf2a9c5c6" },
];

export const SPEAKING_PROGRAM = `phonon-program/phonon${process.platform === "win32" ? ".exe" : ""}`;
const PUBLISHED = "https://github.com/hoangvu12/tako/releases/download/voice-programs";
const program = (name: string, bytes: number, sha256: string, unzippedBytes: number): readonly ModelFile[] =>
  [{ path: `${SPEAKING_PROGRAM}.gz`, url: `${PUBLISHED}/${name}`, bytes, sha256, unzipsTo: { path: SPEAKING_PROGRAM, bytes: unzippedBytes, isProgram: true } }];
const PROGRAMS: Readonly<Record<string, readonly ModelFile[]>> = {
  "win32-x64": program("phonon-9f321ec5-win32-x64.exe.gz", 9299615, "64b577766810f46597ef507d3f2d10da14109b3288b837097215396e565a8d8c", 24953344),
  "darwin-arm64": program("phonon-9f321ec5-darwin-arm64.gz", 8733173, "58e71bd0d2986175882178dc58ee177068ed7b8140b402c9d59ac0c2c30ee4d4", 20797520),
};
export const SPEAKING_PROGRAM_FILES: readonly ModelFile[] = PROGRAMS[`${process.platform}-${process.arch}`] ?? [];
