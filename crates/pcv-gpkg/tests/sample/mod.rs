use pcv_gpkg::{Crs, Measurement, MeasurementValues};

pub fn crs() -> Crs {
    Crs {
        epsg: Some(6677),
        name: Some("JGD2011 / Japan Plane Rectangular CS IX".to_string()),
        wkt: None,
    }
}

pub fn measurements() -> Vec<Measurement> {
    vec![
        Measurement {
            name: "道路の幅".to_string(),
            points: vec![[-12000.0, -37000.0, 10.0], [-11997.0, -36996.0, 22.0]],
            values: MeasurementValues::Distance {
                distance_m: 13.0,
                horizontal_m: 5.0,
                vertical_m: 12.0,
            },
        },
        Measurement {
            name: "歩道の幅".to_string(),
            points: vec![[-11990.0, -37010.0, 11.5], [-11990.0, -37008.0, 11.5]],
            values: MeasurementValues::Distance {
                distance_m: 2.0,
                horizontal_m: 2.0,
                vertical_m: 0.0,
            },
        },
        Measurement {
            name: "電柱".to_string(),
            points: vec![[-11980.0, -37020.0, 9.25], [-11980.0, -37020.0, 21.75]],
            values: MeasurementValues::Height { height_m: 12.5 },
        },
        Measurement {
            name: "敷地".to_string(),
            points: vec![
                [-11970.0, -37040.0, 8.0],
                [-11960.0, -37040.0, 8.5],
                [-11960.0, -37030.0, 9.0],
                [-11970.0, -37030.0, 8.25],
            ],
            values: MeasurementValues::Area {
                area_m2: 100.0,
                perimeter_m: 40.0,
            },
        },
    ]
}
