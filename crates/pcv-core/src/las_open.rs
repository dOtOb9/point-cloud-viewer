use std::io::{self, BufReader, Cursor, Read, Seek, SeekFrom};
use std::path::Path;

use las::raw;

const MAX_BYTES_BEFORE_POINTS: u64 = 16 * 1024 * 1024;
const MAX_BYTES_BETWEEN_POINTS_AND_EVLRS: u64 = 16 * 1024 * 1024;
const VLR_HEADER_BYTES: usize = 54;
const VLR_DATA_LENGTH_AT: usize = 20;
const EVLR_HEADER_BYTES: u64 = 60;
const EVLR_DATA_LENGTH_AT: u64 = 20;
const CHUNK_TABLE_START_BYTES: u64 = 8;
const CHUNKS_WITH_A_SMALL_TABLE: u64 = 100_000;

pub fn open_las<R>(mut source: R) -> las::Result<las::Reader>
where
    R: Read + Seek + Send + Sync + 'static,
{
    check_layout(&mut source)?;
    source.rewind()?;
    las::Reader::new(source)
}

pub fn open_las_file(path: &Path) -> las::Result<las::Reader> {
    open_las(BufReader::new(std::fs::File::open(path)?))
}

fn check_layout<R: Read + Seek>(source: &mut R) -> las::Result<()> {
    let file_length = source.seek(SeekFrom::End(0))?;
    source.rewind()?;
    let header = raw::Header::read_from(&mut *source)?;
    let end_of_points =
        end_of_uncompressed_points(&header).ok_or_else(|| broken("点の数が大きすぎます".into()))?;

    let before_points = bytes_before_points(source, &header, file_length)?;
    let is_compressed = las::point::Format::new(header.point_data_record_format)?.is_compressed;
    check_vlrs(&before_points, &header, is_compressed)?;
    if is_compressed {
        check_chunk_count(source, &header, file_length)?;
    }

    let Some(evlr) = header.evlr else {
        return Ok(());
    };
    check_first_evlr(source, evlr.start_of_first_evlr, file_length)?;
    let gap = evlr.start_of_first_evlr.saturating_sub(end_of_points);
    if !is_compressed && gap > MAX_BYTES_BETWEEN_POINTS_AND_EVLRS {
        return Err(broken(format!(
            "点データの終わりから追加情報（EVLR）までが {gap} バイト空いています"
        )));
    }
    Ok(())
}

fn end_of_uncompressed_points(header: &raw::Header) -> Option<u64> {
    point_count_the_las_crate_uses(header)
        .checked_mul(u64::from(header.point_data_record_length))?
        .checked_add(u64::from(header.offset_to_point_data))
}

fn point_count_the_las_crate_uses(header: &raw::Header) -> u64 {
    match header.large_file {
        Some(large_file) if header.number_of_point_records == 0 => {
            large_file.number_of_point_records
        }
        _ => u64::from(header.number_of_point_records),
    }
}

fn bytes_before_points<R: Read + Seek>(
    source: &mut R,
    header: &raw::Header,
    file_length: u64,
) -> las::Result<Vec<u8>> {
    let length = u64::from(header.offset_to_point_data);
    if length > file_length {
        return Err(broken(format!(
            "点データの開始位置（{length}）が、ファイルの大きさ（{file_length}）を超えています"
        )));
    }
    if length > MAX_BYTES_BEFORE_POINTS {
        return Err(broken(format!(
            "点データの前の情報が {length} バイトあり、大きすぎます"
        )));
    }
    source.rewind()?;
    let mut bytes = Vec::new();
    source.by_ref().take(length).read_to_end(&mut bytes)?;
    Ok(bytes)
}

