// Licenses: NeuTTS Mini 1 NeuTTS Open License 1.1 (Neuphonic), whose text and notices come with it; the recordings of its voices CC-BY-4.0, credited in VOICES.md.
import type { ModelFile } from "./models.ts";

const MODEL = "https://github.com/hoangvu12/tako-voices/releases/download/neutts-mini-1";
const VOICES = "https://raw.githubusercontent.com/neuphonic/neutts/dfd1c3c88297c190f69ca6b7f7b3431373a211fa/neutts/voices";
const model = (name: string, bytes: number, sha256: string): ModelFile => ({ path: `neutts/${name}`, url: `${MODEL}/${name}`, bytes, sha256 });
const voice = (name: string, bytes: number, sha256: string): ModelFile => ({ path: `neutts/voices/${name}`, url: `${VOICES}/${name}`, bytes, sha256 });

export const NEUTTS_FILES: readonly ModelFile[] = [
  model("neutts-backbone-q8_0.gguf", 54083840, "03385d49ed39ff33cb560cb996b4d687c2bd504d9f9cc4bc1e829ee6deb7c119"),
  model("neutts-decoder-q8_0.gguf", 24452704, "3d08dd4dc9ba827b15aa14dc6e3f84bf5fee78d72f4e70ceb204090025bdc72d"),
  model("LICENSE", 11078, "bd94b97b12bd2f5f70a2d54b51e74a4a9cc057f18684f51492b51f2a8fef2fe9"),
  model("THIRD_PARTY_NOTICES.md", 2672, "a1cf8fc7ee62733b4317812413832543aedfdb2b0d86baee39118e7198c697ef"),
  model("Apache-2.0.txt", 11358, "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"),
  voice("voices.json", 3713, "48f770a796dad643db58cdfca0c63c14832e18c2eea629d8372e19a0b6e529c4"),
  voice("VOICES.md", 5002, "1f995233b59aa349059630d82ee53ab73ae19fdb6ebec36be196b68b5c07fbaf"),
  voice("arthur.mtv", 57572, "695b56bd17746bbe4a361a767b16325086f1c80012b412a7e71ca403f6152b65"),
  voice("nora.mtv", 88424, "1e4c43d6a50ba9e9f0c074ce9383d772e352a80f75b6c2a681a1a3d8073fb361"),
  voice("jonas.mtv", 82200, "d786538fcb55b40fbfd677c56332b15f49d9d0dd5dc8e7e1f081404aa1c9d0c2"),
  voice("lena.mtv", 90368, "c87c646086f377028a60ca9fac779ec1f45180f9f8c6570dd107aa53677efb63"),
  voice("javier.mtv", 82172, "df9b1f828d97fc0dc2b7f80230481dc4ca28b8c43a0f584d05a091a744efe669"),
  voice("valeria.mtv", 90380, "cd31af6843e7782edeaef8fd7d22e77b96b0254d98ef2aff7705c808411204c2"),
  voice("camille.mtv", 80180, "40803ece455a4b124c60212cee381cecb121b52a790bd5ebd4b898ee49b962a0"),
  voice("louis.mtv", 80144, "695f293111e0cb258c0b1f9384f84c8825c9d9c255ea140c8da04462710a25bf"),
  voice("elise.mtv", 86300, "20858b7ca7064ee1c8b44224b1f1870ec3fa6598b41e95635b438256ccd3c3c4"),
  voice("giulia.mtv", 94520, "997a2f16a32c73a2d1cc2d9454d27bf46f06d3ffbbf8bd81b003fe9660e5e3c8"),
  voice("luca.mtv", 100684, "3bb79714f5f401de67c82b89358d4b4320a4f41d3bd252f5e59e6d8b4b1169f7"),
  voice("minji.mtv", 90376, "1a80ca5b32a7c29dd18b892be07ab21c6abacbcdab50291b67402de67fdfa1b7"),
  voice("junho.mtv", 92480, "23be50ea64bec5ad09e2f0cd9858e066af330e5c39a239657ec90d8d927cbcdf"),
  voice("rafael.mtv", 80120, "03527b14499caf0c7a2a5f3860605670b00c55a6ffc57b33d8220534bb60ee31"),
  voice("sofia.mtv", 82208, "9e86ff5e25ab002020fd31c07bbdfae3a9909e4df8074e5e0473491bff7a53d8"),
  voice("wei.mtv", 88508, "cc5b07399c4ed3b24f3c9be91e3d8d4f5c045bae2b9ea690cff7417f5181c1f8"),
  voice("lin.mtv", 96704, "f28e145a4f805ae203ab2c3ec74643fc57718c128a0102a35874d84492d9826d"),
  voice("jun.mtv", 84380, "340f5914012af3228d533ec9e0a46480966653b01b51673e64b5c8744ae3ca02"),
];

