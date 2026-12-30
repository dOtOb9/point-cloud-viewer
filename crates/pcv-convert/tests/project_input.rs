use std::fs::File;
use std::io::{BufWriter, Cursor};
use std::ops::ControlFlow;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use copc_core::NeverCancel;
use copc_reader::CopcReader;
use copc_writer::CopcWriterParams;
use pcv_convert::dtm::{dtm_path, DtmOutputs};
use pcv_convert::extract::{extract_path, ExtractLimits};
use pcv_convert::input::PointCloudInput;
use pcv_convert::merge::{merge_paths_and_timings, MergeError};
use pcv_convert::raster::{rasterize_path, read_coarse_path};
use pcv_convert::stage_timings::ConversionStageTimings;
use pcv_convert::streaming::{convert_path, AtomicCancel};
use pcv_convert::thin_filter::{filter_path, thin_path, OutlierFilter, TilingParams};
use pcv_core::dtm::{DtmOutputOptions, DtmRequest, LandXmlUnit};
use pcv_core::extract::{ExtractFilter, OrientedBox};
use pcv_core::outlier::{RorSettings, SorSettings};
use pcv_core::raster::preview::PreviewOptions;
use pcv_core::raster::{RasterOptions, RasterValue, TiffKind};
use pcv_core::section_line::CsfParamsInput;
use pcv_core::thin::{ThinKind, ThinSettings};
use pcv_project::{
    read_project, write_project, Display, Layer, PointCloudLayer, PointCloudSource, ProjectManifest,
};

fn write_las(path: &Path, origin: (f64, f64), side: u32, ground_z: f64) {
    let mut builder = las::Builder::from((1, 4));
    builder.point_format = las::point::Format::new(7).expect("PDRF7");
    let millimetres = las::Transform {
        scale: 0.001,
        offset: 0.0,
    };
    builder.transforms = las::Vector {
        x: millimetres,
        y: millimetres,
        z: millimetres,
    };
    let header = builder.into_header().expect("header");
    let file = File::create(path).expect("create las");
    let mut writer = las::Writer::new(BufWriter::new(file), header).expect("las writer");
    let mut put = |x: f64, y: f64, z: f64, class: u8| {
        let shade = ((x * 37.0 + y * 11.0) as u64 % 60_000) as u16;
        let point = las::Point {
            x,
            y,
            z,
            classification: las::point::Classification::new(class).expect("class"),
            gps_time: Some(0.0),
            color: Some(las::Color {
                red: shade,
                green: shade / 2,
                blue: shade / 3,
            }),
            ..Default::default()
        };
        writer.write_point(point).expect("write point");
    };
    for i in 0..side {
        for j in 0..side {
            let x = origin.0 + f64::from(i) * 0.5;
            let y = origin.1 + f64::from(j) * 0.5;
            put(x, y, ground_z + f64::from((i + j) % 3) * 0.01, 1);
        }
    }
    for i in 0..9 {
        for j in 0..9 {
            let x = origin.0 + 10.0 + f64::from(i) * 0.5;
            let y = origin.1 + 10.0 + f64::from(j) * 0.5;
            put(x, y, ground_z + 5.0, 6);
        }
    }
    put(origin.0 + 3.0, origin.1 + 3.0, ground_z + 30.0, 1);
    writer.close().expect("close las");
}

fn make_copc(dir: &Path, name: &str, origin: (f64, f64), side: u32, ground_z: f64) -> PathBuf {
    let las_path = dir.join(format!("{name}.las"));
    write_las(&las_path, origin, side, ground_z);
    let copc_path = dir.join(format!("{name}.copc.laz"));
    let spill = tempfile::tempdir().expect("spill");
    convert_path(
        &las_path,
        &copc_path,
        spill.path(),
        &CopcWriterParams::new(400),
        &NeverCancel,
        |_| {},
    )
    .expect("convert");
    copc_path
}