fn check_vlrs(before_points: &[u8], header: &raw::Header, is_compressed: bool) -> las::Result<()> {
    let vlrs_start = header.header_size.max(header.version.header_size());
    let mut rest = before_points
        .get(usize::from(vlrs_start)..)
        .ok_or_else(vlrs_overlap_points)?;
    for _ in 0..header.number_of_variable_length_records {
        let (vlr_header, after_header) = rest
            .split_at_checked(VLR_HEADER_BYTES)
            .ok_or_else(vlrs_overlap_points)?;
        let data_length = usize::from(u16::from_le_bytes([
            vlr_header[VLR_DATA_LENGTH_AT],
            vlr_header[VLR_DATA_LENGTH_AT + 1],
        ]));
        if after_header.len() < data_length {
            return Err(vlrs_overlap_points());
        }
        let (whole_vlr, after_vlr) = rest.split_at(VLR_HEADER_BYTES + data_length);
        if is_compressed {
            check_if_laszip_vlr(whole_vlr, header.point_data_record_length)?;
        }
        rest = after_vlr;
    }
    Ok(())
}

fn check_if_laszip_vlr(whole_vlr: &[u8], record_length: u16) -> las::Result<()> {
    let vlr = las::Vlr::new(raw::Vlr::read_from(Cursor::new(whole_vlr), false)?);
    if vlr.user_id != laz::LazVlr::USER_ID || vlr.record_id != laz::LazVlr::RECORD_ID {
        return Ok(());
    }
    let decoded_length = laz::LazVlr::from_buffer(&vlr.data)?.items_size();
    if decoded_length != u64::from(record_length) {
        return Err(broken(format!(
            "点1つの長さが、ヘッダーでは {record_length} バイト、圧縮の情報では {decoded_length} バイトです"
        )));
    }
    Ok(())
}

fn check_chunk_count<R: Read + Seek>(
    source: &mut R,
    header: &raw::Header,
    file_length: u64,
) -> las::Result<()> {
    let points_start = u64::from(header.offset_to_point_data);
    let Some(table_start) = read_chunk_table_start(source, points_start, file_length)? else {
        return Ok(());
    };
    source.seek(SeekFrom::Start(table_start))?;
    let mut version_and_count = [0; 8];
    if source.read_exact(&mut version_and_count).is_err() {
        return Ok(());
    }
    let [_, _, _, _, count @ ..] = version_and_count;
    let chunk_count = u64::from(u32::from_le_bytes(count));
    if chunk_count <= CHUNKS_WITH_A_SMALL_TABLE {
        return Ok(());
    }
    let compressed_bytes = table_start.saturating_sub(points_start);
    let first_points_of_chunks = chunk_count * u64::from(header.point_data_record_length);
    if first_points_of_chunks > compressed_bytes {
        return Err(broken(format!(
            "圧縮の区切りが {chunk_count} 個あり、圧縮された点の {compressed_bytes} バイトに収まりません"
        )));
    }
    Ok(())
}

fn read_chunk_table_start<R: Read + Seek>(
    source: &mut R,
    points_start: u64,
    file_length: u64,
) -> io::Result<Option<u64>> {
    let end_of_file = file_length.saturating_sub(CHUNK_TABLE_START_BYTES);
    for written_at in [points_start, end_of_file] {
        source.seek(SeekFrom::Start(written_at))?;
        let mut start = [0; CHUNK_TABLE_START_BYTES as usize];
        if source.read_exact(&mut start).is_err() {
            return Ok(None);
        }
        let start = u64::try_from(i64::from_le_bytes(start)).unwrap_or(0);
        if start > points_start {
            return Ok(Some(start));
        }
    }
    Ok(None)
}

fn check_first_evlr<R: Read + Seek>(
    source: &mut R,
    start: u64,
    file_length: u64,
) -> las::Result<()> {
    let bytes_after_header = start
        .checked_add(EVLR_HEADER_BYTES)
        .and_then(|header_end| file_length.checked_sub(header_end))
        .ok_or_else(|| {
            broken(format!(
                "追加情報（EVLR）の開始位置（{start}）が、ファイルの大きさ（{file_length}）を超えています"
            ))
        })?;
    source.seek(SeekFrom::Start(start + EVLR_DATA_LENGTH_AT))?;
    let mut length = [0; 8];
    source.read_exact(&mut length)?;
    let data_length = u64::from_le_bytes(length);
    if data_length > bytes_after_header {
        return Err(broken(format!(
            "追加情報（EVLR）の長さ（{data_length}）が、ファイルの残り（{bytes_after_header}）を超えています"
        )));
    }
    Ok(())
}