export const NEUTTS_VOICE_MAKER_FILES: readonly ModelFile[] = [
  model("neutts-voice-encoder-q8_0.gguf", 49207712, "716fae94ff76eabd4dca162e6b07f37f4c8b020478bf67ee84dc0b7f9a7a4f08"),
];

const FOLDER = "neutts-program";
export const NEUTTS_PROGRAM = `${FOLDER}/tako-neutts${process.platform === "win32" ? ".exe" : ""}`;
export const NEUTTS_TEXT_DATA = `${FOLDER}/neutts-data`;
const PUBLISHED = "https://github.com/hoangvu12/tako/releases/download/voice-programs";
const BESIDE_THE_PROGRAM: ReadonlyArray<readonly [path: string, bytes: number]> = [
  ["LICENSE", 11078], ["THIRD_PARTY_NOTICES.md", 3297], ["licenses/ICU.txt", 27718], ["licenses/arm-optimized-routines.txt", 1087], ["licenses/ggml.txt", 1078],
  ["licenses/jieba.txt", 1075], ["licenses/kleidiai.txt", 10280], ["licenses/llama.cpp.txt", 1078], ["licenses/mecab.txt", 4411], ["licenses/openjtalk.txt", 2808], ["licenses/openjtalk_dic.txt", 5865], ["licenses/pypinyin.txt", 1105], ["licenses/pypinyin_dict.txt", 1076], ["licenses/sentencepiece.txt", 11358],
  ["neutts-data/base/acronyms.txt", 249], ["neutts-data/english/acronyms.txt", 447], ["neutts-data/french/acronyms.txt", 26], ["neutts-data/german/acronyms.txt", 208],
  ["neutts-data/korean/acronyms.txt", 40], ["neutts-data/portuguese/acronyms.txt", 32], ["neutts-data/spanish/acronyms.txt", 48], ["neutts-data/zh_g2p.bin", 14364384],
];
const program = (name: string, bytes: number, sha256: string, programName: string, programBytes: number): readonly ModelFile[] => [{
  path: `${FOLDER}/${name}`, url: `${PUBLISHED}/${name}`, bytes, sha256,
  keepFromArchive: [...BESIDE_THE_PROGRAM.map(([file, size]) => ({ from: file, path: `${FOLDER}/${file}`, bytes: size })), { from: programName, path: NEUTTS_PROGRAM, bytes: programBytes, isProgram: true }],
}];
const PROGRAMS: Readonly<Record<string, readonly ModelFile[]>> = {
  "darwin-arm64": program("neutts-dfd1c3c8-darwin-arm64.tgz", 8281116, "c3a19b75dd8a2c97a535c5cf98c4429be96202ae0f32b05ec466d67892ccbc69", "tako-neutts", 9649880),
  "linux-x64": program("neutts-dfd1c3c8-linux-x64.tgz", 9486877, "0c8accd34c83f4c37d9238853048cbfadfe6fb1b3da8a375625a13d0a6c2b4a4", "tako-neutts", 12523544),
  "win32-x64": program("neutts-dfd1c3c8-win32-x64.tgz", 8713630, "82a8ec1569cfe909bb92f4972a6c1f0924727e41049604b58b3555b0a191c031", "tako-neutts.exe", 10155008),
};
export const NEUTTS_PROGRAM_FILES: readonly ModelFile[] = PROGRAMS[`${process.platform}-${process.arch}`] ?? [];
