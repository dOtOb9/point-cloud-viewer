use rusqlite::{params, params_from_iter, types::Value, Connection, MAIN_DB};

use crate::error::{GpkgError, Result};
use crate::geometry::{closed_counterclockwise_ring, linestring_blob, polygon_blob, Envelope};
use crate::measurement::{Measurement, MeasurementValues};
use crate::spatial_reference::{write_spatial_reference_table, Crs, SpatialReference};

const APPLICATION_ID_GPKG: i32 = 0x4750_4B47;
const USER_VERSION_1_3_0: i32 = 10300;
const LINE_POINTS: usize = 2;
const MIN_RING_POSITIONS: usize = 3;

#[derive(Debug, PartialEq)]
struct FeatureTable {
    name: &'static str,
    geometry_type: &'static str,
    value_columns: &'static [&'static str],
}

const DISTANCE_TABLE: FeatureTable = FeatureTable {
    name: "距離",
    geometry_type: "LINESTRING",
    value_columns: &["距離_m", "水平距離_m", "高低差_m"],
};
const HEIGHT_TABLE: FeatureTable = FeatureTable {
    name: "高さ",
    geometry_type: "LINESTRING",
    value_columns: &["高さ_m"],
};
const AREA_TABLE: FeatureTable = FeatureTable {
    name: "面積",
    geometry_type: "POLYGON",
    value_columns: &["面積_m2", "周長_m"],
};

struct Feature<'a> {
    table: &'static FeatureTable,
    name: &'a str,
    values: Vec<f64>,
    points: Vec<[f64; 3]>,
}

pub fn write_geopackage(measurements: &[Measurement], crs: Option<&Crs>) -> Result<Vec<u8>> {
    if measurements.is_empty() {
        return Err(GpkgError::NoMeasurements);
    }
    let spatial_reference = SpatialReference::from_crs(crs)?;
    let features = measurements
        .iter()
        .map(checked_feature)
        .collect::<Result<Vec<_>>>()?;

    let mut db = Connection::open_in_memory()?;
    db.pragma_update(None, "application_id", APPLICATION_ID_GPKG)?;
    db.pragma_update(None, "user_version", USER_VERSION_1_3_0)?;
    let transaction = db.transaction()?;
    write_spatial_reference_table(&transaction, &spatial_reference)?;
    create_catalog_tables(&transaction)?;
    for table in [&DISTANCE_TABLE, &HEIGHT_TABLE, &AREA_TABLE] {
        let rows: Vec<&Feature> = features.iter().filter(|f| f.table == table).collect();
        if !rows.is_empty() {
            write_feature_table(&transaction, table, &rows, spatial_reference.srs_id)?;
        }
    }
    transaction.commit()?;
    let bytes = db.serialize(MAIN_DB)?.to_vec();
    Ok(bytes)
}

fn checked_feature(measurement: &Measurement) -> Result<Feature<'_>> {
    let name = measurement.name.as_str();
    let (table, values) = match measurement.values {
        MeasurementValues::Distance {
            distance_m,
            horizontal_m,
            vertical_m,
        } => (&DISTANCE_TABLE, vec![distance_m, horizontal_m, vertical_m]),
        MeasurementValues::Height { height_m } => (&HEIGHT_TABLE, vec![height_m]),
        MeasurementValues::Area {
            area_m2,
            perimeter_m,
        } => (&AREA_TABLE, vec![area_m2, perimeter_m]),
    };
    if measurement.points.iter().flatten().any(|c| !c.is_finite()) {
        return Err(GpkgError::NonFiniteCoordinate {
            name: name.to_string(),
        });
    }
    if let Some((column, _)) = table
        .value_columns
        .iter()
        .zip(&values)
        .find(|(_, value)| !value.is_finite())
    {
        return Err(GpkgError::NonFiniteValue {
            name: name.to_string(),
            column,
        });
    }
    let points = if table == &AREA_TABLE {
        ring_of(name, &measurement.points)?
    } else {
        line_of(name, &measurement.points)?
    };
    Ok(Feature {
        table,
        name,
        values,
        points,
    })
}

fn line_of(name: &str, points: &[[f64; 3]]) -> Result<Vec<[f64; 3]>> {
    if points.len() < LINE_POINTS {
        return Err(GpkgError::NotEnoughPoints {
            name: name.to_string(),
            required: LINE_POINTS,
            actual: points.len(),
        });
    }
    if points.len() > LINE_POINTS {
        return Err(GpkgError::TooManyPoints {
            name: name.to_string(),
            expected: LINE_POINTS,
            actual: points.len(),
        });
    }
    Ok(points.to_vec())
}

