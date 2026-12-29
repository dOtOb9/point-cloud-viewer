use super::*;
use crate::raster::{CellAccumulator, ClassFilter, GridSpec, RasterValue};
use copc_writer::{
    write_source, CopcPointFields, CopcPointSource, CopcWriteMetadata, CopcWriterParams,
};
use std::fs::File;
use std::io::BufReader;

const SIDE: u32 = 32;
const EVERY_FIELD: PointFields = PointFields {
    classification: true,
    intensity: true,
    rgb: true,
};

struct Source(Vec<CopcPointFields>);

impl CopcPointSource for Source {
    fn len(&self) -> usize {
        self.0.len()
    }
    fn xyz(&self, index: usize) -> copc_core::Result<(f64, f64, f64)> {
        let p = &self.0[index];
        Ok((p.x, p.y, p.z))
    }
    fn fields_into(&self, index: usize, out: &mut CopcPointFields) -> copc_core::Result<()> {
        out.clone_from(&self.0[index]);
        Ok(())
    }
}

fn varied_points() -> Vec<CopcPointFields> {
    (0..SIDE * SIDE)
        .map(|i| CopcPointFields {
            x: 500_000.123 + f64::from(i % SIDE) * 0.37,
            y: -4_000_000.5 + f64::from(i / SIDE) * 0.91,
            z: f64::from(i * 7919 % 1000) * 0.013 - 3.0,
            intensity: (i * 6151 % 65_536) as u16,
            classification: (i % 256) as u8,
            return_number: 1,
            number_of_returns: 1,
            gps_time: f64::from(i),
            red: (i * 97 % 65_536) as u16,
            green: (i * 389 % 65_536) as u16,
            blue: (i * 1543 % 65_536) as u16,
            ..Default::default()
        })
        .collect()
}

pub(crate) fn open_varied_copc(
    dir: &std::path::Path,
    has_color: bool,
) -> CopcReader<BufReader<File>> {
    let points = varied_points();
    let first = &points[0];
    let bounds = points.iter().fold(
        copc_core::Bounds::point(first.x, first.y, first.z),
        |mut b, p| {
            b.extend(p.x, p.y, p.z);
            b
        },
    );
    let path = dir.join("varied.copc.laz");
    write_source(
        &path,
        &Source(points),
        has_color,
        bounds,
        &CopcWriterParams::new(200),
        &CopcWriteMetadata::default(),
    )
    .expect("write test copc");
    CopcReader::from_path(&path).expect("open")
}

pub(crate) fn node_keys(reader: &CopcReader<BufReader<File>>) -> Vec<VoxelKey> {
    reader
        .file()
        .hierarchy_entries()
        .filter(|entry| entry.has_point_data())
        .map(|entry| entry.key)
        .collect()
}

#[test]
fn every_field_is_the_same_as_in_the_fully_decompressed_node() {
    let dir = tempfile::tempdir().expect("tempdir");
    let mut reader = open_varied_copc(dir.path(), true);
    let mut classes = std::collections::BTreeSet::new();
    let mut compared = 0;
    for key in node_keys(&reader) {
        let full = reader.read_node(key).expect("full");
        let selected = read_selected_points(&mut reader, key, EVERY_FIELD).expect("selected");
        assert_eq!(selected.len(), full.len());
        for (s, f) in selected.iter().zip(&full) {
            assert_eq!(
                [s.x, s.y, s.z].map(f64::to_bits),
                [f.x, f.y, f.z].map(f64::to_bits)
            );
            assert_eq!(s.classification(), Ok(u8::from(f.classification)));
            assert_eq!(s.intensity(), Ok(f.intensity));
            let color = f.color.expect("the file has color");
            assert_eq!(s.rgb(), Ok([color.red, color.green, color.blue]));
            classes.insert(u8::from(f.classification));
            compared += 1;
        }
    }
    assert_eq!(compared, SIDE * SIDE);
    assert_eq!(classes.len(), 255, "every code except the retired overlap");
}

