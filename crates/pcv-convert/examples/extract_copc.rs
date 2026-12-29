use std::path::Path;
use std::time::Instant;

use copc_core::NeverCancel;
use pcv_convert::extract::{extract_path, ExtractLimits};
use pcv_core::extract::{ExtractFilter, OrientedBox};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.len() == 1 {
        match pcv_core::CopcFile::open(std::path::Path::new(&args[0])) {
            Ok(file) => {
                let info = file.info();
                println!("points: {}", info.point_count);
                println!("min: {:?}", info.min);
                println!("max: {:?}", info.max);
            }
            Err(e) => eprintln!("could not open: {e}"),
        }
        return;
    }
    if args.len() < 8 {
        eprintln!("usage: extract_copc <input> <output> minx miny minz maxx maxy maxz [workers]");
        std::process::exit(2);
    }
    let numbers: Result<Vec<f64>, _> = args[2..8].iter().map(|s| s.parse::<f64>()).collect();
    let Ok(n) = numbers else {
        eprintln!("box coordinates are not numbers");
        std::process::exit(2);
    };
    let mut limits = ExtractLimits::default();
    if let Some(workers) = args.get(8).and_then(|s| s.parse().ok()) {
        limits.workers = workers;
    }

    let filter = ExtractFilter::OrientedBox(OrientedBox {
        center: [
            (n[0] + n[3]) / 2.0,
            (n[1] + n[4]) / 2.0,
            (n[2] + n[5]) / 2.0,
        ],
        axes: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        half_extents: [
            (n[3] - n[0]) / 2.0,
            (n[4] - n[1]) / 2.0,
            (n[5] - n[2]) / 2.0,
        ],
    });

    let started = Instant::now();
    let result = extract_path(
        Path::new(&args[0]),
        &filter,
        Path::new(&args[1]),
        limits,
        &NeverCancel,
        |_| {},
    );
    match result {
        Ok(summary) => {
            println!("elapsed: {:.2} s", started.elapsed().as_secs_f64());
            println!("{limits:?}");
            println!("{summary:#?}");
        }
        Err(e) => {
            eprintln!("failed: {e}");
            std::process::exit(1);
        }
    }
}
