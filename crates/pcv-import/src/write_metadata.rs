use copc_writer::CopcWriteMetadata;

pub fn copc_write_metadata_with_wkt(
    header: &las::Header,
    wkt_crs: Option<String>,
) -> CopcWriteMetadata {
    let transforms = header.transforms();
    let creation_date = header.date().map(|date| {
        let year = date.format("%Y").to_string().parse().unwrap_or(0);
        let day = date.format("%j").to_string().parse().unwrap_or(0);
        (day, year)
    });

    let mut metadata = CopcWriteMetadata::default();
    metadata.wkt_crs = wkt_crs;
    metadata.file_source_id = header.file_source_id();
    metadata.guid = *header.guid().as_bytes();
    metadata.creation_date = creation_date;
    metadata.gps_standard_time = header.gps_time_type().is_standard();
    metadata.scale = Some((transforms.x.scale, transforms.y.scale, transforms.z.scale));
    metadata.offset = Some((
        transforms.x.offset,
        transforms.y.offset,
        transforms.z.offset,
    ));
    metadata
}

pub fn decode_wkt_bytes(bytes: &[u8]) -> String {
    let trimmed = bytes.split(|&b| b == 0).next().unwrap_or(bytes);
    String::from_utf8_lossy(trimmed).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carries_scale_offset_and_identifiers_from_source_header() {
        let mut builder = las::Builder::from((1, 4));
        builder.transforms = las::Vector {
            x: las::Transform {
                scale: 0.01,
                offset: 100.0,
            },
            y: las::Transform {
                scale: 0.01,
                offset: 200.0,
            },
            z: las::Transform {
                scale: 0.001,
                offset: 0.0,
            },
        };
        builder.file_source_id = 42;
        let header = builder.into_header().expect("valid header");

        let metadata = copc_write_metadata_with_wkt(&header, Some("WKT".to_string()));

        assert_eq!(metadata.file_source_id, 42);
        assert_eq!(metadata.scale, Some((0.01, 0.01, 0.001)));
        assert_eq!(metadata.offset, Some((100.0, 200.0, 0.0)));
        assert_eq!(metadata.wkt_crs.as_deref(), Some("WKT"));
    }

    #[test]
    fn wkt_bytes_stop_at_the_first_nul() {
        assert_eq!(decode_wkt_bytes(b"GEOGCS[\"x\"]\0\0junk"), "GEOGCS[\"x\"]");
        assert_eq!(decode_wkt_bytes(b"PROJCS"), "PROJCS");
    }
}
