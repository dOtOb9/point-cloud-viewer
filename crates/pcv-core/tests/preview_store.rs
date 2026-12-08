use std::collections::{BTreeMap, BTreeSet};

use pcv_core::conversion_preview::{
    initial_coarseness, parse_generation_key, sample_level, MAX_TOTAL_POINTS_WITHOUT_PREVIEW,
    PREVIEW_GRID_SIDE,
};
use pcv_core::conversion_preview::{
    PreviewPoint, PreviewReadError, PreviewReplacement, PreviewSource, PreviewStore,
};
use pcv_core::{encode_node, NodePoint, HEADER_BYTES, POINT_STRIDE};

const SIDE: f64 = 160.0;
const CELL: f64 = SIDE / PREVIEW_GRID_SIDE as f64;
const RETAINED_BYTES_PER_CAPPED_POINT: usize = 3 * (POINT_STRIDE + 1);

fn retained_bytes_limit(cap: u64) -> usize {
    RETAINED_BYTES_PER_CAPPED_POINT * cap as usize
        + PREVIEW_GRID_SIDE * PREVIEW_GRID_SIDE * HEADER_BYTES
}

fn source(total_points: u64, has_color: bool) -> PreviewSource {
    PreviewSource {
        bounds_min: [0.0, 0.0, 0.0],
        bounds_max: [SIDE, SIDE, 10.0],
        total_points,
        has_color,
    }
}

fn point_at(index: u64, x: f64, y: f64) -> PreviewPoint {
    PreviewPoint {
        index,
        position: [x, y, 1.0],
        rgb: [0, 0, 0],
        intensity: (index % 60_000) as u16,
        classification: 2,
    }
}

fn kept_indices(from: u64, count: u64, coarseness: u32) -> Vec<u64> {
    (from..)
        .filter(|&i| sample_level(i) >= coarseness)
        .take(count as usize)
        .collect()
}

fn point_in_cell(index: u64, ix: usize, iy: usize) -> PreviewPoint {
    point_at(index, (ix as f64 + 0.5) * CELL, (iy as f64 + 0.5) * CELL)
}

fn scan_order_grid(points_per_side: u64) -> Vec<PreviewPoint> {
    let step = SIDE / points_per_side as f64;
    (0..points_per_side * points_per_side)
        .map(|i| {
            let x = (i % points_per_side) as f64 * step + step / 2.0;
            let y = (i / points_per_side) as f64 * step + step / 2.0;
            point_at(i, x, y)
        })
        .collect()
}

fn node_point_count(bytes: &[u8]) -> u32 {
    u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]])
}

fn decoded_positions(bytes: &[u8]) -> Vec<(i64, i64)> {
    let origin = |at: usize| f64::from(f32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()));
    let (ox, oy) = (origin(16), origin(20));
    (0..node_point_count(bytes) as usize)
        .map(|i| {
            let base = HEADER_BYTES + i * POINT_STRIDE;
            let rel = |at: usize| {
                f64::from(f32::from_le_bytes(
                    bytes[base + at..base + at + 4].try_into().unwrap(),
                ))
            };
            (
                ((ox + rel(0)) * 1000.0).round() as i64,
                ((oy + rel(4)) * 1000.0).round() as i64,
            )
        })
        .collect()
}

fn all_positions(store: &PreviewStore) -> BTreeSet<(i64, i64)> {
    store
        .published_nodes()
        .iter()
        .flat_map(|node| decoded_positions(&store.read_node(&node.key).expect("read node")))
        .collect()
}

fn add_in_batches(store: &mut PreviewStore, points: &[PreviewPoint], batch: usize) {
    for chunk in points.chunks(batch) {
        store.add(chunk);
    }
}

#[test]
fn makes_no_preview_for_one_million_points_or_fewer() {
    assert!(PreviewStore::new(source(MAX_TOTAL_POINTS_WITHOUT_PREVIEW, false), 1_000).is_none());
    assert!(PreviewStore::new(source(10, false), 1_000).is_none());
    assert!(
        PreviewStore::new(source(MAX_TOTAL_POINTS_WITHOUT_PREVIEW + 1, false), 1_000).is_some()
    );
}

