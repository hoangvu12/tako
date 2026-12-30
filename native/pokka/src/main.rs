use pokka_core::chunking::default_max_tokens;
use pokka_core::{
    default_chunk_max_steps, filter_silence_stop, pause_samples, short_chunk_silence_samples,
    vad_pack_voice, GenParams, PokkaFrontend, Runtime, SilenceStopMonitor, StreamSilenceTrimmer,
    DEFAULT_FADE_SAMPLES, SAMPLE_RATE,
};
use std::collections::HashSet;
use std::io::{self, BufRead, Write};
use std::path::Path;
use std::sync::mpsc::{channel, Receiver};
use std::sync::{Arc, Mutex};

const END_OF_REQUEST: u8 = 0;
const BETWEEN_FIELDS: char = '\u{1f}';
const FIRST_CHUNK_TOKENS: usize = 25;
const MOST_OWN_VOICE_SAMPLES: usize = 10 * SAMPLE_RATE as usize;
const VOICE_WIDTH: usize = 32;

type Stopped = Arc<Mutex<HashSet<u32>>>;

struct Request {
    id: u32,
    work: Work,
}

enum Work {
    Speak { language: String, voice: String, text: String },
    Copy { sound: String, voice: String },
}

#[derive(Clone, Copy)]
enum Answer {
    Ready = b'R' as isize,
    Sound = b'S' as isize,
    Done = b'D' as isize,
    Failed = b'F' as isize,
}

fn answer(id: u32, kind: Answer, payload: &[u8]) {
    let mut out = io::stdout().lock();
    let mut head = vec![kind as u8];
    head.extend(id.to_le_bytes());
    head.extend((payload.len() as u32).to_le_bytes());
    if out.write_all(&head).and_then(|_| out.write_all(payload)).and_then(|_| out.flush()).is_err() {
        std::process::exit(0);
    }
}

fn answer_sound(id: u32, samples: &[f32]) {
    let pcm: Vec<u8> = samples.iter().flat_map(|x| ((x.clamp(-1.0, 1.0) * 32_767.0).round() as i16).to_le_bytes()).collect();
    answer(id, Answer::Sound, &pcm);
}

fn request_in(bytes: Vec<u8>, stopped: &Stopped) -> Option<Request> {
    let text = String::from_utf8(bytes).ok()?;
    let mut fields = text.split(BETWEEN_FIELDS).map(str::to_string);
    let kind = fields.next()?;
    let id = fields.next()?.parse().ok()?;
    let work = match kind.as_str() {
        "speak" => Work::Speak { language: fields.next()?, voice: fields.next()?, text: fields.next()? },
        "copy" => Work::Copy { sound: fields.next()?, voice: fields.next()? },
        "stop" => {
            stopped.lock().unwrap().insert(id);
            return None;
        }
        _ => return None,
    };
    Some(Request { id, work })
}

fn requests(stopped: Stopped) -> Receiver<Request> {
    let (send, receive) = channel();
    std::thread::spawn(move || {
        let mut input = io::stdin().lock();
        loop {
            let mut bytes = Vec::new();
            match input.read_until(END_OF_REQUEST, &mut bytes) {
                Ok(_) if bytes.pop() == Some(END_OF_REQUEST) => {}
                _ => std::process::exit(0),
            }
            if let Some(request) = request_in(bytes, &stopped) {
                let _ = send.send(request);
            }
        }
    });
    receive
}

fn floats_in(file: &str) -> Result<Vec<f32>, String> {
    let bytes = std::fs::read(file).map_err(|error| error.to_string())?;
    Ok(bytes.chunks_exact(4).map(|four| f32::from_le_bytes([four[0], four[1], four[2], four[3]])).collect())
}

fn voice_called(runtime: &Runtime, name: &str) -> Result<Vec<f32>, String> {
    if !Path::new(name).is_absolute() {
        return Ok(runtime.resolve_voice(name, None)?.1.to_vec());
    }
    let own = floats_in(name)?;
    if own.is_empty() || own.len() % VOICE_WIDTH != 0 {
        return Err("this is no voice".into());
    }
    Ok(own)
}

