//! Hybrid logical clock: timestamps that sort by time, survive clock drift between
//! devices, and never tie.

use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub struct Clock {
    device: String,
    last: Mutex<(i64, u32)>,
}

impl Clock {
    pub fn new(device: impl Into<String>) -> Self {
        Self {
            device: device.into(),
            last: Mutex::new((0, 0)),
        }
    }

    pub fn device(&self) -> &str {
        &self.device
    }

    /// A stamp later than every stamp issued or observed so far.
    pub fn tick(&self) -> String {
        self.tick_at(now_ms())
    }

    fn tick_at(&self, now: i64) -> String {
        let mut last = self.last.lock().unwrap_or_else(|e| e.into_inner());
        *last = if now > last.0 {
            (now, 0)
        } else {
            (last.0, last.1 + 1)
        };
        format!("{:013}-{:06}-{}", last.0, last.1, self.device)
    }

    /// Moves this clock past a stamp received from another device or read from disk.
    pub fn observe(&self, stamp: &str) {
        let mut parts = stamp.splitn(3, '-');
        let (Some(ms), Some(count)) = (parts.next(), parts.next()) else {
            return;
        };
        let (Ok(ms), Ok(count)) = (ms.parse::<i64>(), count.parse::<u32>()) else {
            return;
        };
        let mut last = self.last.lock().unwrap_or_else(|e| e.into_inner());
        *last = (*last).max((ms, count));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stamps_keep_rising_when_the_system_clock_goes_back() {
        let clock = Clock::new("a");
        let first = clock.tick_at(1000);
        let second = clock.tick_at(900);
        assert!(second > first);
    }

    #[test]
    fn a_stamp_issued_after_observing_another_device_wins() {
        let clock = Clock::new("a");
        let remote = "9999999999999-000004-zzz";
        clock.observe(remote);
        assert!(clock.tick_at(1000).as_str() > remote);
    }
}
