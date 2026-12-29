#[derive(Debug, Clone, PartialEq)]
pub struct Measurement {
    pub name: String,
    pub points: Vec<[f64; 3]>,
    pub values: MeasurementValues,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum MeasurementValues {
    Distance {
        distance_m: f64,
        horizontal_m: f64,
        vertical_m: f64,
    },
    Height {
        height_m: f64,
    },
    Area {
        area_m2: f64,
        perimeter_m: f64,
    },
}