fn vlrs_overlap_points() -> las::Error {
    broken("点データの前の情報（VLR）が、点データに重なっています".into())
}

fn broken(message: String) -> las::Error {
    las::Error::from(io::Error::new(
        io::ErrorKind::InvalidData,
        format!("LAS/LAZ が壊れています: {message}"),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    const POINT_DATA_OFFSET_AT: usize = 96;
    const VLR_COUNT_AT: usize = 100;
    const RECORD_LENGTH_AT: usize = 105;
    const LEGACY_POINT_COUNT_AT: usize = 107;
    const HEADER_SIZE_AT: usize = 94;
    const FIRST_EVLR_AT: usize = 235;
    const POINT_COUNT_AT: usize = 247;
    const HEADER_BYTES: usize = 375;

    fn las_file(point_format: u8, compressed: bool, points: u32, evlr_data: &[u8]) -> Vec<u8> {
        let mut builder = las::Builder::from((1, 4));
        let format = las::point::Format::new(point_format).expect("format");
        builder.point_format = format;
        builder.point_format.is_compressed = compressed;
        if !evlr_data.is_empty() {
            builder.evlrs.push(las::Vlr {
                user_id: "test".into(),
                record_id: 1,
                description: String::new(),
                data: evlr_data.to_vec(),
            });
        }
        let header = builder.into_header().expect("header");
        let mut writer = las::Writer::new(Cursor::new(Vec::new()), header).expect("writer");
        for i in 0..points {
            writer
                .write_point(las::Point {
                    x: f64::from(i),
                    gps_time: format.has_gps_time.then_some(0.0),
                    color: format.has_color.then(las::Color::default),
                    nir: format.has_nir.then_some(0),
                    waveform: format.has_waveform.then(Default::default),
                    ..Default::default()
                })
                .expect("point");
        }
        writer.close().expect("close");
        writer.into_inner().expect("inner").into_inner()
    }

    fn put(bytes: &mut [u8], at: usize, value: &[u8]) {
        bytes[at..at + value.len()].copy_from_slice(value);
    }

    fn u32_at(bytes: &[u8], at: usize) -> usize {
        u32::from_le_bytes(bytes[at..at + 4].try_into().expect("4 bytes")) as usize
    }

    fn u64_at(bytes: &[u8], at: usize) -> usize {
        u64::from_le_bytes(bytes[at..at + 8].try_into().expect("8 bytes")) as usize
    }

    fn open(bytes: Vec<u8>) -> Result<u64, String> {
        open_las(Cursor::new(bytes))
            .map(|reader| reader.header().number_of_points())
            .map_err(|e| e.to_string())
    }

    fn assert_refused(bytes: Vec<u8>, reason: &str) {
        let error = open(bytes).expect_err(reason);
        assert!(error.contains(reason), "{error}");
    }

    #[test]
    fn intact_files_open_with_all_their_points() {
        for point_format in 0..=10 {
            for compressed in [false, true] {
                for points in [0, 1, 300] {
                    for evlr_data in [&[][..], &[7; 500]] {
                        let bytes = las_file(point_format, compressed, points, evlr_data);
                        assert_eq!(
                            open(bytes),
                            Ok(u64::from(points)),
                            "format {point_format}, compressed {compressed}, evlr {}",
                            evlr_data.len()
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn an_evlr_longer_than_the_rest_of_the_file_is_refused() {
        for compressed in [false, true] {
            let mut bytes = las_file(6, compressed, 10, &[7; 500]);
            let length_at = u64_at(&bytes, FIRST_EVLR_AT) + EVLR_DATA_LENGTH_AT as usize;
            put(&mut bytes, length_at, &501u64.to_le_bytes());
            assert_refused(bytes.clone(), "EVLR");
            put(&mut bytes, length_at, &(1u64 << 40).to_le_bytes());
            assert_refused(bytes, "EVLR");
        }
    }

    #[test]
    fn an_evlr_that_starts_after_the_end_of_the_file_is_refused() {
        let mut bytes = las_file(6, true, 10, &[7; 500]);
        let last_start = bytes.len() as u64 - EVLR_HEADER_BYTES;
        for start in [last_start + 1, u64::MAX] {
            put(&mut bytes, FIRST_EVLR_AT, &start.to_le_bytes());
            assert_refused(bytes.clone(), "開始位置");
        }
    }

    #[test]
    fn a_large_gap_between_the_points_and_the_evlr_is_refused() {
        let mut bytes = las_file(6, false, 10, &[7; 500]);
        let evlr = bytes.split_off(u64_at(&bytes, FIRST_EVLR_AT));
        let start = bytes.len() as u64 + MAX_BYTES_BETWEEN_POINTS_AND_EVLRS;
        put(&mut bytes, FIRST_EVLR_AT, &start.to_le_bytes());
        bytes.resize(start as usize, 0);
        bytes.extend_from_slice(&evlr);
        assert_eq!(open(bytes.clone()), Ok(10));

        bytes.insert(start as usize, 0);
        put(&mut bytes, FIRST_EVLR_AT, &(start + 1).to_le_bytes());
        assert_refused(bytes, "空いています");
    }

    #[test]
    fn point_data_that_starts_after_the_end_of_the_file_is_refused() {
        let mut bytes = las_file(3, true, 10, &[]);
        let start = bytes.len() as u32 + 1;
        put(&mut bytes, POINT_DATA_OFFSET_AT, &start.to_le_bytes());
        assert_refused(bytes, "点データの開始位置");
    }

    #[test]
    fn too_many_bytes_before_the_points_are_refused() {
        let mut bytes = las_file(0, false, 0, &[]);
        let too_far = MAX_BYTES_BEFORE_POINTS as usize + 1;
        bytes.resize(too_far, 0);
        put(
            &mut bytes,
            POINT_DATA_OFFSET_AT,
            &(too_far as u32).to_le_bytes(),
        );
        assert_refused(bytes, "大きすぎます");
    }

    #[test]
    fn vlrs_that_reach_into_the_points_are_refused() {
        let intact = las_file(3, true, 10, &[]);
        let mut more_vlrs = intact.clone();
        put(&mut more_vlrs, VLR_COUNT_AT, &u32::MAX.to_le_bytes());
        assert_refused(more_vlrs, "重なっています");

        let mut longer_vlr = intact;
        let length_at = HEADER_BYTES + VLR_DATA_LENGTH_AT;
        put(&mut longer_vlr, length_at, &u16::MAX.to_le_bytes());
        assert_refused(longer_vlr, "重なっています");
    }

    #[test]
    fn a_record_length_that_differs_from_the_compressed_points_is_refused() {
        for point_format in [3, 7] {
            let intact = las_file(point_format, true, 10, &[]);
            let length =
                u16::from_le_bytes([intact[RECORD_LENGTH_AT], intact[RECORD_LENGTH_AT + 1]]);
            for wrong in [length + 1, length * 2] {
                let mut bytes = intact.clone();
                put(&mut bytes, RECORD_LENGTH_AT, &wrong.to_le_bytes());
                assert_refused(bytes, "点1つの長さ");
            }
        }
    }

    #[test]
    fn a_large_chunk_table_that_the_compressed_points_cannot_fill_is_refused() {
        let mut bytes = las_file(3, true, 300, &[]);
        let points_start = u32_at(&bytes, POINT_DATA_OFFSET_AT);
        let table_start = u64_at(&bytes, points_start);
        let too_many = CHUNKS_WITH_A_SMALL_TABLE as u32 + 1;
        put(&mut bytes, table_start + 4, &too_many.to_le_bytes());
        assert_refused(bytes, "圧縮の区切り");
    }

    fn laz_file_with_chunks_of(point_format: u8, points_per_chunk: &[usize]) -> Vec<u8> {
        let mut bytes = las_file(point_format, true, 0, &[]);
        let points_start = u32_at(&bytes, POINT_DATA_OFFSET_AT);
        bytes.truncate(points_start);
        let vlr = laz::LazVlrBuilder::default()
            .with_point_format(point_format, 0)
            .expect("format")
            .with_variable_chunk_size()
            .build();
        let mut vlr_data = Vec::new();
        vlr.write_to(&mut vlr_data).expect("vlr");
        put(&mut bytes, HEADER_BYTES + VLR_HEADER_BYTES, &vlr_data);

        let record_length = vlr.items_size() as usize;
        let mut compressed = Cursor::new(Vec::new());
        let mut compressor = laz::LasZipCompressor::new(&mut compressed, vlr).expect("compressor");
        for points in points_per_chunk {
            compressor
                .compress_many(&vec![0; record_length * points])
                .expect("points");
            compressor.finish_current_chunk().expect("chunk");
        }
        compressor.done().expect("done");
        drop(compressor);

        let mut compressed = compressed.into_inner();
        let table_start = (points_start + u64_at(&compressed, 0)) as u64;
        put(&mut compressed, 0, &table_start.to_le_bytes());
        bytes.extend_from_slice(&compressed);
        let total = points_per_chunk.iter().sum::<usize>() as u64;
        put(&mut bytes, LEGACY_POINT_COUNT_AT, &0u32.to_le_bytes());
        put(&mut bytes, POINT_COUNT_AT, &total.to_le_bytes());
        bytes
    }

    #[test]
    fn a_small_file_with_many_empty_chunks_opens() {
        for point_format in [0, 3, 6, 10] {
            for points_per_chunk in [&[1000, 0, 0, 0, 0, 0][..], &[1, 0, 0, 0, 0, 0], &[0, 0, 0]] {
                let bytes = laz_file_with_chunks_of(point_format, points_per_chunk);
                let total = points_per_chunk.iter().sum::<usize>();
                let mut reader = open_las(Cursor::new(bytes)).expect("open");
                let read = reader.read_all().expect("points");
                assert_eq!(read.len(), total, "format {point_format}");
            }
        }
    }

    #[test]
    fn a_chunk_table_start_written_at_the_end_of_the_file_is_followed() {
        let mut bytes = las_file(3, true, 300, &[]);
        let points_start = u32_at(&bytes, POINT_DATA_OFFSET_AT);
        let table_start = u64_at(&bytes, points_start) as u64;
        put(&mut bytes, points_start, &(-1i64).to_le_bytes());
        bytes.extend_from_slice(&table_start.to_le_bytes());
        assert_eq!(open(bytes.clone()), Ok(300));

        put(
            &mut bytes,
            table_start as usize + 4,
            &u32::MAX.to_le_bytes(),
        );
        assert_refused(bytes, "圧縮の区切り");
    }

    #[test]
    fn a_point_count_that_overflows_the_file_size_is_refused() {
        let mut bytes = las_file(6, true, 10, &[]);
        put(&mut bytes, LEGACY_POINT_COUNT_AT, &0u32.to_le_bytes());
        put(&mut bytes, POINT_COUNT_AT, &u64::MAX.to_le_bytes());
        assert_refused(bytes, "点の数");
    }

    fn with_a_gap_before_the_evlr(gap: usize) -> Vec<u8> {
        let mut bytes = las_file(3, false, 10, &[7; 500]);
        let evlr = bytes.split_off(u64_at(&bytes, FIRST_EVLR_AT));
        bytes.resize(bytes.len() + gap, 0);
        let start = bytes.len() as u64;
        put(&mut bytes, FIRST_EVLR_AT, &start.to_le_bytes());
        bytes.extend_from_slice(&evlr);
        bytes
    }

    #[test]
    fn a_legacy_point_count_that_leaves_most_points_in_the_gap_is_refused() {
        let points_of_17_mib = 17 * 1024 * 1024 / 34;
        let mut bytes = las_file(3, false, points_of_17_mib, &[7; 500]);
        assert_eq!(open(bytes.clone()), Ok(u64::from(points_of_17_mib)));
        put(&mut bytes, LEGACY_POINT_COUNT_AT, &1u32.to_le_bytes());
        assert_refused(bytes, "空いています");
    }

    #[test]
    fn a_wrong_64_bit_point_count_is_ignored_when_the_legacy_count_is_set() {
        for wrong in [0, u64::MAX] {
            let mut bytes = with_a_gap_before_the_evlr(0);
            put(&mut bytes, POINT_COUNT_AT, &wrong.to_le_bytes());
            assert_eq!(open(bytes), Ok(10));
        }
    }

    #[test]
    fn a_laszip_vlr_left_in_an_uncompressed_file_is_ignored() {
        let laszip = las::Vlr {
            user_id: laz::LazVlr::USER_ID.into(),
            record_id: laz::LazVlr::RECORD_ID,
            description: String::new(),
            data: laszip_data_of(&las_file(1, true, 10, &[])),
        };
        let mut builder = las::Builder::from((1, 4));
        builder.point_format = las::point::Format::new(0).expect("format");
        builder.vlrs.push(laszip);
        let header = builder.into_header().expect("header");
        let mut writer = las::Writer::new(Cursor::new(Vec::new()), header).expect("writer");
        writer.write_point(las::Point::default()).expect("point");
        writer.close().expect("close");
        assert_eq!(
            open(writer.into_inner().expect("inner").into_inner()),
            Ok(1)
        );
    }

    fn laszip_data_of(laz_file: &[u8]) -> Vec<u8> {
        let end = u32_at(laz_file, POINT_DATA_OFFSET_AT);
        laz_file[HEADER_BYTES + VLR_HEADER_BYTES..end].to_vec()
    }

    #[test]
    fn vlrs_are_found_where_the_las_crate_reads_them_when_the_header_size_is_too_small() {
        let mut bytes = las_file(7, true, 300, &[]);
        put(&mut bytes, HEADER_SIZE_AT, &227u16.to_le_bytes());
        assert_eq!(open(bytes.clone()), Ok(300));
        put(&mut bytes, RECORD_LENGTH_AT, &37u16.to_le_bytes());
        assert_refused(bytes, "点1つの長さ");
    }

    #[test]
    fn point_bytes_that_look_like_a_huge_chunk_table_do_not_matter_without_compression() {
        let mut bytes = las_file(0, false, 10, &[]);
        let points_start = u32_at(&bytes, POINT_DATA_OFFSET_AT);
        let inside_the_points = (points_start + 40) as u64;
        put(&mut bytes, points_start, &inside_the_points.to_le_bytes());
        put(&mut bytes, points_start + 44, &u32::MAX.to_le_bytes());
        assert_eq!(open(bytes), Ok(10));
    }

    #[test]
    fn a_vlr_of_another_software_with_the_same_number_is_not_read_as_laszip() {
        let mut builder = las::Builder::from((1, 4));
        builder.point_format = las::point::Format::new(0).expect("format");
        builder.point_format.is_compressed = true;
        builder.vlrs.push(las::Vlr {
            user_id: "other software".into(),
            record_id: laz::LazVlr::RECORD_ID,
            description: String::new(),
            data: laszip_data_of(&las_file(1, true, 10, &[])),
        });
        let header = builder.into_header().expect("header");
        let mut writer = las::Writer::new(Cursor::new(Vec::new()), header).expect("writer");
        writer.write_point(las::Point::default()).expect("point");
        writer.close().expect("close");
        assert_eq!(
            open(writer.into_inner().expect("inner").into_inner()),
            Ok(1)
        );
    }

    #[test]
    fn a_compressed_file_may_be_much_larger_than_its_point_count_suggests() {
        let mut bytes = las_file(3, true, 10, &[7; 500]);
        let start = u64_at(&bytes, FIRST_EVLR_AT);
        let evlr = bytes.split_off(start);
        let far = start + MAX_BYTES_BETWEEN_POINTS_AND_EVLRS as usize + 1024;
        bytes.resize(far, 0);
        put(&mut bytes, FIRST_EVLR_AT, &(far as u64).to_le_bytes());
        bytes.extend_from_slice(&evlr);
        assert_eq!(open(bytes), Ok(10));
    }
}