fn speak(runtime: &Runtime, frontend: &PokkaFrontend, request: (u32, &str, &str, &str), stopped: &Stopped) -> Result<(), String> {
    let (id, spoken, voice, text) = request;
    let language = spoken.split('-').next().unwrap_or(spoken);
    let variety = if spoken == "en" { Some("en-US") } else { spoken.contains('-').then_some(spoken) };
    let voice = voice_called(runtime, voice)?;
    let is_stopped = || stopped.lock().unwrap().contains(&id);
    let chunks = pokka_core::chunking::split(text, default_max_tokens(language), true, FIRST_CHUNK_TOKENS, |part| {
        Ok::<_, String>(frontend.encode(language, part, variety).len())
    })?;
    let last = chunks.len().saturating_sub(1);
    for (at, (chunk, ends_paragraph)) in chunks.iter().enumerate() {
        if is_stopped() {
            return Ok(());
        }
        let tokens = frontend.encode(language, chunk, variety);
        let mut silence = short_chunk_silence_samples(chunk, tokens.len()).map(SilenceStopMonitor::new);
        let mut trimmer = StreamSilenceTrimmer::new(DEFAULT_FADE_SAMPLES);
        let params = GenParams { max_steps: default_chunk_max_steps(tokens.len()), seed: GenParams::default().seed + at as u64, ..GenParams::default() };
        runtime.stream(&tokens, &voice, &params, |samples| {
            let (kept, goes_on) = filter_silence_stop(&mut silence, samples);
            if let Some(sound) = trimmer.push(kept) {
                answer_sound(id, &sound);
            }
            goes_on && !is_stopped()
        })?;
        if let Some(sound) = trimmer.finish() {
            answer_sound(id, &sound);
        }
        if at < last {
            answer_sound(id, &vec![0.0; pause_samples(*ends_paragraph)]);
        }
    }
    Ok(())
}

fn copy(runtime: &Runtime, sound: &str, voice: &str) -> Result<(), String> {
    let speech = vad_pack_voice(&floats_in(sound)?, MOST_OWN_VOICE_SAMPLES);
    let bytes: Vec<u8> = runtime.encode_voice(&speech)?.iter().flat_map(|x| x.to_le_bytes()).collect();
    std::fs::write(voice, bytes).map_err(|error| error.to_string())
}

fn has_card() -> bool {
    let wanted = wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::HighPerformance, ..Default::default() };
    pollster::block_on(wgpu::Instance::default().request_adapter(&wanted)).is_some_and(|found| found.get_info().device_type != wgpu::DeviceType::Cpu)
}

fn loaded(model: &str, runs_on: &str) -> Result<(Runtime, String), String> {
    let runtime = Runtime::new(model, true, runs_on)?;
    if runs_on != "auto" || runtime.name() != "cpu" || !has_card() {
        return Ok((runtime, String::new()));
    }
    Ok(match Runtime::new(model, true, "gpu") {
        Ok(on_card) => (on_card, String::new()),
        Err(why) => (runtime, why),
    })
}

fn main() {
    let given: Vec<String> = std::env::args().skip(1).collect();
    let [model, runs_on] = given.as_slice() else {
        eprintln!("usage: tako-pokka <model folder> <auto|cpu|wgpu>");
        std::process::exit(2);
    };
    let stopped = Stopped::default();
    let requests = requests(stopped.clone());
    let ready = loaded(model, runs_on).and_then(|runtime| Ok((runtime, PokkaFrontend::from_bundle_dir(model)?)));
    let ((runtime, why_no_card), frontend) = ready.unwrap_or_else(|error| {
        eprintln!("{error}");
        std::process::exit(1);
    });
    answer(0, Answer::Ready, [runtime.name(), &runtime.device_name(), &why_no_card].join(&BETWEEN_FIELDS.to_string()).as_bytes());
    for Request { id, work } in requests {
        let outcome = match &work {
            Work::Speak { language, voice, text } => speak(&runtime, &frontend, (id, language, voice, text), &stopped),
            Work::Copy { sound, voice } => copy(&runtime, sound, voice),
        };
        match outcome {
            Ok(()) => answer(id, Answer::Done, &[]),
            Err(error) => answer(id, Answer::Failed, error.as_bytes()),
        }
        stopped.lock().unwrap().remove(&id);
    }
}
