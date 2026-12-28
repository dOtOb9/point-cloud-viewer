mod common;

use std::fs::File;
use std::io::{self, BufReader, Read};
use std::ops::ControlFlow;

use common::{cloud_layer, manifest, write_copc};
use pcv_core::CopcFile;
use pcv_project::{read_project, write_project, PointCloudSource, RangeReader};

const LARGE_BYTES: u64 = 4 * 1024 * 1024 * 1024 + 64 * 1024 * 1024;

struct Pattern {
    position: u64,
}

impl Read for Pattern {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        for byte in buffer.iter_mut() {
            *byte = (self.position % 251) as u8 ^ (self.position >> 24) as u8;
            self.position += 1;
        }
        Ok(buffer.len())
    }
}

fn assert_same_bytes(mut actual: impl Read, mut expected: impl Read, length: u64) {
    let mut left = vec![0; 1024 * 1024];
    let mut right = vec![0; 1024 * 1024];
    let mut remaining = length;
    while remaining > 0 {
        let chunk = remaining.min(left.len() as u64) as usize;
        actual.read_exact(&mut left[..chunk]).unwrap();
        expected.read_exact(&mut right[..chunk]).unwrap();
        assert!(
            left[..chunk] == right[..chunk],
            "differs near {}",
            length - remaining
        );
        remaining -= chunk as u64;
    }
    assert_eq!(actual.read(&mut left).unwrap(), 0);
}

#[test]
#[ignore = "writes more than 4 GiB to the temporary folder"]
fn an_entry_over_4_gib_and_a_copc_behind_it_come_back() {
    let dir = tempfile::tempdir().unwrap();
    let copc_path = write_copc(dir.path(), "small.copc.laz", 40, 0.0);
    let project_path = dir.path().join("large.pcvproj");

    let mut large = Pattern { position: 0 }.take(LARGE_BYTES);
    let mut small = File::open(&copc_path).unwrap();
    write_project(
        File::create(&project_path).unwrap(),
        &manifest(vec![cloud_layer("large"), cloud_layer("small")]),
        vec![
            PointCloudSource {
                layer_id: "large".to_string(),
                reader: &mut large,
            },
            PointCloudSource {
                layer_id: "small".to_string(),
                reader: &mut small,
            },
        ],
        &mut |_| ControlFlow::Continue(()),
    )
    .unwrap();
    let project_bytes = std::fs::metadata(&project_path).unwrap().len();
    println!("project file: {project_bytes} bytes");

    let contents = read_project(File::open(&project_path).unwrap()).unwrap();
    let [large_range, small_range] = contents.point_clouds.as_slice() else {
        panic!("two point clouds expected");
    };
    assert_eq!(large_range.length, LARGE_BYTES);
    assert!(small_range.offset > u64::from(u32::MAX));
    println!("second point cloud starts at byte {}", small_range.offset);

    let open = |offset, length| {
        RangeReader::new(File::open(&project_path).unwrap(), offset, length).unwrap()
    };
    assert_same_bytes(
        open(large_range.offset, large_range.length),
        Pattern { position: 0 },
        LARGE_BYTES,
    );
    assert_same_bytes(
        open(small_range.offset, small_range.length),
        File::open(&copc_path).unwrap(),
        std::fs::metadata(&copc_path).unwrap().len(),
    );

    let reader = BufReader::new(open(small_range.offset, small_range.length));
    let inside = CopcFile::from_reader(reader).unwrap();
    let standalone = CopcFile::open(&copc_path).unwrap();
    assert_eq!(inside.info(), standalone.info());
}