fn point_cloud_layer(id: &str, name: &str) -> Layer {
    Layer::PointCloud(PointCloudLayer {
        id: id.to_string(),
        name: name.to_string(),
        file: format!("layers/{id}.copc.laz"),
        sha256: None,
        point_count: 0,
        crs: None,
        assigned_crs: None,
        created_from: None,
        display: Display {
            visible: true,
            color_mode: "rgb".to_string(),
            point_shape: "round".to_string(),
            point_size: 4.0,
        },
    })
}

fn write_project_file(path: &Path, clouds: &[(&str, &[u8])]) -> Vec<PointCloudInput> {
    let named: Vec<(&str, &str, &[u8])> = clouds
        .iter()
        .map(|(id, bytes)| (*id, *id, *bytes))
        .collect();
    write_project_with_layer_names(path, &named)
}

fn write_project_with_layer_names(
    path: &Path,
    clouds: &[(&str, &str, &[u8])],
) -> Vec<PointCloudInput> {
    let manifest = ProjectManifest::new(
        "project".to_string(),
        "案件".to_string(),
        "2026-12-29T10:00:00+09:00".to_string(),
        clouds
            .iter()
            .map(|(id, name, _)| point_cloud_layer(id, name))
            .collect(),
    );
    let mut readers: Vec<Cursor<&[u8]>> = clouds
        .iter()
        .map(|(_, _, bytes)| Cursor::new(*bytes))
        .collect();
    let sources = clouds
        .iter()
        .zip(&mut readers)
        .map(|((id, _, _), reader)| PointCloudSource {
            layer_id: id.to_string(),
            reader,
        })
        .collect();
    let file = File::create(path).expect("create project");
    write_project(file, &manifest, sources, &mut |_| ControlFlow::Continue(())).expect("write");

    let contents = read_project(File::open(path).expect("open project")).expect("read");
    contents
        .point_clouds
        .iter()
        .zip(contents.manifest.point_clouds())
        .map(|(range, cloud)| {
            PointCloudInput::in_project(
                path.to_path_buf(),
                cloud.name.clone(),
                range.offset,
                range.length,
            )
        })
        .collect()
}

struct Fixture {
    dir: tempfile::TempDir,
    first_file: PathBuf,
    target_file: PathBuf,
    first_in_project: PointCloudInput,
    target_in_project: PointCloudInput,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let first_file = make_copc(dir.path(), "first", (5000.0, 5000.0), 30, 50.0);
        let target_file = make_copc(dir.path(), "target", (1000.0, 2000.0), 81, 10.0);
        let inputs = write_project_file(
            &dir.path().join("site.pcvproj"),
            &[
                ("first", &std::fs::read(&first_file).expect("first bytes")),
                (
                    "target",
                    &std::fs::read(&target_file).expect("target bytes"),
                ),
            ],
        );
        let [first_in_project, target_in_project] =
            <[PointCloudInput; 2]>::try_from(inputs).expect("two point clouds");
        Self {
            dir,
            first_file,
            target_file,
            first_in_project,
            target_in_project,
        }
    }

    fn output_dir(&self, name: &str) -> PathBuf {
        let path = self.dir.path().join(name);
        std::fs::create_dir_all(&path).expect("output dir");
        path
    }
}

fn assert_same_bytes(from_file: &Path, from_project: &Path) {
    let expected = std::fs::read(from_file).expect("output of the single file");
    let actual = std::fs::read(from_project).expect("output of the project input");
    assert!(!expected.is_empty());
    assert!(
        expected == actual,
        "{} ({} bytes) differs from {} ({} bytes)",
        from_project.display(),
        actual.len(),
        from_file.display(),
        expected.len()
    );
}

fn point_count(path: &Path) -> u64 {
    CopcReader::from_path(path)
        .expect("open output")
        .header()
        .number_of_points
}