fn ring_of(name: &str, points: &[[f64; 3]]) -> Result<Vec<[f64; 3]>> {
    let positions = count_distinct_positions(points, MIN_RING_POSITIONS);
    if positions < MIN_RING_POSITIONS {
        return Err(GpkgError::NotEnoughPositions {
            name: name.to_string(),
            required: MIN_RING_POSITIONS,
            actual: positions,
        });
    }
    Ok(closed_counterclockwise_ring(points))
}

fn count_distinct_positions(points: &[[f64; 3]], stop_at: usize) -> usize {
    let mut distinct: Vec<&[f64; 3]> = Vec::with_capacity(stop_at);
    for point in points {
        if distinct.len() < stop_at && !distinct.contains(&point) {
            distinct.push(point);
        }
    }
    distinct.len()
}

fn create_catalog_tables(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE gpkg_contents (
            table_name TEXT NOT NULL PRIMARY KEY,
            data_type TEXT NOT NULL,
            identifier TEXT UNIQUE,
            description TEXT DEFAULT '',
            last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            min_x DOUBLE,
            min_y DOUBLE,
            max_x DOUBLE,
            max_y DOUBLE,
            srs_id INTEGER,
            CONSTRAINT fk_gc_r_srs_id FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id)
        );
        CREATE TABLE gpkg_geometry_columns (
            table_name TEXT NOT NULL,
            column_name TEXT NOT NULL,
            geometry_type_name TEXT NOT NULL,
            srs_id INTEGER NOT NULL,
            z TINYINT NOT NULL,
            m TINYINT NOT NULL,
            CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name),
            CONSTRAINT uk_gc_table_name UNIQUE (table_name),
            CONSTRAINT fk_gc_tn FOREIGN KEY (table_name) REFERENCES gpkg_contents(table_name),
            CONSTRAINT fk_gc_srs FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys (srs_id)
        );",
    )?;
    Ok(())
}

fn write_feature_table(
    db: &Connection,
    table: &FeatureTable,
    features: &[&Feature<'_>],
    srs_id: i32,
) -> Result<()> {
    create_feature_table(db, table)?;
    insert_features(db, table, features, srs_id)?;
    register_feature_table(db, table, features, srs_id)
}

fn create_feature_table(db: &Connection, table: &FeatureTable) -> Result<()> {
    let value_columns: String = table
        .value_columns
        .iter()
        .map(|column| format!(", \"{column}\" DOUBLE NOT NULL"))
        .collect();
    db.execute_batch(&format!(
        "CREATE TABLE \"{}\" (
            fid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
            geom {} NOT NULL,
            \"名前\" TEXT NOT NULL{value_columns}
        )",
        table.name, table.geometry_type
    ))?;
    Ok(())
}

fn insert_features(
    db: &Connection,
    table: &FeatureTable,
    features: &[&Feature<'_>],
    srs_id: i32,
) -> Result<()> {
    let columns: String = table
        .value_columns
        .iter()
        .map(|column| format!(", \"{column}\""))
        .collect();
    let placeholders = ", ?".repeat(table.value_columns.len());
    let mut insert = db.prepare(&format!(
        "INSERT INTO \"{}\" (geom, \"名前\"{columns}) VALUES (?, ?{placeholders})",
        table.name
    ))?;
    for feature in features {
        let geometry = if table == &AREA_TABLE {
            polygon_blob(&feature.points, srs_id)
        } else {
            linestring_blob(&feature.points, srs_id)
        };
        let mut row = vec![Value::Blob(geometry), Value::Text(feature.name.to_string())];
        row.extend(feature.values.iter().map(|value| Value::Real(*value)));
        insert.execute(params_from_iter(row))?;
    }
    Ok(())
}

fn register_feature_table(
    db: &Connection,
    table: &FeatureTable,
    features: &[&Feature<'_>],
    srs_id: i32,
) -> Result<()> {
    let bounds = features.iter().fold(Envelope::EMPTY, |bounds, feature| {
        bounds.including(&Envelope::of(&feature.points))
    });
    db.execute(
        "INSERT INTO gpkg_contents
            (table_name, data_type, identifier, min_x, min_y, max_x, max_y, srs_id)
            VALUES (?1, 'features', ?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            table.name,
            bounds.min[0],
            bounds.min[1],
            bounds.max[0],
            bounds.max[1],
            srs_id
        ],
    )?;
    db.execute(
        "INSERT INTO gpkg_geometry_columns
            (table_name, column_name, geometry_type_name, srs_id, z, m)
            VALUES (?1, 'geom', ?2, ?3, 1, 0)",
        params![table.name, table.geometry_type, srs_id],
    )?;
    Ok(())
}