#[test]
fn a_selected_field_does_not_depend_on_which_others_are_selected() {
    let dir = tempfile::tempdir().expect("tempdir");
    let mut reader = open_varied_copc(dir.path(), true);
    for key in node_keys(&reader) {
        let every = read_selected_points(&mut reader, key, EVERY_FIELD).expect("every");
        for choice in 0..8u8 {
            let fields = PointFields {
                classification: choice & 1 != 0,
                intensity: choice & 2 != 0,
                rgb: choice & 4 != 0,
            };
            let some = read_selected_points(&mut reader, key, fields).expect("some");
            assert_eq!(some.len(), every.len());
            for (s, e) in some.iter().zip(&every) {
                assert_eq!((s.x, s.y, s.z), (e.x, e.y, e.z));
                assert_eq!(
                    s.classification().ok(),
                    fields.classification.then(|| e.classification().unwrap())
                );
                assert_eq!(
                    s.intensity().ok(),
                    fields.intensity.then(|| e.intensity().unwrap())
                );
                assert_eq!(s.rgb().ok(), fields.rgb.then(|| e.rgb().unwrap()));
            }
        }
    }
}

#[test]
fn asking_for_rgb_in_a_file_without_color_reads_the_rest_and_leaves_rgb_unread() {
    let dir = tempfile::tempdir().expect("tempdir");
    let mut reader = open_varied_copc(dir.path(), false);
    let key = node_keys(&reader)[0];
    let points = read_selected_points(&mut reader, key, EVERY_FIELD).expect("read");
    assert!(points.iter().all(|p| p.rgb().is_err()));
    assert!(points.iter().all(|p| p.intensity().is_ok()));
}

#[test]
fn a_raster_from_the_needed_fields_is_the_same_as_from_every_field() {
    let dir = tempfile::tempdir().expect("tempdir");
    let mut reader = open_varied_copc(dir.path(), true);
    let header = reader.header();
    let spec = GridSpec::from_bounds(
        header.min_x,
        header.min_y,
        header.max_x,
        header.max_y,
        2.0,
        10_000,
    )
    .expect("spec");
    for value in [
        RasterValue::ZMin,
        RasterValue::ZMax,
        RasterValue::ZMean,
        RasterValue::Count,
        RasterValue::IntensityMean,
        RasterValue::RgbMean,
    ] {
        for classes in [ClassFilter::all(), ClassFilter::only(&[2, 3, 4, 5, 6])] {
            let mut from_every = CellAccumulator::new(spec, value, classes.clone());
            let mut from_needed = CellAccumulator::new(spec, value, classes);
            for key in node_keys(&reader) {
                for p in reader.read_node(key).expect("full") {
                    let c = p.color.expect("color");
                    let class = u8::from(p.classification);
                    from_every.add(p.x, p.y, p.z, p.intensity, class, [c.red, c.green, c.blue]);
                }
                let needed = from_needed.needed_fields();
                for p in read_selected_points(&mut reader, key, needed).expect("needed") {
                    from_needed.add_point(&p).expect("the needed fields");
                }
            }
            assert!(from_every.accepted_points() > 0);
            assert_eq!(from_needed.accepted_points(), from_every.accepted_points());
            let bits = |acc: &CellAccumulator| -> Vec<u32> {
                acc.f32_samples(-1.0).map(f32::to_bits).collect()
            };
            assert_eq!(bits(&from_needed), bits(&from_every), "{value:?}");
            assert!(from_needed.rgb_samples().eq(from_every.rgb_samples()));
        }
    }
}

#[test]
fn an_accumulator_refuses_points_without_a_field_it_needs() {
    let spec = GridSpec::from_bounds(0.0, 0.0, 9.0, 9.0, 3.0, 100).expect("spec");
    let position_only = SelectedPoint::at(1.0, 1.0, 1.0);
    let accepts =
        |value, classes| CellAccumulator::new(spec, value, classes).add_point(&position_only);
    assert_eq!(accepts(RasterValue::ZMean, ClassFilter::all()), Ok(()));
    assert_eq!(
        accepts(RasterValue::ZMean, ClassFilter::only(&[2])),
        Err(FieldNotRead("classification"))
    );
    assert_eq!(
        accepts(RasterValue::IntensityMean, ClassFilter::all()),
        Err(FieldNotRead("intensity"))
    );
    assert_eq!(
        accepts(RasterValue::RgbMean, ClassFilter::all()),
        Err(FieldNotRead("rgb"))
    );
}
