use std::path::Path;
use std::time::Instant;

use pcv_core::profile::{read_section_profile, SectionLine};
use pcv_core::CopcFile;

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().collect();
    let [_, input, output, cap] = args.as_slice() else {
        return Err("usage: section_profile_bench <input> <output.bin> <cap, 0 = default>".into());
    };
    let cap = cap.parse::<usize>().map_err(|e| e.to_string())?;
    let mut file = CopcFile::open(Path::new(input)).map_err(|e| e.to_string())?;
    let (min, max) = (file.info().min, file.info().max);
    let line = SectionLine {
        a: min,
        b: [max[0], max[1], min[2]],
        up: [0.0, 0.0, 1.0],
    };
    let started = Instant::now();
    let bytes = read_section_profile(&mut file, &line, cap).map_err(|e| e.to_string())?;
    println!("elapsed: {:.2?}, {} bytes", started.elapsed(), bytes.len());
    std::fs::write(output, bytes).map_err(|e| e.to_string())
}
