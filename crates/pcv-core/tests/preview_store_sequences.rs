use std::collections::BTreeMap;

use pcv_core::conversion_preview::{sample_level, PREVIEW_GRID_SIDE};
use pcv_core::conversion_preview::{PreviewPoint, PreviewSource, PreviewStore};

const SIDE: f64 = 160.0;
const CELL: f64 = SIDE / PREVIEW_GRID_SIDE as f64;
const SEQUENCES: u64 = 200;
const STEPS_PER_SEQUENCE: usize = 40;
const SMALL_CAP: u64 = 300;
const CELLS_USED: u64 = 6;
const MAX_POINTS_PER_ADD: u64 = 80;
const SCANNED_INDICES: u64 = 1 << 24;

struct Dice(u64);

impl Dice {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn below(&mut self, limit: u64) -> u64 {
        self.next() % limit
    }
}

fn store() -> PreviewStore {
    PreviewStore::new(
        PreviewSource {
            bounds_min: [0.0, 0.0, 0.0],
            bounds_max: [SIDE, SIDE, 1.0],
            total_points: 1_100_000,
            has_color: true,
        },
        SMALL_CAP,
    )
    .expect("store")
}

fn indices_kept_from_the_start(coarseness: u32) -> Vec<u64> {
    (0..SCANNED_INDICES)
        .filter(|&i| sample_level(i) >= coarseness)
        .collect()
}

fn kept_points(
    pool: &[u64],
    next: &mut usize,
    count: u64,
    cell: u64,
    coarseness: u32,
) -> Vec<PreviewPoint> {
    let (ix, iy) = (
        cell % PREVIEW_GRID_SIDE as u64,
        cell / PREVIEW_GRID_SIDE as u64,
    );
    let mut points = Vec::new();
    while (points.len() as u64) < count && *next < pool.len() {
        let index = pool[*next];
        *next += 1;
        if sample_level(index) < coarseness {
            continue;
        }
        points.push(PreviewPoint {
            index,
            position: [(ix as f64 + 0.5) * CELL, (iy as f64 + 0.5) * CELL, 0.5],
            rgb: [(index % 65_536) as u16, 0, 0],
            intensity: (index % 60_000) as u16,
            classification: 2,
        });
    }
    points
}

fn assert_last_sent_keys_read_as_sent(
    store: &PreviewStore,
    sent: &BTreeMap<String, Vec<u8>>,
    context: &str,
) {
    for (key, bytes) in sent {
        assert_eq!(
            store.read_node(key).as_ref(),
            Ok(bytes),
            "{key} of the last update no longer reads as it was sent ({context})"
        );
    }
}

#[test]
fn every_key_of_the_last_update_reads_as_sent_whatever_adds_coarsenings_and_stops_follow() {
    let pool = indices_kept_from_the_start(store().coarseness());
    let mut coarsenings_after_an_update = 0;
    for seed in 0..SEQUENCES {
        let mut dice = Dice(seed);
        let mut store = store();
        let mut next = dice.below(pool.len() as u64 / 2) as usize;
        let mut sent: BTreeMap<String, Vec<u8>> = BTreeMap::new();
        for step in 0..STEPS_PER_SEQUENCE {
            if dice.below(3) == 0 {
                if let Some(update) = store.publish() {
                    sent = update
                        .nodes
                        .iter()
                        .map(|n| (n.key.clone(), store.read_node(&n.key).expect("fresh key")))
                        .collect();
                }
            } else {
                let before = store.coarseness();
                let count = 1 + dice.below(MAX_POINTS_PER_ADD);
                let cell = dice.below(CELLS_USED) * 17;
                let points = kept_points(&pool, &mut next, count, cell, store.coarseness());
                store.add(&points);
                if store.coarseness() > before && !sent.is_empty() {
                    coarsenings_after_an_update += 1;
                }
            }
            assert_last_sent_keys_read_as_sent(&store, &sent, &format!("seed {seed}, step {step}"));
        }
    }
    assert!(
        coarsenings_after_an_update >= SEQUENCES / 4,
        "only {coarsenings_after_an_update} coarsenings came after an update was sent"
    );
}