fn run_extract(input: PointCloudInput, output: &Path) -> Result<(), String> {
    let filter = ExtractFilter::OrientedBox(OrientedBox {
        center: [1015.0, 2015.0, 10.0],
        axes: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        half_extents: [8.0, 6.0, 50.0],
    });
    let limits = ExtractLimits {
        workers: 1,
        ..ExtractLimits::default()
    };
    extract_path(input, &filter, output, limits, &NeverCancel, |_| {})
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn run_merge(inputs: Vec<PointCloudInput>, output: &Path) -> Result<(), String> {
    let spill = tempfile::tempdir().expect("spill");
    merge_paths_and_timings(
        inputs,
        output,
        spill.path(),
        &CopcWriterParams::new(400),
        &NeverCancel,
        |_| {},
        &mut ConversionStageTimings::default(),
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

fn small_tiles() -> TilingParams {
    TilingParams {
        cap_points: 1_500,
        min_tile_size: 0.0,
    }
}

fn run_thin(input: PointCloudInput, output: &Path) -> Result<(), String> {
    let spill = tempfile::tempdir().expect("spill");
    thin_path(
        input,
        &ThinSettings {
            size: 1.0,
            kind: ThinKind::Voxel,
        },
        &small_tiles(),
        output,
        spill.path(),
        &CopcWriterParams::new(400),
        &NeverCancel,
        |_| {},
        &mut ConversionStageTimings::default(),
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

fn run_filter(input: PointCloudInput, filter: OutlierFilter, output: &Path) -> Result<(), String> {
    let spill = tempfile::tempdir().expect("spill");
    filter_path(
        input,
        &filter,
        &small_tiles(),
        output,
        spill.path(),
        &CopcWriterParams::new(400),
        &NeverCancel,
        |_| {},
        &mut ConversionStageTimings::default(),
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

fn ror() -> OutlierFilter {
    OutlierFilter::Ror(RorSettings {
        radius: 1.0,
        min_neighbors: 3,
    })
}

fn sor() -> OutlierFilter {
    OutlierFilter::Sor(SorSettings {
        k: 8,
        n_sigma: 1.0,
        search_radius: 2.0,
    })
}

fn dtm_outputs(dir: &Path) -> DtmOutputs {
    DtmOutputs {
        copc: dir.join("dtm.copc.laz"),
        geotiff: dir.join("dtm.tif"),
        landxml: dir.join("dtm.xml"),
    }
}

fn run_dtm(input: PointCloudInput, outputs: &DtmOutputs) -> Result<(), String> {
    let request = DtmRequest {
        csf: CsfParamsInput {
            cloth_resolution: 0.5,
            rigidness: 3,
            time_step: 0.65,
            class_threshold_upper: 0.1,
            class_threshold_lower: 1.0,
            iterations: 500,
            slope_smooth: true,
            hdiff: 0.3,
            convergence_threshold: 0.005,
        },
        cell_size: 1.0,
        output: DtmOutputOptions {
            geotiff: true,
            landxml: true,
            tiff: TiffKind::Values,
            unit: LandXmlUnit::Meter,
        },
        display_unit: None,
    };
    let spill = tempfile::tempdir().expect("spill");
    dtm_path(
        input,
        request,
        2_000_000,
        2_000_000,
        outputs,
        spill.path(),
        0,
        &NeverCancel,
        |_| {},
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

fn run_rasterize(input: PointCloudInput, output: &Path) -> Result<(), String> {
    let options = RasterOptions {
        cell_size: 2.0,
        value: RasterValue::ZMean,
        ground_only: false,
        tiff: TiffKind::Values,
        range: None,
    };
    rasterize_path(input, options, 1_000_000, output, &NeverCancel, |_| {})
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn preview_image(input: PointCloudInput, value: RasterValue) -> (usize, Vec<u8>) {
    let points = read_coarse_path(input, 1_000_000, &NeverCancel, |_| {}).expect("preview");
    let image = points
        .render(&PreviewOptions {
            cell_size: 2.0,
            value,
            ground_only: false,
        })
        .expect("render");
    (points.len(), image.to_bytes())
}

#[test]
fn the_target_does_not_start_at_the_beginning_of_the_project_file() {
    let fixture = Fixture::new();
    let project = std::fs::read(fixture.dir.path().join("site.pcvproj")).expect("project");
    let target = std::fs::read(&fixture.target_file).expect("target");
    let start = project
        .windows(target.len())
        .position(|window| window == target)
        .expect("target bytes are stored as they are");
    assert!(start > std::fs::metadata(&fixture.first_file).expect("first").len() as usize);
}

#[test]
fn cut_gives_the_same_file_from_a_project_as_from_a_single_copc() {
    let fixture = Fixture::new();
    let out = fixture.output_dir("cut");
    let (single, project) = (out.join("single.copc.laz"), out.join("project.copc.laz"));
    run_extract((&fixture.target_file).into(), &single).expect("single");
    run_extract(fixture.target_in_project.clone(), &project).expect("project");
    assert!(point_count(&single) < point_count(&fixture.target_file));
    assert_same_bytes(&single, &project);
}

#[test]
fn merge_takes_a_project_entry_together_with_a_single_file() {
    let fixture = Fixture::new();
    let out = fixture.output_dir("merge-mixed");
    let (single, project) = (out.join("single.copc.laz"), out.join("project.copc.laz"));
    let other = PointCloudInput::from(&fixture.first_file);
    run_merge(vec![(&fixture.target_file).into(), other.clone()], &single).expect("single");
    run_merge(vec![fixture.target_in_project.clone(), other], &project).expect("project");
    assert_eq!(
        point_count(&single),
        point_count(&fixture.first_file) + point_count(&fixture.target_file)
    );
    assert_same_bytes(&single, &project);
}

#[test]
fn merge_of_two_project_entries_gives_the_same_file_as_two_single_copcs() {
    let fixture = Fixture::new();
    let out = fixture.output_dir("merge-project");
    let (single, project) = (out.join("single.copc.laz"), out.join("project.copc.laz"));
    run_merge(
        vec![(&fixture.target_file).into(), (&fixture.first_file).into()],
        &single,
    )
    .expect("single");
    run_merge(
        vec![
            fixture.target_in_project.clone(),
            fixture.first_in_project.clone(),
        ],
        &project,
    )
    .expect("project");
    assert_same_bytes(&single, &project);
}

#[test]
fn thinning_gives_the_same_file_from_a_project_as_from_a_single_copc() {
    let fixture = Fixture::new();
    let out = fixture.output_dir("thin");
    let (single, project) = (out.join("single.copc.laz"), out.join("project.copc.laz"));
    run_thin((&fixture.target_file).into(), &single).expect("single");
    run_thin(fixture.target_in_project.clone(), &project).expect("project");
    assert!(point_count(&single) < point_count(&fixture.target_file));
    assert_same_bytes(&single, &project);
}

#[test]
fn outlier_filters_give_the_same_file_from_a_project_as_from_a_single_copc() {
    let fixture = Fixture::new();
    for (name, filter) in [("ror", ror()), ("sor", sor())] {
        let out = fixture.output_dir(name);
        let (single, project) = (out.join("single.copc.laz"), out.join("project.copc.laz"));
        run_filter((&fixture.target_file).into(), filter, &single).expect("single");
        run_filter(fixture.target_in_project.clone(), filter, &project).expect("project");
        assert!(
            point_count(&single) < point_count(&fixture.target_file),
            "{name}"
        );
        assert_same_bytes(&single, &project);
    }
}

#[test]
fn dtm_gives_the_same_files_from_a_project_as_from_a_single_copc() {
    let fixture = Fixture::new();
    let single = dtm_outputs(&fixture.output_dir("dtm-single"));
    let project = dtm_outputs(&fixture.output_dir("dtm-project"));
    run_dtm((&fixture.target_file).into(), &single).expect("single");
    run_dtm(fixture.target_in_project.clone(), &project).expect("project");
    assert_same_bytes(&single.copc, &project.copc);
    assert_same_bytes(&single.geotiff, &project.geotiff);
    assert_same_bytes(&single.landxml, &project.landxml);
}

#[test]
fn rasterize_gives_the_same_file_from_a_project_as_from_a_single_copc() {
    let fixture = Fixture::new();
    let out = fixture.output_dir("raster");
    let (single, project) = (out.join("single.tif"), out.join("project.tif"));
    run_rasterize((&fixture.target_file).into(), &single).expect("single");
    run_rasterize(fixture.target_in_project.clone(), &project).expect("project");
    assert_same_bytes(&single, &project);
}

#[test]
fn raster_preview_gives_the_same_image_from_a_project_as_from_a_single_copc() {
    let fixture = Fixture::new();
    for value in [RasterValue::ZMean, RasterValue::RgbMean] {
        let single = preview_image((&fixture.target_file).into(), value);
        let project = preview_image(fixture.target_in_project.clone(), value);
        assert!(single.0 > 0);
        assert!(single == project, "{value:?}");
    }
}

type Tool = fn(PointCloudInput, &Path) -> Result<(), String>;

fn every_tool() -> [(&'static str, Tool); 8] {
    [
        ("cut", |input, dir| {
            run_extract(input, &dir.join("out.copc.laz"))
        }),
        ("merge", |input, dir| {
            run_merge(vec![input], &dir.join("out.copc.laz"))
        }),
        ("thin", |input, dir| {
            run_thin(input, &dir.join("out.copc.laz"))
        }),
        ("ror", |input, dir| {
            run_filter(input, ror(), &dir.join("out.copc.laz"))
        }),
        ("sor", |input, dir| {
            run_filter(input, sor(), &dir.join("out.copc.laz"))
        }),
        ("dtm", |input, dir| run_dtm(input, &dtm_outputs(dir))),
        ("raster", |input, dir| {
            run_rasterize(input, &dir.join("out.tif"))
        }),
        ("preview", |input, _| {
            read_coarse_path(input, 1_000, &NeverCancel, |_| {})
                .map(|_| ())
                .map_err(|e| e.to_string())
        }),
    ]
}

const BROKEN_LAYER_ID: &str = "0b8e2c71-id";
const BROKEN_LAYER_NAME: &str = "壊れた地形 v1.2";

fn assert_names_the_project_and_the_layer_without_the_id(text: &str, project: &Path) {
    assert!(
        text.contains(&project.display().to_string()) && text.contains(BROKEN_LAYER_NAME),
        "{text}"
    );
    assert!(
        !text.contains(BROKEN_LAYER_ID) && !text.contains("layers/"),
        "{text}"
    );
}

fn assert_every_tool_names_the_project_and_the_layer(input: PointCloudInput, project: &Path) {
    let dir = tempfile::tempdir().expect("tempdir");
    for (name, tool) in every_tool() {
        let error = tool(input.clone(), dir.path()).expect_err(name);
        assert_names_the_project_and_the_layer_without_the_id(&error, project);
        assert!(!error.contains("panic"), "{name}: {error}");
    }
}

#[test]
fn a_range_past_the_end_of_the_project_file_is_an_error_that_names_the_layer() {
    let dir = tempfile::tempdir().expect("tempdir");
    let project = dir.path().join("site.pcvproj");
    std::fs::write(&project, [0u8; 100]).expect("write");
    for (start, length) in [(0, 101), (50, 51), (101, 0), (u64::MAX, 2), (2, u64::MAX)] {
        let input = PointCloudInput::in_project(
            project.clone(),
            BROKEN_LAYER_NAME.to_string(),
            start,
            length,
        );
        assert_every_tool_names_the_project_and_the_layer(input.clone(), &project);
        let error = run_thin(input, &dir.path().join("out.copc.laz")).expect_err("past the end");
        assert!(error.contains("ファイルの終わりを超えています"), "{error}");
    }
}

#[test]
fn a_range_that_does_not_hold_a_copc_is_an_error_that_names_the_layer() {
    let dir = tempfile::tempdir().expect("tempdir");
    let plain_las = dir.path().join("plain.las");
    write_las(&plain_las, (1000.0, 2000.0), 30, 10.0);
    let not_a_point_cloud = vec![7u8; 5_000];
    for (name, bytes) in [
        ("las.pcvproj", std::fs::read(&plain_las).expect("las bytes")),
        ("noise.pcvproj", not_a_point_cloud),
    ] {
        let project = dir.path().join(name);
        let input = write_project_with_layer_names(
            &project,
            &[(BROKEN_LAYER_ID, BROKEN_LAYER_NAME, &bytes)],
        )
        .remove(0);
        assert_every_tool_names_the_project_and_the_layer(input, &project);
    }
}

#[test]
fn errors_of_a_single_file_read_the_same_as_before() {
    let dir = tempfile::tempdir().expect("tempdir");
    let missing = dir.path().join("missing.copc.laz");
    let header_error = las::Reader::from_path(&missing).err().expect("missing");
    let expected = format!(
        "{}: ヘッダーを読めませんでした: {header_error}",
        missing.display()
    );
    let output = dir.path().join("out.copc.laz");
    assert_eq!(
        run_extract((&missing).into(), &output),
        Err(expected.clone())
    );
    assert_eq!(run_thin((&missing).into(), &output), Err(expected.clone()));
    assert_eq!(run_rasterize((&missing).into(), &output), Err(expected));

    let plain_las = dir.path().join("plain.las");
    write_las(&plain_las, (1000.0, 2000.0), 30, 10.0);
    let copc_error = CopcReader::from_path(&plain_las).err().expect("not a copc");
    assert_eq!(
        run_extract((&plain_las).into(), &output),
        Err(format!(
            "{}: 点群(COPC)として開けませんでした: {copc_error}",
            plain_las.display()
        ))
    );
}

#[test]
fn every_tool_reads_an_input_that_only_its_opener_can_open() {
    let fixture = Fixture::new();
    for (name, run) in every_tool() {
        let file = fixture.target_file.clone();
        let input = PointCloudInput::opened_by(
            PathBuf::from("content://provider/document/msf%3A37"),
            move || std::fs::File::open(&file),
        );
        let out = fixture.output_dir(&format!("opener-{name}"));
        run(input, &out).unwrap_or_else(|e| panic!("{name}: {e}"));
    }
}

#[test]
fn every_tool_reports_why_the_opener_failed() {
    let fixture = Fixture::new();
    for (name, run) in every_tool() {
        let input = PointCloudInput::opened_by(PathBuf::from("content://gone"), || {
            Err(std::io::Error::other("permission was revoked"))
        });
        let out = fixture.output_dir(&format!("opener-fails-{name}"));
        let message = run(input, &out).expect_err(name);
        assert!(
            message.contains("permission was revoked"),
            "{name}: {message}"
        );
        assert!(message.contains("content://gone"), "{name}: {message}");
    }
}

fn landxml_surface_name(input: PointCloudInput, dir: &Path) -> String {
    let outputs = dtm_outputs(dir);
    run_dtm(input, &outputs).expect("dtm");
    let text = std::fs::read_to_string(&outputs.landxml).expect("landxml");
    let document = roxmltree::Document::parse(&text).expect("well-formed LandXML");
    let surface = document
        .descendants()
        .find(|node| node.tag_name().name() == "Surface")
        .expect("surface");
    surface.attribute("name").expect("name").to_string()
}

#[test]
fn landxml_surface_of_a_project_layer_is_named_exactly_as_the_layer() {
    let fixture = Fixture::new();
    let target = std::fs::read(&fixture.target_file).expect("target");
    let names = [
        "1工区.地盤",
        "盛土/切土.v2",
        "ground.copc.laz",
        "<A&B> \"C\" 'D' &amp;",
    ];
    for (index, name) in names.into_iter().enumerate() {
        let out = fixture.output_dir(&format!("named-{index}"));
        let input = write_project_with_layer_names(
            &out.join("named.pcvproj"),
            &[("0b8e2c71-id", name, &target)],
        )
        .remove(0);
        assert_eq!(landxml_surface_name(input, &out), name);
    }
}

#[test]
fn landxml_surface_of_a_single_file_keeps_the_name_taken_from_the_file_name() {
    let fixture = Fixture::new();
    for (index, (file_name, surface_name)) in [
        ("target.copc.laz", "target"),
        ("1工区.地盤.copc.laz", "1工区.地盤"),
        ("plain.laz", "plain"),
    ]
    .into_iter()
    .enumerate()
    {
        let out = fixture.output_dir(&format!("single-name-{index}"));
        let file = out.join(file_name);
        std::fs::copy(&fixture.target_file, &file).expect("copy");
        assert_eq!(landxml_surface_name((&file).into(), &out), surface_name);
    }
}

#[test]
fn merge_warnings_name_a_project_layer_by_the_project_and_the_layer() {
    let fixture = Fixture::new();
    let out = fixture.output_dir("warnings");
    let project = out.join("warned.pcvproj");
    let target = std::fs::read(&fixture.target_file).expect("target");
    let input =
        write_project_with_layer_names(&project, &[(BROKEN_LAYER_ID, BROKEN_LAYER_NAME, &target)])
            .remove(0);
    let spill = tempfile::tempdir().expect("spill");
    let warnings = merge_paths_and_timings(
        vec![input, (&fixture.first_file).into()],
        &out.join("out.copc.laz"),
        spill.path(),
        &CopcWriterParams::new(400),
        &NeverCancel,
        |_| {},
        &mut ConversionStageTimings::default(),
    )
    .expect("merge")
    .crs_warnings();
    assert_eq!(warnings.len(), 2, "{warnings:?}");
    assert_names_the_project_and_the_layer_without_the_id(&warnings[0], &project);
    assert!(warnings[1].starts_with("first.copc.laz: "), "{warnings:?}");
}

fn with_unreadable_points(copc: &[u8]) -> Vec<u8> {
    let point_data = u32::from_le_bytes(copc[96..100].try_into().expect("offset")) as usize;
    let chunk_table_bytes = copc[point_data..point_data + 8].try_into().expect("table");
    let chunk_table = i64::from_le_bytes(chunk_table_bytes) as usize;
    let mut broken = copc.to_vec();
    broken[point_data + 8..chunk_table].fill(0);
    broken
}

fn point_read_error(bytes: Vec<u8>) -> String {
    let mut reader = las::Reader::new(Cursor::new(bytes)).expect("header is intact");
    let mut points = las::PointDataBuilder::new()
        .for_header(reader.header())
        .build();
    reader
        .fill_points(u64::from(u32::MAX), &mut points)
        .expect_err("points are unreadable")
        .to_string()
}

#[test]
fn merge_failing_while_reading_the_second_input_names_it_and_keeps_the_cause() {
    let fixture = Fixture::new();
    let out = fixture.output_dir("unreadable");
    let broken = with_unreadable_points(&std::fs::read(&fixture.target_file).expect("target"));
    let cause = point_read_error(broken.clone());

    let single_file = out.join("broken.copc.laz");
    std::fs::write(&single_file, &broken).expect("write");
    let project = out.join("broken.pcvproj");
    let in_project =
        write_project_with_layer_names(&project, &[(BROKEN_LAYER_ID, BROKEN_LAYER_NAME, &broken)])
            .remove(0);

    for (second, shown) in [
        (
            PointCloudInput::from(&single_file),
            single_file.display().to_string(),
        ),
        (
            in_project,
            format!("{} の中の {BROKEN_LAYER_NAME}", project.display()),
        ),
    ] {
        let error = run_merge(
            vec![(&fixture.first_file).into(), second],
            &out.join("out.copc.laz"),
        )
        .expect_err("unreadable points");
        assert_eq!(
            error,
            format!("COPC書き出しに失敗した: LAS/LAZ error: {shown}: {cause}")
        );
    }
}

#[test]
fn a_cancelled_merge_is_reported_as_cancelled() {
    let fixture = Fixture::new();
    let out = fixture.output_dir("cancelled");
    for second in [
        PointCloudInput::from(&fixture.target_file),
        fixture.target_in_project.clone(),
    ] {
        let cancel = AtomicCancel(Arc::new(AtomicBool::new(false)));
        let flag = cancel.0.clone();
        let spill = tempfile::tempdir().expect("spill");
        let result = merge_paths_and_timings(
            vec![PointCloudInput::from(&fixture.first_file), second],
            &out.join("out.copc.laz"),
            spill.path(),
            &CopcWriterParams::new(400),
            &cancel,
            |_| flag.store(true, Ordering::Relaxed),
            &mut ConversionStageTimings::default(),
        );
        assert!(flag.load(Ordering::Relaxed));
        assert!(matches!(
            result,
            Err(MergeError::Write(copc_core::Error::Cancelled))
        ));
    }
}
