use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

pub struct ByteBudget {
    limit: u64,
    usage: Mutex<Usage>,
    released: Condvar,
}

#[derive(Default)]
struct Usage {
    held: u64,
    peak: u64,
}

pub struct HeldBytes<'a> {
    budget: &'a ByteBudget,
    bytes: u64,
}

impl ByteBudget {
    pub fn new(limit: u64) -> Self {
        Self {
            limit,
            usage: Mutex::new(Usage::default()),
            released: Condvar::new(),
        }
    }

    pub fn hold(&self, bytes: u64) -> HeldBytes<'_> {
        let mut usage = self.lock();
        while usage.held > 0 && usage.held.saturating_add(bytes) > self.limit {
            usage = self
                .released
                .wait(usage)
                .unwrap_or_else(PoisonError::into_inner);
        }
        usage.held = usage.held.saturating_add(bytes);
        usage.peak = usage.peak.max(usage.held);
        HeldBytes {
            budget: self,
            bytes,
        }
    }

    pub fn peak(&self) -> u64 {
        self.lock().peak
    }

    fn lock(&self) -> MutexGuard<'_, Usage> {
        self.usage.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Drop for HeldBytes<'_> {
    fn drop(&mut self) {
        let mut usage = self.budget.lock();
        usage.held = usage.held.saturating_sub(self.bytes);
        self.budget.released.notify_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn peak_never_exceeds_the_limit_when_every_request_fits() {
        let budget = ByteBudget::new(100);
        std::thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| {
                    for _ in 0..200 {
                        let _held = budget.hold(30);
                        std::thread::yield_now();
                    }
                });
            }
        });
        assert!(budget.peak() <= 100, "peak {}", budget.peak());
        assert!(budget.peak() >= 30);
    }

    #[test]
    fn a_request_larger_than_the_limit_runs_alone() {
        let budget = ByteBudget::new(100);
        std::thread::scope(|scope| {
            for bytes in [500, 40, 500, 40] {
                let budget = &budget;
                scope.spawn(move || drop(budget.hold(bytes)));
            }
        });
        assert_eq!(budget.peak(), 500);
    }
}
