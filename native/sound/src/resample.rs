use std::f64::consts::PI;

const ZERO_CROSSINGS: f64 = 32.0;

pub struct Resampler {
    step: usize,
    phases: Vec<Vec<f32>>,
    waiting: Vec<f32>,
    phase: usize,
}

fn greatest_common_divisor(a: usize, b: usize) -> usize {
    if b == 0 { a } else { greatest_common_divisor(b, a % b) }
}

fn blackman(at: f64) -> f64 {
    0.42 + 0.5 * (PI * at).cos() + 0.08 * (2.0 * PI * at).cos()
}

impl Resampler {
    pub fn new(from: u32, to: u32) -> Self {
        let shared = greatest_common_divisor(from as usize, to as usize);
        let (step, phase_count) = (from as usize / shared, to as usize / shared);
        let passed = f64::from(to.min(from)) / f64::from(from);
        let half = (ZERO_CROSSINGS / passed).ceil() as usize;
        let phases = (0..phase_count).map(|phase| {
            let taps: Vec<f64> = (0..2 * half).map(|tap| {
                let away = tap as f64 + 1.0 - half as f64 - phase as f64 / phase_count as f64;
                let turned = PI * away * passed;
                let sinc = if turned == 0.0 { 1.0 } else { turned.sin() / turned };
                if away.abs() < half as f64 { sinc * blackman(away / half as f64) } else { 0.0 }
            }).collect();
            let sum: f64 = taps.iter().sum();
            taps.iter().map(|tap| (tap / sum) as f32).collect()
        }).collect();
        Self { step, phases, waiting: vec![0.0; half - 1], phase: 0 }
    }

    pub fn push(&mut self, sound: &[f32]) -> Vec<f32> {
        self.waiting.extend_from_slice(sound);
        let (taps, mut start, mut made) = (self.phases[0].len(), 0, Vec::new());
        while start + taps <= self.waiting.len() {
            made.push(self.waiting[start..start + taps].iter().zip(&self.phases[self.phase]).map(|(sample, tap)| sample * tap).sum());
            let next = self.phase + self.step;
            start += next / self.phases.len();
            self.phase = next % self.phases.len();
        }
        self.waiting.drain(..start.min(self.waiting.len()));
        made
    }

    pub fn finish(mut self) -> Vec<f32> {
        self.push(&vec![0.0; self.phases[0].len() / 2])
    }
}
