use std::error::Error;
use std::process::ExitCode;

use tinyasr::SAMPLE_RATE;
use tinyasr::lid::{Model, resample};

const WAV_RATE: u32 = 24_000;
const WAV_HEADER_BYTES: usize = 44;
const USAGE: &str = "tako-speech <silero_vad.onnx> <tinylid.bin> <24 kHz mono 16-bit wav>
Writes one line of JSON: where somebody speaks, in seconds, and which language it is.
Free software under the GNU GPL, version 3 or later; its source is handed out beside it.";

fn listen(detector: &str, languages: &str, recording: &str) -> Result<String, Box<dyn Error>> {
    let mut model = Model::from_file(languages)?;
    model.set_vad(&std::fs::read(detector)?)?;
    let wav = std::fs::read(recording)?;
    let samples: Vec<f32> = wav.get(WAV_HEADER_BYTES..).ok_or("no sound file")?.chunks_exact(2).map(|pair| f32::from(i16::from_le_bytes([pair[0], pair[1]])) / 32768.0).collect();
    let heard = resample(&samples, WAV_RATE, SAMPLE_RATE);
    let seconds = |at: usize| at as f64 / f64::from(SAMPLE_RATE);
    let speech: Vec<String> = model.speech_ranges(&heard).unwrap_or_default().iter().map(|(from, to)| format!("[{:.3},{:.3}]", seconds(*from), seconds(*to))).collect();
    let language = model.detect(&heard, &[]).map_or(String::new(), |(code, sure)| format!(r#","language":"{code}","sure":{sure:.3}"#));
    Ok(format!(r#"{{"speech":[{}]{language}}}"#, speech.join(",")))
}

fn main() -> ExitCode {
    let given: Vec<String> = std::env::args().skip(1).collect();
    let [detector, languages, recording] = given.as_slice() else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    match listen(detector, languages, recording) {
        Ok(found) => {
            println!("{found}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
