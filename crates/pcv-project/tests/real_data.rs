mod common;

use std::fs::File;
use std::io::{BufReader, Read};
use std::ops::ControlFlow;
use std::path::PathBuf;

use common::{cloud_layer, manifest, measurement_layer};
use pcv_core::CopcFile;
use pcv_project::{read_project, write_project, MeasurementKind, PointCloudSource, RangeReader};

#[test]
#[ignore = "needs PCV_PROJECT_TEST_COPC (a COPC file) and PCV_PROJECT_TEST_OUTPUT (the .pcvproj to create)"]
fn a_real_copc_inside_a_project_matches_the_standalone_file() {
    let source_path = PathBuf::from(std::env::var("PCV_PROJECT_TEST_COPC").unwrap());
    let project_path = PathBuf::from(std::env::var("PCV_PROJECT_TEST_OUTPUT").unwrap());
    let mut source = File::open(&source_path).unwrap();
    write_project(
        File::create_new(&project_path).unwrap(),
        &manifest(vec![
            cloud_layer("a"),
            measurement_layer("m", MeasurementKind::Distance, vec![[1.0, 2.0, 3.0]; 2]),
        ]),
        vec![PointCloudSource {
            layer_id: "a".to_string(),
            reader: &mut source,
        }],
        &mut |_| ControlFlow::Continue(()),
    )
    .unwrap();

    let contents = read_project(File::open(&project_path).unwrap()).unwrap();
    let range = &contents.point_clouds[0];
    let open = || {
        RangeReader::new(
            File::open(&project_path).unwrap(),
            range.offset,
            range.length,
        )
        .unwrap()
    };

    let mut inside_bytes = Vec::new();
    open().read_to_end(&mut inside_bytes).unwrap();
    assert!(inside_bytes == std::fs::read(&source_path).unwrap());

    let mut inside = CopcFile::from_reader(BufReader::new(open())).unwrap();
    let mut standalone = CopcFile::open(&source_path).unwrap();
    assert_eq!(inside.info(), standalone.info());
    let nodes: Vec<_> = standalone.hierarchy().nodes().copied().collect();
    assert_eq!(
        inside.hierarchy().nodes().copied().collect::<Vec<_>>(),
        nodes
    );
    let mut points = 0;
    for node in &nodes {
        let from_project = inside.read_node_points(node.key).unwrap();
        assert!(from_project == standalone.read_node_points(node.key).unwrap());
        points += from_project.len() as u64;
    }
    assert_eq!(points, standalone.info().point_count);
    println!("{} nodes and {points} points match", nodes.len());
}
