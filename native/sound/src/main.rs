mod resample;

use resample::Resampler;
use std::fs::File;
use std::io::{BufWriter, Seek, SeekFrom, Write};
use symphonia::core::codecs::registry::CodecRegistry;
use symphonia::core::errors::Error;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::TrackType;
use symphonia::core::io::MediaSourceStream;
use symphonia_adapter_libopus::OpusDecoder;

const RATE: u32 = 24_000;
const HEADER_BYTES: u32 = 44;

enum Refused {
    CannotOpen = 3,
    NoSound = 4,
    TooLong = 5,
    CannotWrite = 6,
}

struct Wav {
    file: BufWriter<File>,
    samples: u32,
}

impl Wav {
    fn new(path: &str) -> std::io::Result<Self> {
        let mut file = BufWriter::new(File::create(path)?);
        file.write_all(&[0; HEADER_BYTES as usize])?;
        Ok(Self { file, samples: 0 })
    }

    fn add(&mut self, sound: &[f32]) -> std::io::Result<()> {
        self.samples += sound.len() as u32;
        sound.iter().try_for_each(|sample| self.file.write_all(&((sample.clamp(-1.0, 1.0) * 32_767.0).round() as i16).to_le_bytes()))
    }

    fn finish(mut self) -> std::io::Result<()> {
        let bytes = self.samples * 2;
        self.file.seek(SeekFrom::Start(0))?;
        self.file.write_all(b"RIFF")?;
        self.file.write_all(&(HEADER_BYTES - 8 + bytes).to_le_bytes())?;
        self.file.write_all(b"WAVEfmt ")?;
        self.file.write_all(&16_u32.to_le_bytes())?;
        for number in [1_u16, 1] {
            self.file.write_all(&number.to_le_bytes())?;
        }
        for number in [RATE, RATE * 2] {
            self.file.write_all(&number.to_le_bytes())?;
        }
        for number in [2_u16, 16] {
            self.file.write_all(&number.to_le_bytes())?;
        }
        self.file.write_all(b"data")?;
        self.file.write_all(&bytes.to_le_bytes())?;
        self.file.flush()
    }
}

fn codecs() -> CodecRegistry {
    let mut codecs = CodecRegistry::new();
    symphonia::default::register_enabled_codecs(&mut codecs);
    codecs.register_audio_decoder::<OpusDecoder>();
    codecs
}

fn plain(from: &str, to: &str, most_seconds: u32) -> Result<(), Refused> {
    let source = MediaSourceStream::new(Box::new(File::open(from).map_err(|_| Refused::CannotOpen)?), Default::default());
    let mut media = symphonia::default::get_probe().probe(&Hint::new(), source, Default::default(), Default::default()).map_err(|_| Refused::CannotOpen)?;
    let track = media.default_track(TrackType::Audio).ok_or(Refused::NoSound)?;
    let track_id = track.id;
    let kind = track.codec_params.as_ref().and_then(|params| params.audio()).ok_or(Refused::CannotOpen)?;
    let mut decoder = codecs().make_audio_decoder(kind, &Default::default()).map_err(|_| Refused::CannotOpen)?;

    let mut wav = Wav::new(to).map_err(|_| Refused::CannotWrite)?;
    let mut resampler: Option<(u32, Resampler)> = None;
    let mut interleaved: Vec<f32> = Vec::new();
    while let Ok(Some(packet)) = media.next_packet() {
        if packet.track_id != track_id {
            continue;
        }
        let sound = match decoder.decode(&packet) {
            Ok(sound) => sound,
            Err(Error::DecodeError(_)) => continue,
            Err(_) => break,
        };
        let (rate, channels) = (sound.spec().rate(), sound.spec().channels().count());
        sound.copy_to_vec_interleaved(&mut interleaved);
        let mono: Vec<f32> = interleaved.chunks_exact(channels).map(|frame| frame.iter().sum::<f32>() / channels as f32).collect();
        if resampler.as_ref().is_none_or(|(before, _)| *before != rate) {
            if let Some((_, before)) = resampler.take() {
                wav.add(&before.finish()).map_err(|_| Refused::CannotWrite)?;
            }
            resampler = Some((rate, Resampler::new(rate, RATE)));
        }
        if let Some((_, resampler)) = &mut resampler {
            wav.add(&resampler.push(&mono)).map_err(|_| Refused::CannotWrite)?;
        }
        if wav.samples > most_seconds * RATE {
            return Err(Refused::TooLong);
        }
    }
    let (_, resampler) = resampler.ok_or(Refused::NoSound)?;
    wav.add(&resampler.finish()).and_then(|_| wav.finish()).map_err(|_| Refused::CannotWrite)
}

fn main() {
    let given: Vec<String> = std::env::args().skip(1).collect();
    let [from, to, most_seconds] = given.as_slice() else {
        eprintln!("usage: tako-sound <sound or video> <wav to write> <most seconds>");
        std::process::exit(2);
    };
    if let Err(refused) = plain(from, to, most_seconds.parse().expect("a number of seconds")) {
        std::process::exit(refused as i32);
    }
}