#[test]
fn starts_coarse_enough_that_the_expected_preview_fits_the_cap() {
    assert_eq!(initial_coarseness(4_000_000, 4_000_000), 0);
    assert_eq!(initial_coarseness(8_000_000, 4_000_000), 1);
    assert_eq!(initial_coarseness(8_000_001, 4_000_000), 2);
    assert_eq!(initial_coarseness(66_848_096, 4_000_000), 5);
    let store = PreviewStore::new(source(66_848_096, false), 4_000_000).expect("store");
    assert_eq!(store.coarseness(), 5);
}

#[test]
fn never_holds_more_points_than_the_cap_however_many_points_come_in() {
    let cap = 5_000;
    let mut store = PreviewStore::new(source(1_100_000, false), cap).expect("store");
    let mut peak = 0;
    for start in (0..3_000_000u64).step_by(65_536) {
        let batch: Vec<PreviewPoint> = (start..start + 65_536)
            .map(|i| {
                point_at(
                    i,
                    (i % 1_600) as f64 * 0.1,
                    (i / 1_600 % 1_600) as f64 * 0.1,
                )
            })
            .collect();
        store.add(&batch);
        assert!(
            store.stored_points() <= cap,
            "stored {} > cap",
            store.stored_points()
        );
        peak = peak.max(store.stored_points());
        assert!(
            store.retained_bytes() <= retained_bytes_limit(cap),
            "retained {} bytes right after adding, for a cap of {cap}",
            store.retained_bytes()
        );
        store.publish();
        assert!(
            store.retained_bytes() <= retained_bytes_limit(cap),
            "retained {} bytes after sending, for a cap of {cap}",
            store.retained_bytes()
        );
    }
    assert!(store.coarseness() > initial_coarseness(1_100_000, cap));
    assert!(
        peak > cap / 4,
        "the store should still fill a fair part of the cap"
    );
}

#[test]
fn coarsening_keeps_a_nested_half_of_the_points() {
    let points = scan_order_grid(1_265);
    let mut fine = PreviewStore::new(source(1_100_000, false), 1_000_000).expect("store");
    add_in_batches(&mut fine, &points, 10_000);
    fine.publish();
    let fine_positions = all_positions(&fine);

    let mut coarse = PreviewStore::new(source(1_100_000, false), 600_000).expect("store");
    add_in_batches(&mut coarse, &points, 10_000);
    coarse.publish();
    let coarse_positions = all_positions(&coarse);

    assert_eq!(fine.coarseness(), initial_coarseness(1_100_000, 600_000));
    assert_eq!(coarse.coarseness(), fine.coarseness() + 1);
    assert!(coarse_positions.is_subset(&fine_positions));
    let ratio = coarse_positions.len() as f64 / fine_positions.len() as f64;
    assert!((0.45..0.55).contains(&ratio), "ratio {ratio}");
}

#[test]
fn keeps_points_evenly_across_the_cells_for_input_in_scan_order() {
    let points = scan_order_grid(1_000);
    let mut store = PreviewStore::new(source(4_000_000, false), 1_000_000).expect("store");
    add_in_batches(&mut store, &points, 65_536);
    let update = store.publish().expect("update");

    assert_eq!(update.nodes.len(), PREVIEW_GRID_SIDE * PREVIEW_GRID_SIDE);
    let mean = store.stored_points() as f64 / update.nodes.len() as f64;
    for node in &update.nodes {
        let ratio = f64::from(node.point_count) / mean;
        assert!(
            (0.75..1.25).contains(&ratio),
            "{} has {} points, mean {mean}",
            node.key,
            node.point_count
        );
    }
}

