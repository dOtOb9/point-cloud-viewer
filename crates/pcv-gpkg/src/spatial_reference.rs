use rusqlite::{params, Connection};

use crate::error::{GpkgError, Result};

const UNDEFINED_CARTESIAN_SRS_ID: i32 = -1;
const UNDEFINED_GEOGRAPHIC_SRS_ID: i32 = 0;
const WGS84_EPSG: u32 = 4326;
const UNDEFINED: &str = "undefined";
const WGS84_WKT: &str = r#"GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AXIS["Latitude",NORTH],AXIS["Longitude",EAST],AUTHORITY["EPSG","4326"]]"#;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Crs {
    pub epsg: Option<u32>,
    pub name: Option<String>,
    pub wkt: Option<String>,
}

pub(crate) struct SpatialReference<'a> {
    pub(crate) srs_id: i32,
    epsg: Option<u32>,
    name: Option<&'a str>,
    wkt: Option<&'a str>,
}

impl<'a> SpatialReference<'a> {
    pub(crate) fn from_crs(crs: Option<&'a Crs>) -> Result<Self> {
        let Some((crs, code)) = crs.and_then(|crs| Some((crs, crs.epsg?))) else {
            return Ok(Self {
                srs_id: UNDEFINED_CARTESIAN_SRS_ID,
                epsg: None,
                name: None,
                wkt: None,
            });
        };
        let srs_id = match i32::try_from(code) {
            Ok(srs_id) if srs_id > 0 => srs_id,
            _ => return Err(GpkgError::InvalidEpsg(code)),
        };
        Ok(Self {
            srs_id,
            epsg: Some(code),
            name: crs.name.as_deref().filter(|name| !name.is_empty()),
            wkt: crs
                .wkt
                .as_deref()
                .map(|wkt| wkt.trim_end_matches('\0'))
                .filter(|wkt| !wkt.is_empty()),
        })
    }
}

pub(crate) fn write_spatial_reference_table(
    db: &Connection,
    used: &SpatialReference<'_>,
) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE gpkg_spatial_ref_sys (
            srs_name TEXT NOT NULL,
            srs_id INTEGER NOT NULL PRIMARY KEY,
            organization TEXT NOT NULL,
            organization_coordsys_id INTEGER NOT NULL,
            definition TEXT NOT NULL,
            description TEXT
        )",
    )?;
    let mut insert = db.prepare(
        "INSERT OR REPLACE INTO gpkg_spatial_ref_sys
            (srs_name, srs_id, organization, organization_coordsys_id, definition, description)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    )?;
    insert.execute(params![
        "Undefined Cartesian SRS",
        UNDEFINED_CARTESIAN_SRS_ID,
        "NONE",
        UNDEFINED_CARTESIAN_SRS_ID,
        UNDEFINED,
        UNDEFINED
    ])?;
    insert.execute(params![
        "Undefined geographic SRS",
        UNDEFINED_GEOGRAPHIC_SRS_ID,
        "NONE",
        UNDEFINED_GEOGRAPHIC_SRS_ID,
        UNDEFINED,
        UNDEFINED
    ])?;
    insert.execute(params![
        "WGS 84",
        WGS84_EPSG,
        "EPSG",
        WGS84_EPSG,
        WGS84_WKT,
        None::<&str>
    ])?;
    if let Some(code) = used.epsg {
        let is_wgs84 = code == WGS84_EPSG;
        let default_definition = if is_wgs84 { WGS84_WKT } else { UNDEFINED };
        let default_name = if is_wgs84 {
            "WGS 84".to_string()
        } else {
            format!("EPSG:{code}")
        };
        insert.execute(params![
            used.name.unwrap_or(&default_name),
            used.srs_id,
            "EPSG",
            used.srs_id,
            used.wkt.unwrap_or(default_definition),
            None::<&str>
        ])?;
    }
    Ok(())
}
