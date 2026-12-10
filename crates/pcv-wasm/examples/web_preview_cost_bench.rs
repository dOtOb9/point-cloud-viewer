use std::fs::File;
use std::io::{self, BufReader, Seek, SeekFrom, Write};
use std::path::Path;
use std::time::Duration;

use copc_core::{Error, LasPointRecord, StreamingLayout};
use copc_writer::{ScratchFs, ScratchWriter, SpillWriter};
use pcv_core::conversion_preview::preview_source_of_las_header;
use pcv_wasm::intake::ConversionIntake;
use pcv_wasm::preview::start_preview;
use web_time::Instant;

const WEB_SEQUENTIAL_BATCH_POINTS: u64 = 64 * 1024;
const WEB_PREVIEW_POINT_CAP: u64 = 4_000_000;
const PUBLISH_INTERVAL: Duration = Duration::from_millis(500);

struct DiscardingScratchFs;

struct DiscardingWriter {
    position: u64,
}

impl Write for DiscardingWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.position += buf.len() as u64;
        Ok(buf.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl Seek for DiscardingWriter {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        if let SeekFrom::Start(at) = to {
            self.position = at;
        }
        Ok(self.position)
    }
}

impl ScratchWriter for DiscardingWriter {
    fn finish_temp(self: Box<Self>) -> copc_core::Result<Box<dyn copc_writer::ScratchReader>> {
        Err(Error::InvalidInput(
            "the discarding scratch keeps nothing to read back".into(),
        ))
    }
    fn finish_output(self: Box<Self>) -> copc_core::Result<()> {
        Ok(())
    }
}

impl ScratchFs for DiscardingScratchFs {
    fn create_temp(&self, _label: &str) -> copc_core::Result<Box<dyn ScratchWriter>> {
        Ok(Box::new(DiscardingWriter { position: 0 }))
    }
    fn create_output(&self, _final_path: &Path) -> copc_core::Result<Box<dyn ScratchWriter>> {
        Ok(Box::new(DiscardingWriter { position: 0 }))
    }
}

fn main() {
    let Some(input) = std::env::args().nth(1) else {
        eprintln!("usage: web_preview_cost_bench <input.las/.laz>");
        std::process::exit(2);
    };
    if let Err(e) = run(&input) {
        eprintln!("{input}: {e}");
        std::process::exit(1);
    }
}

fn run(input: &str) -> Result<(), String> {
    let file = File::open(input).map_err(|e| e.to_string())?;
    let mut reader = las::Reader::new(BufReader::new(file)).map_err(|e| e.to_string())?;
    let source = preview_source_of_las_header(reader.header());
    let layout = StreamingLayout::from_las_header(reader.header());
    let mut point_data = las::PointDataBuilder::new()
        .for_header(reader.header())
        .build();

    let spill =
        SpillWriter::create(&DiscardingScratchFs, layout, None).map_err(|e| e.to_string())?;
    let mut intake = ConversionIntake::new(spill);
    let preview = start_preview(&mut intake, source, 1.0, WEB_PREVIEW_POINT_CAP)
        .ok_or("the input has 1M points or fewer, so there is no preview")?;

    let started = Instant::now();
    let mut first_update_after: Option<Duration> = None;
    let mut last_publish: Option<Instant> = None;
    let mut publishing = Duration::ZERO;
    let mut updates = 0u32;
    let mut peak_retained_bytes = 0usize;
    let mut publish = |publishing: &mut Duration| -> Result<bool, String> {
        let publish_started = Instant::now();
        let sent = preview.publish()?.is_some();
        *publishing += publish_started.elapsed();
        Ok(sent)
    };
    loop {
        let read = reader
            .fill_points(WEB_SEQUENTIAL_BATCH_POINTS, &mut point_data)
            .map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        let records = point_data
            .points()
            .map(|p| p.map(|p| LasPointRecord::from_las_point(&p)))
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        intake.push_records(&records)?;
        if last_publish.is_none_or(|at| at.elapsed() >= PUBLISH_INTERVAL)
            && publish(&mut publishing)?
        {
            updates += 1;
            last_publish = Some(Instant::now());
            first_update_after.get_or_insert(started.elapsed());
        }
        peak_retained_bytes = peak_retained_bytes.max(preview.retained_bytes()?);
    }
    if publish(&mut publishing)? {
        updates += 1;
    }

    println!("points                : {}", intake.points_fed());
    println!(
        "wall (s)              : {:.3}",
        started.elapsed().as_secs_f64()
    );
    println!(
        "spill push (s)        : {:.3}",
        intake.spill_write().as_secs_f64()
    );
    println!(
        "preview intake (s)    : {:.3}",
        intake.preview_intake().as_secs_f64()
    );
    println!("preview publish (s)   : {:.3}", publishing.as_secs_f64());
    println!("updates               : {updates}");
    println!(
        "first update after (s): {:.3}",
        first_update_after.unwrap_or_default().as_secs_f64()
    );
    println!(
        "peak retained (MiB)   : {:.1}",
        peak_retained_bytes as f64 / 1024.0 / 1024.0
    );
    Ok(())
}
