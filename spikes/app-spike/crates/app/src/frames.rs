//! Frame timing: how long each frame's CPU work took and how often frames came.
//!
//! `begin` is called at the top of the root view's render and `end` from a
//! canvas painted last, so `end - begin` covers building the element tree,
//! layout, prepaint and paint for the whole window (not GPU time).

use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Frames {
    begun: Option<Instant>,
    last_begin: Option<Instant>,
    pub cpu: Vec<Duration>,
    pub interval: Vec<Duration>,
    pub events: u64,
}

impl Frames {
    pub fn begin(&mut self) {
        let now = Instant::now();
        if let Some(prev) = self.last_begin {
            self.interval.push(now - prev);
        }
        self.last_begin = Some(now);
        self.begun = Some(now);
    }

    pub fn end(&mut self) {
        if let Some(b) = self.begun.take() {
            self.cpu.push(b.elapsed());
        }
    }

    /// One line of percentiles, then starts a new window of samples.
    pub fn report(&mut self, label: &str, over: Duration) -> String {
        let line = format!(
            "{label} frames={} fps={:.1} events/s={:.0} cpu_ms p50={:.2} p95={:.2} p99={:.2} max={:.2} interval_ms p50={:.1} p95={:.1} max={:.1}",
            self.cpu.len(),
            self.cpu.len() as f64 / over.as_secs_f64(),
            self.events as f64 / over.as_secs_f64(),
            pct(&self.cpu, 0.50), pct(&self.cpu, 0.95), pct(&self.cpu, 0.99), pct(&self.cpu, 1.0),
            pct(&self.interval, 0.50), pct(&self.interval, 0.95), pct(&self.interval, 1.0),
        );
        self.cpu.clear();
        self.interval.clear();
        self.events = 0;
        line
    }
}

fn pct(v: &[Duration], p: f64) -> f64 {
    if v.is_empty() {
        return 0.0;
    }
    let mut s: Vec<f64> = v.iter().map(|d| d.as_secs_f64() * 1000.0).collect();
    s.sort_by(|a, b| a.partial_cmp(b).unwrap());
    s[((s.len() - 1) as f64 * p).round() as usize]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percentiles_pick_the_nearest_rank() {
        let v: Vec<Duration> = (1..=100).map(Duration::from_millis).collect();
        assert_eq!(pct(&v, 0.5), 51.0);
        assert_eq!(pct(&v, 1.0), 100.0);
        assert_eq!(pct(&[], 0.5), 0.0);
    }
}