#[test]
fn keeps_the_key_of_a_cell_whose_points_did_not_change() {
    let mut store = PreviewStore::new(source(2_000_000, false), 1_000_000).expect("store");
    let first: Vec<_> = kept_indices(0, 10, store.coarseness())
        .into_iter()
        .map(|i| point_in_cell(i, 0, 0))
        .collect();
    store.add(&first);
    let update = store.publish().expect("first update");
    assert_eq!(update.nodes.len(), 1);
    assert_eq!(update.nodes[0].key, "cell-0-0@g1");
    assert_eq!(update.nodes[0].position_key, "cell-0-0");
    assert!(update.replacements.is_empty());

    let second: Vec<_> = kept_indices(1_000, 10, store.coarseness())
        .into_iter()
        .map(|i| point_in_cell(i, 5, 3))
        .collect();
    store.add(&second);
    let update = store.publish().expect("second update");
    let keys: BTreeSet<_> = update.nodes.iter().map(|n| n.key.as_str()).collect();
    assert_eq!(keys, BTreeSet::from(["cell-0-0@g1", "cell-5-3@g1"]));
    assert!(update.replacements.is_empty());

    let third: Vec<_> = kept_indices(2_000, 10, store.coarseness())
        .into_iter()
        .map(|i| point_in_cell(i, 0, 0))
        .collect();
    store.add(&third);
    let update = store.publish().expect("third update");
    let keys: BTreeSet<_> = update.nodes.iter().map(|n| n.key.as_str()).collect();
    assert_eq!(keys, BTreeSet::from(["cell-0-0@g2", "cell-5-3@g1"]));
    assert_eq!(
        update.replacements,
        vec![PreviewReplacement {
            old_key: "cell-0-0@g1".into(),
            new_key: "cell-0-0@g2".into()
        }]
    );
    assert!(store.publish().is_none());
}

#[test]
fn a_published_key_keeps_its_content_until_it_is_replaced_and_is_gone_after() {
    let mut store = PreviewStore::new(source(2_000_000, false), 1_000_000).expect("store");
    let indices = kept_indices(0, 20, store.coarseness());
    let first: Vec<_> = indices[..10]
        .iter()
        .map(|&i| point_in_cell(i, 2, 2))
        .collect();
    store.add(&first);
    store.publish();
    let before = store.read_node("cell-2-2@g1").expect("g1");

    let more: Vec<_> = indices[10..]
        .iter()
        .map(|&i| point_in_cell(i, 2, 2))
        .collect();
    store.add(&more);
    assert_eq!(store.read_node("cell-2-2@g1").expect("g1 again"), before);
    assert_eq!(node_point_count(&before), 10);

    store.publish();
    assert_eq!(
        node_point_count(&store.read_node("cell-2-2@g2").expect("g2")),
        20
    );
    assert_eq!(store.read_node("cell-2-2@g1"), Err(PreviewReadError::Gone));
    assert_eq!(store.read_node("cell-2-2@g3"), Err(PreviewReadError::Gone));
}

#[test]
fn coarsening_gives_the_thinned_cells_new_keys_and_keeps_the_sent_content_until_the_next_update() {
    let cap = 400;
    let mut store = PreviewStore::new(source(1_100_000, false), cap).expect("store");
    let k = store.coarseness();
    let left: Vec<_> = kept_indices(0, 300, k)
        .into_iter()
        .map(|i| point_in_cell(i, 1, 1))
        .collect();
    store.add(&left);
    store.publish();
    let sent = store.read_node("cell-1-1@g1").expect("g1");

    let right: Vec<_> = kept_indices(1_000_000, 300, k)
        .into_iter()
        .map(|i| point_in_cell(i, 9, 9))
        .collect();
    store.add(&right);
    assert!(store.coarseness() > k);
    assert!(store.stored_points() <= cap);
    assert_eq!(store.read_node("cell-1-1@g1"), Ok(sent));

    let update = store.publish().expect("update");
    assert_eq!(store.read_node("cell-1-1@g1"), Err(PreviewReadError::Gone));
    assert!(update.replacements.contains(&PreviewReplacement {
        old_key: "cell-1-1@g1".into(),
        new_key: "cell-1-1@g2".into()
    }));
    assert!(update.nodes.iter().any(|n| n.key == "cell-9-9@g1"));
}

#[test]
fn a_cell_that_loses_all_its_points_leaves_the_hierarchy_and_empty_cells_never_appear() {
    let mut store = PreviewStore::new(source(1_100_000, false), 1_000).expect("store");
    let k = store.coarseness();
    let only_level_k: Vec<u64> = (0..).filter(|&i| sample_level(i) == k).take(1).collect();
    store.add(&[point_in_cell(only_level_k[0], 4, 4)]);
    let update = store.publish().expect("update");
    assert_eq!(update.nodes.len(), 1);

    let deeper: Vec<_> = (10_000..)
        .filter(|&i| sample_level(i) > k)
        .take(1_001)
        .map(|i| point_in_cell(i, 7, 7))
        .collect();
    store.add(&deeper);
    let update = store.publish().expect("update");
    assert!(update.nodes.iter().all(|n| n.position_key != "cell-4-4"));
    assert!(update
        .replacements
        .iter()
        .all(|r| r.old_key != "cell-4-4@g1"));
    assert!(update.nodes.iter().all(|n| n.point_count > 0));
    assert_eq!(store.read_node("cell-4-4@g1"), Err(PreviewReadError::Gone));
}

