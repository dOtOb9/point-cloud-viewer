use super::*;
use copc_core::{CopcInfo, Entry, HierarchyPage};
use laz::record::{LayeredPointRecordCompressor, RecordCompressor};
use std::io::Cursor;

const POINT_COUNT: u32 = 3000;
const LAS_HEADER_BYTES: usize = 375;
const VLR_HEADER_BYTES: usize = 54;
const EVLR_HEADER_BYTES: usize = 60;
const COPC_INFO_BYTES: usize = 160;
const FORMAT_OFFSET: usize = 104;
const COMPRESSED_FLAG: u8 = 0x80;

fn padded(text: &str, length: usize) -> Vec<u8> {
    let mut bytes = text.as_bytes().to_vec();
    bytes.resize(length, 0);
    bytes
}

fn varied_record(i: u32, format: &las::point::Format) -> Vec<u8> {
    let scrambled = i.wrapping_mul(2_654_435_761);
    let vary = |bits: u32| scrambled.rotate_left(bits);
    let raw = las::raw::Point {
        x: (scrambled % 100_000) as i32 - 50_000,
        y: (vary(3) % 100_000) as i32,
        z: (vary(9) % 5000) as i32 - 2500,
        intensity: vary(5) as u16,
        flags: las::raw::point::Flags::ThreeByte(
            0x50 | (1 + scrambled % 5) as u8,
            vary(11) as u8,
            (vary(13) % 40) as u8,
        ),
        scan_angle: las::raw::point::ScanAngle::Scaled(vary(2) as i16),
        user_data: vary(7) as u8,
        point_source_id: vary(8) as u16,
        gps_time: Some(f64::from(i / 3)),
        color: format
            .has_color
            .then(|| las::Color::new(vary(4) as u16, vary(6) as u16, vary(12) as u16)),
        nir: format.has_nir.then(|| vary(14) as u16),
        waveform: None,
        extra_bytes: (0..format.extra_bytes)
            .map(|k| vary(u32::from(k) + 1) as u8)
            .collect(),
    };
    let mut bytes = Vec::new();
    raw.write_to(&mut bytes, format).expect("write record");
    bytes
}

fn copc_with_one_node(format_id: u8, extra_bytes: u16) -> Vec<u8> {
    let laz_vlr = laz::LazVlrBuilder::default()
        .with_point_format(format_id, extra_bytes)
        .expect("laz items")
        .with_variable_chunk_size()
        .build();
    let mut laz_vlr_bytes = Vec::new();
    laz_vlr.write_to(&mut laz_vlr_bytes).expect("laz vlr");
    let mut format = las::point::Format::new(format_id).expect("format");
    format.extra_bytes = extra_bytes;

    let mut compressor = LayeredPointRecordCompressor::new(Cursor::new(Vec::new()));
    compressor
        .set_fields_from(laz_vlr.items())
        .expect("compressor items");
    for i in 0..POINT_COUNT {
        compressor
            .compress_next(&varied_record(i, &format))
            .expect("compress");
    }
    compressor.done().expect("finish chunk");
    let chunk = compressor.into_inner().into_inner();

    let chunk_offset =
        LAS_HEADER_BYTES + 2 * VLR_HEADER_BYTES + COPC_INFO_BYTES + laz_vlr_bytes.len();
    let evlr_offset = chunk_offset + chunk.len();
    let page = HierarchyPage::new(vec![Entry {
        key: VoxelKey::root(),
        offset: chunk_offset as u64,
        byte_size: chunk.len() as i32,
        point_count: POINT_COUNT as i32,
    }])
    .write_le_bytes()
    .expect("hierarchy page");
    let info = CopcInfo {
        center: (0.0, 0.0, 0.0),
        halfsize: 1000.0,
        spacing: 1.0,
        root_hier_offset: (evlr_offset + EVLR_HEADER_BYTES) as u64,
        root_hier_size: page.len() as u64,
        gpstime_min: 0.0,
        gpstime_max: 0.0,
    }
    .write_le_bytes()
    .expect("copc info")
    .to_vec();

    let mut file = vec![0u8; LAS_HEADER_BYTES];
    let mut put = |at: usize, bytes: &[u8]| file[at..at + bytes.len()].copy_from_slice(bytes);
    put(0, b"LASF");
    put(6, &0x10u16.to_le_bytes());
    put(24, &[1, 4]);
    put(94, &(LAS_HEADER_BYTES as u16).to_le_bytes());
    put(96, &(chunk_offset as u32).to_le_bytes());
    put(100, &2u32.to_le_bytes());
    put(FORMAT_OFFSET, &[format_id | COMPRESSED_FLAG]);
    put(105, &format.len().to_le_bytes());
    let scales = [0.0123, 0.001, 0.01];
    let offsets = [123_456.789, -98_765.432_1, 0.3];
    let max_min_pairs = [1e6, -1e6, 1e6, -1e6, 1e6, -1e6];
    let numbers = scales.iter().chain(&offsets).chain(&max_min_pairs);
    for (k, number) in numbers.enumerate() {
        put(131 + k * 8, &f64::to_le_bytes(*number));
    }
    put(235, &(evlr_offset as u64).to_le_bytes());
    put(243, &1u32.to_le_bytes());
    put(247, &u64::from(POINT_COUNT).to_le_bytes());

    for (user, id, data) in [
        ("copc", 1u16, info),
        ("laszip encoded", 22204, laz_vlr_bytes),
    ] {
        file.extend([0, 0]);
        file.extend(padded(user, 16));
        file.extend(id.to_le_bytes());
        file.extend((data.len() as u16).to_le_bytes());
        file.extend(padded("", 32));
        file.extend(data);
    }
    assert_eq!(file.len(), chunk_offset);
    file.extend(chunk);
    file.extend([0, 0]);
    file.extend(padded("copc", 16));
    file.extend(1000u16.to_le_bytes());
    file.extend((page.len() as u64).to_le_bytes());
    file.extend(padded("", 32));
    file.extend(page);
    file
}

