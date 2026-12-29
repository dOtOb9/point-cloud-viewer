mod sample;

use std::io::Write;

use pcv_gpkg::{write_geopackage, Crs, GpkgError, Measurement, MeasurementValues};
use rusqlite::{types::Value, Connection};
use tempfile::NamedTempFile;

type Point = [f64; 3];

struct Gpkg {
    db: Connection,
    bytes: Vec<u8>,
    _file: NamedTempFile,
}

struct Geometry {
    flags: u8,
    srs_id: i32,
    envelope: [f64; 6],
    wkb_type: u32,
    ring_count: Option<u32>,
    points: Vec<Point>,
}

fn open(bytes: Vec<u8>) -> Gpkg {
    let mut file = NamedTempFile::new().unwrap();
    file.write_all(&bytes).unwrap();
    file.flush().unwrap();
    Gpkg {
        db: Connection::open(file.path()).unwrap(),
        bytes,
        _file: file,
    }
}

fn written(measurements: &[Measurement], crs: Option<&Crs>) -> Gpkg {
    open(write_geopackage(measurements, crs).unwrap())
}

fn rows(gpkg: &Gpkg, sql: &str) -> Vec<Vec<Value>> {
    let mut statement = gpkg.db.prepare(sql).unwrap();
    let columns = statement.column_count();
    statement
        .query_map([], |row| (0..columns).map(|i| row.get(i)).collect())
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

fn text(value: &str) -> Value {
    Value::Text(value.to_string())
}

fn int(value: i64) -> Value {
    Value::Integer(value)
}

fn real(value: f64) -> Value {
    Value::Real(value)
}

fn decode(value: &Value) -> Geometry {
    let Value::Blob(blob) = value else {
        panic!("geometry is not a blob");
    };
    let u32_at = |at: usize| u32::from_le_bytes(blob[at..at + 4].try_into().unwrap());
    let f64_at = |at: usize| f64::from_le_bytes(blob[at..at + 8].try_into().unwrap());
    assert_eq!(&blob[0..3], b"GP\0");
    assert_eq!(blob[56], 1, "WKB must be little endian");
    let wkb_type = u32_at(57);
    let ring_count = (wkb_type == 1003).then(|| u32_at(61));
    let count_at = if ring_count.is_some() { 65 } else { 61 };
    let count = u32_at(count_at) as usize;
    let points = (0..count)
        .map(|i| std::array::from_fn(|axis| f64_at(count_at + 4 + i * 24 + axis * 8)))
        .collect();
    assert_eq!(blob.len(), count_at + 4 + count * 24);
    Geometry {
        flags: blob[3],
        srs_id: i32::from_le_bytes(blob[4..8].try_into().unwrap()),
        envelope: std::array::from_fn(|i| f64_at(8 + i * 8)),
        wkb_type,
        ring_count,
        points,
    }
}

fn geometries(gpkg: &Gpkg, table: &str) -> Vec<Geometry> {
    rows(gpkg, &format!("SELECT geom FROM \"{table}\" ORDER BY fid"))
        .iter()
        .map(|row| decode(&row[0]))
        .collect()
}

fn table_names(gpkg: &Gpkg) -> Vec<Value> {
    rows(
        gpkg,
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .into_iter()
    .map(|mut row| row.remove(0))
    .collect()
}

fn area(name: &str, points: Vec<Point>) -> Measurement {
    Measurement {
        name: name.to_string(),
        points,
        values: MeasurementValues::Area {
            area_m2: 1.0,
            perimeter_m: 4.0,
        },
    }
}

fn height(name: &str, points: Vec<Point>) -> Measurement {
    Measurement {
        name: name.to_string(),
        points,
        values: MeasurementValues::Height { height_m: 1.0 },
    }
}

const SQUARE: [Point; 4] = [
    [0.0, 0.0, 1.0],
    [1.0, 0.0, 2.0],
    [1.0, 1.0, 3.0],
    [0.0, 1.0, 4.0],
];

#[test]
fn four_measurements_become_four_rows_in_three_tables_with_their_values() {
    let input = sample::measurements();
    let gpkg = written(&input, Some(&sample::crs()));

    assert_eq!(
        rows(
            &gpkg,
            "SELECT \"名前\", \"距離_m\", \"水平距離_m\", \"高低差_m\" FROM \"距離\" ORDER BY fid"
        ),
        vec![
            vec![text("道路の幅"), real(13.0), real(5.0), real(12.0)],
            vec![text("歩道の幅"), real(2.0), real(2.0), real(0.0)],
        ]
    );
    assert_eq!(
        rows(&gpkg, "SELECT \"名前\", \"高さ_m\" FROM \"高さ\""),
        vec![vec![text("電柱"), real(12.5)]]
    );
    assert_eq!(
        rows(
            &gpkg,
            "SELECT \"名前\", \"面積_m2\", \"周長_m\" FROM \"面積\""
        ),
        vec![vec![text("敷地"), real(100.0), real(40.0)]]
    );

    let lines: Vec<Vec<Point>> = geometries(&gpkg, "距離")
        .into_iter()
        .chain(geometries(&gpkg, "高さ"))
        .map(|geometry| {
            assert_eq!((geometry.wkb_type, geometry.ring_count), (1002, None));
            geometry.points
        })
        .collect();
    assert_eq!(
        lines,
        vec![
            input[0].points.clone(),
            input[1].points.clone(),
            input[2].points.clone()
        ]
    );

    let polygon = geometries(&gpkg, "面積").remove(0);
    assert_eq!((polygon.wkb_type, polygon.ring_count), (1003, Some(1)));
    let mut closed = input[3].points.clone();
    closed.push(closed[0]);
    assert_eq!(polygon.points, closed);
}

#[test]
fn only_the_tables_of_the_given_kinds_are_created() {
    let gpkg = written(&[height("h", vec![[0.0; 3], [0.0, 0.0, 1.0]])], None);

    assert_eq!(
        table_names(&gpkg),
        vec![
            text("gpkg_contents"),
            text("gpkg_geometry_columns"),
            text("gpkg_spatial_ref_sys"),
            text("高さ"),
        ]
    );
    assert_eq!(rows(&gpkg, "SELECT table_name FROM gpkg_contents").len(), 1);
    assert_eq!(
        rows(&gpkg, "SELECT table_name FROM gpkg_geometry_columns"),
        vec![vec![text("高さ")]]
    );
}

#[test]
fn no_measurement_is_an_error() {
    assert!(matches!(
        write_geopackage(&[], None),
        Err(GpkgError::NoMeasurements)
    ));
}

#[test]
fn header_catalog_and_integrity_follow_the_specification() {
    let gpkg = written(&sample::measurements(), Some(&sample::crs()));

    assert_eq!(&gpkg.bytes[68..72], b"GPKG");
    assert_eq!(
        rows(&gpkg, "PRAGMA application_id"),
        vec![vec![int(0x4750_4B47)]]
    );
    assert_eq!(rows(&gpkg, "PRAGMA user_version"), vec![vec![int(10300)]]);
    assert_eq!(
        rows(&gpkg, "PRAGMA integrity_check"),
        vec![vec![text("ok")]]
    );
    assert!(rows(&gpkg, "PRAGMA foreign_key_check").is_empty());

    assert_eq!(
        rows(
            &gpkg,
            "SELECT srs_id, organization, organization_coordsys_id, definition
             FROM gpkg_spatial_ref_sys WHERE srs_id IN (-1, 0) ORDER BY srs_id"
        ),
        vec![
            vec![int(-1), text("NONE"), int(-1), text("undefined")],
            vec![int(0), text("NONE"), int(0), text("undefined")],
        ]
    );
    let wgs84 = rows(
        &gpkg,
        "SELECT organization, organization_coordsys_id, definition
         FROM gpkg_spatial_ref_sys WHERE srs_id = 4326",
    );
    assert_eq!(wgs84[0][0..2], [text("EPSG"), int(4326)]);
    assert!(matches!(&wgs84[0][2], Value::Text(wkt) if wkt.starts_with("GEOGCS[\"WGS 84\"")));

    assert_eq!(
        rows(
            &gpkg,
            "SELECT table_name, data_type, identifier, min_x, min_y, max_x, max_y, srs_id
             FROM gpkg_contents ORDER BY rowid"
        ),
        vec![
            vec![
                text("距離"),
                text("features"),
                text("距離"),
                real(-12000.0),
                real(-37010.0),
                real(-11990.0),
                real(-36996.0),
                int(6677)
            ],
            vec![
                text("高さ"),
                text("features"),
                text("高さ"),
                real(-11980.0),
                real(-37020.0),
                real(-11980.0),
                real(-37020.0),
                int(6677)
            ],
            vec![
                text("面積"),
                text("features"),
                text("面積"),
                real(-11970.0),
                real(-37040.0),
                real(-11960.0),
                real(-37030.0),
                int(6677)
            ],
        ]
    );
    assert_eq!(
        rows(
            &gpkg,
            "SELECT table_name, column_name, geometry_type_name, srs_id, z, m
             FROM gpkg_geometry_columns ORDER BY rowid"
        ),
        vec![
            vec![
                text("距離"),
                text("geom"),
                text("LINESTRING"),
                int(6677),
                int(1),
                int(0)
            ],
            vec![
                text("高さ"),
                text("geom"),
                text("LINESTRING"),
                int(6677),
                int(1),
                int(0)
            ],
            vec![
                text("面積"),
                text("geom"),
                text("POLYGON"),
                int(6677),
                int(1),
                int(0)
            ],
        ]
    );
    assert_eq!(
        rows(
            &gpkg,
            "SELECT COUNT(*) FROM gpkg_contents WHERE last_change GLOB '????-??-??T??:??:??.???Z'"
        ),
        vec![vec![int(3)]]
    );
}

#[test]
fn each_geometry_header_carries_the_xyz_envelope_and_the_srs_id() {
    let gpkg = written(&sample::measurements(), Some(&sample::crs()));

    for table in ["距離", "高さ", "面積"] {
        for geometry in geometries(&gpkg, table) {
            assert_eq!(geometry.flags, 0b0000_0101);
            assert_eq!(geometry.srs_id, 6677);
            let expected: Vec<f64> = (0..3)
                .flat_map(|axis| {
                    let values = geometry.points.iter().map(move |p| p[axis]);
                    [
                        values.clone().fold(f64::INFINITY, f64::min),
                        values.fold(f64::NEG_INFINITY, f64::max),
                    ]
                })
                .collect();
            assert_eq!(geometry.envelope.to_vec(), expected);
        }
    }
}

fn used_srs(gpkg: &Gpkg, srs_id: i64) -> Vec<Value> {
    rows(
        gpkg,
        &format!(
            "SELECT srs_name, organization, organization_coordsys_id, definition
             FROM gpkg_spatial_ref_sys WHERE srs_id = {srs_id}"
        ),
    )
    .remove(0)
}

#[test]
fn epsg_code_is_used_and_the_definition_is_undefined_without_wkt() {
    let crs = Crs {
        epsg: Some(6677),
        name: None,
        wkt: None,
    };
    let gpkg = written(&sample::measurements(), Some(&crs));

    assert_eq!(
        used_srs(&gpkg, 6677),
        vec![
            text("EPSG:6677"),
            text("EPSG"),
            int(6677),
            text("undefined")
        ]
    );
}

#[test]
fn wkt_becomes_the_definition_without_the_trailing_nul_of_las_records() {
    let crs = Crs {
        wkt: Some("PROJCS[\"test\"]\0".to_string()),
        ..sample::crs()
    };
    let gpkg = written(&sample::measurements(), Some(&crs));

    assert_eq!(
        used_srs(&gpkg, 6677),
        vec![
            text("JGD2011 / Japan Plane Rectangular CS IX"),
            text("EPSG"),
            int(6677),
            text("PROJCS[\"test\"]")
        ]
    );
}

#[test]
fn epsg_4326_reuses_the_required_row() {
    let crs = Crs {
        epsg: Some(4326),
        name: None,
        wkt: None,
    };
    let gpkg = written(&sample::measurements(), Some(&crs));

    assert_eq!(
        rows(&gpkg, "SELECT srs_id FROM gpkg_spatial_ref_sys").len(),
        3
    );
    let row = used_srs(&gpkg, 4326);
    assert_eq!(row[0], text("WGS 84"));
    assert!(matches!(&row[3], Value::Text(wkt) if wkt.starts_with("GEOGCS[")));
    assert_eq!(geometries(&gpkg, "高さ")[0].srs_id, 4326);
}

#[test]
fn without_an_epsg_code_the_srs_id_is_minus_one() {
    let only_wkt = Crs {
        epsg: None,
        name: Some("local".to_string()),
        wkt: Some("PROJCS[\"test\"]".to_string()),
    };
    for crs in [None, Some(&only_wkt)] {
        let gpkg = written(&sample::measurements(), crs);

        assert_eq!(
            rows(&gpkg, "SELECT srs_id FROM gpkg_spatial_ref_sys").len(),
            3
        );
        assert_eq!(
            rows(&gpkg, "SELECT DISTINCT srs_id FROM gpkg_contents"),
            vec![vec![int(-1)]]
        );
        assert_eq!(
            rows(&gpkg, "SELECT DISTINCT srs_id FROM gpkg_geometry_columns"),
            vec![vec![int(-1)]]
        );
        for table in ["距離", "高さ", "面積"] {
            assert!(geometries(&gpkg, table).iter().all(|g| g.srs_id == -1));
        }
    }
}

#[test]
fn epsg_codes_outside_the_srs_id_range_are_errors() {
    for code in [0, u32::MAX] {
        let crs = Crs {
            epsg: Some(code),
            name: None,
            wkt: None,
        };
        assert!(matches!(
            write_geopackage(&sample::measurements(), Some(&crs)),
            Err(GpkgError::InvalidEpsg(rejected)) if rejected == code
        ));
    }
}

#[test]
fn ring_is_closed_once_and_turns_counterclockwise_from_the_first_point() {
    let mut expected = SQUARE.to_vec();
    expected.push(SQUARE[0]);
    let clockwise = vec![SQUARE[0], SQUARE[3], SQUARE[2], SQUARE[1]];
    let mut already_closed = SQUARE.to_vec();
    already_closed.push(SQUARE[0]);
    let gpkg = written(
        &[
            area("open", SQUARE.to_vec()),
            area("clockwise", clockwise),
            area("closed", already_closed),
        ],
        None,
    );

    for polygon in geometries(&gpkg, "面積") {
        assert_eq!(polygon.points, expected);
    }
}

#[test]
fn coordinates_and_values_are_stored_bit_for_bit_including_negative_ones() {
    let third = 1.0 / 3.0;
    let line = vec![
        [-36999.12345678901, 0.1 + 0.2, third],
        [500000.000000001, -0.7, -12.000000000000002],
    ];
    let ring = vec![
        [-36999.12345678901, 0.1 + 0.2, third],
        [-36998.12345678901, 0.1 + 0.2, -third],
        [-36998.12345678901, 1.1 + 0.2, third],
    ];
    let distance = MeasurementValues::Distance {
        distance_m: 12.345678901234567,
        horizontal_m: 0.1 + 0.2,
        vertical_m: -12.000000000000002,
    };
    let gpkg = written(
        &[
            Measurement {
                name: "下り".to_string(),
                points: line.clone(),
                values: distance,
            },
            area("面", ring.clone()),
        ],
        None,
    );

    let bits = |points: &[Point]| -> Vec<[u64; 3]> {
        points.iter().map(|p| p.map(f64::to_bits)).collect()
    };
    assert_eq!(bits(&geometries(&gpkg, "距離")[0].points), bits(&line));
    let mut closed = ring.clone();
    closed.push(ring[0]);
    assert_eq!(bits(&geometries(&gpkg, "面積")[0].points), bits(&closed));
    assert_eq!(
        rows(
            &gpkg,
            "SELECT \"距離_m\", \"水平距離_m\", \"高低差_m\" FROM \"距離\""
        ),
        vec![vec![
            real(12.345678901234567),
            real(0.1 + 0.2),
            real(-12.000000000000002)
        ]]
    );
}

#[test]
fn an_empty_name_or_wkt_of_the_crs_counts_as_not_given() {
    for wkt in ["", "\0\0"] {
        let crs = Crs {
            epsg: Some(6677),
            name: Some(String::new()),
            wkt: Some(wkt.to_string()),
        };
        let gpkg = written(&sample::measurements(), Some(&crs));

        assert_eq!(
            used_srs(&gpkg, 6677),
            vec![
                text("EPSG:6677"),
                text("EPSG"),
                int(6677),
                text("undefined")
            ]
        );
    }
}

#[test]
fn a_tiny_ring_at_large_coordinates_still_turns_counterclockwise() {
    let at = |x: f64, y: f64| [500_000.0 + x, 3_950_000.0 + y, 0.0];
    let counterclockwise = vec![
        at(0.0, 0.0),
        at(0.001, 0.0),
        at(0.001, 0.001),
        at(0.0, 0.001),
    ];
    let clockwise = vec![
        counterclockwise[0],
        counterclockwise[3],
        counterclockwise[2],
        counterclockwise[1],
    ];
    let gpkg = written(
        &[
            area("counterclockwise", counterclockwise.clone()),
            area("clockwise", clockwise),
        ],
        None,
    );

    let mut expected = counterclockwise.clone();
    expected.push(counterclockwise[0]);
    for polygon in geometries(&gpkg, "面積") {
        assert_eq!(polygon.points, expected);
    }
}

#[test]
fn a_ring_needs_three_different_positions_however_many_points_are_given() {
    let [a, b] = [[0.0; 3], [1.0, 0.0, 0.0]];
    let cases = [
        (vec![a, a, a], 1),
        (vec![a, a, a, a], 1),
        (vec![a, b, a], 2),
        (vec![a, a, b, b], 2),
        (vec![a, b, a, b, a], 2),
    ];
    for (points, positions) in cases {
        let error = error_of(area("潰れた面", points));

        assert!(
            matches!(error, GpkgError::NotEnoughPositions { actual, .. } if actual == positions),
            "{error}"
        );
        assert_message_has(
            &error,
            &["潰れた面", "違う位置", &format!("{positions} つ")],
        );
    }
}

#[test]
fn repeated_collinear_and_crossing_vertices_are_written_as_given() {
    let corner = |x: f64, y: f64| [x, y, 0.0];
    let [a, b, c, d] = [
        corner(0.0, 0.0),
        corner(1.0, 0.0),
        corner(1.0, 1.0),
        corner(0.0, 1.0),
    ];
    let cases = [
        vec![a, a, b, c, c],
        vec![a, b, corner(2.0, 0.0)],
        vec![a, c, b, d],
    ];
    let gpkg = written(&cases.clone().map(|points| area("面", points)), None);

    for (polygon, mut expected) in geometries(&gpkg, "面積").into_iter().zip(cases) {
        expected.push(expected[0]);
        assert_eq!(polygon.points, expected);
    }
}

fn error_of(measurement: Measurement) -> GpkgError {
    let valid = height("valid", vec![[0.0; 3], [0.0, 0.0, 1.0]]);
    write_geopackage(&[valid, measurement], None).unwrap_err()
}

fn assert_message_has(error: &GpkgError, parts: &[&str]) {
    let message = error.to_string();
    for part in parts {
        assert!(message.contains(part), "{message} does not contain {part}");
    }
}

#[test]
fn non_finite_coordinates_are_errors_that_name_the_measurement() {
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for axis in 0..3 {
            let mut points = SQUARE.to_vec();
            points[2][axis] = bad;
            let error = error_of(area("壊れた面", points));

            assert!(matches!(error, GpkgError::NonFiniteCoordinate { .. }));
            assert_message_has(&error, &["壊れた面", "NaN"]);
        }
    }
}

#[test]
fn non_finite_values_are_errors_that_name_the_measurement_and_the_column() {
    let line = vec![[0.0; 3], [1.0; 3]];
    let cases = [
        (
            "距離_m",
            MeasurementValues::Distance {
                distance_m: f64::NAN,
                horizontal_m: 0.0,
                vertical_m: 0.0,
            },
        ),
        (
            "水平距離_m",
            MeasurementValues::Distance {
                distance_m: 0.0,
                horizontal_m: f64::INFINITY,
                vertical_m: 0.0,
            },
        ),
        (
            "高低差_m",
            MeasurementValues::Distance {
                distance_m: 0.0,
                horizontal_m: 0.0,
                vertical_m: f64::NAN,
            },
        ),
        (
            "高さ_m",
            MeasurementValues::Height {
                height_m: f64::NEG_INFINITY,
            },
        ),
        (
            "面積_m2",
            MeasurementValues::Area {
                area_m2: f64::NAN,
                perimeter_m: 0.0,
            },
        ),
        (
            "周長_m",
            MeasurementValues::Area {
                area_m2: 0.0,
                perimeter_m: f64::NAN,
            },
        ),
    ];
    for (column, values) in cases {
        let error = error_of(Measurement {
            name: "壊れた値".to_string(),
            points: line.clone(),
            values,
        });

        assert!(matches!(error, GpkgError::NonFiniteValue { .. }));
        assert_message_has(&error, &["壊れた値", column]);
    }
}

#[test]
fn too_few_points_are_errors_that_name_the_measurement() {
    let cases = [
        height("短い線", vec![]),
        height("短い線", vec![[0.0; 3]]),
        area("短い面", vec![]),
        area("短い面", vec![[0.0; 3]]),
        area("短い面", vec![[0.0; 3], [1.0; 3]]),
    ];
    for measurement in cases {
        let name = measurement.name.clone();
        let error = error_of(measurement);

        assert!(
            matches!(
                error,
                GpkgError::NotEnoughPoints { .. } | GpkgError::NotEnoughPositions { .. }
            ),
            "{error}"
        );
        assert_message_has(&error, &[&name, "足りない"]);
    }
}

#[test]
fn a_line_with_more_than_two_points_is_an_error_instead_of_dropping_points() {
    let error = error_of(height("長い線", vec![[0.0; 3]; 3]));

    assert!(matches!(error, GpkgError::TooManyPoints { .. }));
    assert_message_has(&error, &["長い線", "多すぎる"]);
}

#[test]
fn names_are_stored_as_they_are() {
    let names = [
        "同じ名前",
        "同じ名前",
        "\"二重\" '一重' \\ ; DROP TABLE \"高さ\"; --",
        "🌲立木 👨‍👩‍👧",
        "",
        "  前後の空白と\n改行  ",
    ];
    let measurements: Vec<Measurement> = names
        .iter()
        .map(|name| height(name, vec![[0.0; 3], [0.0, 0.0, 1.0]]))
        .collect();
    let gpkg = written(&measurements, None);

    assert_eq!(
        rows(&gpkg, "SELECT \"名前\" FROM \"高さ\" ORDER BY fid"),
        names
            .iter()
            .map(|name| vec![text(name)])
            .collect::<Vec<_>>()
    );
}