#[test]
fn points_outside_the_header_bounds_go_to_the_edge_cells_and_widen_their_bounds() {
    let mut store = PreviewStore::new(source(2_000_000, false), 1_000_000).expect("store");
    let indices = kept_indices(0, 3, store.coarseness());
    store.add(&[
        point_at(indices[0], -5.0, 80.0),
        point_at(indices[1], SIDE + 5.0, SIDE + 5.0),
        PreviewPoint {
            position: [f64::NAN, 1.0, 1.0],
            ..point_at(indices[2], 0.0, 0.0)
        },
    ]);
    let update = store.publish().expect("update");
    let by_position: BTreeMap<_, _> = update
        .nodes
        .iter()
        .map(|n| (n.position_key.as_str(), n))
        .collect();
    assert_eq!(by_position.len(), 2);
    assert_eq!(by_position["cell-0-8"].bounds_min[0], -5.0);
    assert_eq!(by_position["cell-15-15"].bounds_max[0], SIDE + 5.0);
    assert_eq!(by_position["cell-15-15"].bounds_max[1], SIDE + 5.0);
    assert_eq!(store.stored_points(), 2);
}

#[test]
fn a_node_reads_as_encode_node_of_its_points_with_the_cell_corner_as_origin() {
    let mut store = PreviewStore::new(source(2_000_000, true), 1_000_000).expect("store");
    let indices = kept_indices(0, 3, store.coarseness());
    let points: Vec<_> = indices
        .iter()
        .enumerate()
        .map(|(n, &i)| PreviewPoint {
            rgb: [256 * n as u16, 65_535, 512],
            ..point_at(i, 3.0 * CELL + n as f64, 2.0 * CELL + 0.25)
        })
        .collect();
    store.add(&points);
    store.publish();

    let expected: Vec<NodePoint> = points
        .iter()
        .map(|p| NodePoint {
            x: p.position[0],
            y: p.position[1],
            z: p.position[2],
            color: Some([
                (p.rgb[0] >> 8) as u8,
                (p.rgb[1] >> 8) as u8,
                (p.rgb[2] >> 8) as u8,
                255,
            ]),
            intensity: p.intensity,
            classification: p.classification,
        })
        .collect();
    let encoded = encode_node(&expected, [3.0 * CELL, 2.0 * CELL, 0.0], true);
    assert_eq!(store.read_node("cell-3-2@g1").expect("read"), encoded.bytes);
}

#[test]
fn eight_bit_colors_pass_through_unchanged() {
    let mut store = PreviewStore::new(source(2_000_000, true), 1_000_000).expect("store");
    let i = kept_indices(0, 1, store.coarseness())[0];
    store.add(&[PreviewPoint {
        rgb: [10, 200, 255],
        ..point_in_cell(i, 0, 0)
    }]);
    store.publish();
    let bytes = store.read_node("cell-0-0@g1").expect("read");
    assert_eq!(
        &bytes[HEADER_BYTES + 12..HEADER_BYTES + 16],
        &[10, 200, 255, 255]
    );
}

#[test]
fn rejects_keys_that_are_not_a_generation_of_a_grid_cell() {
    for key in [
        "cell-0-0",
        "cell-0-0@g0",
        "cell-16-0@g1",
        "cell-0-16@g1",
        "cell--1-0@g1",
        "cell-0-0@g1x",
        "cell-0-0@g+1",
        "0-0-0-0",
        "cell-0@g1",
        "",
    ] {
        assert!(
            matches!(
                parse_generation_key(key),
                Err(PreviewReadError::InvalidKey(_))
            ),
            "{key}"
        );
    }
    assert_eq!(parse_generation_key("cell-15-3@g12"), Ok((15, 3, 12)));
}