fn every_choice_of_fields() -> impl Iterator<Item = PointFields> {
    (0..8u8).map(|choice| PointFields {
        classification: choice & 1 != 0,
        intensity: choice & 2 != 0,
        rgb: choice & 4 != 0,
    })
}

#[test]
fn formats_6_7_and_8_with_and_without_extra_bytes_match_the_full_read() {
    for (format_id, extra_bytes) in [(6, 0), (6, 5), (7, 0), (7, 5), (8, 0), (8, 5)] {
        let file = copc_with_one_node(format_id, extra_bytes);
        let mut reader = CopcReader::open(Cursor::new(file)).expect("open");
        assert_eq!(has_rgb(reader.header()), format_id != 6);
        let full = reader.read_node(VoxelKey::root()).expect("full");
        for fields in every_choice_of_fields() {
            let selected =
                read_selected_points(&mut reader, VoxelKey::root(), fields).expect("selected");
            assert_eq!(selected.len(), POINT_COUNT as usize);
            for (s, f) in selected.iter().zip(&full) {
                assert_eq!(
                    [s.x, s.y, s.z].map(f64::to_bits),
                    [f.x, f.y, f.z].map(f64::to_bits)
                );
                let classification = u8::from(f.classification);
                assert_eq!(
                    s.classification().ok(),
                    fields.classification.then_some(classification)
                );
                assert_eq!(s.intensity().ok(), fields.intensity.then_some(f.intensity));
                let color = f.color.map(|c| [c.red, c.green, c.blue]);
                assert_eq!(s.rgb().ok(), color.filter(|_| fields.rgb));
            }
        }
    }
}

#[test]
fn records_shorter_than_their_format_are_an_error_whichever_fields_are_read() {
    let mut file = copc_with_one_node(6, 0);
    file[FORMAT_OFFSET] = 7 | COMPRESSED_FLAG;
    let mut reader = CopcReader::open(Cursor::new(file)).expect("open");
    for fields in every_choice_of_fields() {
        let error = read_selected_points(&mut reader, VoxelKey::root(), fields)
            .expect_err("format 7 needs 36 bytes, the records have 30");
        assert!(error.to_string().contains("smaller than"), "{error}");
    }
}
